/** Real bound application owners, synthetic infrastructure only. No Cloudflare/DB/provider account or network. */
import assert from "node:assert/strict";
import test from "node:test";
import { base64url } from "jose";
import { buildAdminSite } from "../scripts/build-admin.js";
import { createBoundWorkerApplication, type BoundWorkerApplicationInput } from "../src/adapters/worker-application.js";
import { createDisabledWorkerApplicationConfiguration, TEST_DISABLED_WORKER_APPLICATION_CONFIG as disabled, WORKER_APPLICATION_CONFIG_KEYS, type WorkerApplicationBindings, type WorkerApplicationConfigSource } from "../src/worker-configuration.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { isP6PublicProofComplete, createP6PublicRequestHandler, type P6PublicProofDependencies } from "../src/workflows/p6-public.js";
import { parseInstapayInstructions } from "../src/workflows/instapay-instructions.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { consultationBody, subscriberBody, TEST_P4_WORKFLOW_INPUT } from "./support/p4-fixtures.js";
import { TEST_P5_WORKFLOW_INPUT, p5OrderBody, p5QuoteBody } from "./support/p5-fixtures.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER, readAdminCsrfCookie } from "../src/security/admin-contract.js";
import type { SafeAdminRequestLogRecord } from "../src/security/admin-logging.js";
import { p6Png } from "./support/p6-fixtures.js";
const host = "www.synthetic-shop.test"; const adminHost = "admin.synthetic-shop.test";
const built = buildAdminSite();
const adminInput = { ...TEST_ADMIN_SECURITY_INPUT, expectedAdminHost: adminHost };
const enabled: WorkerApplicationConfigSource = { ...disabled, RF_ADMIN_HOST: adminHost,
  RF_ACCESS_ISSUER: adminInput.accessIssuer, RF_ACCESS_AUDIENCE: adminInput.accessAudience, RF_ACCESS_JWKS_URL: adminInput.accessJwksUrl,
  RF_APPROVED_STAFF_EMAILS: adminInput.approvedEmails.join(","), RF_CATALOG_VERSION: TEST_P5_WORKFLOW_INPUT.catalog.version,
  RF_ENABLE_PUBLIC_WRITES: "true", RF_INSTAPAY_MODE: "manual", RF_PROOF_STORAGE_MODE: "private-r2", RF_DATABASE_TRANSPORT: "worker-hyperdrive-pg", RF_STATIC_ASSETS_MODE: "worker-assets" };
async function input(): Promise<BoundWorkerApplicationInput> {
  return { source: { ...enabled }, p4: { ...structuredClone(TEST_P4_WORKFLOW_INPUT), allowedProductIds: ["right-sofa"] }, p5: structuredClone(TEST_P5_WORKFLOW_INPUT), workspace: structuredClone((await built).bundle),
    sitekey: "synthetic-sitekey-not-real", instapayInstructions: { version: "review-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "not-a-real-recipient@example.invalid" },
    bindings: { HYPERDRIVE: { connectionString: "postgresql://rf_app@database.synthetic.test/shop" },
      RF_QUOTE_SIGNING_KEY: base64url.encode(new Uint8Array(32).fill(21)), RF_PROOF_SIGNING_KEY: base64url.encode(new Uint8Array(32).fill(47)),
      RF_TURNSTILE_SECRET: "synthetic-private-turnstile-secret", RF_WRITE_RATE_LIMIT: { async limit() { return { success: true }; } },
      RF_PRIVATE_PROOFS: { async get() { return null; }, async put() {}, async delete() {} }, ASSETS: { async fetch() { return new Response("synthetic public asset"); } },
    } };
}
function request(path: string, body?: unknown, headers: Record<string, string> = {}, useHost = host): Request {
  return new Request(`https://${useHost}${path}`, { method: body === undefined ? "GET" : "POST", headers: { Host: useHost,
    ...(body === undefined ? {} : { Origin: `https://${useHost}`, "Content-Type": "application/json", "Idempotency-Key": "synthetic-bound-order-key-0000001" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function fixture() {
  const configuration = await input(); const database = await createMigratedSyntheticDatabase(); const executor = pgliteExecutor(database);
  const access = await createSyntheticAccessFixture(adminInput);
  const calls = { creates: 0, ends: 0, verify: 0, rate: [] as string[], assets: 0, put: 0, get: 0, delete: 0 };
  const controls = { rate: "allow", verify: "allow", db: "allow", end: "allow", storage: "allow" };
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>(); const logs: SafeAdminRequestLogRecord[] = [];
  const bindings: WorkerApplicationBindings = { ...configuration.bindings,
    RF_WRITE_RATE_LIMIT: { async limit({ key }) { calls.rate.push(key); if (controls.rate === "throw") throw new Error("private-rate-failure"); if (controls.rate === "malformed") return {} as { success: boolean }; return { success: controls.rate !== "deny" }; } },
    ASSETS: { async fetch() { calls.assets++; return new Response("synthetic public asset"); } },
    RF_PRIVATE_PROOFS: {
      async put(key, bytes, options) { calls.put++; if (controls.storage === "throw") throw new Error("private-r2-failure"); objects.set(key, { bytes: new Uint8Array(bytes), ...(options?.httpMetadata?.contentType === undefined ? {} : { contentType: options.httpMetadata.contentType }) }); },
      async get(key) { calls.get++; const value = objects.get(key); return value === undefined ? null : { httpMetadata: { ...(value.contentType === undefined ? {} : { contentType: value.contentType }) }, size: value.bytes.byteLength, body: new Response(new Uint8Array(value.bytes)).body! }; },
      async delete(key) { calls.delete++; objects.delete(key); },
    },
  };
  const factoryInput = { ...configuration, bindings };
  const infrastructure = { accessKeyResolver: access.keyResolver, onSafeRequestLog: (record: SafeAdminRequestLogRecord) => { logs.push(record); },
    pgClients: { create() { calls.creates++; return { async connect() { if (controls.db === "throw") throw new Error("private-db-connection-failure"); },
      async query<Row extends Record<string, unknown>>(sql: string, values?: readonly unknown[]) { return executor.query<Row>(sql, values); },
      async end() { calls.ends++; if (controls.end === "throw") throw new Error("private-end-failure"); },
    }; } },
    fetch: async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls.verify++; assert.ok(init?.body instanceof FormData); assert.equal(init.body.get("secret"), configuration.bindings.RF_TURNSTILE_SECRET);
      if (controls.verify === "throw") throw new Error("private-siteverify-failure");
      const token = init.body.get("response");
      return Response.json({ success: controls.verify !== "deny", hostname: controls.verify === "host" ? "wrong.test" : host,
        action: controls.verify === "action" ? "wrong_action" : token === "synthetic-turnstile-proof-token" ? "instapay_proof" : token === "synthetic-turnstile-token-consultation" ? "consultation_request" : token === "synthetic-turnstile-token-newsletter" ? "newsletter_subscribe" : "checkout_order" });
    },
  };
  const app = createBoundWorkerApplication(factoryInput, infrastructure);
  async function quote() {
    const response = await app.fetch(request("/api/v1/public/checkout/quote", p5QuoteBody())); assert.equal(response.status, 200);
    return (await response.json() as { data: { quote_token: string } }).data.quote_token;
  }
  async function state() { return (await database.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM orders t) AS orders,
    (SELECT jsonb_agg(t ORDER BY id) FROM payment_attempts t) AS attempts, (SELECT jsonb_agg(t ORDER BY id) FROM proof_objects t) AS proofs,
    (SELECT jsonb_agg(t ORDER BY id) FROM idempotency_keys t) AS keys, (SELECT jsonb_agg(t ORDER BY id) FROM order_events t) AS events,
    (SELECT jsonb_agg(t ORDER BY id) FROM audit_events t) AS audits;`)).rows; }
  return { app, configuration: factoryInput, infrastructure, database, access, calls, controls, quote, state, logs };
}

test("bound Worker startup: explicit complete profile, all missing/partial modes/inputs/dependencies rejected before any IO; disabled path remains disabled", async () => {
  const valid = await input(); let io = 0;
  const noIo = { pgClients: { create() { io++; throw new Error("IO forbidden"); } }, fetch: async () => { io++; throw new Error("IO forbidden"); } };
  assert.doesNotThrow(() => createBoundWorkerApplication(valid, noIo)); assert.equal(io, 0);
  for (const keyName of ["RF_QUOTE_SIGNING_KEY", "RF_PROOF_SIGNING_KEY"] as const) {
    assert.doesNotThrow(() => createBoundWorkerApplication({ ...valid, bindings: { ...valid.bindings, [keyName]: base64url.encode(new Uint8Array(64).fill(97)) } }, noIo));
  }
  const bad: BoundWorkerApplicationInput[] = [];
  for (const key of WORKER_APPLICATION_CONFIG_KEYS) bad.push({ ...valid, source: { ...valid.source, [key]: undefined } });
  for (const key of ["RF_ENABLE_PUBLIC_WRITES", "RF_INSTAPAY_MODE", "RF_PAYMOB_MODE", "RF_PROOF_STORAGE_MODE", "RF_DATABASE_TRANSPORT", "RF_STATIC_ASSETS_MODE"] as const) {
    for (const value of ["false", "disabled", "true", "manual", "private-r2", "worker-assets", "worker-hyperdrive-pg", "enabled", " "])
      if (value !== valid.source[key]) bad.push({ ...valid, source: { ...valid.source, [key]: value } });
  }
  for (const key of Object.keys(valid.bindings)) { const bindings = { ...valid.bindings }; delete bindings[key as keyof WorkerApplicationBindings]; bad.push({ ...valid, bindings }); }
  const keyChanges = ["", "!".repeat(43), base64url.encode(new Uint8Array(31)), base64url.encode(new Uint8Array(65)), valid.bindings.RF_QUOTE_SIGNING_KEY + "=", valid.bindings.RF_QUOTE_SIGNING_KEY!.slice(0, -1) + "V"];
  for (const key of ["RF_QUOTE_SIGNING_KEY", "RF_PROOF_SIGNING_KEY"] as const) for (const value of keyChanges) bad.push({ ...valid, bindings: { ...valid.bindings, [key]: value } });
  bad.push({ ...valid, bindings: { ...valid.bindings, RF_PROOF_SIGNING_KEY: valid.bindings.RF_QUOTE_SIGNING_KEY! } });
  for (const connectionString of ["", "https://private.invalid/db", "https://rf_app@private.invalid/db", "postgresql://rf_migrator@private.invalid/db", "postgresql:///db", "postgresql://rf_app@db.invalid/db#x", "x".repeat(8193), "postgresql://rf_app@database.synthetic.test/" + "a".repeat(8192), " postgresql://rf_app@db.invalid/db", "postgre\nsql://rf_app@db.invalid/db"])
    bad.push({ ...valid, bindings: { ...valid.bindings, HYPERDRIVE: { connectionString } } });
  for (const value of ["", "short", "secret value with spaces", "x".repeat(257)]) bad.push({ ...valid, bindings: { ...valid.bindings, RF_TURNSTILE_SECRET: value } });
  for (const sitekey of ["", "bad key", "x".repeat(101)]) bad.push({ ...valid, sitekey });
  for (const instapayInstructions of [{}, { ...valid.instapayInstructions as object, recipientAddress: "<script>" }, { ...valid.instapayInstructions as object, recipientLabel: "" }, { ...valid.instapayInstructions as object, extra: "must not pass" }]) bad.push({ ...valid, instapayInstructions });
  for (const [key, value] of [["RF_PRIVATE_PROOFS", {}], ["ASSETS", {}], ["RF_WRITE_RATE_LIMIT", {}]] as const) bad.push({ ...valid, bindings: { ...valid.bindings, [key]: value } } as BoundWorkerApplicationInput);
  for (const [name, fields] of [["p4", ["expectedPublicHost", "expectedTurnstileHostname", "consultationTurnstileAction", "newsletterTurnstileAction"]], ["p5", ["expectedPublicHost", "expectedTurnstileHostname", "orderTurnstileAction"]]] as const)
    for (const field of fields) bad.push({ ...valid, [name]: { ...valid[name], [field]: field.includes("Host") ? "wrong.test" : "wrong_action" } });
  bad.push({ ...valid, p4: { ...valid.p4, allowedProductIds: ["not-in-catalogue"] } }, { ...valid, p5: { ...valid.p5, catalog: { ...valid.p5.catalog, version: "wrong-version" } } },
    { ...valid, p5: { ...valid.p5, catalog: { ...valid.p5.catalog, deliveryFeePiastres: 0 } } }, { ...valid, workspace: { ...valid.workspace, script: { ...valid.workspace.script, path: "/public.js" } } },
    { ...valid, source: { ...valid.source, RF_TURNSTILE_ORDER_ACTION: "instapay_proof" }, p5: { ...valid.p5, orderTurnstileAction: "instapay_proof" } });
  for (const candidate of bad) assert.throws(() => createBoundWorkerApplication(candidate, noIo), /^WorkerApplicationConfigurationError: The complete Worker application configuration is unavailable\.$/u);
  assert.equal(io, 0);
  for (const key of ["RF_QUOTE_SIGNING_KEY", "RF_PROOF_SIGNING_KEY", "RF_WRITE_RATE_LIMIT"] as const) assert.throws(() => createDisabledWorkerApplicationConfiguration(disabled, { [key]: valid.bindings[key] }));
  assert.throws(() => createDisabledWorkerApplicationConfiguration(valid.source));
});

test("bound Worker startup: any production test-host or documented dummy Turnstile key is rejected, legitimate explicit production metadata accepted", async () => {
  const valid = await input();
  const source = { ...valid.source, RUNTIME_ENV: "production", RF_PUBLIC_HOST: "www.synthetic-shop.example", RF_ADMIN_HOST: "admin.synthetic-shop.example", RF_TURNSTILE_HOST: "www.synthetic-shop.example", RF_ACCESS_ISSUER: "https://team.synthetic-access.example", RF_ACCESS_JWKS_URL: "https://team.synthetic-access.example/cdn-cgi/access/certs" };
  const production = { ...valid, source, p4: { ...valid.p4, expectedPublicHost: source.RF_PUBLIC_HOST, expectedTurnstileHostname: source.RF_TURNSTILE_HOST }, p5: { ...valid.p5, expectedPublicHost: source.RF_PUBLIC_HOST, expectedTurnstileHostname: source.RF_TURNSTILE_HOST } };
  assert.doesNotThrow(() => createBoundWorkerApplication(production));
  const productionApp = createBoundWorkerApplication(production, { pgClients: { create() { throw new Error("unexpected DB I/O"); } }, fetch: async () => { throw new Error("unexpected provider I/O"); } });
  assert.equal((await productionApp.fetch(request("/api/v1/public/checkout/quote", p5QuoteBody(), {}, source.RF_PUBLIC_HOST))).status, 200, "complete manual bundle mounts on non-test host, no SQL/provider");
  for (const key of ["RF_PUBLIC_HOST", "RF_ADMIN_HOST", "RF_ACCESS_ISSUER", "RF_ACCESS_JWKS_URL"] as const) {
    const changed = structuredClone({ ...production, bindings: undefined });
    const candidate = { ...changed, bindings: production.bindings, source: { ...source, [key]: valid.source[key] } };
    if (key === "RF_PUBLIC_HOST") {
      candidate.source.RF_TURNSTILE_HOST = host;
      Object.assign(candidate.p4, { expectedPublicHost: host, expectedTurnstileHostname: host });
      Object.assign(candidate.p5, { expectedPublicHost: host, expectedTurnstileHostname: host });
    }
    assert.throws(() => createBoundWorkerApplication(candidate));
  }
  for (const sitekey of ["1x00000000000000000000AA", "2x00000000000000000000AB", "1x00000000000000000000BB", "2x00000000000000000000BB", "3x00000000000000000000FF"]) assert.throws(() => createBoundWorkerApplication({ ...production, sitekey }));
  for (const RF_TURNSTILE_SECRET of ["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA", "3x0000000000000000000000000000000AA"]) assert.throws(() => createBoundWorkerApplication({ ...production, bindings: { ...production.bindings, RF_TURNSTILE_SECRET } }));
});

test("bound Worker runtime: no initial SQL/storage/provider IO, exact hosts/Access/static isolation and immutable public-safe configuration", async () => {
  const store = await fixture();
  try {
    assert.deepEqual(store.calls, { creates: 0, ends: 0, verify: 0, rate: [], assets: 0, put: 0, get: 0, delete: 0 });
    const projected = JSON.stringify(store.app.publicCheckout);
    assert.deepEqual(store.app.publicCheckout.paymentMethods, ["cod", "instapay"]); assert.ok(Object.isFrozen(store.app.publicCheckout));
    for (const privateValue of [store.configuration.bindings.RF_TURNSTILE_SECRET!, store.configuration.bindings.RF_QUOTE_SIGNING_KEY!, store.configuration.bindings.RF_PROOF_SIGNING_KEY!, "not-a-real-recipient", "connectionString", "approvedEmails", "card"]) assert.ok(!projected.includes(privateValue));
    assert.equal((await store.app.fetch(request("/"))).status, 200); assert.equal(store.calls.assets, 1);
    assert.equal((await store.app.fetch(request("/api/v1/health"))).status, 200);
    for (const [path, useHost, status] of [["/staff/", host, 404], ["/staff/", adminHost, 401], ["/staff/assets/unknown.js", adminHost, 401], ["/%73taff/assets/unknown.js", host, 404], ["/api/v1/admin/orders", host, 404], ["/api/v1/admin/orders", adminHost, 401], ["/unknown", adminHost, 404], ["/api/v1/public/unknown", host, 404]] as const)
      assert.equal((await store.app.fetch(request(path, undefined, {}, useHost))).status, status, path);
    for (const [url, headers] of [["https://foreign.invalid/", { Host: "foreign.invalid" }], [`http://${host}/`, { Host: host }], [`https://${host}/`, { Host: adminHost }], [`https://${host}:444/`, { Host: host }]])
      assert.equal((await store.app.fetch(new Request(url as string, { headers: headers as Record<string, string> }))).status, 404);
    assert.equal((await store.app.fetch(request("/api/v1/public/checkout/quote", p5QuoteBody(), { Origin: "https://foreign.invalid" }))).status, 404);
    const signedHeaders = { "Cf-Access-Jwt-Assertion": await store.access.issueAssertion() };
    for (const path of ["/staff/", store.configuration.workspace.script.path, store.configuration.workspace.style.path]) {
      assert.equal((await store.app.fetch(request(path, undefined, signedHeaders, adminHost))).status, 200);
      assert.equal((await store.app.fetch(request(path, undefined, signedHeaders, host))).status, 404);
    }
    for (const assertion of ["forged", await store.access.issueAssertion({ useUntrustedKey: true }), await store.access.issueAssertion({ email: "unknown@example.test" })]) {
      assert.equal((await store.app.fetch(request("/api/v1/admin/orders", undefined, { "Cf-Access-Jwt-Assertion": assertion }, adminHost))).status, 401);
    }
    assert.equal(store.calls.assets, 1); assert.equal(store.calls.creates, 0); assert.equal(store.calls.verify, 0); assert.equal(store.calls.rate.length, 0);
    Object.assign(store.configuration.p5.catalog, { version: "mutated", deliveryFeePiastres: 1 }); Object.assign(store.configuration.p5.catalog.products[0]!.variants[0]!, { unitPricePiastres: 1 });
    Object.assign(store.configuration.source, { RF_PUBLIC_HOST: "mutated.test" }); Object.assign(store.configuration.bindings, { RF_TURNSTILE_SECRET: "mutated", RF_WRITE_RATE_LIMIT: {} });
    const token = await store.quote(); assert.match(token, /^[A-Za-z0-9_-]{32,2048}$/u); assert.equal(store.calls.creates, 0);
    assert.deepEqual(store.calls.rate, ["rf:public:quote"]);
    Object.assign(store.configuration.p4, { expectedPublicHost: "mutated.test", consultationTurnstileAction: "changed_action" });
    assert.equal((await store.app.fetch(request("/api/v1/public/consultations", consultationBody()))).status, 201);
    const jwt = new TextDecoder().decode(base64url.decode(token)).split("."); assert.equal(JSON.parse(new TextDecoder().decode(base64url.decode(jwt[1]!))).cv, TEST_P5_WORKFLOW_INPUT.catalog.version);
  } finally { await store.database.close(); }
});

test("bound Worker runtime: admission/verification/DB failures are generic no-write; real signed COD replay is one order and cleanup cannot hide receipt", async () => {
  const store = await fixture();
  try {
    const token = await store.quote(); const body = p5OrderBody(token); const before = await store.state();
    for (const mode of ["deny", "malformed", "throw"]) {
      store.controls.rate = mode; const response = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(response.status, mode === "deny" ? 429 : 503);
      assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.ok(!(await response.text()).includes("private-")); assert.deepEqual(await store.state(), before);
    }
    store.controls.rate = "allow";
    for (const mode of ["deny", "host", "action", "throw"]) { store.controls.verify = mode; const response = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(response.status, 422); assert.deepEqual(await store.state(), before); }
    store.controls.verify = "allow"; store.controls.db = "throw";
    const dbError = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(dbError.status, 500); assert.ok(!(await dbError.text()).includes("private-")); assert.deepEqual(await store.state(), before);
    store.controls.db = "allow"; store.controls.end = "throw";
    const beforeCreates = store.calls.creates;
    const response = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(response.status, 201); assert.equal(store.calls.creates - beforeCreates, 1, "one complete transaction session per order, not per statement");
    const receipt = (await response.json() as { data: Record<string, unknown> }).data; assert.equal(receipt.payment_state, "pay_on_delivery"); assert.equal(receipt.instapay, undefined);
    const persisted = await store.state(); const replay = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(replay.status, 200); assert.deepEqual((await replay.json() as { data: unknown }).data, receipt); assert.deepEqual(await store.state(), persisted);
    assert.equal(store.calls.creates, store.calls.ends); assert.equal(store.calls.put, 0);
    const tampered = await store.app.fetch(request("/api/v1/public/orders", { ...body, quote_token: token.slice(0, -5) + "xxxxx" })); assert.equal(tampered.status, 409); assert.deepEqual(await store.state(), persisted);
    const card = await store.app.fetch(request("/api/v1/public/orders", { ...body, payment_method: "card" })); assert.equal(card.status, 422); assert.deepEqual(await store.state(), persisted);
  } finally { await store.database.close(); }
});

test("bound Worker manual mode: original real-recipient snapshot/proof retry, private staff reads and explicit external-match approval share authority", async () => {
  const store = await fixture();
  try {
    const token = await store.quote(); const body = p5OrderBody(token, { payment_method: "instapay" });
    const response = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(response.status, 201);
    const receipt = (await response.json() as { data: { reference: string; payment_state: string; instapay: { transfer_code: string; expected_total_piastres: number; instructions: { recipient_address: string }; proof_upload: { capability: string } } } }).data;
    assert.equal(receipt.payment_state, "awaiting_proof"); assert.equal(receipt.instapay.expected_total_piastres, 3590000); assert.equal(receipt.instapay.instructions.recipient_address, "not-a-real-recipient@example.invalid"); assert.match(receipt.instapay.transfer_code, /^RF-[A-Z2-9]{12}$/u);
    Object.assign(store.configuration.instapayInstructions as object, { recipientAddress: "mutated-recipient" });
    const replay = await store.app.fetch(request("/api/v1/public/orders", body)); assert.equal(replay.status, 200); assert.deepEqual((await replay.json() as { data: unknown }).data, receipt);
    const upload = () => { const form = new FormData(); form.set("capability", receipt.instapay.proof_upload.capability); form.set("turnstile_token", "synthetic-turnstile-proof-token"); form.set("proof", new Blob([p6Png() as Uint8Array<ArrayBuffer>]), "private-customer-file.png"); return new Request(`https://${host}/api/v1/public/orders/${receipt.reference}/instapay-proof`, { method: "POST", headers: { Host: host, Origin: `https://${host}`, "Idempotency-Key": "synthetic-bound-proof-key-0000001" }, body: form }); };
    const beforeProof = await store.state();
    for (const mode of ["deny", "malformed", "throw"]) {
      store.controls.rate = mode; assert.equal((await store.app.fetch(upload())).status, mode === "deny" ? 429 : 503);
      assert.deepEqual(await store.state(), beforeProof); assert.equal(store.calls.put, 0);
    }
    store.controls.rate = "allow";
    for (const mode of ["deny", "host", "action", "throw"]) {
      store.controls.verify = mode; assert.equal((await store.app.fetch(upload())).status, 422); assert.deepEqual(await store.state(), beforeProof); assert.equal(store.calls.put, 0);
    }
    store.controls.verify = "allow";
    const debitsBeforeSuccess = store.calls.rate.filter((key) => key === "rf:public:instapay_proof").length;
    const beforeCreates = store.calls.creates;
    const ack = await store.app.fetch(upload()); assert.equal(ack.status, 200); assert.equal(store.calls.creates - beforeCreates, 1, "P6 reserve and finalize use one request session, not one client per statement"); assert.deepEqual((await ack.json() as { data: unknown }).data, { reference: receipt.reference, payment_state: "awaiting_manual_check" });
    const persisted = await store.state(); assert.equal((await store.app.fetch(upload())).status, 200); assert.equal(store.calls.put, 1); assert.deepEqual(await store.state(), persisted);
    assert.equal(store.calls.rate.filter((key) => key === "rf:public:instapay_proof").length - debitsBeforeSuccess, 2, "one rate debit per upload, not twice");
    const row = (await store.database.query<{ id: string }>("SELECT id FROM payment_attempts")).rows[0]!;
    const path = `/api/v1/admin/instapay/attempts/${row.id}`;
    assert.equal((await store.app.fetch(request(`${path}/proof`))).status, 404); assert.equal((await store.app.fetch(request(`${path}/proof`, undefined, {}, adminHost))).status, 401);
    const assertion = await store.access.issueAssertion(); const headers = { "Cf-Access-Jwt-Assertion": assertion };
    const bootstrap = await store.app.fetch(request("/api/v1/admin/bootstrap", undefined, headers, adminHost)); assert.equal(bootstrap.status, 200);
    const csrf = readAdminCsrfCookie(bootstrap.headers.get("Set-Cookie")!); assert.ok(csrf);
    const commands = { ...headers, Cookie: `${ADMIN_CSRF_COOKIE}=${csrf}`, [ADMIN_CSRF_HEADER]: csrf, "Sec-Fetch-Site": "same-origin" };
    const detail = await store.app.fetch(request(path, undefined, headers, adminHost)); assert.equal(detail.status, 200); const protectedRow = (await detail.json() as { data: { revision: number; can_confirm: boolean } }).data; assert.equal(protectedRow.can_confirm, true);
    const image = await store.app.fetch(request(`${path}/proof`, undefined, headers, adminHost)); assert.equal(image.status, 200); assert.equal(image.headers.get("Cache-Control"), "no-store"); assert.equal(image.headers.get("Content-Type"), "image/png");
    const decision = { expected_revision: protectedRow.revision, external_match_confirmed: true };
    assert.equal((await store.app.fetch(request(`${path}/confirm`, decision, headers, adminHost))).status, 403);
    assert.equal((await store.app.fetch(request(`${path}/confirm`, { ...decision, external_match_confirmed: false }, commands, adminHost))).status, 400);
    assert.deepEqual(await store.state(), persisted);
    const confirmed = await store.app.fetch(request(`${path}/confirm`, decision, commands, adminHost)); assert.equal(confirmed.status, 200);
    assert.equal((await store.database.query<{ payment_state: string }>("SELECT payment_state FROM orders")).rows[0]!.payment_state, "paid");
    assert.ok(store.logs.length > 0); const logs = JSON.stringify(store.logs);
    for (const secret of [assertion, receipt.instapay.proof_upload.capability, receipt.instapay.transfer_code, "not-a-real-recipient", "private-customer-file", "010 1234", "synthetic.customer@"]) assert.ok(!logs.includes(secret));
    assert.equal(store.calls.creates, store.calls.ends);
  } finally { await store.database.close(); }
});

test("bound Worker existing P4 public/protected halves and COD staff lifecycle use the same real bound database/Access/CSRF authority", async () => {
  const store = await fixture();
  try {
    for (const [path, body] of [["/api/v1/public/consultations", consultationBody()], ["/api/v1/public/newsletter-subscribers", subscriberBody()]] as const) {
      const response = await store.app.fetch(request(path, body)); assert.equal(response.status, 201);
    }
    assert.ok(store.calls.rate.includes("rf:public:consultation_request")); assert.ok(store.calls.rate.includes("rf:public:newsletter_subscribe"));
    const token = await store.quote(); assert.equal((await store.app.fetch(request("/api/v1/public/orders", p5OrderBody(token)))).status, 201);
    const id = (await store.database.query<{ id: string }>("SELECT id FROM orders")).rows[0]!.id;
    const headers = { "Cf-Access-Jwt-Assertion": await store.access.issueAssertion() };
    const bootstrap = await store.app.fetch(request("/api/v1/admin/bootstrap", undefined, headers, adminHost));
    const csrf = readAdminCsrfCookie(bootstrap.headers.get("Set-Cookie")!); assert.ok(csrf);
    const commands = { ...headers, Cookie: `${ADMIN_CSRF_COOKIE}=${csrf}`, [ADMIN_CSRF_HEADER]: csrf, "Sec-Fetch-Site": "same-origin" };
    for (const path of ["/api/v1/admin/orders", "/api/v1/admin/customers", "/api/v1/admin/consultations", "/api/v1/admin/subscribers"]) assert.equal((await store.app.fetch(request(path, undefined, headers, adminHost))).status, 200, path);
    for (const [action, revision, extra] of [["contact", 0, {}], ["confirm", 1, {}], ["cod/confirm-collected", 2, { collection_confirmed: true }], ["complete", 3, {}]] as const) {
      const response = await store.app.fetch(request(`/api/v1/admin/orders/${id}/${action}`, { expected_revision: revision, ...extra }, commands, adminHost)); assert.equal(response.status, 200, action);
      const order = (await store.database.query<{ status: string; payment_state: string }>("SELECT status, payment_state FROM orders")).rows[0]!;
      assert.equal(order.payment_state, revision < 2 ? "pay_on_delivery" : "paid"); assert.equal(order.status, action === "complete" ? "completed" : action === "contact" ? "contacted" : "confirmed");
    }
    assert.equal(store.calls.creates, store.calls.ends);
  } finally { await store.database.close(); }
});

test("bound Worker manual receipt mode keeps synthetic recipient gate and all shared plain-text bounds", async () => {
  const valid = await input(); const capabilities = new P6ProofCapabilityService(new Uint8Array(32).fill(12));
  assert.deepEqual(parseInstapayInstructions(valid.instapayInstructions), valid.instapayInstructions);
  assert.doesNotThrow(() => new L4InstapayReceiptService({ mode: "manual", instructions: valid.instapayInstructions }, capabilities));
  assert.throws(() => new L4InstapayReceiptService({ mode: "synthetic", instructions: valid.instapayInstructions }, capabilities));
  for (const mode of ["production", "enabled", "disabled", undefined]) assert.throws(() => new L4InstapayReceiptService({ mode, instructions: valid.instapayInstructions }, capabilities));
});


test("bound Worker proof mode completeness admits only explicit manual/synthetic and preserves the synthetic host restriction", async () => {
  const value = { workflow: { async submitProof() {} }, rateLimiter: { async consume() { return true; } } };
  const config = validateP5WorkflowConfig({ ...TEST_P5_WORKFLOW_INPUT, expectedPublicHost: "www.synthetic-shop.example" });
  const verifier = { async verify() { return { success: false, action: undefined, hostname: undefined }; } };
  for (const mode of ["manual", "synthetic"]) assert.equal(isP6PublicProofComplete({ ...value, mode }), true);
  for (const mode of ["production", "enabled", "disabled", undefined, ""]) assert.equal(isP6PublicProofComplete({ ...value, mode }), false);
  for (const malformed of [{ mode: "manual" }, { mode: "manual", workflow: {} }, { ...value, mode: "manual", workflow: {} }, { ...value, mode: "manual", rateLimiter: {} }]) assert.equal(isP6PublicProofComplete(malformed), false);
  assert.throws(() => createP6PublicRequestHandler(config, { ...value, mode: "synthetic" } as unknown as P6PublicProofDependencies, verifier));
  assert.doesNotThrow(() => createP6PublicRequestHandler(config, { ...value, mode: "manual" } as unknown as P6PublicProofDependencies, verifier));
});
