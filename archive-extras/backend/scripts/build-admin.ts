/** Build-time only. Generated private code is embedded in the Worker module, never copied to public ASSETS. */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { ADMIN_SITE_ASSET_PREFIX, ADMIN_SITE_GZIP_LIMIT, ADMIN_SITE_JS_LIMIT, ADMIN_SITE_CSS_LIMIT, validatedAdminSiteBundle } from "../src/admin-site/contract.js";

const root = resolve(import.meta.dirname, "..");
export async function buildAdminSite(profile: "legacy" | "native-staff" = "legacy") {
  if (profile !== "legacy" && profile !== "native-staff") throw new Error("Unknown staff build profile.");
  const result = await build({ absWorkingDir: root, entryPoints: [profile === "legacy" ? "src/admin/entry.ts" : "src/admin/native-entry.ts"], bundle: true, write: false,
    platform: "browser", format: "iife", target: "es2022", minify: true, sourcemap: false, metafile: true, legalComments: "eof" });
  const inputs = Object.keys(result.metafile.inputs);
  if (inputs.some((path) => path.includes("node_modules/") && !path.startsWith("node_modules/zod/"))) throw new Error("The browser build includes an unexpected runtime dependency.");
  if (result.outputFiles.length !== 1 || Object.values(result.metafile.outputs).some((output) => output.imports.length !== 0)) throw new Error("The browser build must be one self-contained script.");
  const license = await readFile(resolve(root, "node_modules/zod/LICENSE"), "utf8");
  const script = `${result.outputFiles[0]!.text}\n/* Zod license\n${license.replaceAll("*/", "* /")}\n*/\n`;
  const style = await readFile(resolve(root, "src/admin/theme.css"), "utf8");
  const bytes = (text: string) => Buffer.byteLength(text, "utf8");
  const metrics = { javascriptBytes: bytes(script), gzipBytes: gzipSync(script).byteLength, cssBytes: bytes(style) };
  if (metrics.javascriptBytes > ADMIN_SITE_JS_LIMIT || metrics.gzipBytes > ADMIN_SITE_GZIP_LIMIT || metrics.cssBytes > ADMIN_SITE_CSS_LIMIT) throw new Error("The staff bundle exceeds its reviewed byte budget.");
  const asset = (body: string, extension: string) => ({ path: `${ADMIN_SITE_ASSET_PREFIX}app-${createHash("sha256").update(body).digest("hex")}.${extension}`, body });
  const emittedInputs = Object.values(result.metafile.outputs).flatMap((output) => Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([path]) => path));
  return { emittedInputs, bundle: validatedAdminSiteBundle({ script: asset(script, "js"), style: asset(style, "css") }), metrics, inputs };
}

async function main(): Promise<void> {
  const built = await buildAdminSite(); const output = resolve(root, "dist/admin-site");
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "bundle.mjs"), `// Generated private staff assets. Import into Worker code; never publish as static assets.\nexport default ${JSON.stringify(built.bundle)};\n`);
  await writeFile(resolve(output, "metrics.json"), JSON.stringify({ ...built.metrics, inputs: built.inputs }, null, 2) + "\n");
  console.info("Staff browser bundle:", built.metrics);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
