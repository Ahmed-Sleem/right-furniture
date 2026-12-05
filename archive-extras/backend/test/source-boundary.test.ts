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

test("P1/P2/P3/P4 source remains secret-free and all P4 writes stay unmounted until P0b", async () => {
  const files = await sourceFiles(sourceRoot);
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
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
  assert.doesNotMatch(appSource, /app\.(?:post|put|patch|delete)\s*\(/i);
  assert.doesNotMatch(appSource, /p4-|consultations|newsletter-subscribers/i, "P4 must remain out of the P1 public foundation app");
  assert.doesNotMatch(source, /(?:DATABASE_URL|PAYMOB_API_KEY|PAYMOB_HMAC|R2_ACCESS_KEY|R2_SECRET_KEY)/);
  assert.doesNotMatch(source, /@electric-sql\/pglite/, "PGlite must remain test-only, never backend runtime source");
  assert.match(accessSource, /createRemoteJWKSet/);
  assert.match(accessSource, /Cf-Access-Jwt-Assertion/);
  assert.doesNotMatch(workerSource, /admin-shell|admin-worker|p4-worker|p4-public|p4-admin/i, "P3/P4 must remain unmounted from the current Worker entrypoint");
  assert.match(source, /RF_ENABLE_PUBLIC_WRITES/);
  assert.match(source, /RF_PAYMOB_MODE/);
});
