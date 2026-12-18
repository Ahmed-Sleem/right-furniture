/** Leader A acceptance and hidden native request-port integration. No live service or production test route. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { batch, query, changes, rowCount, type D1DatabaseLike, type D1PreparedStatementLike, type D1ResultLike } from "../src/parallel/agent-a-d1/binding.js";
import { D1ConstraintError, D1DomainError, D1ServiceUnavailableError, D1_DOMAIN_ERROR_CODES, D1_RETRY_CONSTRAINTS } from "../src/parallel/agent-a-d1/errors.js";
import { withD1BusinessRequest } from "../src/adapters/d1-business-request.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { createD1Fixture } from "./support/d1.js";
import { readStaffAuthMigrationStatements } from "../src/parallel/agent-b-auth/schema.js";
import { createD1StaffAuthStore, type StaffD1Database } from "../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { createGithubStaffAdminBoundary } from "../src/adapters/github-staff-admin.js";
import { validateAdminMutationRequest } from "../src/security/admin-security.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-contract.js";
import { ALLOWED_A, adminRequest, createSyntheticGithub, loginForTest, TEST_STAFF_AUTH_INPUT, TEST_ADMIN_HOST, TEST_CSRF_TOKEN } from "./parallel-agent-b/support.js";
import { STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";

const signal = () => new AbortController().signal;
const good = (): D1ResultLike => ({ success: true, results: [], meta: { changes: 0 } });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { resolve, promise }; }
function fake(result: unknown = good()) {
  let entries = 0; let preparations = 0;
  const statement: D1PreparedStatementLike = { bind() { return statement; }, async all<Row>() { entries++; return result as D1ResultLike<Row>; }, async run() { entries++; return result as D1ResultLike; } };
  const database: D1DatabaseLike = { prepare() { preparations++; return statement; }, async batch() { entries++; return result as readonly D1ResultLike[]; } };
  return { database, statement, entries: () => entries, preparations: () => preparations };
}

test("leader D1 binding rejects sparse batch results and sparse or primitive query rows", async () => {
  for (const result of [new Array(1), [undefined], [null], [{ ...good(), results: new Array(1) }], [{ ...good(), results: [null] }], [{ ...good(), results: [1] }]]) {
    const f = fake(result); await assert.rejects(() => batch(f.database, [f.statement]), D1ServiceUnavailableError);
  }
  for (const rows of [new Array(1), [undefined], [null], [1], [[]]]) await assert.rejects(() => query(fake({ ...good(), results: rows }).database, "SELECT"), D1ServiceUnavailableError);
  assert.deepEqual(await query(fake({ ...good(), results: [{ id: "safe" }] }).database, "SELECT"), [{ id: "safe" }]);
});

test("leader D1 binding exposes only closed domain and retry constraint identities", async () => {
  assert.equal(Object.isFrozen(D1_DOMAIN_ERROR_CODES), true); assert.equal(Object.isFrozen(D1_RETRY_CONSTRAINTS), true);
  for (const text of ["D1_COMMAND_GUARD:private_customer_name", "UNIQUE constraint failed: customer_secret.private_value", "private native SQL value"]) {
    const f = fake(); f.database.batch = async () => { throw new Error(text); };
    await assert.rejects(() => batch(f.database, [f.statement]), { name: "D1ServiceUnavailableError", message: "The native D1 business service is unavailable." });
  }
  for (const error of [new D1DomainError("private_code" as never), new D1ConstraintError("private.column")]) {
    const f = fake(); f.database.batch = async () => { throw error; };
    await assert.rejects(() => batch(f.database, [f.statement]), D1ServiceUnavailableError);
  }
  for (const code of D1_DOMAIN_ERROR_CODES) {
    const f = fake(); f.database.batch = async () => { throw new Error(`D1_ERROR: D1_COMMAND_GUARD:${code}: SQLITE_CONSTRAINT`); };
    await assert.rejects(() => batch(f.database, [f.statement]), (e: unknown) => e instanceof D1DomainError && e.code === code);
  }
  for (const constraint of D1_RETRY_CONSTRAINTS) {
    const f = fake(); f.database.batch = async () => { throw new Error(`UNIQUE constraint failed: ${constraint}`); };
    await assert.rejects(() => batch(f.database, [f.statement]), (e: unknown) => e instanceof D1ConstraintError && e.constraint === constraint);
  }
});

test("leader D1 metadata helpers reject malformed success counts instead of normalizing failures to zero", () => {
  for (const result of [undefined, {}, { ...good(), success: false }, { ...good(), meta: undefined }, { ...good(), meta: null }, { ...good(), meta: 5 }, { ...good(), meta: [] }, ...[-1, 0.5, NaN, Infinity, "0"].map((changes) => ({ ...good(), meta: { changes } }))]) assert.throws(() => changes(result as never), D1ServiceUnavailableError);
  for (const result of [undefined, {}, { ...good(), success: false }, { ...good(), results: null }, { ...good(), results: new Array(1) }]) assert.throws(() => rowCount(result as never), D1ServiceUnavailableError);
  assert.equal(changes(good()), 0); assert.equal(rowCount(good()), 0);
});

test("leader D1 scope validates native binding and preabort before any database entry", async () => {
  for (const database of [undefined, null, {}, { prepare() {} }, { batch() {} }]) await assert.rejects(() => withD1BusinessRequest(database as never, signal(), async () => 1), D1ServiceUnavailableError);
  const f = fake(); const controller = new AbortController(); controller.abort(); let calls = 0;
  await assert.rejects(() => withD1BusinessRequest(f.database, controller.signal, async (db) => { calls++; await db.prepare("SELECT").all(); }), D1ServiceUnavailableError);
  assert.equal(calls, 0); assert.equal(f.preparations(), 0);
});

test("leader D1 scope retires escaped ports and statements after success and callback error", async () => {
  for (const fail of [false, true]) {
    const f = fake(); let escaped!: D1DatabaseLike; let prepared!: D1PreparedStatementLike; let child!: AbortSignal;
    const run = withD1BusinessRequest(f.database, signal(), async (db, sig) => { escaped = db; child = sig; prepared = db.prepare("SELECT").bind(1); if (fail) throw new Error("private callback"); return 7; });
    if (fail) await assert.rejects(() => run, D1ServiceUnavailableError); else assert.equal(await run, 7);
    assert.equal(child.aborted, true); const before = f.entries();
    assert.throws(() => escaped.prepare("SELECT")); assert.throws(() => prepared.bind(2));
    await assert.rejects(() => prepared.all()); await assert.rejects(() => prepared.run()); await assert.rejects(() => escaped.batch([prepared])); assert.equal(f.entries(), before);
  }
});

test("leader D1 scope rejects foreign forged and sparse statements before native batch entry", async () => {
  const f = fake([good()]); let other!: D1PreparedStatementLike;
  await withD1BusinessRequest(f.database, signal(), async (db) => { other = db.prepare("SELECT"); });
  const rejected: boolean[] = [];
  await withD1BusinessRequest(f.database, signal(), async (db) => {
    for (const statements of [[other], [f.statement], new Array(1), []]) rejected.push(await db.batch(statements).then(() => false, (error) => error instanceof D1ServiceUnavailableError));
  });
  assert.deepEqual(rejected, [true, true, true, true]); assert.equal(f.entries(), 0);
  const accepted = await withD1BusinessRequest(f.database, signal(), async (db) => db.batch([db.prepare("SELECT").bind(1)]));
  assert.deepEqual(accepted, [good()]); assert.equal(f.entries(), 1);
});

test("leader D1 scope captures database and statement methods before mutable ports change", async () => {
  const f = fake(good()); const gate = deferred<void>(); let entered = false;
  const pending = withD1BusinessRequest(f.database, signal(), async (db) => {
    const prepared = db.prepare("SELECT"); entered = true; await gate.promise; return prepared.all();
  });
  try {
    await setImmediate(); assert.equal(entered, true); f.database.prepare = () => { throw new Error("changed prepare"); };
    f.statement.all = async () => { throw new Error("changed all"); }; f.statement.bind = () => { throw new Error("changed bind"); };
  } finally { gate.resolve(); }
  await assert.doesNotReject(() => pending); assert.equal(f.entries(), 1);
});

test("leader D1 scope abort returns promptly and a late read cannot start a follow-up mutation", async () => {
  const gate = deferred<D1ResultLike>(); const f = fake(); let writes = 0; let done = false; const controller = new AbortController();
  f.statement.all = async <Row>() => gate.promise as Promise<D1ResultLike<Row>>;
  f.database.batch = async () => { writes++; return [good()]; };
  const pending = withD1BusinessRequest(f.database, controller.signal, async (db) => { await db.prepare("SELECT").all(); return db.batch([db.prepare("UPDATE")]); }).then(() => "accepted", () => "rejected");
  void pending.then(() => { done = true; });
  try { await setImmediate(); controller.abort(); await setImmediate(); assert.equal(done, true, "abort must not wait for the thirty-second timer"); }
  finally { gate.resolve(good()); }
  assert.equal(await pending, "rejected"); await setImmediate(); assert.equal(writes, 0);
});

test("leader D1 scope bounds a noncooperative native batch to the shared thirty-second lifetime", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] }); const f = fake(); const gate = deferred<readonly D1ResultLike[]>(); f.database.batch = async () => gate.promise;
  let done = false; const pending = withD1BusinessRequest(f.database, signal(), async (db) => db.batch([db.prepare("UPDATE")])).then(() => "accepted", () => "rejected"); void pending.then(() => { done = true; });
  try { await setImmediate(); context.mock.timers.tick(30001); await setImmediate(); assert.equal(done, true); }
  finally { gate.resolve([good()]); }
  assert.equal(await pending, "rejected");
});

test("leader D1 registrar includes every native A suite and leaves active Worker roots untouched", async () => {
  const dir = new URL("./parallel-agent-a/", import.meta.url); const names = (await readdir(dir)).filter((n) => n.endsWith(".test.ts")).sort();
  const registrar = await readFile(new URL("./parallel-agent-a.test.ts", import.meta.url), "utf8");
  assert.deepEqual([...registrar.matchAll(/import "\.\/parallel-agent-a\/([^"]+)\.js"/gu)].map((m) => `${m[1]}.ts`).sort(), names);
  for (const name of ["adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-package.ts", "composition.ts"]) assert.doesNotMatch(await readFile(new URL(`../src/${name}`, import.meta.url), "utf8"), /agent-a-d1|d1-business-request/u);
});

const config = validateP5WorkflowConfig({ expectedPublicHost: "public.synthetic.test", expectedTurnstileHostname: "public.synthetic.test", orderTurnstileAction: "checkout_order", publicBodyLimitBytes: 8192, idempotencyTtlSeconds: 86400, quoteTtlSeconds: 300, orderListMaxLimit: 50, aggregateMaxDays: 31, cardPaymentMode: "disabled", catalog: { version: "leader-native", deliveryFeePiastres: 100000, products: [{ id: "right-sofa", label: "Sofa", variants: [{ id: "standard", label: "Standard", unitPricePiastres: 3490000 }] }] } });
function submission() { return parseP5OrderSubmission({ quote_token: "q".repeat(32), catalog_version: "leader-native", items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }], governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street", name: "Synthetic Customer", primary_mobile: "01012345678", spare_mobiles: ["01112345678"], email: "synthetic@example.test", payment_method: "cod", turnstile_token: "t".repeat(32) }); }

test("leader native A+B coexist on one D1 with real session CSRF actor and atomic COD mutation", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    for (const sql of await readStaffAuthMigrationStatements()) await db.prepare(sql).run();
    const store = createD1StaffAuthStore(db as unknown as StaffD1Database);
    const input = submission(); const repo = new D1OrderRepository(db, config); const quote = repo.quote(input);
    await withD1BusinessRequest(db, signal(), async (scoped) => new D1OrderRepository(scoped, config).createOrder(input, { catalogVersion: quote.catalogVersion, items: input.items, expiresAt: quote.expiresAt }, "k".repeat(32), "rf_leader_create_order_0001"));
    const row = await db.prepare("SELECT id FROM orders").first<{ id: string }>(); assert.ok(row);
    const handler = createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, store, { githubClient: createSyntheticGithub(), csrfTokenFactory: () => TEST_CSRF_TOKEN, registerRoutes: (app) => {
      app.post("/native-test/contact", async (context) => {
        if (!validateAdminMutationRequest(context.req.raw, { expectedAdminHost: TEST_ADMIN_HOST, expectedAdminOrigin: `https://${TEST_ADMIN_HOST}` }).ok) return context.json({ denied: true }, 403);
        const actor = context.get("actor")!;
        try { const result = await withD1BusinessRequest(db, context.req.raw.signal, async (scoped) => new D1OrderRepository(scoped, config).contactOrder(row.id, 0, "contacted independently", { actorId: actor.actorId, requestId: context.get("requestId") })); return context.json({ revision: result.revision }); }
        catch (error) { if (error instanceof D1DomainError) return context.json({ code: error.code }, 409); throw error; }
      });
    } });
    const login = await loginForTest(handler); assert.equal(login.callbackResponse.status, 303); assert.ok(login.token);
    const headers = { Cookie: `${STAFF_SESSION_COOKIE}=${login.token}; ${ADMIN_CSRF_COOKIE}=${TEST_CSRF_TOKEN}`, Origin: `https://${TEST_ADMIN_HOST}`, "Content-Type": "application/json", [ADMIN_CSRF_HEADER]: TEST_CSRF_TOKEN, "Sec-Fetch-Site": "same-origin" };
    const mutate = (h = headers) => handler(adminRequest("/native-test/contact", { method: "POST", body: "{}" }, h));
    assert.equal((await mutate({ ...headers, [ADMIN_CSRF_HEADER]: "bad" })).status, 403);
    await db.prepare("CREATE TRIGGER leader_test_audit_failure BEFORE INSERT ON audit_events WHEN NEW.action = 'order_contacted' BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END").run();
    assert.equal((await mutate()).status, 500);
    const rolledBack = await repo.getOrder(row.id); assert.equal(rolledBack.status, "new"); assert.equal(rolledBack.revision, 0);
    assert.equal(rolledBack.events.some((event) => event.type === "contacted"), false);
    await db.prepare("DROP TRIGGER leader_test_audit_failure").run();
    assert.equal((await mutate()).status, 200); assert.equal((await mutate()).status, 409);
    const updated = await repo.getOrder(row.id); assert.equal(updated.status, "contacted"); assert.equal(updated.revision, 1); assert.equal(updated.paymentState, "pay_on_delivery");
    const audits = await db.prepare("SELECT actor_id FROM audit_events WHERE action = 'order_contacted'").all(); assert.deepEqual(audits.results.map((r) => r.actor_id), [`github:${ALLOWED_A}`]);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM orders").first())!.n, 1);
  } finally { await mf.dispose(); }
});
