/** Synthetic protected review API checks. No real bank, customer, provider or production database. */
import assert from "node:assert/strict";
import test from "node:test";
import { createNodeP6AdminHandler } from "../src/adapters/p6-node.js";
import { handleWorkerP6AdminRequest } from "../src/adapters/p6-worker.js";
import { createApplicationRequestHandler } from "../src/composition.js";
import { TEST_FOUNDATION_CONFIG, validateFoundationConfig } from "../src/config.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { P6ProofRepository } from "../src/workflows/p6-repository.js";
import { decodeP6ReviewCursor, encodeP6ReviewCursor, parseP6ReviewInput, parseP6ReviewQuery, P6_REVIEW_STATES } from "../src/workflows/p6-review.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import { P6_ATTEMPT_ID, P6_ORDER_ID, P6_ORDER_REFERENCE, P6_NOW, P6_CSRF_TOKEN, createP6SyntheticStore, p6Png } from "./support/p6-fixtures.js";
import { pgliteExecutor } from "./support/pglite.js";

type Store = Awaited<ReturnType<typeof createP6SyntheticStore>>;
const base = "/api/v1/admin/instapay/attempts";
const code = "RF-SYNTHETIC-TRANSFER-0001";
const externalMatch = { transferCode: code, amountPiastres: 350000 };
const confirmationBody = (expectedRevision: number) => ({ expected_revision: expectedRevision, external_match_confirmed: true, transfer_code: code, amount_piastres: 350000 });
const fields = ["attempt_id", "order_id", "reference", "order_status", "revision", "transfer_code", "expected_amount_piastres", "currency", "payment_state", "created_at", "has_proof", "can_confirm", "can_reject"].sort();
const orderId = (n: number) => `20000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const attemptId = (n: number) => `30000000-0000-7000-8000-${String(n).padStart(12, "0")}`;

function request(path: string, token?: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost,
      ...(token === undefined ? {} : { "Cf-Access-Jwt-Assertion": token }),
      ...(body === undefined ? {} : { Origin: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: `${ADMIN_CSRF_COOKIE}=${P6_CSRF_TOKEN}`, [ADMIN_CSRF_HEADER]: P6_CSRF_TOKEN }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function acceptProof(store: Store) {
  const capability = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
  await store.workflow.submitProof(capability.capability, [p6Png()]);
}
async function seed(store: Store, n: number, state = "awaiting_manual_check", method = "instapay", at = "2025-04-15T08:00:00.123456Z", manualCode: string | null = `RF-QUEUE-${n}`) {
  await store.database.query(`INSERT INTO orders (id, public_reference, customer_id, payment_method, payment_state, catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot)
    SELECT $1, $2, customer_id, $3, $4, catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot FROM orders WHERE id = $5`, [orderId(n), `RF-QUEUE-ORDER-${n}`, method, state, P6_ORDER_ID]);
  await store.database.query("INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference, created_at) VALUES ($1,$2,$3,350000,$4,$5,$6)", [attemptId(n), orderId(n), method, state, manualCode, at]);
}
async function snapshot(store: Store) {
  const result: unknown[] = [];
  for (const table of ["orders", "payment_attempts", "proof_objects", "order_events", "audit_events", "idempotency_keys"]) {
    result.push((await store.database.query(`SELECT * FROM ${table} ORDER BY id`)).rows);
  }
  return JSON.stringify(result);
}

test("L4 review query and canonical filter-bound cursor reject hostile, ambiguous and oversized inputs", () => {
  assert.deepEqual(parseP6ReviewQuery(new URLSearchParams()), { limit: 20, state: "awaiting_manual_check" });
  for (const query of ["unknown=x", "code=", "code=A&code=B", "state=paid&state=all", "limit=0", "limit=51", "limit=-1", "limit=1e1", "limit=1.0", "limit=+2", "state=pay_on_delivery", "code=%20A", "code=%00", "code=%D8%A3", `code=${"A".repeat(129)}`, `cursor=${"a".repeat(769)}`]) {
    assert.throws(() => parseP6ReviewQuery(new URLSearchParams(query)), query);
  }
  for (const input of [{ limit: 51 }, { limit: "2" }, { state: "all", extra: true }, { code: "A B" }]) assert.throws(() => parseP6ReviewInput(input));
  const data = { at: "2025-04-15T08:00:00.123456Z", id: P6_ATTEMPT_ID, state: "all" as const, code: "%_'OR'1=1--" };
  const cursor = encodeP6ReviewCursor(data);
  const input = parseP6ReviewInput({ state: "all", code: data.code, cursor });
  assert.deepEqual(decodeP6ReviewCursor(input), data);
  assert.equal(decodeP6ReviewCursor(parseP6ReviewInput({})), undefined);
  const invalid = ["a", "AAAA", btoa("[]"), btoa('{"x":1}'), encodeP6ReviewCursor({ ...data, id: "no" }), encodeP6ReviewCursor({ ...data, at: "2027-02-30T08:00:00.123456Z" }), encodeP6ReviewCursor({ ...data, at: "2025-04-15T08:00:00.123Z" }), encodeP6ReviewCursor({ ...data, id: data.id.toUpperCase().replace("300", "ABC") })];
  for (const bad of invalid) assert.throws(() => decodeP6ReviewCursor(parseP6ReviewInput({ ...input, cursor: bad })));
  assert.throws(() => decodeP6ReviewCursor({ ...input, state: "paid" }));
  assert.throws(() => decodeP6ReviewCursor({ ...input, code: "other" }));
  const reordered = btoa(JSON.stringify({ id: data.id, at: data.at, state: data.state, code: data.code })).replaceAll("=", "");
  assert.throws(() => decodeP6ReviewCursor({ ...input, cursor: reordered }));
});

test("L4 review repository scopes exact-code/state queries before bounded reads and preserves timestamp/UUID pagination", async () => {
  const store = await createP6SyntheticStore();
  try {
    await acceptProof(store);
    await seed(store, 2); await seed(store, 3); await seed(store, 4, "awaiting_manual_check", "instapay", "2025-04-15T08:00:00.123455Z");
    await seed(store, 5, "paid", "cod"); await seed(store, 6, "paid", "card");
    const sql: { statement: string; values?: readonly unknown[] }[] = [];
    const executor = pgliteExecutor(store.database);
    const repository = new P6ProofRepository({
      async query(statement, values) { sql.push({ statement, ...(values === undefined ? {} : { values }) }); return await executor.query(statement, values); },
      async exec() { throw new Error("Review reads must not write or start transactions"); },
    });
    const before = await snapshot(store);
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await repository.listReviewAttempts(parseP6ReviewInput({ limit: 1, ...(cursor === undefined ? {} : { cursor }) }));
      ids.push(...page.items.map((item) => item.attemptId)); cursor = page.nextCursor;
    } while (cursor !== undefined);
    assert.deepEqual(ids, [P6_ATTEMPT_ID, attemptId(3), attemptId(2), attemptId(4)], "ties and sub-millisecond rows must not skip or repeat");
    assert.equal(new Set(ids).size, 4);
    const first = await repository.listReviewAttempts(parseP6ReviewInput({ limit: 2 }));
    assert.deepEqual(decodeP6ReviewCursor(parseP6ReviewInput({ limit: 2, cursor: first.nextCursor }))?.at, "2025-04-15T08:00:00.123456Z");
    for (const state of P6_REVIEW_STATES) {
      const page = await repository.listReviewAttempts(parseP6ReviewInput({ state }));
      assert.ok(page.items.every((item) => item.paymentState === state));
    }
    assert.equal((await repository.listReviewAttempts(parseP6ReviewInput({ state: "all" }))).items.length, 4);
    assert.equal((await repository.listReviewAttempts(parseP6ReviewInput({ code }))).items[0]?.attemptId, P6_ATTEMPT_ID);
    for (const exact of [code.toLowerCase(), "RF-SYNTHETIC", "%", "_", "%'OR'1=1--"]) assert.equal((await repository.listReviewAttempts(parseP6ReviewInput({ code: exact }))).items.length, 0);
    const literal = "%'OR'1=1--";
    await seed(store, 7, "paid", "instapay", undefined, literal);
    assert.equal((await repository.listReviewAttempts(parseP6ReviewInput({ state: "all", code: literal }))).items[0]?.transferCode, literal);
    const queryCount = sql.length;
    await assert.rejects(() => repository.listReviewAttempts({ limit: 500, state: "all" }));
    await assert.rejects(() => repository.listReviewAttempts(parseP6ReviewInput({ cursor: "AAAA" })));
    await assert.rejects(() => repository.getReviewAttempt("no"));
    assert.equal(sql.length, queryCount, "invalid input rejected before DB");
    for (const call of sql) {
      assert.match(call.statement, /LIMIT \$\d+/u);
      assert.doesNotMatch(call.statement, /\b(?:OFFSET|ILIKE|LIKE|COUNT)\b|contact_snapshot|delivery_snapshot|object_key|checksum|customers/u);
      assert.ok(Number(call.values?.at(-1)) <= 51);
      if (call.values?.includes(literal)) { assert.ok(!call.statement.includes(literal)); assert.match(call.statement, /a\.manual_reference = \$/u); }
    }
    // Remove only the explicitly inserted last seed before comparing the unchanged review-read state.
    await store.database.query("DELETE FROM payment_attempts WHERE id = $1", [attemptId(7)]);
    await store.database.query("DELETE FROM orders WHERE id = $1", [orderId(7)]);
    assert.equal(await snapshot(store), before);
    const missing = "30000000-0000-7000-8000-999999999999";
    for (const id of [attemptId(5), attemptId(6), missing]) await assert.rejects(() => repository.getReviewAttempt(id), /not_found/u);
  } finally { await store.database.close(); }
});

test("L4 review queue caps at fifty with limit+one and forward-only indexes cover both queue orderings", async () => {
  const store = await createP6SyntheticStore();
  try {
    for (let n = 2; n <= 53; n++) await seed(store, n);
    const page = await store.workflow.listReviewAttempts(parseP6ReviewInput({ limit: 50 }));
    assert.equal(page.items.length, 50); assert.ok(page.nextCursor);
    const last = await store.workflow.listReviewAttempts(parseP6ReviewInput({ limit: 50, cursor: page.nextCursor }));
    assert.equal(last.items.length, 2); assert.equal(last.nextCursor, undefined);
    assert.equal(new Set([...page.items, ...last.items].map((item) => item.attemptId)).size, 52);
    const indexes = await store.database.query<{ indexname: string; indexdef: string }>("SELECT indexname, indexdef FROM pg_indexes WHERE indexname LIKE 'payment_attempts_instapay%queue_idx' ORDER BY indexname");
    assert.equal(indexes.rows.length, 2);
    for (const index of indexes.rows) { assert.match(index.indexdef, /created_at DESC, id DESC/u); assert.match(index.indexdef, /WHERE \(method = 'instapay'/u); }
    assert.match(indexes.rows.find((row) => row.indexname.includes("state"))?.indexdef ?? "", /\(state, created_at/u);
  } finally { await store.database.close(); }
});

test("L4 protected review Node/Worker reads return only expected payment fields, accepted proof link and no object calls or writes", async () => {
  const [store, access] = await Promise.all([createP6SyntheticStore(), createSyntheticAccessFixture()]);
  try {
    const token = await access.issueAssertion(); const logs: unknown[] = [];
    const options = { admin: { assertionVerifier: access.verifier, now: () => P6_NOW, onSafeRequestLog: (record: unknown) => { logs.push(record); } } };
    const node = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, options);
    const pending = await (await node(request(`${base}/${P6_ATTEMPT_ID}`, token))).json() as { data: Record<string, unknown> };
    assert.equal(pending.data.has_proof, false); assert.equal(pending.data.proof_path, null); assert.equal(pending.data.can_confirm, false); assert.equal(pending.data.can_reject, false);
    await acceptProof(store);
    store.objects.get = async () => { throw new Error("Queue/detail must never read private objects"); };
    store.objects.put = async () => { throw new Error("Queue/detail must never put private objects"); };
    store.objects.delete = async () => { throw new Error("Queue/detail must never delete private objects"); };
    const before = await snapshot(store);
    for (const path of [`${base}?code=${code}`, `${base}/${P6_ATTEMPT_ID}`]) {
      const a = await node(request(path, token));
      const b = await handleWorkerP6AdminRequest(request(path, token), TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, options);
      assert.equal(a.status, 200); assert.equal(b.status, 200);
      for (const result of [a, b]) {
        assert.equal(result.headers.get("Cache-Control"), "no-store"); assert.equal(result.headers.get("X-Content-Type-Options"), "nosniff");
        assert.match(result.headers.get("Content-Security-Policy") ?? "", /sandbox/u);
      }
      const left = await a.json() as { data: Record<string, unknown> | Record<string, unknown>[]; request_id: string };
      const right = await b.json() as typeof left;
      assert.deepEqual(Object.keys(left).sort(), ["data", "request_id"]); assert.deepEqual(left.data, right.data);
      const detail = !Array.isArray(left.data);
      const item = Array.isArray(left.data) ? left.data[0]! : left.data;
      assert.deepEqual(Object.keys(item).sort(), [...fields, ...(detail ? ["proof_path"] : [])].sort());
      assert.equal(item.transfer_code, code); assert.equal(item.expected_amount_piastres, 350000); assert.equal(item.currency, "EGP");
      assert.equal(item.payment_state, "awaiting_manual_check"); assert.equal(item.order_status, "new"); assert.equal(item.revision, 2);
      assert.equal(item.has_proof, true); assert.equal(item.can_confirm, true); assert.equal(item.can_reject, true);
      if (detail) assert.equal(item.proof_path, `${base}/${P6_ATTEMPT_ID}/proof`);
    }
    assert.equal(await snapshot(store), before);
    assert.ok(!JSON.stringify(logs).includes(code)); assert.ok(!JSON.stringify(logs).includes(token));
  } finally { await store.database.close(); }
});

test("L4 protected review reads always pass P3 host/identity authority; malformed reads, public/default and partial bundles stay closed", async () => {
  const [store, access] = await Promise.all([createP6SyntheticStore(), createSyntheticAccessFixture()]);
  try {
    const options = { admin: { assertionVerifier: access.verifier, now: () => P6_NOW } };
    const node = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, options);
    const token = await access.issueAssertion();
    for (const path of [base, `${base}/${P6_ATTEMPT_ID}`]) {
      assert.equal((await node(request(path))).status, 401);
      for (const invalid of ["forged", await access.issueAssertion({ email: "unknown@example.test" }), await access.issueAssertion({ expiresAt: Math.floor(P6_NOW / 1000) - 1 }), await access.issueAssertion({ useUntrustedKey: true })]) assert.equal((await node(request(path, invalid))).status, 401);
      assert.equal((await node(request(path, token, undefined, { Host: "public.synthetic.test" }))).status, 404);
    }
    for (const path of [`${base}?limit=51`, `${base}?code=UNTRUSTED&code=OTHER`, `${base}?cursor=AAAA`, `${base}/invalid`, `${base}/${P6_ATTEMPT_ID}?code=UNTRUSTED`]) {
      const response = await node(request(path, token)); assert.equal(response.status, 400, path);
      const text = await response.text(); assert.ok(!text.includes("UNTRUSTED")); assert.ok(!text.includes("SELECT"));
    }
    assert.equal((await node(request(`${base}/${attemptId(999)}`, token))).status, 404);
    const foundation = validateFoundationConfig(TEST_FOUNDATION_CONFIG);
    const def = createApplicationRequestHandler(foundation);
    for (const path of [base, `${base}/${P6_ATTEMPT_ID}`]) assert.equal((await def(request(path, token))).status, 503);
    for (const path of ["/api/v1/public/instapay/attempts?code=X", `/api/v1/public/instapay/attempts/${P6_ATTEMPT_ID}`]) assert.equal((await def(request(path))).status, 404);
    const full = { admin: { config: TEST_ADMIN_SECURITY_INPUT, options: options.admin }, p6: { adminDependencies: { workflow: store.workflow } } };
    assert.equal((await createApplicationRequestHandler(foundation, full)(request(base, token))).status, 200);
    for (const method of ["listReviewAttempts", "getReviewAttempt"] as const) {
      const partial = Object.create(store.workflow) as typeof store.workflow;
      Object.defineProperty(partial, method, { value: undefined });
      const handler = createApplicationRequestHandler(foundation, { ...full, p6: { adminDependencies: { workflow: partial } } });
      for (const path of [base, `${base}/${P6_ATTEMPT_ID}`, `${base}/${P6_ATTEMPT_ID}/proof`]) assert.equal((await handler(request(path, token))).status, 503, method);
    }
  } finally { await store.database.close(); }
});

test("L4 review projection and mutation agree: explicit match/revision required and staff review never advances order lifecycle", async () => {
  const [store, access] = await Promise.all([createP6SyntheticStore(), createSyntheticAccessFixture()]);
  try {
    await acceptProof(store);
    const token = await access.issueAssertion();
    const node = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, { admin: { assertionVerifier: access.verifier, now: () => P6_NOW } });
    const detail = await store.workflow.getReviewAttempt(P6_ATTEMPT_ID);
    assert.equal(detail.canConfirm, true); assert.equal(detail.canReject, true);
    const beforeMatchAttempts = await snapshot(store);
    const validMatch = { transfer_code: code, amount_piastres: 350000 };
    for (const body of [
      { expected_revision: 2 },
      { expected_revision: 2, external_match_confirmed: true },
      { expected_revision: 2, external_match_confirmed: true, amount_piastres: 350000 },
      { expected_revision: 2, external_match_confirmed: true, transfer_code: code },
      { expected_revision: 2, external_match_confirmed: false, ...validMatch },
      { expected_revision: 2, external_match_confirmed: true, transfer_code: "bad code", amount_piastres: 350000 },
      { expected_revision: 2, external_match_confirmed: true, transfer_code: code, amount_piastres: 0 },
      { expected_revision: 2, external_match_confirmed: true, transfer_code: code, amount_piastres: 1.5 },
    ]) {
      assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/confirm`, token, body))).status, 400);
      assert.equal(await snapshot(store), beforeMatchAttempts);
    }
    for (const body of [
      { expected_revision: 2, external_match_confirmed: true, transfer_code: "RF-WRONG-CODE", amount_piastres: 350000 },
      { expected_revision: 2, external_match_confirmed: true, transfer_code: code, amount_piastres: 349999 },
    ]) {
      assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/confirm`, token, body))).status, 422);
      assert.equal(await snapshot(store), beforeMatchAttempts);
    }
    const actor = { actorId: "staff-synthetic", requestId: "rf_reviewmatch00001" };
    for (const match of [
      { transferCode: "RF-WRONG-CODE", amountPiastres: 350000 },
      { transferCode: code, amountPiastres: 349999 },
    ]) {
      await assert.rejects(() => store.workflow.confirmInstapay(P6_ATTEMPT_ID, detail.revision, actor, match), /invalid_transition/u);
      assert.equal(await snapshot(store), beforeMatchAttempts);
    }
    await assert.rejects(() => store.workflow.confirmInstapay(P6_ATTEMPT_ID, detail.revision, actor, { transferCode: code, amountPiastres: 0 }), /invalid_submission/u);
    assert.equal(await snapshot(store), beforeMatchAttempts);
    assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/confirm`, token, confirmationBody(1)))).status, 409);
    assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/confirm`, token, confirmationBody(detail.revision)))).status, 200);
    const paid = await store.workflow.getReviewAttempt(P6_ATTEMPT_ID);
    assert.equal(paid.paymentState, "paid"); assert.equal(paid.revision, 3); assert.equal(paid.orderStatus, "new"); assert.equal(paid.hasProof, true); assert.equal(paid.canConfirm, false); assert.equal(paid.canReject, false);
    assert.equal((await store.workflow.listReviewAttempts(parseP6ReviewInput({}))).items.length, 0);
    assert.equal((await store.workflow.listReviewAttempts(parseP6ReviewInput({ state: "paid", code }))).items[0]?.attemptId, P6_ATTEMPT_ID);
    assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/reject`, token, { expected_revision: 3, rejection_reason: "Synthetic unmatched payment" }))).status, 422);
    assert.equal((await node(request(`${base}/${P6_ATTEMPT_ID}/proof`, token))).status, 200);
  } finally { await store.database.close(); }
});

test("L4 unmatched legacy NULL codes cannot confirm, but accepted evidence can be explicitly rejected and retained", async () => {
  const store = await createP6SyntheticStore();
  try {
    await seed(store, 2, "awaiting_proof", "instapay", undefined, null);
    const issue = await store.workflow.issueUploadCapability(attemptId(2), "RF-QUEUE-ORDER-2");
    await store.workflow.submitProof(issue.capability, [p6Png()]);
    const detail = await store.workflow.getReviewAttempt(attemptId(2));
    assert.equal(detail.transferCode, null); assert.equal(detail.canConfirm, false); assert.equal(detail.canReject, true); assert.equal(detail.hasProof, true);
    const before = await snapshot(store);
    const actor = { actorId: "staff-synthetic", requestId: "rf_reviewlegacy00001" };
    await assert.rejects(() => store.workflow.confirmInstapay(attemptId(2), detail.revision, actor, externalMatch), /invalid_transition/u);
    assert.equal(await snapshot(store), before);
    await store.workflow.rejectInstapay(attemptId(2), detail.revision, "Unmatched synthetic legacy proof", actor);
    const rejected = await store.workflow.getReviewAttempt(attemptId(2));
    assert.equal(rejected.paymentState, "rejected"); assert.equal(rejected.orderStatus, "new"); assert.equal(rejected.canConfirm, false); assert.equal(rejected.canReject, false); assert.equal(rejected.hasProof, true);
    assert.deepEqual((await store.workflow.readPrivateProof(attemptId(2))).bytes, p6Png());
    await seed(store, 3);
    await store.database.query(`INSERT INTO proof_objects (id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state)
      VALUES ('90000000-0000-7000-8000-888888888888', $1, 'proof/synthetic-reserved-not-accepted', 'image/png', 58, 2, 2, $2, 'reserved')`, [attemptId(3), "a".repeat(64)]);
    const missing = await store.workflow.getReviewAttempt(attemptId(3));
    assert.equal(missing.canConfirm, false); assert.equal(missing.canReject, false); assert.equal(missing.hasProof, false);
    await assert.rejects(() => store.workflow.confirmInstapay(attemptId(3), 0, actor, externalMatch), /invalid_transition/u);
    await assert.rejects(() => store.workflow.rejectInstapay(attemptId(3), 0, "No proof", actor), /invalid_transition/u);
  } finally { await store.database.close(); }
});

test("L4 confirmation binds the exact match in SQL as well as in the workflow guard", async () => {
  const store = await createP6SyntheticStore();
  try {
    await acceptProof(store);
    const before = await snapshot(store);
    const executor = pgliteExecutor(store.database);
    const inconsistentRead = new P6ProofRepository({
      async exec(script) { await executor.exec(script); },
      async query<Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) {
        const result = await executor.query<Row>(statement, values);
        if (!statement.includes("FOR UPDATE OF a, o")) return result;
        // Simulate a stale/corrupt read: the workflow sees the submitted match,
        // while the guarded UPDATE still sees the persisted different code.
        return { rows: result.rows.map((row) => ({ ...row, manual_reference: "RF-EXTERNAL-MATCH" }) as Row) };
      },
    });
    await assert.rejects(() => inconsistentRead.confirmInstapay(
      P6_ATTEMPT_ID, 2, { actorId: "staff-synthetic", requestId: "rf_review_sqlmatch" },
      { transferCode: "RF-EXTERNAL-MATCH", amountPiastres: 350000 },
    ), /revision_conflict/u);
    assert.equal(await snapshot(store), before);
  } finally { await store.database.close(); }
});

test("L4 confirmation binds the exact amount in SQL when a stale projection differs", async () => {
  const store = await createP6SyntheticStore();
  try {
    await acceptProof(store);
    const before = await snapshot(store);
    const executor = pgliteExecutor(store.database);
    const inconsistentRead = new P6ProofRepository({
      async exec(script) { await executor.exec(script); },
      async query<Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) {
        const result = await executor.query<Row>(statement, values);
        if (!statement.includes("FOR UPDATE OF a, o")) return result;
        // Keep the projection internally consistent, but make its amount differ
        // from the persisted row so only the SQL amount predicate can stop the write.
        return { rows: result.rows.map((row) => ({ ...row, amount_piastres: "349999", total_piastres: "349999" }) as Row) };
      },
    });
    await assert.rejects(() => inconsistentRead.confirmInstapay(
      P6_ATTEMPT_ID, 2, { actorId: "staff-synthetic", requestId: "rf_review_sqlamount" },
      { transferCode: code, amountPiastres: 349999 },
    ), /revision_conflict/u);
    assert.equal(await snapshot(store), before);
  } finally { await store.database.close(); }
});

test("L4 review corrupt amount/currency/state projections fail closed without disclosing records", async () => {
  const store = await createP6SyntheticStore();
  try {
    for (const change of [{ amount_piastres: 1 }, { currency: "USD" }, { state: "unknown" }, { payment_state: "paid" }, { revision: -1 }, { manual_reference: " " }, { has_proof: "true" }, { attempt_method: "card" }, { payment_method: "cod" }]) {
      const repository = new P6ProofRepository({
        async exec() { throw new Error("no writes"); },
        async query<Row extends Record<string, unknown>>() { return { rows: [{ id: P6_ATTEMPT_ID, order_id: P6_ORDER_ID, public_reference: P6_ORDER_REFERENCE, order_status: "new", revision: 0, manual_reference: code, amount_piastres: 350000, total_piastres: 350000, currency: "EGP", state: "awaiting_proof", payment_state: "awaiting_proof", attempt_method: "instapay", payment_method: "instapay", created_at: "2025-04-15T08:00:00.123456Z", has_proof: false, ...change } as unknown as Row] }; },
      });
      await assert.rejects(() => repository.getReviewAttempt(P6_ATTEMPT_ID), /service_unavailable/u);
      await assert.rejects(() => repository.listReviewAttempts(parseP6ReviewInput({})), /service_unavailable/u);
    }
    // Existing schema permits different totals between attempt and order: refuse even under valid Access.
    await store.database.query("UPDATE payment_attempts SET amount_piastres = 1 WHERE id = $1", [P6_ATTEMPT_ID]);
    const access = await createSyntheticAccessFixture(); const token = await access.issueAssertion();
    const node = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, { admin: { assertionVerifier: access.verifier, now: () => P6_NOW } });
    const response = await node(request(`${base}/${P6_ATTEMPT_ID}`, token));
    assert.equal(response.status, 503); const text = await response.text(); assert.ok(!text.includes(code)); assert.ok(!text.includes(P6_ORDER_REFERENCE));
  } finally { await store.database.close(); }
});
