/** Native D1 and protected HTTP receipt support: no schema/provider/phone/payment bypass. */
import assert from "node:assert/strict";
import test from "node:test";
import { createStaffReceiptFixture } from "./support/staff-receipt-fixture.js";
import type { D1DatabaseLike } from "../src/parallel/agent-a-d1/binding.js";
import { TELEGRAM_GROUP_SPACING_MS } from "../src/notifications/telegram-delivery-policy.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { D1TelegramDeliveryLedger } from "../src/parallel/agent-a-d1/telegram-ledger.js";
import { P5_ORDER_HISTORY_LIMIT } from "../src/workflows/p5-order-policy.js";
import { TELEGRAM_STAFF_RECEIPT_PATH, TELEGRAM_STAFF_RECONCILE_PATH, parseTelegramStaffReceiptSnapshot } from "../src/workflows/telegram-receipt-staff-contract.js";
import { TELEGRAM_HANDOFF_APPROVAL_PATH } from "../src/workflows/telegram-handoff-contract.js";
import { ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { D1DomainError, D1ServiceUnavailableError } from "../src/parallel/agent-a-d1/errors.js";
import { readTelegramStaffReceipt } from "../src/parallel/agent-a-d1/telegram-receipt-staff.js";
import { createD1TelegramStaffSession } from "../src/adapters/d1-telegram-staff-port.js";
import { P6DomainError } from "../src/workflows/p6-repository.js";
const context = { actorId: "synthetic-staff", requestId: "rf_staff_receipt_native_0001" };
const path = (template: string, id: string) => template.replace(":attemptId", id);
async function body(response: Response) { return await response.json() as { data: unknown }; }

test("staff receipt native snapshot is read-only coherent bounded history with safe allowlist and initialization gating", async () => {
  const f = await createStaffReceiptFixture(); try {
    const before = await f.orders.getOrder(f.order_id); const snapshot = await f.receipts.readStaffReceipt(f.id);
    assert.equal(snapshot.revision, before.revision); assert.equal(snapshot.can_authorize, true); assert.equal(snapshot.can_reconcile, false); assert.equal(snapshot.receipt_recorded, false); assert.ok(snapshot.history.some(e => e.type === "order_requested"));
    assert.deepEqual(await f.orders.getOrder(f.order_id), before); assert.equal(f.sends(), 0);
    const uninitializedOrders = new D1OrderRepository(f.db, f.config, { now: f.now, receiptDelivery: "telegram" });
    const fresh = await uninitializedOrders.createOrder(f.input, { catalogVersion: f.quote.catalogVersion, items: f.input.items, expiresAt: f.quote.expiresAt }, "staff-uninitialized-order".padEnd(40, "x"), context.requestId);
    const uninitializedId = await f.db.prepare("SELECT a.id FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE o.public_reference=?").bind(fresh.reference).first<{id:string}>();
    const uninitialized = await f.receipts.readStaffReceipt(uninitializedId!.id); assert.equal(uninitialized.can_authorize, false); assert.equal(uninitialized.can_reconcile, false);
    await f.orders.cancelOrder(f.order_id, before.revision, "Customer requested cancellation", context);
    assert.equal((await f.receipts.readStaffReceipt(f.id)).can_authorize, false);

    assert.doesNotMatch(JSON.stringify(snapshot), /capability|support_code|primary_mobile|destination|transport_sha256|file_id|message_id|@/u);
    // Extra events use existing real command-generated history; no invented historical receipts.
    for (let i = 0; i < P5_ORDER_HISTORY_LIMIT + 2; i++) await f.db.prepare("INSERT INTO order_events(id,order_id,event_type,request_id,created_at,safe_note) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(), f.order_id, "synthetic_history_probe", context.requestId, f.now() + i, "Bounded <text> history").run();
    const bounded = await f.receipts.readStaffReceipt(f.id); assert.equal(bounded.history.length, P5_ORDER_HISTORY_LIMIT); assert.equal(bounded.history_truncated, true); assert.equal(bounded.history[0]!.note, "Bounded <text> history");
    assert.throws(() => parseTelegramStaffReceiptSnapshot({ ...snapshot, capability: "SECRET" }, f.id)); assert.throws(() => parseTelegramStaffReceiptSnapshot({ ...snapshot, can_reconcile: true }, f.id));
    await assert.rejects(() => readTelegramStaffReceipt(f.db, crypto.randomUUID(), "-1001234567890", f.now()), e => e instanceof D1DomainError && e.code === "not_found");
  } finally { await f.mf.dispose(); }
});

test("staff receipt native in-flight versus complete manifests gate recovery and saved reconciliation without provider calls", async () => {
  const f = await createStaffReceiptFixture(); try {
    assert.equal(f.initial.instapay?.kind, "awaiting_proof"); if (f.initial.instapay?.kind !== "awaiting_proof") throw Error();
    await f.receipts.submit(f.initial.instapay.proofUpload.capability, f.initial.reference, "staff-receipt-key-".padEnd(40, "x"), new Uint8Array([0, 255]));
    const ledger = new D1TelegramDeliveryLedger(f.db, f.now);
    let row = await f.receipts.readStaffReceipt(f.id); assert.equal(row.receipt_recorded, true); assert.equal(row.can_reconcile, false);
    const receipt = await f.db.prepare("SELECT event_id FROM telegram_receipts").first<{ event_id: string }>(); assert.ok(receipt);
    f.advance(TELEGRAM_GROUP_SPACING_MS + 1); const part = await ledger.claim("-1001234567890", receipt.event_id, true); assert.ok(part); row = await f.receipts.readStaffReceipt(f.id); assert.equal(row.delivery_in_flight, true); assert.equal(row.can_authorize, false);
    await ledger.finish(part, part.kind === "document" ? { kind: "accepted", messageId: 91, fileId: "synthetic-file-not-for-ui" } : { kind: "accepted", messageId: 91 });
    for (let i = 0; i < 64; i++) { f.advance(TELEGRAM_GROUP_SPACING_MS + 1); const next = await ledger.claim("-1001234567890", receipt.event_id, true); if (!next) break; await ledger.finish(next, next.kind === "document" ? { kind: "accepted", messageId: i + 100, fileId: "synthetic-file-not-for-ui" } : { kind: "accepted", messageId: i + 100 }); }
    row = await f.receipts.readStaffReceipt(f.id); assert.equal(row.delivery_complete, true); assert.equal(row.can_reconcile, true); assert.equal(row.can_authorize, false); assert.equal(row.payment_state, "proof_reserved");
    const response = await f.handler(f.request(path(TELEGRAM_STAFF_RECONCILE_PATH, f.id), { expected_revision: row.revision })); assert.equal(response.status, 200); const current = await f.receipts.readStaffReceipt(f.id); assert.equal(current.payment_state, "awaiting_manual_check"); assert.equal(current.can_reconcile, false); assert.equal(current.can_authorize, false); assert.ok(current.history.some(e => e.type === "instapay_receipt_forwarded")); assert.equal(f.sends(), 0);
    const stale = await f.handler(f.request(path(TELEGRAM_STAFF_RECONCILE_PATH, f.id), { expected_revision: row.revision })); assert.equal(stale.status, 409);
  } finally { await f.mf.dispose(); }
});

test("staff receipt HTTP real guest handoff approval exposes no customer credential and preserves history with atomic stale refusal", async () => {
  const f = await createStaffReceiptFixture(); try {
    const handoff = await f.receipts.createRecoveryHandoff(f.initial.reference), row = await f.receipts.readStaffReceipt(f.id), endpoint = path(TELEGRAM_HANDOFF_APPROVAL_PATH, f.id);
    f.advance(Math.max(0, Date.now() - f.now()) + 1000);
    const input = { expected_revision: row.revision, support_code: handoff.supportCode, reason: "Established original phone called; customer requested receipt access", customer_contact_confirmed: true, duplicate_delivery_acknowledged: true };
    const response = await f.handler(f.request(endpoint, input)); assert.equal(response.status, 200); const data = await body(response); assert.deepEqual(data.data, { payment_state: "awaiting_proof", revision: row.revision + 1 }); assert.doesNotMatch(JSON.stringify(data), new RegExp(handoff.browserSecret + "|capability|proof_upload|file_id", "u"));
    const after = await f.receipts.readStaffReceipt(f.id); assert.equal(after.payment_state, "awaiting_proof"); assert.ok(after.history.some(e => e.type === "instapay_receipt_recovery_authorized" && e.note === input.reason));
    assert.equal((await f.handler(f.request(endpoint, input))).status, 409); assert.equal((await f.db.prepare("SELECT count(*) n FROM telegram_receipt_recoveries").first<{n:number}>())!.n, 1);
    f.advance(5000); const redeemed = await f.receipts.redeemRecoveryHandoff(f.initial.reference, handoff.browserSecret); assert.equal(redeemed.state, "ready"); assert.equal(f.sends(), 0); assert.equal((await f.orders.getOrder(f.order_id)).paymentState, "awaiting_proof");
  } finally { await f.mf.dispose(); }
});

test("staff receipt HTTP requires staff host identity CSRF exact bodies and admission before native session; no files or public route", async () => {
  const f = await createStaffReceiptFixture(); try {
    const get = path(TELEGRAM_STAFF_RECEIPT_PATH, f.id), post = path(TELEGRAM_STAFF_RECONCILE_PATH, f.id);
    assert.equal((await f.handler(f.request(get))).status, 200); const baseline = f.sessions();
    for (const request of [f.request(get, undefined, { "Cf-Access-Jwt-Assertion": "" }), f.request(post, { expected_revision: 1 }, { [ADMIN_CSRF_HEADER]: "" }), f.request(get, undefined, { Host: "public.synthetic.test" })]) assert.ok([401, 403, 404].includes((await f.handler(request)).status));
    assert.equal(f.sessions(), baseline);
    for (const request of [f.request(get + "?secret=forbidden"), f.request(post, { expected_revision: 1, capability: "SECRET" }), f.request(post, { expected_revision: -1 })]) assert.equal((await f.handler(request)).status, 400);
    const h = await f.receipts.createRecoveryHandoff(f.initial.reference);
    for (const invalid of [{ customer_contact_confirmed: false }, { duplicate_delivery_acknowledged: false }]) {
      assert.equal((await f.handler(f.request(path(TELEGRAM_HANDOFF_APPROVAL_PATH, f.id), { expected_revision: 1, support_code: h.supportCode, reason: "Established phone contact", customer_contact_confirmed: true, duplicate_delivery_acknowledged: true, ...invalid }))).status, 400);
    }
    assert.equal(f.sessions(), baseline); f.control.allowed = false; assert.equal((await f.handler(f.request(get))).status, 429); assert.equal(f.sessions(), baseline);
    for (const suffix of ["/proof", "/recover", "/receipt"]) assert.equal((await f.handler(f.request(f.base + "/" + f.id + suffix))).status, 404);
  } finally { await f.mf.dispose(); }
});

test("staff receipt native malformed results and shared D1 error adapter fail closed without raw error disclosure", async () => {
  const f = await createStaffReceiptFixture(); try {
    const malformed = { prepare: () => ({ bind() { return this; }, all: async () => ({ success: true, results: [{ attempt_id: f.id, history: "SECRET broken json" }] }), run: async () => ({ success: true, results: [] }) }), batch: async () => [] };
    await assert.rejects(() => readTelegramStaffReceipt(malformed as unknown as D1DatabaseLike, f.id, "-1001234567890", f.now()), D1ServiceUnavailableError);
    for (const failure of [new D1DomainError("revision_conflict"), Error("SECRET SQL/provider failure")]) {
      const session = createD1TelegramStaffSession(async () => { throw failure; });
      await assert.rejects(() => session(new AbortController().signal, async workflow => workflow.readStaffReceipt(f.id)), e => e instanceof P6DomainError && e.code === (failure instanceof D1DomainError ? "revision_conflict" : "service_unavailable") && !e.message.includes("SECRET"));
    }
  } finally { await f.mf.dispose(); }
});


test("staff receipt HTTP parent abort rejects a late workflow before any native command and emits no successful history", async () => {
  const f = await createStaffReceiptFixture(); try {
    const { createTelegramReceiptStaffRequestHandler } = await import("../src/workflows/telegram-receipt-staff-http.js");
    const { TEST_ADMIN_SECURITY_INPUT } = await import("./support/access-fixtures.js");
    let release!: () => void, admitted!: () => void, calls = 0;
    const started = new Promise<void>(r => { admitted = r; }), delayed = new Promise<void>(r => { release = r; });
    const handler = createTelegramReceiptStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, { admission: { consume: async () => true }, withWorkflow: async (signal, work) => { admitted(); await delayed; return await work({ readStaffReceipt: async () => { calls++; return await f.receipts.readStaffReceipt(f.id); }, reconcileForStaff: f.receipts.reconcileForStaff.bind(f.receipts), authorizeRecoveryHandoff: f.receipts.authorizeRecoveryHandoff.bind(f.receipts) }); } }, f.admin);
    const controller = new AbortController(), response = handler(new Request(f.request(path(TELEGRAM_STAFF_RECEIPT_PATH, f.id)), { signal: controller.signal }));
    await started; controller.abort(); const result = await response; assert.equal(result.status, 503); assert.match(result.headers.get("Cache-Control")!, /no-store/u); release(); await new Promise(r => setImmediate(r)); assert.equal(calls, 0); assert.doesNotMatch(await result.text(), /history|capability|SECRET/u);
    const aborted = new AbortController(); aborted.abort(); assert.equal((await handler(new Request(f.request(path(TELEGRAM_STAFF_RECEIPT_PATH, f.id)), { signal: aborted.signal }))).status, 503);
  } finally { await f.mf.dispose(); }
});
