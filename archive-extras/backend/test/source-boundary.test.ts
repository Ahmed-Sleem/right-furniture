import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(backendRoot, "src");

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(entryPath) : [entryPath];
  }));
  return nested.flat();
}

test("P1/P2/P3/P4/P5/P6 source remains secret-free and all P4/P5/P6 writes stay unmounted until P0b", async () => {
  const files = await sourceFiles(sourceRoot);
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
  const p5Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p5-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p6Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p6-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const appSource = await readFile(path.join(sourceRoot, "app.ts"), "utf8");
  const workerSource = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  const accessSource = await readFile(path.join(sourceRoot, "security/admin-security.ts"), "utf8");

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
  assert.doesNotMatch(appSource, /app\.(?:post|put|patch|delete)\s*\(/i);
  assert.doesNotMatch(appSource, /p[456]-|consultations|newsletter-subscribers|checkout\/quote|api\/v1\/public\/orders|instapay/i, "P4/P5/P6 must remain out of the P1 public foundation app");
  assert.doesNotMatch(source, /(?:DATABASE_URL|PAYMOB_API_KEY|PAYMOB_HMAC|R2_ACCESS_KEY|R2_SECRET_KEY)/);
  assert.doesNotMatch(source, /@electric-sql\/pglite/, "PGlite must remain test-only, never backend runtime source");
  assert.match(accessSource, /createRemoteJWKSet/);
  assert.match(accessSource, /Cf-Access-Jwt-Assertion/);
  assert.doesNotMatch(workerSource, /admin-shell|admin-worker|p[456]-worker|p[45]-public|p[456]-admin|instapay/i, "P3/P4/P5/P6 must remain unmounted from the current Worker entrypoint");
  assert.doesNotMatch(p5Source, /(?:fetch\([^)]*paymob|paymob.*fetch\(|siteverify|campaign|newsletter-subscribers\/send|instapay-proof)/iu, "P5 must not add provider, campaign, or proof implementation routes");
  assert.doesNotMatch(p6Source, /(?:api\/v1\/public|presign|listObjects|publicUrl|R2Bucket|S3Client|PAYMOB|fetch\()/iu, "P6 must keep proof submission library-only and private-store/provider-free");
  assert.match(source, /RF_ENABLE_PUBLIC_WRITES/);
  assert.match(source, /RF_PAYMOB_MODE/);
});
