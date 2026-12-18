/** Actual package/build/workerd proof. Infrastructure values are synthetic; no provider or database connection. */
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { readFile, readdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { buildWorkerPackage, verifyWorkerPublicAssets } from "../scripts/build-worker.js";
import { inspectWorkerAssets } from "../scripts/verify-worker-assets.js";
import { createBoundWorkerApplication } from "../src/adapters/worker-application.js";
import { createPackagedWorker, renderWorkerStorefront, WORKER_APPLICATION_INPUT_LIMIT, type WorkerPackageEnvironment, type WorkerPackageArtifacts } from "../src/adapters/worker-package.js";
import { WORKER_APPLICATION_CONFIG_KEYS } from "../src/worker-configuration.js";
import { workerPackageRequestDriver } from "./support/worker-package-fixture.js";
import { input, host, adminHost } from "./support/worker-bound-fixtures.js";
import { workerAssetSha256 } from "../src/worker-asset-path.js";
import { p5QuoteBody } from "./support/p5-fixtures.js";

const root = resolve(import.meta.dirname, "..");
const checkoutPath = `/assets/checkout/app-${"a".repeat(64)}.js`;
const csp = "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'";
async function fixture() {
  const value = await input();
  const { p4, p5, sitekey, instapayInstructions } = value;
  const environment: WorkerPackageEnvironment = { ...value.source, ...value.bindings, RF_APPLICATION_INPUT: JSON.stringify({ p4, p5, sitekey, instapayInstructions }) };
  const artifacts: WorkerPackageArtifacts = { document: "<!DOCTYPE html><html><head></head><body><p>Catalogue</p></body></html>", checkoutPath, workspace: value.workspace, publicCsp: csp };
  return { value, environment, artifacts };
}
const request = (path: string, method = "GET", useHost = host) => new Request(`https://${useHost}${path}`, { method, headers: { Host: useHost } });
let packagePromise: ReturnType<typeof buildWorkerPackage> | undefined;
let temporary: string | undefined;
async function built() {
  if (packagePromise === undefined) { temporary = await mkdtemp(join(tmpdir(), "rf-worker-package-")); packagePromise = buildWorkerPackage(temporary); }
  try { return await packagePromise; } catch (error) { assert.fail(`The valid package must build: ${String(error)}`); }
}
after(async () => { if (temporary !== undefined) await rm(temporary, { recursive: true, force: true }); });

test("package entry fails closed for absent/partial/malformed environment before static fallback", async () => {
  assert.equal(WORKER_APPLICATION_INPUT_LIMIT, 5 * 1024);
  const f = await fixture(); let fetched = 0;
  const valid = { ...f.environment, ASSETS: { async fetch() { fetched++; return new Response("asset"); } } };
  const app = createPackagedWorker(f.artifacts);
  const cases: unknown[] = [{}, { ...valid, RF_APPLICATION_INPUT: "{" }, { ...valid, RF_APPLICATION_INPUT: "[]" },
    { ...valid, RF_APPLICATION_INPUT: "x".repeat(WORKER_APPLICATION_INPUT_LIMIT + 1) }, { ...valid, RF_APPLICATION_INPUT: "é".repeat(3000) }];
  for (const key of [...WORKER_APPLICATION_CONFIG_KEYS, "HYPERDRIVE", "RF_PRIVATE_PROOFS", "RF_WRITE_RATE_LIMIT", "ASSETS", "RF_TURNSTILE_SECRET", "RF_QUOTE_SIGNING_KEY", "RF_PROOF_SIGNING_KEY"] as const) { const copy = { ...valid }; delete copy[key]; cases.push(copy); }
  const parsed = JSON.parse(valid.RF_APPLICATION_INPUT!) as Record<string, unknown>;
  let unicodeSettings: string | undefined;
  for (let count = 1; count <= 30; count++) {
    const p5 = { ...f.value.p5, catalog: { ...f.value.p5.catalog, products: [{ ...f.value.p5.catalog.products[0]!, variants: Array.from({ length: count }, (_, i) => ({ id: `variant-${i}`, label: "é".repeat(150), unitPricePiastres: 1000 })) }] } };
    const raw = JSON.stringify({ ...parsed, p5 });
    if (raw.length <= WORKER_APPLICATION_INPUT_LIMIT && new TextEncoder().encode(raw).byteLength > WORKER_APPLICATION_INPUT_LIMIT) {
      assert.doesNotThrow(() => createBoundWorkerApplication({ ...f.value, p5 })); unicodeSettings = raw; break;
    }
  }
  assert.ok(unicodeSettings, "UTF8 limit fixture must otherwise satisfy the complete application config");
  cases.push({ ...valid, RF_APPLICATION_INPUT: unicodeSettings });
  for (const key of Object.keys(parsed)) { const copy = { ...parsed }; delete copy[key]; cases.push({ ...valid, RF_APPLICATION_INPUT: JSON.stringify(copy) }); }
  for (const patch of [{ bypass: true }, { p4: null }, { p5: null }, { sitekey: "" }, { instapayInstructions: null }]) cases.push({ ...valid, RF_APPLICATION_INPUT: JSON.stringify({ ...parsed, ...patch }) });
  for (const environment of cases) {
    const response = await app.fetch(request("/assets/example.js"), environment as WorkerPackageEnvironment);
    assert.equal(response.status, 503); assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(await response.text(), "The requested resource is unavailable.");
  }
  const api = await app.fetch(request("/api/v1/health"), {});
  assert.equal(api.status, 503); assert.match(api.headers.get("Content-Type")!, /application\/json/u);
  assert.equal((await api.json() as { error: { code: string } }).error.code, "service_unavailable");
  assert.equal(fetched, 0);
});

test("package document uses only the public projection, deferred hashed entry and query-preserving local bridge", async () => {
  const f = await fixture(); const app = createPackagedWorker(f.artifacts);
  for (const path of ["/", "/index.html"]) {
    const response = await app.fetch(request(path), f.environment); assert.equal(response.status, 200);
    const html = await response.text(); assert.match(html, /<meta name="rf-checkout-config" content=/u);
    assert.ok(html.endsWith(`<script src="${checkoutPath}" defer></script></body></html>`));
    assert.match(html, /&quot;cod&quot;/u); assert.match(html, /&quot;instapay&quot;/u);
    for (const secret of [f.value.bindings.RF_TURNSTILE_SECRET!, f.value.bindings.RF_QUOTE_SIGNING_KEY!, f.value.bindings.RF_PROOF_SIGNING_KEY!, "not-a-real-recipient", "approvedEmails", "connectionString"]) assert.ok(!html.includes(secret), secret);
    assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(response.headers.get("Content-Security-Policy"), csp);
  }
  assert.equal((await app.fetch(request("/"), { ...f.environment, RF_APPLICATION_INPUT: f.environment.RF_APPLICATION_INPUT!.padEnd(WORKER_APPLICATION_INPUT_LIMIT, " ") })).status, 200);
  const head = await app.fetch(request("/", "HEAD"), f.environment); assert.equal(head.status, 200); assert.equal(await head.text(), "");
  for (const path of ["/checkout?reference=synthetic%20value", "/checkout.html?next=https://foreign.invalid"]) {
    const response = await app.fetch(request(path), f.environment); assert.equal(response.status, 307); assert.equal(response.headers.get("Location"), `/${new URL(request(path).url).search}#checkout`); assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  const projection = { version: 1 as const, paymentMethods: ["cod" as const], verification: { enabled: true as const, publicOrigin: `https://${host}`, sitekey: f.value.sitekey, orderAction: "checkout_order" } };
  for (const template of ["no markup", "</head></head></body>", "<meta name=rf-checkout-config></head></body>"]) assert.throws(() => renderWorkerStorefront(template, projection, checkoutPath));
  assert.throws(() => renderWorkerStorefront(f.artifacts.document, projection, "/assets/unhashed.js"));
});

test("package public static policy rejects aliases/methods/private fallbacks and strips upstream authority/cache leakage", async () => {
  const f = await fixture(); const calls: string[] = []; let cancelled = 0;
  const environment = { ...f.environment, ASSETS: { async fetch(current: Request | URL | string) {
    const path = new URL(current instanceof Request ? current.url : String(current)).pathname; calls.push(path);
    return path.includes("missing") ? new Response(new ReadableStream({ cancel() { cancelled++; } }), { status: 404 })
      : new Response("asset", { headers: { "Content-Type": "text/javascript", "ETag": "synthetic-etag", "Cache-Control": "public", "Set-Cookie": "private=bad", "Access-Control-Allow-Origin": "*" } });
  } } };
  const app = createPackagedWorker(f.artifacts);
  for (const path of [checkoutPath, `/assets/styles/site.${"b".repeat(64)}.css`, "/assets/models/catalog.js"]) {
    const response = await app.fetch(request(path), environment); assert.equal(response.status, 200); assert.equal(await response.text(), "asset");
    assert.equal(response.headers.get("Cache-Control"), path.endsWith("catalog.js") ? "no-store" : "public, max-age=31536000, immutable");
    assert.equal(response.headers.get("Content-Security-Policy"), csp); assert.equal(response.headers.get("ETag"), "synthetic-etag");
    assert.equal(response.headers.get("Set-Cookie"), null); assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff"); assert.equal(response.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer"); assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  }
  const assetHead = await app.fetch(request("/assets/models/catalog.js", "HEAD"), environment);
  assert.equal(assetHead.status, 200); assert.equal(await assetHead.text(), "");
  for (const status of [206, 304]) {
    const headers = { "Content-Type": "model/gltf-binary", "Content-Range": "bytes 0-2/10", "ETag": "ranged" };
    const partial = await app.fetch(request("/assets/models/sample.glb"), { ...environment, ASSETS: { async fetch() { return new Response(status === 304 ? null : "abc", { status, headers }); } } });
    assert.equal(partial.status, status); assert.equal(partial.headers.get("Content-Range"), "bytes 0-2/10"); assert.equal(partial.headers.get("Content-Type"), "model/gltf-binary");
    assert.equal(await partial.text(), status === 304 ? "" : "abc");
  }
  const before = calls.length;
  for (const path of ["/dashboard.html", "/missing", "/assets/%73taff/private.js", "/assets//file.js", "/assets/.private", "/archive-extras/backend/package.json", "/entry.js.map", "/staff/", "/%73taff/assets/private.js", "/api/v1/public/not-a-route"]) assert.equal((await app.fetch(request(path), environment)).status, 404, path);
  for (const useHost of ["foreign.invalid", adminHost]) assert.equal((await app.fetch(request("/assets/example.js", "GET", useHost), environment)).status, 404);
  assert.equal((await app.fetch(new Request(`http://${host}/assets/example.js`, { headers: { Host: host } }), environment)).status, 404);
  assert.equal((await app.fetch(new Request(`https://${host}/assets/example.js`, { headers: { Host: adminHost } }), environment)).status, 404);
  assert.equal(calls.length, before);
  const post = await app.fetch(request("/assets/example.js", "POST"), environment); assert.equal(post.status, 405); assert.equal(post.headers.get("Allow"), "GET, HEAD");
  const missing = await app.fetch(request("/assets/missing.js"), environment); assert.equal(missing.status, 404); assert.equal(missing.headers.get("Cache-Control"), "no-store"); assert.equal(cancelled, 1);
});

test("one actual Worker artifact has measured public-only ASSETS, real hashed browser entry and no connected deployment config", async () => {
  const value = await built(); const config = JSON.parse(await readFile(resolve(root, "wrangler.jsonc"), "utf8"));
  assert.equal(config.minify, true, "The official release build must remove root-dependent module labels without rewriting emitted code");
  assert.equal(config.workers_dev, false); assert.equal(config.preview_urls, false); assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.assets.html_handling, "none"); assert.equal(config.assets.not_found_handling, "none"); assert.equal(config.assets.binding, "ASSETS");
  assert.ok(config.compatibility_flags.includes("nodejs_compat_do_not_populate_process_env"));
  assert.ok(config.compatibility_flags.includes("fetch_redirect_error"));
  for (const name of ["routes", "route", "vars", "triggers", "account_id", "hyperdrive", "r2_buckets", "ratelimits"]) assert.equal(config[name], undefined, name);
  assert.deepEqual(await readdir(value.publicRoot), ["assets"]);
  assert.deepEqual(await inspectWorkerAssets(value.publicRoot), value.metrics);
  const digestFile = resolve(value.publicRoot, value.artifacts.checkoutPath.slice(1));
  const original = await readFile(digestFile);
  try { await writeFile(digestFile, "tampered"); await assert.rejects(verifyWorkerPublicAssets(value.publicRoot), /fingerprint/u); }
  finally { await writeFile(digestFile, original); }
  const privateFile = resolve(value.publicRoot, "assets/private.html");
  try { await writeFile(privateFile, "not public"); await assert.rejects(verifyWorkerPublicAssets(value.publicRoot), /non-public/u); }
  finally { await rm(privateFile, { force: true }); }

  assert.equal(workerAssetSha256(value.artifacts.checkoutPath), value.artifacts.checkoutPath.split("app-")[1]!.slice(0, 64));
  assert.equal(workerAssetSha256("/assets/not-fingerprinted.js"), undefined);
  const checkout = await readFile(resolve(value.publicRoot, value.artifacts.checkoutPath.slice(1)));
  assert.ok(value.artifacts.checkoutPath.includes(createHash("sha256").update(checkout).digest("hex")));
  assert.ok((await stat(value.scriptPath)).size < 2 * 1024 * 1024);
  assert.doesNotMatch(await readFile(value.scriptPath, "utf8"), /X-Test-Host|synthetic-request-driver|synthetic-private-turnstile-secret|not-a-real-recipient@example.invalid/u);
  assert.match(value.buildLog, /--dry-run: exiting now/u);
  assert.match(value.artifacts.publicCsp, /script-src 'self' https:\/\/challenges.cloudflare.com/u);
  assert.match(value.artifacts.publicCsp, /frame-src https:\/\/challenges.cloudflare.com/u);
  assert.doesNotMatch(value.artifacts.publicCsp, /unsafe-inline|unsafe-eval/u);
  for (const file of ["index.html", "dashboard.html", "checkout.html", "staff/assets/private.js", "entry.ts"]) await assert.rejects(stat(resolve(value.publicRoot, file)), /ENOENT/u);
});

test("actual bundled Worker runs in local workerd with real ASSETS/R2/rate bindings, strict hosts and signed quote without SQL", async () => {
  const value = await built(); const f = await fixture();
  const { ASSETS: _assets, RF_PRIVATE_PROOFS: _r2, RF_WRITE_RATE_LIMIT: _rate, ...bindings } = f.environment;
  const config = JSON.parse(await readFile(resolve(root, "wrangler.jsonc"), "utf8"));
  // Node's local HTTP bridge rewrites Host to 127.0.0.1. A test-only native service caller
  // restores the intended header, then invokes the unchanged bundled application.
  const driver = workerPackageRequestDriver(config.compatibility_date);
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [driver, { name: "right-furniture", modules: [{ type: "ESModule", path: "entry.js", contents: await readFile(value.scriptPath, "utf8") }],
    compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags, bindings: JSON.parse(JSON.stringify(bindings)) as Record<string, string | { connectionString: string }>,
    r2Buckets: ["RF_PRIVATE_PROOFS"], ratelimits: { RF_WRITE_RATE_LIMIT: { namespace_id: "1", simple: { limit: 1000, period: 60 } } },
    assets: { directory: value.publicRoot, binding: "ASSETS", run_worker_first: true, routerConfig: { has_user_worker: true }, assetConfig: { html_handling: "none", not_found_handling: "none" } },
  }, { name: "unconfigured", modules: [{ type: "ESModule", path: "entry.js", contents: await readFile(value.scriptPath, "utf8") }], compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags }] }));
  try {
    const unconfigured = await mf.getWorker("unconfigured");
    for (const path of ["/", value.artifacts.checkoutPath]) { const response = await unconfigured.fetch(`https://${host}${path}`); assert.equal(response.status, 503); assert.equal(response.headers.get("Cache-Control"), "no-store"); }
    const worker = await mf.getWorker("synthetic-request-driver");
    const get = (path: string, useHost = host) => worker.fetch(`https://${useHost}${path}`, { headers: { "X-Test-Host": useHost }, redirect: "manual" });
    const response = await get("/"); assert.equal(response.status, 200); const html = await response.text();
    assert.ok(html.includes(value.artifacts.checkoutPath)); assert.match(html, /rf-checkout-config/u); assert.match(html, /noindex,nofollow,noarchive/u);
    assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(response.headers.get("Content-Security-Policy"), value.artifacts.publicCsp);
    const script = await get(value.artifacts.checkoutPath); assert.equal(script.status, 200); assert.match(script.headers.get("Cache-Control")!, /immutable/u);
    assert.equal(createHash("sha256").update(await script.text()).digest("hex"), createHash("sha256").update(await readFile(resolve(value.publicRoot, value.artifacts.checkoutPath.slice(1)))).digest("hex"));
    for (const [path, hostname, status] of [["/dashboard.html", host, 404], ["/assets/no-such-file.js", host, 404], ["/staff/", host, 404], ["/staff/", adminHost, 401], ["/api/v1/admin/orders", adminHost, 401], ["/api/v1/webhooks/paymob", host, 404], ["/", "foreign.invalid", 404], [value.artifacts.checkoutPath, adminHost, 404]] as const) assert.equal((await get(path, hostname)).status, status, `${hostname}${path}`);
    const health = await get("/api/v1/health"); assert.equal(health.status, 200); assert.equal(health.headers.get("Cache-Control"), "no-store");
    assert.equal((await worker.fetch(`https://${host}/`, { headers: { "X-Test-Host": adminHost } })).status, 404);
    const quote = await worker.fetch(`https://${host}/api/v1/public/checkout/quote`, { method: "POST", headers: { "X-Test-Host": host, "X-Test-Origin": `https://${host}`, "Content-Type": "application/json" }, body: JSON.stringify(p5QuoteBody()) });
    assert.equal(quote.status, 200, await quote.clone().text()); assert.equal(quote.headers.get("Cache-Control"), "no-store"); assert.ok((await quote.text()).includes("quote_token"));
  } finally { await mf.dispose(); }
});

test("official Worker packaging is byte-identical across different output roots", async () => {
  const first = await built();
  const alternate = await buildWorkerPackage(); // Real dist root versus OS-temp diagnostic root, not two external paths.
  const original = await readFile(first.scriptPath); const repeated = await readFile(alternate.scriptPath);
  assert.equal(createHash("sha256").update(repeated).digest("hex"), createHash("sha256").update(original).digest("hex"),
    "Normal/test package builders must not emit different Worker bytes because output-root labels changed");
  assert.deepEqual(repeated, original);
});
