import { createTelegramHandoffPublicRequestHandler, createTelegramHandoffStaffRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { createTelegramReceiptAdminRequestHandler } from "../src/workflows/telegram-receipt-admin.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { P6_CSRF_TOKEN } from "./support/p6-fixtures.js";
import { InputValidationError } from "../src/validation.js";
import { P4ValidationError } from "../src/workflows/p4-validation.js";
import { PGlite } from "@electric-sql/pglite";
import { readMigrations } from "../src/persistence/migrations.js";
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createTelegramReceiptRequestHandler, TELEGRAM_RECEIPT_STATUS_ACTION, type TelegramReceiptHttpDependencies } from "../src/workflows/telegram-receipt-http.js";
import { P6_PROOF_ACTION } from "../src/workflows/p6-proof-contract.js";
import { P6_MULTIPART_BODY_LIMIT } from "../src/workflows/receipt-multipart.js";
import type { SqlExecutor } from "../src/database-boundary.js";
import { TelegramReceiptWorkflow } from "../src/notifications/telegram-receipt.js";
import { TelegramDeliveryLedger } from "../src/notifications/telegram-ledger.js";
import { TELEGRAM_LIMITS, type TelegramOutcome, type TelegramSender } from "../src/notifications/telegram-transport.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6DomainError, P6ProofRepository } from "../src/workflows/p6-repository.js";
import { p6ReceiptEvidence, projectP6Review } from "../src/workflows/p6-review.js";
import { pgliteExecutor, createMigratedSyntheticDatabase } from "./support/pglite.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, createSequenceFactory, createOrderReferenceFactory, p5OrderBody, p5Key } from "./support/p5-fixtures.js";

const target = { destination: "-1001234567890", dashboardOrigin: "https://staff.synthetic-shop.test" };
// Deliberately not an image: this domain only bounds opaque transport bytes.
const bytes = new Uint8Array([0, 9, 123, 255]);
const key = p5Key("telegram-receipt");
const context = { actorId: "synthetic-staff", requestId: "synthetic-review" };
const errorCode = (code: P6DomainError["code"]) => (error: unknown) => error instanceof P6DomainError && error.code === code;
async function fixture(mode: "telegram" | "private" = "telegram", databaseInput?: PGlite, ttlSeconds = 3600, startTime = P5_NOW) {
  const database = databaseInput ?? await createMigratedSyntheticDatabase();
  const sql = pgliteExecutor(database); let time = startTime; const now = () => time;
  const capabilities = new P6ProofCapabilityService(new Uint8Array(32).fill(71), { now, ttlSeconds });
  const receipts = new L4InstapayReceiptService({ mode: "synthetic", instructions: { version: "synthetic-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "receipt@synthetic.test" } }, capabilities);
  const orders = new P5OrderRepository(sql, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), { now,
    idFactory: createSequenceFactory(), publicReferenceFactory: createOrderReferenceFactory(), telegram: target,
    ...(mode === "telegram" ? { instapayReceiptDelivery: "telegram" as const } : {}), instapayReceipts: receipts });
  const body = parseP5OrderSubmission(p5OrderBody("q".repeat(40), { payment_method: "instapay" }));
  const order = await orders.createOrder(body, { catalogVersion: TEST_P5_WORKFLOW_INPUT.catalog.version, items: body.items, expiresAt: new Date(time + 300000).toISOString() }, p5Key("new"), "synthetic-new");
  assert.ok(order.instapay?.kind === "awaiting_proof");
  const capability = order.instapay.proofUpload.capability;
  const claimsResult = await capabilities.verify(capability); assert.equal(claimsResult.kind, "valid");
  if (claimsResult.kind !== "valid") throw new Error("Synthetic capability required.");
  const attemptId = claimsResult.claims.attemptId;
  const orderId = (await sql.query<{ id: string }>("SELECT id FROM orders WHERE public_reference = $1;", [order.reference])).rows[0]!.id;
  let documentOutcome: TelegramOutcome = { kind: "accepted", messageId: 22, fileId: "synthetic_receipt_file" };
  let textOutcome: TelegramOutcome = { kind: "accepted", messageId: 21 };
  let texts = 0; let documents = 0; let expectedDocumentBytes: Uint8Array = bytes;
  const sender: TelegramSender = { destination: target.destination,
    sendText: async () => { texts++; return textOutcome; },
    sendDocument: async (input) => { documents++; assert.deepEqual(input, expectedDocumentBytes); return documentOutcome; } };
  const workflowWith = (db: SqlExecutor = sql, selectedTarget = target, selectedSender = sender) => new TelegramReceiptWorkflow(db, capabilities, orders, selectedTarget, selectedSender, now);
  const workflow = workflowWith();
  const reviews = new P6ProofRepository(sql, { now, telegram: { target, orders } });
  const submit = (input = bytes, selectedKey = key) => workflow.submit(capability, order.reference, selectedKey, input);
  const advance = (ms = 3101) => { time += ms; };
  const complete = async () => { let progress = await submit(); for (let n = 0; n < 64 && progress.state !== "sent"; n++) { advance(); progress = await submit(); } assert.equal(progress.state, "sent"); return progress; };
  const event = async () => (await sql.query<{ event_id: string }>("SELECT event_id FROM telegram_receipts WHERE payment_attempt_id = $1;", [attemptId])).rows[0]!.event_id;
  return {match:{externalMatchConfirmed:true as const,transferCode:order.instapay.transferCode,amountPiastres:order.instapay.expectedTotalPiastres}, database, sql, now, advance, capabilities, claims: claimsResult.claims, capability, order, orderId, attemptId, orders, reviews, workflow, workflowWith, sender, submit, complete, event,
    counts: () => ({ texts, documents }), setExpectedBytes: (input: Uint8Array) => { expectedDocumentBytes = input; }, setDocument: (outcome: TelegramOutcome) => { documentOutcome = outcome; }, setText: (outcome: TelegramOutcome) => { textOutcome = outcome; } };
}

test("Telegram receipt completion requires every detail and document ack; metadata-only review never claims private proof or paid", async () => {
  const s = await fixture();
  try {
    assert.deepEqual(await s.workflow.check(s.capability, s.order.reference), { state: "pending", acceptedParts: 0, totalParts: 0 });
    const partial = await s.submit(); assert.equal(partial.state, "pending"); assert.equal(partial.acceptedParts, 1); assert.equal(partial.totalParts, 2);
    const before = await s.reviews.getReviewAttempt(s.attemptId); assert.equal(before.canConfirm, false); assert.equal(before.canReject, false);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "proof_reserved");
    s.advance(); const done = await s.submit(); assert.deepEqual(done, { state: "sent", acceptedParts: 2, totalParts: 2 });
    const review = await s.reviews.getReviewAttempt(s.attemptId);
    assert.equal(review.paymentState, "awaiting_manual_check"); assert.equal(review.hasProof, false); assert.equal(review.telegramReceiptForwarded, true); assert.equal(review.canConfirm, true);
    const projected = projectP6Review(review); assert.equal(projected.has_proof, false); assert.equal(projected.telegram_receipt_forwarded, true);
    assert.equal((await s.reviews.listReviewAttempts({ state: "awaiting_manual_check", limit: 20 })).items[0]!.canConfirm, true);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM proof_objects;")).rows[0]!.n, 0);
    await assert.rejects(() => s.reviews.getPrivateProof(s.attemptId), errorCode("not_found"));
    const rows = await s.sql.query<{ column_name: string; data_type: string }>("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'telegram_receipts';");
    assert.ok(rows.rows.every((r) => r.data_type !== "bytea" && !/token|image|base64|url|object_key/u.test(r.column_name)));
    const event = await s.event(); const texts = await s.sql.query<{ content: string }>("SELECT content FROM telegram_delivery_parts WHERE event_id = $1 AND kind = 'text';", [event]);
    assert.ok(texts.rows[0]!.content.includes(s.order.reference)); assert.ok(texts.rows[0]!.content.includes(s.order.instapay!.kind === "awaiting_proof" ? s.order.instapay!.transferCode : "missing"));
    const counts = s.counts(); assert.equal((await s.complete()).state, "sent"); assert.deepEqual(s.counts(), counts);
    const final = await s.orders.getOrder(s.orderId); assert.equal(final.status, "new"); assert.equal(final.paymentState, "awaiting_manual_check"); assert.equal(final.revision, 2);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM order_events WHERE event_type = 'instapay_receipt_forwarded';")).rows[0]!.n, 1);
  } finally { await s.database.close(); }
});

test("Telegram receipt transport identity rejects changed same-size bytes, oversize, empty and key conflicts without duplicate reservation", async () => {
  const s = await fixture();
  try {
    await s.submit(); const before = s.counts();
    for (const input of [new Uint8Array([1, 2, 3, 4]), new Uint8Array([1])]) await assert.rejects(() => s.submit(input), errorCode("idempotency_conflict"));
    await assert.rejects(() => s.submit(new Uint8Array([1, 2, 3, 4]), p5Key("changed-file")), errorCode("idempotency_conflict"));
    for (const input of [new Uint8Array(), new Uint8Array(TELEGRAM_LIMITS.fileBytes + 1)]) await assert.rejects(() => s.submit(input), errorCode("invalid_submission"));
    await assert.rejects(() => s.submit(bytes, "bad"), errorCode("invalid_submission"));
    const occupiedKey = p5Key("occupied");
    await s.sql.query(`INSERT INTO idempotency_keys (id,scope,route,idempotency_key,request_fingerprint,safe_response_reference,expires_at)
      VALUES ($1,'telegram-receipt','instapay-receipt',$2,'different fingerprint','different reference',$3);`, [crypto.randomUUID(), occupiedKey, s.claims.expiresAt]);
    await assert.rejects(() => s.submit(bytes, occupiedKey), errorCode("idempotency_conflict"));
    assert.deepEqual(s.counts(), before);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipts;")).rows[0]!.n, 1);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM idempotency_keys WHERE scope = 'telegram-receipt';")).rows[0]!.n, 2);
  } finally { await s.database.close(); }
});

test("Telegram receipt capability is scoped by signature, order, destination, version and expiry; private attempts are refused", async () => {
  const s = await fixture();
  try {
    await assert.rejects(() => s.workflow.check(s.capability + "x", s.order.reference), errorCode("capability_invalid"));
    await assert.rejects(() => s.workflow.check(s.capability, "RF-ORDER-OTHER"), errorCode("capability_invalid"));
    for (const changed of [{ orderReference: "RF-ORDER-OTHER" }, { attemptId: "99999999-0000-7000-8000-000000000001" }, { expiresAt: new Date(s.now() + 30000).toISOString() }]) {
      const token = await s.capabilities.issue({ ...s.claims, ...changed });
      await assert.rejects(() => s.workflow.check(token.capability, changed.orderReference ?? s.order.reference), errorCode("capability_invalid"));
    }
    const version = await s.capabilities.issue({ ...s.claims, capabilityVersion: 2 });
    await assert.rejects(() => s.workflow.check(version.capability, s.order.reference), errorCode("capability_invalid"));
    assert.throws(() => s.workflowWith(s.sql, { ...target, destination: "-10099" }), /destination mismatch/);
    await s.submit();
    const mismatchedMetadata: SqlExecutor = { ...s.sql, query: async <Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) => {
      const result = await s.sql.query<Row>(statement, values);
      return statement.startsWith("SELECT * FROM telegram_receipts") ? { rows: result.rows.map((row) => ({ ...row, capability_version: 99 })) } : result;
    } };
    await assert.rejects(() => s.workflowWith(mismatchedMetadata).check(s.capability, s.order.reference), errorCode("capability_invalid"));
    const wrongDestination = s.workflowWith(s.sql, { ...target, destination: "-10099" }, { ...s.sender, destination: "-10099" });
    await assert.rejects(() => wrongDestination.check(s.capability, s.order.reference), errorCode("capability_invalid"));
    await assert.rejects(() => s.workflow.check(version.capability, s.order.reference), errorCode("capability_invalid"));
    s.advance(3600000);
    await assert.rejects(() => s.workflow.check(s.capability, s.order.reference), errorCode("capability_expired"));
    await assert.rejects(() => s.submit(), errorCode("capability_expired"));
  } finally { await s.database.close(); }
  const legacy = await fixture("private");
  try { await assert.rejects(() => legacy.submit(), errorCode("capability_invalid")); }
  finally { await legacy.database.close(); }
});

test("Telegram receipt reservation rollback leaves capability usable and sends no file or text", async () => {
  const s = await fixture();
  try {
    await s.sql.exec("CREATE FUNCTION synthetic_receipt_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic receipt failure'; END; $$; CREATE TRIGGER synthetic_receipt_fault BEFORE INSERT ON telegram_receipts FOR EACH ROW EXECUTE FUNCTION synthetic_receipt_fault();");
    await assert.rejects(() => s.submit(), /synthetic receipt failure/);
    assert.deepEqual(s.counts(), { texts: 0, documents: 0 });
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_proof");
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 0);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM idempotency_keys WHERE scope = 'telegram-receipt';")).rows[0]!.n, 0);
    assert.deepEqual(await s.workflow.check(s.capability, s.order.reference), { state: "pending", acceptedParts: 0, totalParts: 0 });
    await s.sql.exec("DROP TRIGGER synthetic_receipt_fault ON telegram_receipts;"); await s.complete();
  } finally { await s.database.close(); }
});

test("Telegram receipt unknown document outcome retries only missing part and refuses manual paid before durable completion", async () => {
  const s = await fixture();
  try {
    await s.submit(); s.advance(); s.setDocument({ kind: "unknown" });
    assert.equal((await s.submit()).state, "uncertain");
    assert.equal((await s.submit()).state, "uncertain"); assert.deepEqual(s.counts(), { texts: 1, documents: 1 });
    await assert.rejects(() => s.reviews.confirmInstapay(s.attemptId, 1, context,s.match), errorCode("invalid_transition"));
    await assert.rejects(() => s.reviews.rejectInstapay(s.attemptId, 1, "synthetic", context), errorCode("invalid_transition"));
    s.advance(10001); s.setDocument({ kind: "accepted", messageId: 23, fileId: "synthetic_retry_file" }); await s.complete();
    assert.deepEqual(s.counts(), { texts: 1, documents: 2 });
  } finally { await s.database.close(); }
});

test("Telegram receipt text refusal and exhausted unknown sends are finite failures, never successful receipt evidence", async () => {
  for (const outcome of [{ kind: "unknown" }, { kind: "rejected", reason: "permission" }] as const) {
    const s = await fixture();
    try {
      s.setText(outcome); let state = (await s.submit()).state;
      for (let n = 0; n < 8 && state !== "failed"; n++) { s.advance(10001); state = (await s.submit()).state; }
      assert.equal(state, "failed"); const counts = s.counts(); s.advance(10001);
      assert.equal((await s.submit()).state, "failed"); assert.deepEqual(s.counts(), counts);
      assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, false);
    } finally { await s.database.close(); }
  }
});

test("Telegram receipt provider acknowledgement loss cannot report success; scoped status reconciles only persisted complete delivery", async () => {
  const s = await fixture();
  try {
    await s.submit(); s.advance();
    const broken: SqlExecutor = { ...s.sql, query: async (statement, values) => {
      if (statement.includes("WITH finished AS")) throw new Error("synthetic acknowledgement persistence lost");
      return await s.sql.query(statement, values);
    } };
    await assert.rejects(() => s.workflowWith(broken).submit(s.capability, s.order.reference, key, bytes), /acknowledgement persistence lost/);
    assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "sending");
    s.advance(60001); assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "uncertain");
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, false);
    const ledger = new TelegramDeliveryLedger(s.sql, s.now); const part = await ledger.claim(target.destination, await s.event(), true); assert.ok(part);
    await ledger.finish(part, { kind: "accepted", messageId: 24, fileId: "synthetic_recovered_file" });
    const counts = s.counts(); assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "sent");
    assert.deepEqual(s.counts(), counts); assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_manual_check");
  } finally { await s.database.close(); }
});

test("Telegram receipt accepted metadata and staff revision changes are atomic with audit and P6 notification capture", async () => {
  const s = await fixture();
  try {
    await s.complete(); const review = await s.reviews.getReviewAttempt(s.attemptId);
    await assert.rejects(() => s.reviews.confirmInstapay(s.attemptId, review.revision - 1, context,s.match), errorCode("revision_conflict"));
    await s.sql.exec("CREATE FUNCTION synthetic_review_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic review notice failure'; END; $$; CREATE TRIGGER synthetic_review_fault BEFORE INSERT ON telegram_delivery_events FOR EACH ROW EXECUTE FUNCTION synthetic_review_fault();");
    await assert.rejects(() => s.reviews.confirmInstapay(s.attemptId, review.revision, context,s.match), /synthetic review notice failure/);
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).paymentState, "awaiting_manual_check");
    await s.sql.exec("DROP TRIGGER synthetic_review_fault ON telegram_delivery_events;");
    const confirmed = await s.reviews.confirmInstapay(s.attemptId, review.revision, context,s.match);
    assert.equal(confirmed.paymentState, "paid"); assert.equal(confirmed.revision, review.revision + 1);
    const notice = await s.sql.query<{ content: string }>("SELECT p.content FROM telegram_delivery_parts p JOIN order_events e ON e.id = p.event_id WHERE e.event_type = 'instapay_manually_confirmed';");
    assert.equal(notice.rows.length, 1); assert.match(notice.rows[0]!.content, /instapay_manually_confirmed/);
    assert.match(notice.rows[0]!.content, /Payment: "instapay" \/ "paid"/);
    assert.equal((await s.orders.getOrder(s.orderId)).status, "new");
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE action = 'instapay_manually_confirmed';")).rows[0]!.n, 1);
    const counts = s.counts(); await s.complete(); assert.deepEqual(s.counts(), counts);
    await assert.rejects(() => s.reviews.rejectInstapay(s.attemptId, confirmed.revision, "synthetic", context), errorCode("invalid_transition"));
  } finally { await s.database.close(); }
});

test("Telegram receipt rejection is a separate staff action and never offers a private proof file", async () => {
  const s = await fixture();
  try {
    await s.complete(); const review = await s.reviews.getReviewAttempt(s.attemptId);
    const rejected = await s.reviews.rejectInstapay(s.attemptId, review.revision, "synthetic mismatch", context);
    assert.equal(rejected.paymentState, "rejected");
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, false);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_delivery_events d JOIN order_events e ON e.id = d.event_id WHERE e.event_type = 'instapay_manually_rejected';")).rows[0]!.n, 1);
    const counts = s.counts(); assert.equal((await s.submit()).state, "sent"); assert.deepEqual(s.counts(), counts);
    await assert.rejects(() => s.reviews.getPrivateProof(s.attemptId), errorCode("not_found"));
  } finally { await s.database.close(); }
});

test("Telegram receipt SQL mode, binding, whole-manifest and immutable metadata guards apply with least-privilege grants", async () => {
  const s = await fixture();
  try {
    await assert.rejects(() => s.sql.query("UPDATE payment_attempts SET receipt_delivery_mode = 'private' WHERE id = $1;", [s.attemptId]), /mode is immutable/);
    await assert.rejects(() => s.sql.query(`INSERT INTO proof_objects (id,payment_attempt_id,object_key,media_type,byte_size,width,height,checksum_sha256,state)
      VALUES ($1,$2,'synthetic-proof','image/png',4,1,1,$3,'reserved');`, [crypto.randomUUID(), s.attemptId, "a".repeat(64)]), /private proof is forbidden/);
    const firstEvent = (await s.sql.query<{ id: string }>("SELECT id FROM order_events WHERE event_type = 'order_requested';")).rows[0]!.id;
    await assert.rejects(() => s.sql.query(`INSERT INTO telegram_receipts (payment_attempt_id,event_id,destination,capability_version,capability_expires_at,byte_size,transport_sha256)
      VALUES ($1,$2,$3,1,$4,4,$5);`, [s.attemptId, firstEvent, target.destination, s.claims.expiresAt, "a".repeat(64)]), /invalid Telegram receipt binding/);
    await s.submit();
    await assert.rejects(() => s.sql.query("UPDATE telegram_receipts SET state = 'accepted', accepted_at = now();"), /invalid Telegram receipt acknowledgement/);
    await assert.rejects(() => s.sql.query("UPDATE payment_attempts SET state = 'awaiting_manual_check' WHERE id = $1;", [s.attemptId]), /delivery is not complete/);
    // Independently isolate column immutability from the pending->accepted and complete-ledger guards.
    s.advance(); const ledger = new TelegramDeliveryLedger(s.sql, s.now);
    const document = await ledger.claim(target.destination, await s.event(), true); assert.ok(document);
    await ledger.finish(document, { kind: "accepted", messageId: 27, fileId: "synthetic_guard_file" });
    for (const assignment of ["byte_size = 5", "transport_sha256 = repeat('b',64)", "destination = '-10099'", "capability_version = 99"]) {
      await assert.rejects(() => s.sql.exec(`UPDATE telegram_receipts SET state = 'accepted', accepted_at = now(), ${assignment};`), /invalid Telegram receipt acknowledgement/);
    }
    await assert.rejects(() => s.sql.exec("DELETE FROM telegram_receipts;"), /immutable/);
    await s.sql.exec("SET ROLE rf_app;");
    await assert.rejects(() => s.sql.exec("UPDATE telegram_receipts SET byte_size = 9;"), /permission denied/);
    await assert.rejects(() => s.sql.exec("DELETE FROM telegram_receipts;"), /permission denied/);
    await assert.rejects(() => s.sql.exec("TRUNCATE telegram_receipts;"), /permission denied/);
    assert.equal((await s.sql.query("SELECT * FROM telegram_receipts;")).rows.length, 1);
    await s.sql.exec("RESET ROLE;");
    await s.complete();
    await assert.rejects(() => s.sql.exec("UPDATE telegram_receipts SET state = 'pending', accepted_at = NULL;"), /invalid Telegram receipt acknowledgement/);
  } finally { await s.database.close(); }
});

test("Telegram and private evidence remain distinct and unknown delivery modes fail closed", () => {
  for (const mode of ["private", "telegram", "invalid"]) for (const proof of [false, true]) for (const forwarded of [false, true]) {
    assert.equal(p6ReceiptEvidence(mode, proof, forwarded), mode === "private" ? proof : mode === "telegram" && forwarded && !proof);
  }
});

test("Telegram receipt exhausted crashed lease projects terminal failure without another provider call", async () => {
  const s = await fixture();
  try {
    await s.submit(); const id = await s.event(); const ledger = new TelegramDeliveryLedger(s.sql, s.now);
    for (let n = 0; n < 5; n++) { s.advance(60001); assert.ok(await ledger.claim(target.destination, id, true)); }
    assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "sending");
    s.advance(60001); assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "failed");
    const counts = s.counts(); assert.equal((await s.submit()).state, "failed"); assert.deepEqual(s.counts(), counts);
  } finally { await s.database.close(); }
});

test("Telegram completion authority refuses text-only, document-only and missing-manifest acknowledgements", async () => {
  const s = await fixture();
  try {
    const ledger = new TelegramDeliveryLedger(s.sql, s.now);
    const first = (await s.sql.query<{ id: string }>("SELECT id FROM order_events WHERE event_type = 'order_requested';")).rows[0]!.id;
    const text = await ledger.claim(target.destination, first); assert.ok(text); await ledger.finish(text, { kind: "accepted", messageId: 1 });
    const complete = async (eventId: string) => (await s.sql.query<{ complete: boolean }>("SELECT rf_telegram_receipt_complete($1,$2) AS complete;", [eventId, target.destination])).rows[0]!.complete;
    assert.equal(await complete(first), false);
    const event = crypto.randomUUID();
    await s.sql.query("INSERT INTO order_events (id,order_id,event_type,request_id) VALUES ($1,$2,'synthetic-receipt-manifest','synthetic');", [event, s.orderId]);
    await ledger.enqueue(event, target.destination, ["full detail part one", "full detail part two"], "synthetic receipt");
    for (let n = 0; n < 3; n++) {
      s.advance(); const part = await ledger.claim(target.destination, event, true); assert.ok(part);
      await ledger.finish(part, { kind: "accepted", messageId: 30 + n, ...(part.kind === "document" ? { fileId: "synthetic_manifest_file" } : {}) });
    }
    assert.equal(await complete(event), true);
    // Privileged corruption simulation: the ordinary application role cannot delete evidence.
    await s.sql.query("DELETE FROM telegram_delivery_parts WHERE event_id = $1 AND part = 0;", [event]);
    assert.equal(await complete(event), false);
    await s.sql.query("DELETE FROM telegram_delivery_parts WHERE event_id = $1 AND kind = 'text';", [event]);
    await s.sql.query("UPDATE telegram_delivery_events SET part_count = 1 WHERE event_id = $1;", [event]);
    assert.equal(await complete(event), false);
  } finally { await s.database.close(); }
});

test("Telegram receipt finalization rollback is repaired by scoped status without resending an accepted document", async () => {
  const s = await fixture();
  try {
    await s.submit(); s.advance();
    await s.sql.exec("CREATE FUNCTION synthetic_finalize_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type = 'instapay_receipt_forwarded' THEN RAISE EXCEPTION 'synthetic finalize failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER synthetic_finalize_fault BEFORE INSERT ON order_events FOR EACH ROW EXECUTE FUNCTION synthetic_finalize_fault();");
    await assert.rejects(() => s.submit(), /synthetic finalize failure/);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "proof_reserved");
    assert.equal((await s.sql.query<{ state: string }>("SELECT state FROM telegram_receipts;")).rows[0]!.state, "pending");
    await s.sql.exec("DROP TRIGGER synthetic_finalize_fault ON order_events;");
    const counts = s.counts(); assert.equal((await s.workflow.check(s.capability, s.order.reference)).state, "sent");
    assert.deepEqual(s.counts(), counts); assert.equal((await s.orders.getOrder(s.orderId)).revision, 2);
  } finally { await s.database.close(); }
});


function receiptRequest(reference: string, capability: string, statusOnly = false, headers: Record<string, string> = {}, extra?: (form: FormData) => void) {
  const form = new FormData(); form.append("capability", capability); form.append("turnstile_token", "synthetic-turnstile");
  if (!statusOnly) form.append("proof", new Blob([bytes], { type: "application/octet-stream" }), "opaque.bin");
  extra?.(form);
  return new Request(`https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}/api/v1/public/orders/${reference}/instapay-receipt${statusOnly ? "/status" : ""}`, {
    method: "POST", headers: { Host: TEST_P5_WORKFLOW_INPUT.expectedPublicHost, Origin: `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}`,
      "Idempotency-Key": key, "Sec-Fetch-Site": "same-origin", ...headers }, body: form,
  });
}
function receiptHandler(dependencies: Partial<TelegramReceiptHttpDependencies> = {}) {
  return createTelegramReceiptRequestHandler(validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), {
    rateLimiter: { consume: async () => true },
    turnstileVerifier: { verify: async (input) => ({ success: true, action: input.expectedAction, hostname: input.expectedHostname }) },
    withWorkflow: async (_signal, work) => await work({ submit: async () => ({ state: "sent", acceptedParts: 2, totalParts: 2 }), check: async () => ({ state: "pending", acceptedParts: 0, totalParts: 0 }) }),
    ...dependencies,
  });
}

test("Telegram HTTP live relay forwards opaque bytes through real domain and reports sent only after all persisted parts", async () => {
  const s = await fixture();
  try {
    const began = Date.now(); let closes = 0; let checks = 0;
    const handler = receiptHandler({ withWorkflow: async (signal, work) => {
      const sql: SqlExecutor = { query: async (statement, values) => { signal.throwIfAborted(); return await s.sql.query(statement, values); }, exec: async (statement) => { signal.throwIfAborted(); await s.sql.exec(statement); } };
      const workflow = s.workflowWith(sql);
      try { return await work({ submit: async (...args) => { s.advance(Date.now() - began); return await workflow.submit(...args); }, check: async (...args) => { checks++; return await workflow.check(...args); } }); }
      finally { closes++; }
    } });
    const response = await handler(receiptRequest(s.order.reference, s.capability)); assert.equal(response.status, 200);
    const body = await response.json(); assert.deepEqual(body.data, { reference: s.order.reference, delivery: { state: "sent", accepted_parts: 2, total_parts: 2 } });
    assert.deepEqual(s.counts(), { texts: 1, documents: 1 }); assert.equal(closes, 1);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_manual_check"); assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).hasProof, false);
    const before = s.counts();
    assert.equal((await handler(receiptRequest(s.order.reference, s.capability))).status, 200); assert.deepEqual(s.counts(), before);
    assert.equal((await handler(receiptRequest(s.order.reference, s.capability + "x", true))).status, 422); assert.deepEqual(s.counts(), before);
    const status = await handler(receiptRequest(s.order.reference, s.capability, true)); assert.equal(status.status, 200); assert.equal(checks, 2); assert.deepEqual(s.counts(), before);
    for (const [name, expected] of [["Cache-Control", "no-store"], ["Referrer-Policy", "no-referrer"], ["X-Content-Type-Options", "nosniff"]]) assert.equal(response.headers.get(name!), expected);
    assert.doesNotMatch(JSON.stringify(body), /file_id|message_id|capability|token|payment_state|object_key/u);
  } finally { await s.database.close(); }
});

test("Telegram HTTP scoped POST status never sends and uses independent action/admission with no file part", async () => {
  let statusCalls = 0; let submitCalls = 0; const actions: string[] = []; const verified: string[] = [];
  const handler = receiptHandler({ rateLimiter: { consume: async (input) => { actions.push(input.action); return true; } },
    turnstileVerifier: { verify: async (input) => { verified.push(input.expectedAction); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } },
    withWorkflow: async (_signal, work) => await work({ check: async (capability, reference) => { statusCalls++; assert.equal(capability, "synthetic-capability"); assert.equal(reference, "RF-ORDER-SYNTHETIC"); return { state: "pending", acceptedParts: 0, totalParts: 0 }; }, submit: async () => { submitCalls++; throw new Error("must not send"); } }) });
  const response = await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic-capability", true)); assert.equal(response.status, 202);
  assert.equal(statusCalls, 1); assert.equal(submitCalls, 0); assert.deepEqual(actions, [TELEGRAM_RECEIPT_STATUS_ACTION]); assert.deepEqual(verified, actions);
  const request = receiptRequest("RF-ORDER-SYNTHETIC", "synthetic-capability", true);
  assert.equal((await handler(new Request(request.url, { method: "GET", headers: request.headers }))).status, 404); assert.equal(statusCalls, 1);
  assert.equal((await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic-capability", true, {}, (form) => form.append("proof", new Blob([bytes]), "forbidden.bin")))).status, 400); assert.equal(statusCalls, 1);
});

test("Telegram HTTP rejects host/origin/query/fetch-site/encoding/key/framing attacks before domain work", async () => {
  let work = 0; const handler = receiptHandler({ withWorkflow: async () => { work++; throw new Error("unexpected domain"); } });
  for (const headers of [{ Origin: "https://attacker.test" }, { Host: "attacker.test" }]) assert.equal((await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic", false, headers))).status, 404);
  for (const headers of [{ "Sec-Fetch-Site": "cross-site" }, { "Content-Encoding": "gzip" }, { "Idempotency-Key": "bad" }, { "Content-Type": "multipart/form-data; boundary=a; boundary=b" }]) assert.equal((await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic", false, headers))).status, 400);
  const ambiguous = receiptRequest("RF-ORDER-SYNTHETIC", "synthetic");
  const ambiguousHeaders = new Headers(ambiguous.headers); ambiguousHeaders.set("Content-Type", ambiguousHeaders.get("Content-Type")! + "; boundary=second");
  assert.equal((await handler(new Request(ambiguous, { headers: ambiguousHeaders }))).status, 400);
  const valid = receiptRequest("RF-ORDER-SYNTHETIC", "synthetic"); assert.equal((await handler(new Request(valid.url + "?token=forbidden", valid))).status, 400);
  for (const extra of [(form: FormData) => form.append("capability", "duplicate"), (form: FormData) => form.append("unknown", "field"), (form: FormData) => form.delete("proof")]) {
    assert.equal((await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic", false, {}, extra))).status, 400);
  }
  assert.equal((await handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic", false, { "Content-Length": String(P6_MULTIPART_BODY_LIMIT + 1) }))).status, 413);
  assert.equal(work, 0);
});

test("Telegram HTTP admission and Turnstile fail closed, keep errors redacted and prevent all workflow construction", async () => {
  let work = 0; const withWorkflow: TelegramReceiptHttpDependencies["withWorkflow"] = async () => { work++; throw new Error("unexpected domain"); };
  for (const consume of [async () => false, async () => { throw new Error("SYNTHETIC_PRIVATE_PROVIDER_DIAGNOSTIC"); }]) {
    const response = await receiptHandler({ withWorkflow, rateLimiter: { consume } })(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic"));
    assert.equal(response.status, (await consume().catch(() => null)) === false ? 429 : 503); assert.doesNotMatch(await response.text(), /SYNTHETIC_PRIVATE/u);
  }
  for (const result of [{ success: false, action: P6_PROOF_ACTION, hostname: TEST_P5_WORKFLOW_INPUT.expectedTurnstileHostname }, { success: true, action: "wrong", hostname: TEST_P5_WORKFLOW_INPUT.expectedTurnstileHostname }, { success: true, action: P6_PROOF_ACTION, hostname: "wrong.test" }]) {
    const response = await receiptHandler({ withWorkflow, turnstileVerifier: { verify: async () => result } })(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic")); assert.equal(response.status, 422);
  }
  let cancelled = 0;
  const base = receiptRequest("RF-ORDER-SYNTHETIC", "synthetic");
  const stream = new Request(base.url, { method: "POST", headers: base.headers,
    body: new ReadableStream({ cancel() { cancelled++; return new Promise<void>(() => {}); } }), duplex: "half" } as RequestInit);
  const refused = await receiptHandler({ withWorkflow, rateLimiter: { consume: async () => false } })(stream);
  assert.equal(refused.status, 429); assert.equal(cancelled, 1);
  assert.equal(work, 0);
});

test("Telegram HTTP returns honest rate-limit delay and no automatic retry, with safe domain error translation", async () => {
  const s = await fixture();
  try {
    s.setText({ kind: "rejected", reason: "rate_limit", retryAfterSeconds: 120 });
    const response = await receiptHandler({ withWorkflow: async (_signal, work) => await work(s.workflow) })(receiptRequest(s.order.reference, s.capability));
    assert.equal(response.status, 202); assert.equal(response.headers.get("Retry-After"), "120");
    assert.deepEqual((await response.json()).data.delivery, { state: "retry", accepted_parts: 0, total_parts: 2, retry_after_seconds: 120 }); assert.deepEqual(s.counts(), { texts: 1, documents: 0 });
  } finally { await s.database.close(); }
  for (const [code, status] of [["capability_invalid", 422], ["capability_expired", 422], ["idempotency_conflict", 409], ["service_unavailable", 503]] as const) {
    const response = await receiptHandler({ withWorkflow: async () => { throw new P6DomainError(code); } })(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic")); assert.equal(response.status, status); assert.doesNotMatch(await response.text(), /capability|synthetic/u);
  }
});

test("Telegram HTTP lifetime cancels a stalled body and prevents late Turnstile/factory callbacks after deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); let cancelled = 0; let work = 0;
  const handler = receiptHandler({ withWorkflow: async () => { work++; throw new Error("late domain"); } });
  const base = receiptRequest("RF-ORDER-SYNTHETIC", "synthetic");
  const slow = new Request(base.url, { method: "POST", headers: base.headers, body: new ReadableStream({ cancel() { cancelled++; } }), duplex: "half" } as RequestInit);
  const responsePromise = handler(slow); await setImmediate(); t.mock.timers.tick(30000);
  const response = await responsePromise; assert.equal(response.status, 202); assert.deepEqual((await response.json()).data.delivery, { state: "uncertain" }); assert.equal(cancelled, 1); assert.equal(work, 0);
  let release!: (value: { success: boolean; action: string; hostname: string }) => void;
  const late = receiptHandler({ withWorkflow: async () => { work++; throw new Error("late domain"); }, turnstileVerifier: { verify: async () => await new Promise((resolve) => { release = resolve; }) } });
  const pending = late(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic")); await setImmediate(); t.mock.timers.tick(30000); assert.equal((await pending).status, 202);
  release({ success: true, action: P6_PROOF_ACTION, hostname: TEST_P5_WORKFLOW_INPUT.expectedTurnstileHostname }); await setImmediate(); assert.equal(work, 0);
});


test("Telegram HTTP rejects a late workflow factory and caller disconnect without starting domain work", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); let release!: () => void; let domain = 0;
  const handler = receiptHandler({ withWorkflow: async (_signal, work) => {
    await new Promise<void>((resolve) => { release = resolve; });
    return await work({ submit: async () => { domain++; return { state: "sent", acceptedParts: 2, totalParts: 2 }; }, check: async () => { domain++; return { state: "sent", acceptedParts: 2, totalParts: 2 }; } });
  } });
  const pending = handler(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic", true)); await setImmediate(); t.mock.timers.tick(30000);
  assert.equal((await pending).status, 202); release(); await setImmediate(); assert.equal(domain, 0);
  const controller = new AbortController(); controller.abort();
  const request = new Request(receiptRequest("RF-ORDER-SYNTHETIC", "synthetic"), { signal: controller.signal });
  assert.equal((await handler(request)).status, 202); assert.equal(domain, 0);
});

const staffRecoveryContext = { actorId: "synthetic-staff", requestId: "rf_synthetic_reconcile_0001" };
async function savedAcknowledgements(s: Awaited<ReturnType<typeof fixture>>) {
  await s.submit(); s.advance();
  const ledger = new TelegramDeliveryLedger(s.sql, s.now);
  const part = await ledger.claim(target.destination, await s.event(), true); assert.ok(part);
  await ledger.finish(part, { kind: "accepted", messageId: 42, fileId: "synthetic_saved_ack" });
}

test("Staff reconciles saved complete Telegram acknowledgements after customer expiry with identity, one revision and no resend or renewal", async () => {
  const s = await fixture();
  try {
    await savedAcknowledgements(s); s.advance(3600001);
    await assert.rejects(() => s.workflow.check(s.capability, s.order.reference), errorCode("capability_expired"));
    const authority = await s.sql.query("SELECT capability_version, capability_expires_at, capability_consumed_at FROM payment_attempts;");
    const counts = s.counts();
    assert.deepEqual(await s.workflow.reconcileForStaff(s.attemptId, 1, staffRecoveryContext), { paymentState: "awaiting_manual_check", revision: 2 });
    assert.deepEqual(s.counts(), counts);
    assert.deepEqual(await s.sql.query("SELECT capability_version, capability_expires_at, capability_consumed_at FROM payment_attempts;"), authority);
    await assert.rejects(() => s.workflow.check(s.capability, s.order.reference), errorCode("capability_expired"));
    const order = await s.orders.getOrder(s.orderId); assert.equal(order.status, "new"); assert.equal(order.paymentState, "awaiting_manual_check");
    for (const table of ["order_events", "audit_events"]) {
      const rows = await s.sql.query<{ actor_id: string; request_id: string }>(`SELECT actor_id, request_id FROM ${table} WHERE ${table === "order_events" ? "event_type" : "action"} = 'instapay_receipt_forwarded';`);
      assert.deepEqual(rows.rows, [{ actor_id: staffRecoveryContext.actorId, request_id: staffRecoveryContext.requestId }]);
    }
    await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, 1, staffRecoveryContext), errorCode("revision_conflict"));
    assert.deepEqual(await s.workflow.reconcileForStaff(s.attemptId, 2, staffRecoveryContext), { paymentState: "awaiting_manual_check", revision: 2 });
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM order_events WHERE event_type = 'instapay_receipt_forwarded';")).rows[0]!.n, 1);
    const review = await s.reviews.getReviewAttempt(s.attemptId); assert.equal(review.hasProof, false); assert.equal(review.canConfirm, true);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM proof_objects;")).rows[0]!.n, 0);
  } finally { await s.database.close(); }
});

test("Staff reconciliation refuses missing, partial, unknown, terminal and wrong-profile evidence without writes or sends", async () => {
  for (const scenario of ["missing", "partial", "unknown", "failed", "private"] as const) {
    const s = await fixture(scenario === "private" ? "private" : "telegram");
    try {
      if (!["missing", "private"].includes(scenario)) await s.submit();
      if (scenario === "unknown" || scenario === "failed") {
        s.advance(); s.setDocument(scenario === "unknown" ? { kind: "unknown" } : { kind: "rejected", reason: "permission" }); await s.submit();
      }
      const before = await s.orders.getOrder(s.orderId); const counts = s.counts();
      s.advance(3600001);
      await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, before.revision, staffRecoveryContext), errorCode(scenario === "private" ? "not_found" : "invalid_transition"));
      assert.deepEqual(await s.orders.getOrder(s.orderId), before); assert.deepEqual(s.counts(), counts);
      assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE action = 'instapay_receipt_forwarded';")).rows[0]!.n, 0);
    } finally { await s.database.close(); }
  }
  for (const terminal of ["paid", "rejected"] as const) {
    const s = await fixture();
    try {
      await s.complete();
      if (terminal === "paid") await s.reviews.confirmInstapay(s.attemptId, 2, context,s.match);
      else await s.reviews.rejectInstapay(s.attemptId, 2, "synthetic mismatch", context);
      await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, 3, staffRecoveryContext), errorCode("invalid_transition"));
      assert.equal((await s.orders.getOrder(s.orderId)).paymentState, terminal);
    } finally { await s.database.close(); }
  }
});

test("Staff reconciliation validates authority metadata, amount, target and revision before trusting complete acknowledgements", async () => {
  const s = await fixture();
  try {
    await savedAcknowledgements(s);
    for (const revision of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN]) await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, revision, staffRecoveryContext), errorCode("invalid_submission"));
    for (const invalidContext of [{ ...staffRecoveryContext, actorId: "bad actor" }, { ...staffRecoveryContext, requestId: "raw secret?" }]) await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, 1, invalidContext), errorCode("invalid_submission"));
    const noDatabase: SqlExecutor = { query: async () => { assert.fail("Invalid UUID must be rejected before SQL"); }, exec: async () => { assert.fail("Invalid UUID must be rejected before transaction"); } };
    await assert.rejects(() => s.workflowWith(noDatabase).reconcileForStaff("invalid", 1, staffRecoveryContext), /payment attempt ID/u);
    await assert.rejects(() => s.workflow.reconcileForStaff("10000000-0000-4000-8000-000000000099", 1, staffRecoveryContext), errorCode("not_found"));
    const wrongTarget = s.workflowWith(s.sql, { ...target, destination: "-10099" }, { ...s.sender, destination: "-10099" });
    await assert.rejects(() => wrongTarget.reconcileForStaff(s.attemptId, 1, staffRecoveryContext), errorCode("invalid_transition"));
    for (const patch of [{ amount_piastres: 0, total_piastres: 0 }, { amount_piastres: 1 }, { currency: "USD" }, { method: "cod" }, { payment_method: "cod" }, { manual_reference: null }, { receipt_delivery_mode: "private" }, { capability_version: 99 }, { capability_expires_at: null }, { capability_expires_at: "2027-01-01T00:00:00Z" }, { capability_consumed_at: null }, { payment_state: "paid" }]) {
      const modified: SqlExecutor = { ...s.sql, query: async <Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) => {
        const result = await s.sql.query<Row>(statement, values);
        return statement.includes("FOR UPDATE OF a, o") ? { rows: result.rows.map((r) => ({ ...r, ...patch })) } : result;
      } };
      await assert.rejects(() => s.workflowWith(modified).reconcileForStaff(s.attemptId, 1, staffRecoveryContext), errorCode(["method", "payment_method", "currency", "manual_reference", "receipt_delivery_mode", "amount_piastres"].some((k) => k in patch) ? "not_found" : "invalid_transition"));
    }
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
    await s.workflow.reconcileForStaff(s.attemptId, 1, staffRecoveryContext);
    const inconsistentAccepted: SqlExecutor = { ...s.sql, query: async <Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) => {
      const result = await s.sql.query<Row>(statement, values);
      return statement.includes("FOR UPDATE OF a, o") ? { rows: result.rows.map((r) => ({ ...r, payment_state: "paid" })) } : result;
    } };
    await assert.rejects(() => s.workflowWith(inconsistentAccepted).reconcileForStaff(s.attemptId, 2, staffRecoveryContext), errorCode("invalid_transition"));
  } finally { await s.database.close(); }
});

test("Staff reconciliation is atomic with event and audit and works under existing app privileges", async () => {
  const s = await fixture();
  try {
    await savedAcknowledgements(s);
    for (const table of ["order_events", "audit_events"]) {
      await s.sql.exec(`CREATE FUNCTION synthetic_staff_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic staff rollback'; END; $$; CREATE TRIGGER synthetic_staff_fault BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION synthetic_staff_fault();`);
      await assert.rejects(() => s.workflow.reconcileForStaff(s.attemptId, 1, staffRecoveryContext), /synthetic staff rollback/);
      assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
      assert.equal((await s.sql.query<{ state: string }>("SELECT state FROM telegram_receipts;")).rows[0]!.state, "pending");
      assert.equal((await s.sql.query<{ state: string }>("SELECT state FROM payment_attempts;")).rows[0]!.state, "proof_reserved");
      assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM order_events WHERE event_type = 'instapay_receipt_forwarded';")).rows[0]!.n, 0);
      await s.sql.exec(`DROP TRIGGER synthetic_staff_fault ON ${table}; DROP FUNCTION synthetic_staff_fault();`);
    }
    await s.sql.exec("SET ROLE rf_app;");
    try { assert.equal((await s.workflow.reconcileForStaff(s.attemptId, 1, staffRecoveryContext)).revision, 2); }
    finally { await s.sql.exec("RESET ROLE;"); }
  } finally { await s.database.close(); }
});

function staffReconcileRequest(attemptId: string, token?: string, body: unknown = { expected_revision: 1 }, headers: Record<string, string> = {}, suffix = ""): Request {
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/${attemptId}/reconcile-receipt${suffix}`, {
    method: "POST", headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, Origin: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`,
      "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin", Cookie: `${ADMIN_CSRF_COOKIE}=${P6_CSRF_TOKEN}`, [ADMIN_CSRF_HEADER]: P6_CSRF_TOKEN,
      ...(token ? { "Cf-Access-Jwt-Assertion": token } : {}), ...headers }, body: JSON.stringify(body),
  });
}

test("Protected staff reconciliation HTTP requires verified approved identity, exact host, CSRF, origin and strict bounded command before domain", async () => {
  const access = await createSyntheticAccessFixture(); const token = await access.issueAssertion(); let calls = 0;
  const handler = createTelegramReceiptAdminRequestHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: {
    async reconcileForStaff(id, revision, actor) { calls++; assert.equal(id, "10000000-0000-4000-8000-000000000099"); assert.equal(revision, 1); assert.ok(actor.actorId); assert.match(actor.requestId, /^rf_/u); return { paymentState: "awaiting_manual_check", revision: 2 }; },
  } }, { assertionVerifier: access.verifier });
  const id = "10000000-0000-4000-8000-000000000099";
  const invalid: [Request, number][] = [
    [staffReconcileRequest(id), 401], [staffReconcileRequest(id, await access.issueAssertion({ email: "outsider@example.test" })), 401],
    [staffReconcileRequest(id, await access.issueAssertion({ useUntrustedKey: true })), 401],
    [staffReconcileRequest(id, token, undefined, { Host: "public.synthetic.test" }), 404],
    [staffReconcileRequest(id, token, undefined, { Origin: "https://evil.synthetic.test" }), 403],
    [staffReconcileRequest(id, token, undefined, { "Sec-Fetch-Site": "cross-site" }), 403],
    [staffReconcileRequest(id, token, undefined, { [ADMIN_CSRF_HEADER]: "bad" }), 403],
    [staffReconcileRequest(id, token, undefined, { Cookie: "" }), 403],
    [staffReconcileRequest(id, token, undefined, { "Content-Type": "text/plain" }), 403],
    [staffReconcileRequest(id, token, undefined, {}, "?capability=not-allowed"), 400],
    [staffReconcileRequest("bad", token), 400],
    ...[{}, { expected_revision: -1 }, { expected_revision: 1.1 }, { expected_revision: Number.MAX_SAFE_INTEGER + 1 }, { expected_revision: "1" }, { expected_revision: 1, external_match_confirmed: true }, { expected_revision: 1, secret: "x".repeat(1100) }].map((body): [Request, number] => [staffReconcileRequest(id, token, body), 400]),
  ];
  const get = new Request(staffReconcileRequest(id, token).url, { headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, "Cf-Access-Jwt-Assertion": token } });
  invalid.push([get, 404]);
  const oversized = staffReconcileRequest(id, token);
  invalid.push([new Request(oversized.url, { method: "POST", headers: oversized.headers, body: " ".repeat(1100) + '{"expected_revision":1}' }), 400]);
  invalid.push([staffReconcileRequest(id, token, undefined, { "Content-Length": "1025" }), 400]);
  for (const [request, status] of invalid) { const response = await handler(request); assert.equal(response.status, status); assert.match(response.headers.get("Cache-Control") ?? "", /no-store/u); }
  assert.equal(calls, 0);
  const response = await handler(staffReconcileRequest(id, token)); assert.equal(response.status, 200); assert.equal(calls, 1);
  const result = await response.json() as { data: unknown; request_id: string }; assert.deepEqual(result.data, { payment_state: "awaiting_manual_check", revision: 2 }); assert.match(result.request_id, /^rf_/u);
});

test("Protected reconciliation HTTP projects saved-ack success and safe conflict, transition, notfound and internal errors", async () => {
  const [s, access] = await Promise.all([fixture(), createSyntheticAccessFixture()]);
  try {
    const token = await access.issueAssertion(); const handler = createTelegramReceiptAdminRequestHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: s.workflow }, { assertionVerifier: access.verifier });
    assert.equal((await handler(staffReconcileRequest(s.attemptId, token, { expected_revision: 0 }))).status, 422);
    await savedAcknowledgements(s); s.advance(3600001);
    const response = await handler(staffReconcileRequest(s.attemptId, token)); assert.equal(response.status, 200);
    const result = await response.json() as { data: unknown }; assert.deepEqual(result.data, { payment_state: "awaiting_manual_check", revision: 2 });
    const stale = await handler(staffReconcileRequest(s.attemptId, token)); assert.equal(stale.status, 409);
    assert.equal((await handler(staffReconcileRequest("10000000-0000-4000-8000-000000000099", token))).status, 404);
    for (const [error, status] of [[new P6DomainError("service_unavailable"), 503], [new Error("synthetic SQL secret capability file_id"), 500]] as const) {
      const broken = createTelegramReceiptAdminRequestHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: { async reconcileForStaff() { throw error; } } }, { assertionVerifier: access.verifier });
      const failed = await broken(staffReconcileRequest(s.attemptId, token)); assert.equal(failed.status, status);
      assert.doesNotMatch(await failed.text(), /synthetic|SQL|capability|file_id/u);
    }
    assert.deepEqual(s.counts(), { texts: 1, documents: 0 });
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE actor_id IS NOT NULL AND action = 'instapay_receipt_forwarded';")).rows[0]!.n, 1);
  } finally { await s.database.close(); }
});

const recoveryInput = (revision: number) => ({ expected_revision: revision, reason: "Customer contacted by phone; deliberate receipt correction.", customer_contact_confirmed: true, duplicate_delivery_acknowledged: true });
async function completeRecovered(s: Awaited<ReturnType<typeof fixture>>, capability: string, input = bytes) {
  let result = await s.workflow.submit(capability, s.order.reference, p5Key("recovered"), input);
  for (let n = 0; result.state !== "sent" && n < 64; n++) { s.advance(); result = await s.workflow.submit(capability, s.order.reference, p5Key("recovered"), input); }
  assert.equal(result.state, "sent");
}

test("Recovery reauthorizes expired unused customer scope explicitly without a new order or automatic payment", async () => {
  const s = await fixture();
  try {
    s.advance(3600001); const before = await s.orders.getOrder(s.orderId); const counts = s.counts();
    const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(0), staffRecoveryContext);
    assert.equal(result.paymentState, "awaiting_proof"); assert.equal(result.revision, 1); assert.deepEqual(s.counts(), counts);
    const initialOnly = new L4InstapayReceiptService({ mode: "synthetic", instructions: { version: "synthetic-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "receipt@synthetic.test" } }, s.capabilities);
    assert.deepEqual(await initialOnly.replay(s.sql, s.order.reference, s.now()), { kind: "support_required" }, "old checkout replay must never hand out recovery authority");
    const verified = await s.capabilities.verify(result.proofUpload.capability); assert.equal(verified.kind, "valid");
    if (verified.kind === "valid") { assert.equal(verified.claims.capabilityVersion, 2); assert.equal(verified.claims.attemptId, s.attemptId); }
    await assert.rejects(() => s.submit(), errorCode("capability_expired"));
    const current = await s.orders.getOrder(s.orderId); assert.equal(current.reference, before.reference); assert.deepEqual(current.lines, before.lines); assert.equal(current.totalPiastres, before.totalPiastres); assert.equal(current.status, before.status);
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(0), staffRecoveryContext), errorCode("revision_conflict"));
    await completeRecovered(s, result.proofUpload.capability);
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, true);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_manual_check");
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM orders;")).rows[0]!.n, 1);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_attempts;")).rows[0]!.n, 1);
    const record = (await s.sql.query<{ reason: string; actor_id: string; request_id: string; previous_event_id: string | null }>("SELECT * FROM telegram_receipt_recoveries;")).rows[0]!;
    assert.equal(record.reason, recoveryInput(0).reason); assert.equal(record.actor_id, staffRecoveryContext.actorId); assert.equal(record.request_id, staffRecoveryContext.requestId); assert.equal(record.previous_event_id, null);
    assert.equal((await s.sql.query<{ safe_note: string }>("SELECT safe_note FROM order_events WHERE event_type = 'instapay_receipt_recovery_authorized';")).rows[0]!.safe_note, recoveryInput(0).reason);
    const notice = await s.sql.query<{ content: string }>("SELECT content FROM telegram_delivery_parts WHERE event_id IN (SELECT id FROM telegram_receipt_recoveries);");
    assert.equal(notice.rows.length, 1); assert.match(notice.rows[0]!.content, /instapay_receipt_recovery_authorized/u); assert.doesNotMatch(notice.rows[0]!.content, /rfp1\./u);
    assert.ok(notice.rows[0]!.content.includes(s.order.reference));
    for (const table of ["order_events", "audit_events"]) {
      const rows = await s.sql.query<{ actor_id: string; request_id: string }>(`SELECT actor_id, request_id FROM ${table} WHERE ${table === "order_events" ? "event_type" : "action"} = 'instapay_receipt_recovery_authorized';`);
      assert.deepEqual(rows.rows, [{ actor_id: staffRecoveryContext.actorId, request_id: staffRecoveryContext.requestId }]);
    }
  } finally { await s.database.close(); }
});

test("Recovery preserves incomplete unknown and failed generations, fences old tokens and forbids old event sends", async () => {
  for (const scenario of ["partial", "unknown", "failed"] as const) {
    const s = await fixture();
    try {
      await s.submit();
      if (scenario !== "partial") { s.advance(); s.setDocument(scenario === "unknown" ? { kind: "unknown" } : { kind: "rejected", reason: "permission" }); await s.submit(); }
      const eventId = await s.event();
      const evidence = await s.sql.query("SELECT * FROM telegram_receipts;");
      const parts = await s.sql.query("SELECT * FROM telegram_delivery_parts WHERE event_id = $1 ORDER BY part;", [eventId]);
      const counts = s.counts(); const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext);
      assert.deepEqual(s.counts(), counts); assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts;"), evidence);
      const ledger = new TelegramDeliveryLedger(s.sql, s.now); s.advance(10001);
      assert.equal(await ledger.claim(target.destination, eventId, true), undefined);
      assert.deepEqual(await s.sql.query("SELECT * FROM telegram_delivery_parts WHERE event_id = $1 ORDER BY part;", [eventId]), parts);
      await assert.rejects(() => s.workflow.check(s.capability, s.order.reference), errorCode("capability_invalid"));
      await assert.rejects(() => s.submit(), errorCode("capability_invalid"));
      assert.deepEqual(await s.workflow.check(result.proofUpload.capability, s.order.reference), { state: "pending", acceptedParts: 0, totalParts: 0 });
      // Bypass the candidate query to exercise the final locked SQL send fence independently.
      await assert.rejects(() => s.sql.query(`UPDATE telegram_delivery_parts SET state = 'sending', attempts = attempts + 1,
        lease_id = $2, lease_until = $3 WHERE event_id = $1 AND kind = 'document';`, [eventId, crypto.randomUUID(), new Date(s.now() + 60000).toISOString()]), /superseded Telegram send|immutable Telegram delivery evidence/u);
      if (scenario === "partial") {
        const corrected = new Uint8Array([1, 2, 3, 4]); s.setExpectedBytes(corrected);
        await completeRecovered(s, result.proofUpload.capability, corrected);
        assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipts;")).rows[0]!.n, 2);
        assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts WHERE event_id = $1;", [eventId]), evidence);
      }
    } finally { await s.database.close(); }
  }
});

test("Recovery of rejected receipt preserves accepted history without reusing its evidence for manual paid", async () => {
  const s = await fixture();
  try {
    await s.complete(); const eventId = await s.event();
    const evidence = await s.sql.query("SELECT * FROM telegram_receipts;");
    await s.reviews.rejectInstapay(s.attemptId, 2, "synthetic mismatch", context);
    const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(3), staffRecoveryContext);
    assert.equal(result.revision, 4);
    assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts WHERE event_id = $1;", [eventId]), evidence);
    const review = await s.reviews.getReviewAttempt(s.attemptId); assert.equal(review.telegramReceiptForwarded, false); assert.equal(review.hasProof, false); assert.equal(review.canConfirm, false);
    await assert.rejects(() => s.reviews.confirmInstapay(s.attemptId, 4, context,s.match), errorCode("invalid_transition"));
    await assert.rejects(() => s.sql.query("UPDATE payment_attempts SET state = 'awaiting_manual_check' WHERE id = $1;", [s.attemptId]), /delivery is not complete|illegal payment transition/u);
    await assert.rejects(() => s.workflow.check(s.capability, s.order.reference), errorCode("capability_invalid"));
    await completeRecovered(s, result.proofUpload.capability);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_manual_check");
    assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts WHERE event_id = $1;", [eventId]), evidence);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipts;")).rows[0]!.n, 2);
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, true);
  } finally { await s.database.close(); }
});

test("Recovery refuses active send and complete-unfinalized evidence; expired late acknowledgement stays historical", async () => {
  const s = await fixture();
  try {
    await s.submit(); s.advance(); const ledger = new TelegramDeliveryLedger(s.sql, s.now);
    const document = await ledger.claim(target.destination, await s.event(), true); assert.ok(document);
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext), errorCode("invalid_transition"));
    s.advance(60001);
    const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext);
    assert.equal(await ledger.finish(document, { kind: "accepted", messageId: 91, fileId: "synthetic_late_old" }), true);
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_proof");
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).telegramReceiptForwarded, false);
    await assert.rejects(() => s.sql.query("UPDATE telegram_receipts SET state = 'accepted', accepted_at = now();"), /superseded Telegram receipt/u);
    assert.equal((await s.workflow.check(result.proofUpload.capability, s.order.reference)).state, "pending");
  } finally { await s.database.close(); }
  const complete = await fixture();
  try {
    await savedAcknowledgements(complete);
    await assert.rejects(() => complete.workflow.recoverForStaff(complete.attemptId, recoveryInput(1), staffRecoveryContext), errorCode("invalid_transition"));
    assert.equal((await complete.workflow.reconcileForStaff(complete.attemptId, 1, staffRecoveryContext)).paymentState, "awaiting_manual_check");
  } finally { await complete.database.close(); }
});

test("Recovery validates explicit consent reason revision and authority and refuses private paid review and closed orders", async () => {
  const s = await fixture();
  try {
    const noDatabase: SqlExecutor = { query: async () => { assert.fail("Recovery input must fail before SQL"); }, exec: async () => { assert.fail("Recovery input must fail before transaction"); } };
    for (const input of [{}, { ...recoveryInput(0), customer_contact_confirmed: false }, { ...recoveryInput(0), duplicate_delivery_acknowledged: false }, { ...recoveryInput(0), unexpected: true }, { ...recoveryInput(-1) }, { ...recoveryInput(0.5) }, { ...recoveryInput(0), reason: " " }, { ...recoveryInput(0), reason: "a".repeat(501) }, { ...recoveryInput(0), reason: "<tag>" }, { ...recoveryInput(0), reason: "bad\u0000note" }]) await assert.rejects(() => s.workflowWith(noDatabase).recoverForStaff(s.attemptId, input, staffRecoveryContext), (error) => error instanceof InputValidationError || error instanceof P4ValidationError);
    for (const ctx of [{ ...staffRecoveryContext, actorId: "bad actor" }, { ...staffRecoveryContext, requestId: "bad request" }]) await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(0), ctx), errorCode("invalid_submission"));
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext), errorCode("revision_conflict"));
    await assert.rejects(() => s.workflowWith(noDatabase).recoverForStaff("invalid", recoveryInput(0), staffRecoveryContext), /payment attempt ID/u);
    await assert.rejects(() => s.workflow.recoverForStaff("10000000-0000-4000-8000-000000000099", recoveryInput(0), staffRecoveryContext), errorCode("not_found"));
    await s.complete();
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(2), staffRecoveryContext), errorCode("invalid_transition"));
    await s.reviews.confirmInstapay(s.attemptId, 2, context,s.match);
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(3), staffRecoveryContext), errorCode("invalid_transition"));
  } finally { await s.database.close(); }
  const privateStore = await fixture("private");
  try { await assert.rejects(() => privateStore.workflow.recoverForStaff(privateStore.attemptId, recoveryInput(0), staffRecoveryContext), errorCode("not_found")); }
  finally { await privateStore.database.close(); }
  for (const state of ["cancelled", "completed"]) {
    const closed = await fixture();
    try {
      // Legal status path, independent of payment state.
      await closed.sql.query("UPDATE orders SET status = 'contacted' WHERE id = $1;", [closed.orderId]);
      if (state === "completed") await closed.sql.query("UPDATE orders SET status = 'confirmed' WHERE id = $1;", [closed.orderId]);
      await closed.sql.query("UPDATE orders SET status = $2 WHERE id = $1;", [closed.orderId, state]);
      await assert.rejects(() => closed.workflow.recoverForStaff(closed.attemptId, recoveryInput(0), staffRecoveryContext), errorCode("invalid_transition"));
    } finally { await closed.database.close(); }
  }
});

test("Recovery is atomic with authorization event audit and notification and existing app grants prohibit erasing history", async () => {
  const s = await fixture();
  try {
    await s.submit();
    for (const table of ["order_events", "audit_events", "telegram_delivery_events"]) {
      await s.sql.exec(`CREATE FUNCTION synthetic_recovery_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic recovery rollback'; END; $$; CREATE TRIGGER synthetic_recovery_fault BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION synthetic_recovery_fault();`);
      await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext), /synthetic recovery rollback/u);
      assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
      assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "proof_reserved");
      assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipt_recoveries;")).rows[0]!.n, 0);
      await s.sql.exec(`DROP TRIGGER synthetic_recovery_fault ON ${table}; DROP FUNCTION synthetic_recovery_fault();`);
    }
    await s.sql.exec("SET ROLE rf_app;");
    try {
      await assert.rejects(() => s.sql.query("UPDATE payment_attempts SET state = 'awaiting_proof', capability_version = capability_version + 1, capability_consumed_at = NULL;"), /requires recovery record/u);
      const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext); assert.equal(result.revision, 2);
      await assert.rejects(() => s.sql.query("UPDATE telegram_receipt_recoveries SET reason = 'changed';"), /permission denied/u);
      await assert.rejects(() => s.sql.query("DELETE FROM telegram_receipt_recoveries;"), /permission denied/u);
      await assert.rejects(() => s.sql.query("DELETE FROM telegram_receipts;"), /permission denied/u);
    } finally { await s.sql.exec("RESET ROLE;"); }
    await assert.rejects(() => s.sql.query("UPDATE telegram_receipt_recoveries SET reason = 'changed';"), /append-only/u);
    await assert.rejects(() => s.sql.query("DELETE FROM telegram_receipt_recoveries;"), /append-only/u);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipts;")).rows[0]!.n, 1);
  } finally { await s.database.close(); }
});

test("Recovery forward migration preserves a populated accepted legacy Telegram generation and permits deliberate correction", async () => {
  const database = new PGlite(); const migrations = await readMigrations();
  for (const migration of migrations.filter((m) => m.name < "0013_")) await database.exec(migration.sql);
  const s = await fixture("telegram", database);
  try {
    const eventId = crypto.randomUUID(); const timestamp = new Date(s.now()).toISOString();
    await s.sql.query("UPDATE payment_attempts SET state = 'proof_reserved', capability_version = 2, capability_consumed_at = $1;", [timestamp]);
    await s.sql.query("UPDATE orders SET payment_state = 'proof_reserved', revision = 1;");
    await s.sql.query("INSERT INTO order_events (id,order_id,event_type,request_id) VALUES ($1,$2,'instapay_receipt_forwarding_requested','synthetic-old');", [eventId, s.orderId]);
    const ledger = new TelegramDeliveryLedger(s.sql, s.now); await ledger.enqueue(eventId, target.destination, ["Synthetic historical order details"], "Synthetic historical receipt");
    await s.sql.query(`INSERT INTO telegram_receipts (payment_attempt_id,event_id,destination,capability_version,capability_expires_at,byte_size,transport_sha256)
      VALUES ($1,$2,$3,1,$4,4,$5);`, [s.attemptId, eventId, target.destination, s.claims.expiresAt, "a".repeat(64)]);
    // Seed synthetic acknowledgements using the PRE-0013 ledger/receipt guards; no new sendability function or fake migration shim.
    const leaseId = crypto.randomUUID();
    await s.sql.query("UPDATE telegram_delivery_parts SET state = 'sending', attempts = 1, lease_id = $2, lease_until = $3 WHERE event_id = $1;", [eventId, leaseId, new Date(s.now() + 60000).toISOString()]);
    for (const [part, kind] of [[0, "text"], [1, "document"]] as const) await ledger.finish({ eventId, destination: target.destination, part, kind, content: "synthetic", leaseId }, { kind: "accepted", messageId: part + 70, ...(kind === "document" ? { fileId: "synthetic_historical" } : {}) });
    await s.sql.query("UPDATE telegram_receipts SET state = 'accepted', accepted_at = $1;", [timestamp]);
    await s.sql.query("UPDATE payment_attempts SET state = 'awaiting_manual_check';");
    await s.sql.query("UPDATE orders SET payment_state = 'awaiting_manual_check', revision = 2;");
    const receipt = await s.sql.query("SELECT * FROM telegram_receipts;");
    const parts = await s.sql.query("SELECT * FROM telegram_delivery_parts WHERE event_id = $1 ORDER BY part;", [eventId]);
    await s.sql.exec(migrations.find((m) => m.name.startsWith("0013_"))!.sql);
    assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts;"), receipt);
    assert.deepEqual(await s.sql.query("SELECT * FROM telegram_delivery_parts WHERE event_id = $1 ORDER BY part;", [eventId]), parts);
    assert.equal((await s.reviews.getReviewAttempt(s.attemptId)).canConfirm, true);
    await s.reviews.rejectInstapay(s.attemptId, 2, "synthetic historical mismatch", context);
    const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(3), staffRecoveryContext);
    await completeRecovered(s, result.proofUpload.capability);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipts;")).rows[0]!.n, 2);
    assert.deepEqual(await s.sql.query("SELECT * FROM telegram_receipts WHERE event_id = $1;", [eventId]), receipt);
  } finally { await s.database.close(); }
});

test("Recovery SQL authority rejects malformed generations and live sending masked by another failed part", async () => {
  const s = await fixture();
  try {
    await s.submit(); const eventId = await s.event();
    const timestamp = new Date(s.now()).toISOString();
    const recoveryEvent = crypto.randomUUID();
    await s.sql.query("INSERT INTO order_events (id,order_id,event_type,actor_id,request_id) VALUES ($1,$2,'instapay_receipt_recovery_authorized',$3,$4);", [recoveryEvent, s.orderId, staffRecoveryContext.actorId, staffRecoveryContext.requestId]);
    const good: unknown[] = [recoveryEvent, s.attemptId, 1, 2, 3, new Date(s.now() + 3600000).toISOString(), eventId, "proof_reserved", "Synthetic guarded correction", staffRecoveryContext.actorId, staffRecoveryContext.requestId, timestamp];
    const insert = (values: unknown[]) => s.sql.query(`INSERT INTO telegram_receipt_recoveries
      (id,payment_attempt_id,expected_revision,previous_version,next_version,expires_at,previous_event_id,previous_state,reason,actor_id,request_id,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);`, values);
    for (const [index, value] of [[2, 0], [3, 1], [6, null], [7, "rejected"]] as const) {
      const changed = [...good]; changed[index] = value;
      await assert.rejects(() => insert(changed), /invalid Telegram recovery authority|quiescent evidence/u);
    }
    // Force a text to final refusal while a document lease is active: aggregate status prioritizes dead over sending.
    // Use a new receipt where the text has failed and claim the still-pending document directly.
    const firstRecovery = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext);
    s.setText({ kind: "rejected", reason: "permission" }); s.advance();
    await s.workflow.submit(firstRecovery.proofUpload.capability, s.order.reference, p5Key("masked"), bytes);
    const currentEvent = (await s.sql.query<{ event_id: string }>("SELECT event_id FROM telegram_receipts ORDER BY capability_version DESC LIMIT 1;")).rows[0]!.event_id;
    const leaseId = crypto.randomUUID();
    await s.sql.query("UPDATE telegram_delivery_parts SET state = 'sending', attempts = 1, lease_id = $2, lease_until = $3 WHERE event_id = $1 AND kind = 'document';", [currentEvent, leaseId, new Date(s.now() + 60000).toISOString()]);
    assert.equal((await new TelegramDeliveryLedger(s.sql, s.now).status(currentEvent, target.destination))!.state, "dead");
    await assert.rejects(() => s.workflow.recoverForStaff(s.attemptId, recoveryInput(3), staffRecoveryContext), errorCode("invalid_transition"));
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 3);
  } finally { await s.database.close(); }
});


test("Recovery maximum capability lifetime tolerates clock advancement during asynchronous signing", async () => {
  const s = await fixture("telegram", undefined, 86400);
  try {
    const issue = s.capabilities.issue.bind(s.capabilities);
    s.capabilities.issue = async (input) => { s.advance(5); return await issue(input); };
    const result = await s.workflow.recoverForStaff(s.attemptId, recoveryInput(0), staffRecoveryContext);
    const record = (await s.sql.query<{ expires_at: Date; created_at: Date }>("SELECT expires_at, created_at FROM telegram_receipt_recoveries;")).rows[0]!;
    assert.equal(new Date(record.expires_at).getTime() - new Date(record.created_at).getTime(), 86400000);
    assert.equal(result.proofUpload.expiresAt, new Date(record.expires_at).toISOString());
    assert.equal((await s.capabilities.verify(result.proofUpload.capability)).kind, "valid");
  } finally { await s.database.close(); }
});

test("Handoff creation is non-enumerating and stores only a browser-secret digest with finite phone code lifetime", async () => {
  const s = await fixture();
  try {
    const queryLog: string[] = [];
    const executor: SqlExecutor = { ...s.sql, query: async (statement, values) => { queryLog.push(statement); return await s.sql.query(statement, values); } };
    const workflow = s.workflowWith(executor);
    const real = await workflow.createRecoveryHandoff(s.order.reference);
    const unknown = await workflow.createRecoveryHandoff("RF-ORDER-NONEXISTENT");
    assert.deepEqual(Object.keys(real).sort(), Object.keys(unknown).sort());
    assert.match(real.browserSecret, /^[a-f0-9]{64}$/u); assert.match(real.supportCode, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u);
    assert.notEqual(real.browserSecret, unknown.browserSecret); assert.notEqual(real.supportCode, unknown.supportCode);
    assert.equal(new Date(real.expiresAt).getTime() - s.now(), 600000); assert.equal(real.pollAfterSeconds, 5);
    assert.ok(queryLog.every((statement) => statement.includes("INSERT INTO telegram_recovery_handoffs") && !statement.includes("FROM orders")));
    const row = (await s.sql.query<{ secret_sha256: string; recovery_id: string | null }>("SELECT * FROM telegram_recovery_handoffs WHERE support_code = $1;", [real.supportCode])).rows[0]!;
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(real.browserSecret)))].map((n) => n.toString(16).padStart(2, "0")).join("");
    assert.equal(row.secret_sha256, digest); assert.equal(row.recovery_id, null); assert.ok(!JSON.stringify(row).includes(real.browserSecret));
    assert.deepEqual(await workflow.redeemRecoveryHandoff(s.order.reference, real.browserSecret), { state: "pending", retryAfterSeconds: 5 });
    await assert.rejects(() => workflow.redeemRecoveryHandoff(s.order.reference, real.supportCode), errorCode("capability_invalid"));
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 0); assert.deepEqual(s.counts(), { texts: 0, documents: 0 });
    let inserts = 0;
    const collisions: SqlExecutor = { ...s.sql, query: async () => { inserts++; return { rows: [] }; } };
    await assert.rejects(() => s.workflowWith(collisions).createRecoveryHandoff(s.order.reference), errorCode("service_unavailable")); assert.equal(inserts, 5);
  } finally { await s.database.close(); }
});

test("Handoff staff approval atomically binds one recovery but returns no credential; browser secret redeems exact replay without renewal", async () => {
  const s = await fixture();
  try {
    const request = await s.workflow.createRecoveryHandoff(s.order.reference);
    assert.deepEqual(await s.workflow.authorizeRecoveryHandoff(s.attemptId, request.supportCode, recoveryInput(0), staffRecoveryContext), { paymentState: "awaiting_proof", revision: 1 });
    const ready = await s.workflow.redeemRecoveryHandoff(s.order.reference, request.browserSecret); assert.equal(ready.state, "ready");
    if (ready.state !== "ready") throw new Error("Expected ready handoff");
    assert.deepEqual(Object.keys(ready).sort(), ["proofUpload", "reference", "state"]);
    assert.equal(ready.reference, s.order.reference);
    const claims = await s.capabilities.verify(ready.proofUpload.capability); assert.equal(claims.kind, "valid");
    if (claims.kind === "valid") { assert.equal(claims.claims.attemptId, s.attemptId); assert.equal(claims.claims.capabilityVersion, 2); }
    assert.deepEqual(await s.workflow.redeemRecoveryHandoff(s.order.reference, request.browserSecret), { state: "pending", retryAfterSeconds: 5 });
    s.advance(5000); assert.deepEqual(await s.workflow.redeemRecoveryHandoff(s.order.reference, request.browserSecret), ready);
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipt_recoveries;")).rows[0]!.n, 1);
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, request.supportCode, recoveryInput(1), staffRecoveryContext), errorCode("invalid_transition"));
    const stored = JSON.stringify((await s.sql.query("SELECT * FROM telegram_recovery_handoffs;")).rows);
    assert.ok(!stored.includes(ready.proofUpload.capability)); assert.ok(!stored.includes(request.browserSecret));
    await completeRecovered(s, ready.proofUpload.capability); s.advance(5000);
    assert.deepEqual(await s.workflow.redeemRecoveryHandoff(s.order.reference, request.browserSecret), ready, "same consumed generation can still status-check original receipt after response loss");
    assert.equal((await s.orders.getOrder(s.orderId)).paymentState, "awaiting_manual_check");
  } finally { await s.database.close(); }
});

test("Handoff rejects wrong reference secret expired code and stale staff revision without rotation or existence disclosure", async () => {
  const s = await fixture();
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    const foreign = await s.workflow.createRecoveryHandoff("RF-ORDER-NONEXISTENT");
    for (const [reference, secret] of [[s.order.reference, "a".repeat(64)], ["RF-ORDER-NONEXISTENT", challenge.browserSecret], [s.order.reference, "short"], ["invalid", challenge.browserSecret]]) await assert.rejects(() => s.workflow.redeemRecoveryHandoff(reference!, secret!), errorCode("capability_invalid"));
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, foreign.supportCode, recoveryInput(0), staffRecoveryContext), errorCode("invalid_transition"));
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(1), staffRecoveryContext), errorCode("revision_conflict"));
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, "bad", recoveryInput(0), staffRecoveryContext), errorCode("invalid_submission"));
    s.advance(600000);
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext), errorCode("capability_expired"));
    await assert.rejects(() => s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), errorCode("capability_expired"));
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 0);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipt_recoveries;")).rows[0]!.n, 0);
  } finally { await s.database.close(); }
});

test("Handoff approval rolls back if binding fails or expires while signing; no dangling authorized recovery or raw credential", async () => {
  const s = await fixture();
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    await s.sql.exec("CREATE FUNCTION synthetic_handoff_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.recovery_id IS NOT NULL THEN RAISE EXCEPTION 'synthetic handoff failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER synthetic_handoff_fault BEFORE UPDATE ON telegram_recovery_handoffs FOR EACH ROW EXECUTE FUNCTION synthetic_handoff_fault();");
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext), /synthetic handoff failure/u);
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 0);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipt_recoveries;")).rows[0]!.n, 0);
    assert.equal((await s.sql.query<{ recovery_id: string | null }>("SELECT recovery_id FROM telegram_recovery_handoffs;")).rows[0]!.recovery_id, null);
    await s.sql.exec("DROP TRIGGER synthetic_handoff_fault ON telegram_recovery_handoffs;");
    const issue = s.capabilities.issue.bind(s.capabilities);
    s.capabilities.issue = async (input) => { const result = await issue(input); s.advance(600001); return result; };
    await assert.rejects(() => s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext), errorCode("invalid_transition"));
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 0);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int AS n FROM telegram_receipt_recoveries;")).rows[0]!.n, 0);
  } finally { await s.database.close(); }
});

test("Handoff cannot redeem superseded or closed authority or return a credential after asynchronous expiry", async () => {
  for (const scenario of ["superseded", "closed", "late"] as const) {
    const s = await fixture();
    try {
      const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
      await s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext);
      if (scenario === "superseded") await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext);
      if (scenario === "closed") await s.sql.query("UPDATE orders SET status = 'cancelled' WHERE id = $1;", [s.orderId]);
      if (scenario === "late") {
        const issue = s.capabilities.issue.bind(s.capabilities);
        s.capabilities.issue = async (input) => { const result = await issue(input); s.advance(600001); return result; };
      }
      await assert.rejects(() => s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), errorCode(scenario === "late" ? "capability_expired" : "capability_invalid"));
      assert.equal((await s.sql.query<{ next_poll_at: Date; created_at: Date }>("SELECT next_poll_at, created_at FROM telegram_recovery_handoffs;")).rows[0]!.next_poll_at.getTime(), (await s.sql.query<{ created_at: Date }>("SELECT created_at FROM telegram_recovery_handoffs;")).rows[0]!.created_at.getTime(), "denied redemption rolls polling write back");
    } finally { await s.database.close(); }
  }
});

test("Handoff SQL binding and immutable history enforce existing least-privilege app grants", async () => {
  const s = await fixture();
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    const foreign = await s.workflow.createRecoveryHandoff("RF-ORDER-NONEXISTENT");
    await s.sql.exec("SET ROLE rf_app;");
    try {
      await s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext);
      assert.equal((await s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret)).state, "ready");
      await assert.rejects(() => s.sql.query("DELETE FROM telegram_recovery_handoffs;"), /permission denied/u);
      await assert.rejects(() => s.sql.query("UPDATE telegram_recovery_handoffs SET expires_at = expires_at + interval '1 minute';"), /permission denied/u);
      await s.workflow.recoverForStaff(s.attemptId, recoveryInput(1), staffRecoveryContext);
      const recovery = (await s.sql.query<{ id: string }>("SELECT id FROM telegram_receipt_recoveries ORDER BY next_version DESC LIMIT 1;")).rows[0]!.id;
      await assert.rejects(() => s.sql.query("UPDATE telegram_recovery_handoffs SET recovery_id = $2 WHERE support_code = $1;", [foreign.supportCode, recovery]), /invalid handoff recovery binding/u);
      await assert.rejects(() => s.sql.query(`INSERT INTO telegram_recovery_handoffs (support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at,recovery_id)
        VALUES ('ZZZZ-ZZZZ-ZZZZ',$1,$2,$3,$4,$3,$5);`, ["c".repeat(64), s.order.reference, new Date(s.now()).toISOString(), challenge.expiresAt, recovery]), /must start pending/u);
      await assert.rejects(() => s.sql.query("UPDATE telegram_recovery_handoffs SET recovery_id = NULL WHERE support_code = $1;", [challenge.supportCode]), /history is immutable/u);
    } finally { await s.sql.exec("RESET ROLE;"); }
    await assert.rejects(() => s.sql.query("UPDATE telegram_recovery_handoffs SET secret_sha256 = repeat('b',64) WHERE support_code = $1;", [challenge.supportCode]), /history is immutable/u);
    await assert.rejects(() => s.sql.query("DELETE FROM telegram_recovery_handoffs;"), /history is immutable/u);
    await assert.rejects(() => s.sql.query("UPDATE telegram_recovery_handoffs SET next_poll_at = created_at - interval '1 second';"), /history is immutable/u);
  } finally { await s.database.close(); }
});

test("Handoff never extends a short original capability lifetime and pending polling honors durable pacing", async () => {
  const s = await fixture("telegram", undefined, 1);
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    assert.deepEqual(await s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), { state: "pending", retryAfterSeconds: 5 });
    s.advance(1000);
    assert.deepEqual(await s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), { state: "pending", retryAfterSeconds: 4 });
    const poll = (await s.sql.query<{ next_poll_at: Date }>("SELECT next_poll_at FROM telegram_recovery_handoffs;")).rows[0]!.next_poll_at;
    await s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext);
    assert.deepEqual((await s.sql.query<{ next_poll_at: Date }>("SELECT next_poll_at FROM telegram_recovery_handoffs;")).rows[0]!.next_poll_at, poll);
    s.advance(4000);
    await assert.rejects(() => s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), errorCode("capability_expired"));
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
  } finally { await s.database.close(); }
});

test("Handoff uses one recovery transaction and consistent attempt-before-handoff locks; stale pending read only defers redemption", async () => {
  const s = await fixture();
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    const calls: string[] = [];
    let staleRead = false;
    const executor: SqlExecutor = {
      exec: async (statement) => { calls.push(statement); await s.sql.exec(statement); },
      query: async <Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) => {
        calls.push(statement); const result = await s.sql.query<Row>(statement, values);
        if (staleRead && statement.includes("WHERE secret_sha256") && !statement.includes("FOR UPDATE")) return { rows: result.rows.map((r) => ({ ...r, recovery_id: null })) };
        return result;
      },
    };
    const workflow = s.workflowWith(executor);
    await workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext);
    assert.equal(calls.filter((c) => c === "BEGIN;").length, 1); assert.equal(calls.filter((c) => c === "COMMIT;").length, 1);
    assert.ok(calls.findIndex((c) => c.includes("FOR UPDATE OF a, o")) < calls.findIndex((c) => c.includes("support_code = $1") && c.includes("FOR UPDATE")));
    calls.length = 0; staleRead = true;
    assert.deepEqual(await workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), { state: "pending", retryAfterSeconds: 5 });
    assert.ok(calls.every((c) => !c.includes("FOR UPDATE OF a, o")), "pending-snapshot path must not acquire attempt locks after handoff");
    calls.length = 0; staleRead = false; s.advance(5000);
    assert.equal((await workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret)).state, "ready");
    const attemptLock = calls.findIndex((c) => c.includes("FOR UPDATE OF a, o"));
    const handoffLock = calls.findIndex((c) => c.includes("WHERE secret_sha256") && c.includes("FOR UPDATE"));
    assert.ok(attemptLock > 0 && handoffLock > attemptLock);
    assert.equal(calls.filter((c) => c === "BEGIN;").length, 1); assert.equal(calls.filter((c) => c === "COMMIT;").length, 1);
  } finally { await s.database.close(); }
});


test("Expired authorized handoff cleanup preserves exact recovery, audit, event and order history", async () => {
  // The application clock is deliberately historical for this fixture so real DB time can prune it without a fake production clock seam.
  const s = await fixture("telegram", undefined, 3600, Date.now() - 660000);
  try {
    const challenge = await s.workflow.createRecoveryHandoff(s.order.reference);
    await s.workflow.authorizeRecoveryHandoff(s.attemptId, challenge.supportCode, recoveryInput(0), staffRecoveryContext);
    const tables = ["telegram_receipt_recoveries", "audit_events", "order_events", "orders", "payment_attempts", "telegram_delivery_events", "telegram_delivery_parts"];
    const snapshots = await Promise.all(tables.map((table) => s.sql.query(`SELECT * FROM ${table} t ORDER BY to_jsonb(t)::text;`)));
    const { TelegramRecoveryHandoff } = await import("../src/notifications/telegram-recovery-handoff.js");
    await s.sql.exec("SET ROLE rf_app;");
    assert.equal(await new TelegramRecoveryHandoff(s.sql, s.capabilities, s.now).pruneExpired(), 1);
    await assert.rejects(() => s.workflow.redeemRecoveryHandoff(s.order.reference, challenge.browserSecret), errorCode("capability_invalid"));
    await s.sql.exec("RESET ROLE;");
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int n FROM telegram_recovery_handoffs;")).rows[0]!.n, 0);
    for (const [index, table] of tables.entries()) assert.deepEqual(await s.sql.query(`SELECT * FROM ${table} t ORDER BY to_jsonb(t)::text;`), snapshots[index], table);
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
    assert.deepEqual(s.counts(), { texts: 0, documents: 0 });
  } finally { await s.sql.exec("RESET ROLE;"); await s.database.close(); }
});


test("Handoff HTTP real workflow binds staff approval and browser replay with one recovery and atomic failed reapproval", async () => {
  const [s, access] = await Promise.all([fixture(), createSyntheticAccessFixture()]);
  try {
    const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT); const assertion = await access.issueAssertion();
    const publicHandler = createTelegramHandoffPublicRequestHandler(config, {
      admission: { global: async () => true, client: async () => true },
      turnstileVerifier: { verify: async ({ expectedAction, expectedHostname }) => ({ success: true, action: expectedAction, hostname: expectedHostname }) },
      withWorkflow: async (_signal, work) => await work(s.workflow),
    });
    const publicRequest = (reference: string, browserSecret?: string) => new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/${reference}/instapay-recovery-handoff${browserSecret ? "/redeem" : ""}`, {
      method: "POST", headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ turnstile_token: "synthetic-handoff-turnstile", ...(browserSecret ? { browser_secret: browserSecret } : {}) }),
    });
    const created = await publicHandler(publicRequest(s.order.reference)); assert.equal(created.status, 201);
    const challenge = (await created.json()).data as { support_code: string; browser_secret: string };
    const unknown = await publicHandler(publicRequest("RF-ORDER-NONEXISTENT")); assert.equal(unknown.status, 201);
    assert.deepEqual(Object.keys((await unknown.json()).data).sort(), Object.keys(challenge).sort());
    assert.equal((await publicHandler(publicRequest(s.order.reference, challenge.browser_secret))).status, 202);
    const staffHandler = createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, {
      admission: { consume: async () => true }, withWorkflow: async (_signal, work) => await work(s.workflow),
    }, { assertionVerifier: access.verifier });
    const staffRequest = (supportCode = challenge.support_code, revision = 0) => new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/${s.attemptId}/authorize-recovery-handoff`, {
      method: "POST", headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, Origin: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`, "Content-Type": "application/json",
        Cookie: `${ADMIN_CSRF_COOKIE}=${P6_CSRF_TOKEN}`, [ADMIN_CSRF_HEADER]: P6_CSRF_TOKEN, "Cf-Access-Jwt-Assertion": assertion },
      body: JSON.stringify({ support_code: supportCode, ...recoveryInput(revision) }),
    });
    const approved = await staffHandler(staffRequest()); assert.equal(approved.status, 200);
    assert.deepEqual((await approved.json()).data, { payment_state: "awaiting_proof", revision: 1 });
    assert.equal((await staffHandler(staffRequest())).status, 409);
    s.advance(5000);
    const redeemed = await publicHandler(publicRequest(s.order.reference, challenge.browser_secret)); assert.equal(redeemed.status, 200);
    const ready = (await redeemed.json()).data; assert.equal(ready.state, "ready");
    s.advance(5000);
    assert.deepEqual((await (await publicHandler(publicRequest(s.order.reference, challenge.browser_secret))).json()).data, ready);
    const claims = await s.capabilities.verify(ready.proof_upload.capability); assert.equal(claims.kind, "valid");
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int n FROM telegram_receipt_recoveries;")).rows[0]!.n, 1);
    const second = (await (await publicHandler(publicRequest(s.order.reference))).json()).data;
    await s.sql.exec("CREATE FUNCTION synthetic_http_bind_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic HTTP bind rollback'; END; $$; CREATE TRIGGER synthetic_http_bind_fault BEFORE UPDATE OF recovery_id ON telegram_recovery_handoffs FOR EACH ROW EXECUTE FUNCTION synthetic_http_bind_fault();");
    const failed = await staffHandler(staffRequest(second.support_code, 1)); assert.equal(failed.status, 500); assert.doesNotMatch(await failed.text(), /synthetic|rollback|capability/u);
    assert.equal((await s.orders.getOrder(s.orderId)).revision, 1);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int n FROM telegram_receipt_recoveries;")).rows[0]!.n, 1);
    assert.equal((await s.sql.query<{ n: number }>("SELECT count(*)::int n FROM orders;")).rows[0]!.n, 1); assert.deepEqual(s.counts(), { texts: 0, documents: 0 });
  } finally { await s.database.close(); }
});
