import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(backendRoot, "..", "..");
const sourceRoot = path.join(backendRoot, "src");
const runtimeRoot = path.join(repositoryRoot, "runtime");

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(entryPath) : [entryPath];
  }));
  return nested.flat();
}

test("P1/P2/P3/P4/P5/P6/P7/P8 source remains secret-free while L1 keeps default composition capability-gated and P7/P8 unactivated", async () => {
  const files = await sourceFiles(sourceRoot);
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
  const p5Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p5-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p6Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p6-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p7Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p7-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p8Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}workspace${path.sep}p8-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const appSource = await readFile(path.join(sourceRoot, "app.ts"), "utf8");
  const compositionSource = await readFile(path.join(sourceRoot, "composition.ts"), "utf8");
  const workerSource = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  const accessSource = await readFile(path.join(sourceRoot, "security/admin-security.ts"), "utf8");
  const dashboardSource = await readFile(path.join(runtimeRoot, "dashboard.html"), "utf8");
  const publicRuntimeSource = (await Promise.all(["index.html", "checkout.html", "dashboard.html"].map(async (file) => await readFile(path.join(runtimeRoot, file), "utf8")))).join("\n");

  assert.equal(files.some((file) => file.endsWith("adapters/node.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("persistence/migrations.ts")), true);
  assert.equal(files.some((file) => file.endsWith("security/admin-shell.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p4-public.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p4-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p4-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p5-public.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p5-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p5-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p6-workflow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p6-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p6-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p7-workflow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p7-webhook.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-contract.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-admin-client.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-public-flow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-workspace.ts")), true);
  assert.doesNotMatch(appSource, /app\.(?:post|put|patch|delete)\s*\(/i);
  assert.doesNotMatch(appSource, /p[456]-|consultations|newsletter-subscribers|checkout\/quote|api\/v1\/public\/orders|instapay/i, "P4/P5/P6 must remain out of the P1 public foundation app");
  assert.doesNotMatch(source, /(?:DATABASE_URL|PAYMOB_API_KEY|PAYMOB_HMAC|R2_ACCESS_KEY|R2_SECRET_KEY)/);
  assert.doesNotMatch(source, /@electric-sql\/pglite/, "PGlite must remain test-only, never backend runtime source");
  assert.match(accessSource, /createRemoteJWKSet/);
  assert.match(accessSource, /Cf-Access-Jwt-Assertion/);
  assert.match(workerSource, /createApplicationRequestHandler/, "the default Worker must use the one L1 composition root");
  assert.doesNotMatch(workerSource, /createP[456](?:Public|Admin)RequestHandler|createAdminShellRequestHandler/i, "the Worker adapter may not silently construct a business handler outside the injected composition root");
  assert.match(compositionSource, /ApplicationCompositionDependencies/, "L1 composition must require typed injected dependencies");
  assert.match(compositionSource, /assertApplicationRouteAuthority/, "L1 composition must fail fast for route authority collisions");
  assert.match(compositionSource, /createP4PublicRequestHandler/);
  assert.match(compositionSource, /createP5PublicRequestHandler/);
  assert.match(compositionSource, /createP6AdminRequestHandler/);
  assert.doesNotMatch(compositionSource, /(?:process\.env|Deno\.env|R2Bucket|S3Client|PAYMOB_|card_number|\bcvv\b|\bcvc\b)/iu, "L1 composition must not add real bindings, secrets, object storage, or card handling");
  assert.doesNotMatch(p5Source, /(?:fetch\([^)]*paymob|paymob.*fetch\(|siteverify|campaign|newsletter-subscribers\/send|instapay-proof)/iu, "P5 must not add provider, campaign, or proof implementation routes");
  assert.doesNotMatch(p6Source, /(?:api\/v1\/public|presign|listObjects|publicUrl|R2Bucket|S3Client|PAYMOB|fetch\()/iu, "P6 must keep proof submission library-only and private-store/provider-free");
  assert.doesNotMatch(p7Source, /(?:fetch\(|PAYMOB_(?:API|HMAC|SECRET|KEY)|process\.env|Deno\.env|S3Client|R2Bucket|card_number|cvv|cvc)/iu, "P7 must have injected provider fixtures only, no secret source, network client, storage, or card-field handling");
  assert.match(p7Source, /crypto\.subtle/iu, "P7 callback fixture verifier must use Web Crypto rather than a raw-body shortcut");
  assert.doesNotMatch(p8Source, /(?:fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|process\.env|Deno\.env|PAYMOB_|EASYKASH|card_number|\bcvv\b|\bcvc\b)/iu, "P8 must use injected same-origin contracts only, with no runtime wiring, browser persistence, provider/client secret, or card-field handling");
  assert.match(dashboardSource, /Staff workspace/iu, "the public dashboard must be a zero-record staff-workspace shell, never the P8 workspace");
  assert.match(dashboardSource, /Secure connection required/iu, "the public dashboard must disclose that protected access is still unavailable");
  assert.match(dashboardSource, /No records are displayed or stored in this page\./u, "the public dashboard must not present browser-only records as operational data");
  assert.doesNotMatch(dashboardSource, /(?:demo|preview|sample|const PRODUCTS|const ORDERS|const CUSTOMERS|const CONSULTATIONS|API\.|localStorage|sessionStorage)/iu, "the old public mock/dashboard implementation must stay removed");
  assert.match(publicRuntimeSource, /id="rfConsultationCall" href="tel:\+201222290290"/u, "the static public Custom surface must offer a direct phone conversation without collecting a request");
  assert.doesNotMatch(publicRuntimeSource, /RF_CUSTOM_CONSULTATION_ENDPOINT|submitCustomConsultation|rfConsultationForm/iu, "the static public Custom surface must not retain an unmounted request endpoint or data-collection form");
  assert.doesNotMatch(publicRuntimeSource, /\/api\/v1\//u, "P8 must not wire the static public runtime to any API path");
  assert.match(source, /RF_ENABLE_PUBLIC_WRITES/);
  assert.match(source, /RF_PAYMOB_MODE/);
});
