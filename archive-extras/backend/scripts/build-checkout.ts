/** Build-time only: the real public browser entry, with no fixture/provider bypass. No activation of legacy Pages. */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
// Bounded initial launch-entry budget, not a claim of measured load-time improvement.
export const CHECKOUT_JS_LIMIT = 192 * 1024;
export const CHECKOUT_GZIP_LIMIT = 64 * 1024;
export async function buildCheckoutSite() {
  const result = await build({ absWorkingDir: root, entryPoints: ["src/checkout/entry.ts"], bundle: true, write: false,
    platform: "browser", format: "iife", target: "es2022", minify: true, sourcemap: false, metafile: true, legalComments: "eof" });
  const inputs = Object.keys(result.metafile.inputs);
  if (inputs.some((path) => !path.startsWith("src/") && !path.startsWith("node_modules/zod/"))) throw new Error("Unexpected public browser build input.");
  if (result.outputFiles.length !== 1 || Object.values(result.metafile.outputs).some((output) => output.imports.length !== 0)) throw new Error("The checkout build must be self-contained.");
  const license = await readFile(resolve(root, "node_modules/zod/LICENSE"), "utf8");
  const body = `${result.outputFiles[0]!.text}\n/* Zod license\n${license.replaceAll("*/", "* /")}\n*/\n`;
  const metrics = { javascriptBytes: Buffer.byteLength(body), gzipBytes: gzipSync(body).byteLength };
  if (metrics.javascriptBytes > CHECKOUT_JS_LIMIT || metrics.gzipBytes > CHECKOUT_GZIP_LIMIT) throw new Error("The checkout build exceeds its reviewed byte budget.");
  return { script: { path: `/assets/checkout/app-${createHash("sha256").update(body).digest("hex")}.js`, body }, inputs, metrics };
}
async function main() {
  const built = await buildCheckoutSite(); const output = resolve(root, "dist/checkout-site"); await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "bundle.mjs"), `// Generated public checkout asset for the one-Worker package.\nexport default ${JSON.stringify(built.script)};\n`);
  await writeFile(resolve(output, "metrics.json"), JSON.stringify({ ...built.metrics, inputs: built.inputs }, null, 2) + "\n");
  console.info("Public checkout bundle:", built.metrics);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
