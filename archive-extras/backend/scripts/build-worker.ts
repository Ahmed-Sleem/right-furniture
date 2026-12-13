/** Account-free one-Worker package. Public ASSETS and private embedded code have disjoint owners. */
import { createHash } from "node:crypto";
import { workerAssetSha256 } from "../src/worker-asset-path.js";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildAdminSite } from "./build-admin.js";
import { buildCheckoutSite } from "./build-checkout.js";
import { inspectWorkerAssets } from "./verify-worker-assets.js";
import type { WorkerPackageArtifacts } from "../src/adapters/worker-package.js";

const root = resolve(import.meta.dirname, "..");
const run = promisify(execFile);
/** Final staged boundary, reused by build and corruption tests. Public JSON media manifests are intentional. */
export async function verifyWorkerPublicAssets(publicRoot: string) {
  async function assertPublicOnly(path: string): Promise<void> {
    for (const file of await readdir(path, { withFileTypes: true })) {
      if (file.name.startsWith(".") || /\.(?:html?|map|tsx?|jsonc|sql|env)$/iu.test(file.name)) throw new Error("Unexpected non-public package asset.");
      if (file.isDirectory()) await assertPublicOnly(resolve(path, file.name));
      else if (file.isFile()) {
        const digest = workerAssetSha256(`/${file.name}`);
        if (digest !== undefined && createHash("sha256").update(await readFile(resolve(path, file.name))).digest("hex") !== digest) throw new Error("A packaged asset fingerprint is stale.");
      }
    }
  }
  await assertPublicOnly(publicRoot);
  return await inspectWorkerAssets(publicRoot);
}
export async function buildWorkerPackage(output = resolve(root, "dist/worker-package")) {
  await mkdir(output, { recursive: true });
  const publicRoot = resolve(output, "public");
  await rm(publicRoot, { recursive: true, force: true }); await mkdir(publicRoot);
  const [admin, checkout, document, policyText, configText] = await Promise.all([
    buildAdminSite(), buildCheckoutSite(), readFile(resolve(root, "../../runtime/index.html"), "utf8"),
    readFile(resolve(root, "../frontend/public-csp.json"), "utf8"), readFile(resolve(root, "wrangler.jsonc"), "utf8"),
  ]);
  const policy = JSON.parse(policyText) as { directives: Record<string, string[]> };
  policy.directives["script-src"]!.push("https://challenges.cloudflare.com");
  policy.directives["frame-src"] = ["https://challenges.cloudflare.com"];
  const publicCsp = Object.entries(policy.directives).map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
  const artifacts: WorkerPackageArtifacts = { document, checkoutPath: checkout.script.path, workspace: admin.bundle, publicCsp };
  // The runtime's HTML/bridge/dashboard are deliberately not part of public ASSETS.
  await cp(resolve(root, "../../runtime/assets"), resolve(publicRoot, "assets"), { recursive: true, dereference: false });
  const checkoutFile = resolve(publicRoot, checkout.script.path.slice(1));
  await mkdir(resolve(checkoutFile, ".."), { recursive: true }); await writeFile(checkoutFile, checkout.script.body);
  const metrics = await verifyWorkerPublicAssets(publicRoot);
  const importPath = relative(output, resolve(root, "src/adapters/worker-package.ts")).replaceAll("\\", "/");
  await writeFile(resolve(output, "entry.ts"), `// Generated build-owned artifacts, not runtime configuration.\nimport { createPackagedWorker } from ${JSON.stringify(importPath.startsWith(".") ? importPath : `./${importPath}`)};\nexport default createPackagedWorker(${JSON.stringify(artifacts)});\n`);
  const config = JSON.parse(configText) as Record<string, unknown> & { assets: Record<string, unknown> };
  const localConfig: Record<string, unknown> = { ...config, main: "entry.ts", assets: { ...config.assets, directory: "public" } };
  delete localConfig.$schema;
  await writeFile(resolve(output, "wrangler.json"), JSON.stringify(localConfig, null, 2));
  // The only CLI operation is offline dry-run bundling. No connected deployment or account config.
  const result = await run(process.execPath, [resolve(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--config", resolve(output, "wrangler.json"), "--outdir", resolve(output, "worker")],
    { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" }, maxBuffer: 1024 * 1024 });
  await writeFile(resolve(output, "metrics.json"), JSON.stringify({ assets: metrics, checkout: checkout.metrics, admin: admin.metrics }, null, 2) + "\n");
  return { output, publicRoot, scriptPath: resolve(output, "worker/entry.js"), artifacts, metrics, buildLog: result.stdout };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const built = await buildWorkerPackage(); console.info("One-Worker account-free package:", built.metrics); console.info(built.buildLog);
}
