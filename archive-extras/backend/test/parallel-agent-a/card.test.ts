/** Real local Miniflare/D1 tests for dormant native P7 persistence only. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { D1CardRepository } from "../../src/parallel/agent-a-d1/card.js";
import type { D1DatabaseLike } from "../../src/parallel/agent-a-d1/binding.js";
import type { P7PaymobTransactionCallback, P7VerifiedCallback } from "../../src/workflows/p7-paymob.js";

const NOW = Date.parse("2027-05-10T09:00:00.000Z");
const TOTAL = 3_550_000;
const INTEGRATION_ID = 987654;
const REQUEST_ID = `rf_${"c".repeat(32)}`;

function uuid(sequence: number): string {
  return `50000000-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}
function sequenceFactory(): () => string {
  let sequence = 1_000;
  return () => `60000000-0000-7000-8000-${String(++sequence).padStart(12, "0")}`;
}
function repository(db: D1DatabaseLike) {
  let merchant = 0;
  return new D1CardRepository(db, { cardIntegrationId: INTEGRATION_ID }, {
    now: () => NOW, idFactory: sequenceFactory(),
    merchantReferenceFactory: () => `RF-CARD-${String(++merchant).padStart(40, "0")}`,
  });
}
async function seedCardOrder(db: D1DatabaseLike, sequence: number): Promise<{ orderId: string; customerId: string }> {
  const orderId = uuid(100 + sequence);
  const customerId = uuid(200 + sequence);
  const mobile = `+20${["10", "11", "12", "15"][(sequence - 1) % 4]}${String(10_000_000 + sequence).padStart(8, "0")}`;
  await db.prepare(`INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
    VALUES (?, ?, 'P7 Synthetic Customer', ?, ?);`).bind(customerId, mobile, NOW, NOW).run();
  await db.prepare(`INSERT INTO orders(
    id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
    subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
    revision, created_at, updated_at
  ) VALUES (?, ?, ?, 'new', 'card', 'gateway_initializing', 'p7-native-v1',
    3450000, 100000, ?, '{}', '{}', 0, ?, ?);`).bind(
    orderId, `RF-CARD-ORDER-${String(sequence).padStart(20, "0")}`, customerId, TOTAL, NOW, NOW,
  ).run();
  return { orderId, customerId };
}
function callback(merchantReference: string, overrides: Partial<P7PaymobTransactionCallback> = {}): P7PaymobTransactionCallback {
  return {
    amountCents: TOTAL, createdAt: "2027-05-10T09:01:00.000Z", currency: "EGP", errorOccurred: false,
    hasParentTransaction: false, transactionId: "txn_native_1", integrationId: INTEGRATION_ID,
    is3dSecure: true, isAuth: false, isCapture: false, isRefunded: false, isStandalonePayment: true,
    isVoided: false, providerOrderId: "provider_order_native", merchantReference, owner: null,
    pending: false, sourceData: { pan: "synthetic", subType: "", type: "card" }, success: true, ...overrides,
  };
}
function verified(value: P7PaymobTransactionCallback, outcome: P7VerifiedCallback["outcome"], seed: string): P7VerifiedCallback {
  return { callback: value, outcome, payloadDigest: seed.padEnd(64, seed[0] ?? "a").slice(0, 64) };
}

test("native dormant P7 persists local card state and verified callback replay without provider I/O", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 1);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    assert.equal(created.state, "gateway_initializing");
    assert.equal(created.orderRevision, 0);
    await assert.rejects(() => repo.createGatewayAttempt(orderId, REQUEST_ID), (error: unknown) =>
      (error as { code?: string }).code === "invalid_transition");
    const bound = await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    assert.equal(bound.state, "awaiting_gateway");
    assert.equal(bound.orderRevision, 1);
    const paidCallback = callback(created.merchantReference, { providerOrderId: "provider_order_native" });
    const paid = verified(paidCallback, "paid", "a");
    assert.deepEqual(await repo.applyVerifiedCallback(paid, REQUEST_ID), { replayed: false, outcome: "paid" });
    const paidAttempt = await repo.getGatewayAttempt(created.attemptId);
    assert.equal(paidAttempt.state, "paid");
    assert.equal(paidAttempt.orderRevision, 2);
    assert.equal((await db.prepare("SELECT payment_state FROM orders WHERE id = ?").bind(orderId).first())!.payment_state, "paid");
    assert.deepEqual(await repo.applyVerifiedCallback(paid, REQUEST_ID), { replayed: true });
    assert.equal((await db.prepare("SELECT count(*) AS n FROM payment_provider_callbacks").first())!.n, 1);
    const lateFailed = verified(callback(created.merchantReference, {
      providerOrderId: "provider_order_native", transactionId: "txn_late_failed", success: false, errorOccurred: true,
    }), "failed", "e");
    assert.deepEqual(await repo.applyVerifiedCallback(lateFailed, REQUEST_ID), { replayed: false });
    assert.deepEqual(await repo.applyVerifiedCallback(lateFailed, REQUEST_ID), { replayed: true });
    await assert.rejects(() => repo.applyVerifiedCallback({ ...lateFailed, outcome: "pending" }, REQUEST_ID),
      (error: unknown) => (error as { code?: string }).code === "correlation_rejected");
    const refundCallback = callback(created.merchantReference, {
      providerOrderId: "provider_order_native", transactionId: "txn_refund_native", isRefunded: true, success: false,
    });
    assert.deepEqual(await repo.applyVerifiedCallback(verified(refundCallback, "refunded", "b"), REQUEST_ID), {
      replayed: false, outcome: "refunded",
    });
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).state, "refunded");
    assert.equal((await db.prepare("SELECT provider_transaction_id FROM payment_attempts WHERE id = ?").bind(created.attemptId).first())!.provider_transaction_id, "txn_native_1");
    const callbackColumns = await db.prepare("PRAGMA table_info(payment_provider_callbacks)").all();
    assert.equal(callbackColumns.results?.some((row) => String(row.name).includes("payload") && row.name !== "payload_digest"), false);
  } finally {
    await mf.dispose();
  }
});

test("native dormant P7 rejects bad correlation and keeps ambiguous inquiry out of paid state", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 2);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    const wrongAmount = callback(created.merchantReference, { providerOrderId: "provider_order_native", amountCents: TOTAL - 1, transactionId: "txn_wrong_amount" });
    assert.deepEqual(await repo.applyVerifiedCallback(verified(wrongAmount, "paid", "c"), REQUEST_ID), { replayed: false });
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).state, "awaiting_gateway");
    assert.equal((await db.prepare("SELECT decision_code FROM payment_provider_callbacks WHERE provider_event_id IS NULL").first())!.decision_code, "correlation_rejected");
    await repo.recordInvalidCallback("d".repeat(64));
    assert.equal((await db.prepare("SELECT decision_code FROM payment_provider_callbacks WHERE hmac_verified = 0").first())!.decision_code, "hmac_invalid");

    const unknownOrder = await seedCardOrder(db, 3);
    const unknown = await repo.createGatewayAttempt(unknownOrder.orderId, REQUEST_ID);
    await repo.markGatewayUnknown(unknown.attemptId, REQUEST_ID);
    assert.equal((await repo.getGatewayAttempt(unknown.attemptId)).state, "gateway_unknown");
    const reconciled = await repo.reconcileGatewayUnknown(unknown.attemptId, {
      merchantReference: unknown.merchantReference, providerOrderId: "provider_order_unknown", outcome: "paid",
    }, REQUEST_ID);
    assert.equal(reconciled.state, "awaiting_gateway");
    const failedCallback = callback(unknown.merchantReference, {
      providerOrderId: "provider_order_unknown", transactionId: "txn_failed_native", success: false, errorOccurred: true,
    });
    assert.deepEqual(await repo.applyVerifiedCallback(verified(failedCallback, "failed", "e"), REQUEST_ID), {
      replayed: false, outcome: "failed",
    });
    assert.equal((await repo.getGatewayAttempt(unknown.attemptId)).state, "failed");
  } finally {
    await mf.dispose();
  }
});

test("native dormant P7 recognizes an exact pending callback replay before revision guards", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 5);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    const pendingCallback = callback(created.merchantReference, {
      providerOrderId: "provider_order_native", transactionId: "txn_pending_native",
      pending: true, success: false, errorOccurred: true,
    });
    const pending = verified(pendingCallback, "pending", "a");
    assert.deepEqual(await repo.applyVerifiedCallback(pending, REQUEST_ID), { replayed: false, outcome: "pending" });
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).orderRevision, 2);
    const before = await db.prepare(`SELECT
      (SELECT count(*) FROM order_events) AS events,
      (SELECT count(*) FROM audit_events) AS audits,
      (SELECT count(*) FROM payment_provider_callbacks) AS callbacks`).first();
    await db.prepare("UPDATE orders SET revision = ? WHERE id = ?").bind(Number.MAX_SAFE_INTEGER, orderId).run();
    assert.deepEqual(await repo.applyVerifiedCallback(pending, REQUEST_ID), { replayed: true });
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).orderRevision, Number.MAX_SAFE_INTEGER);
    const after = await db.prepare(`SELECT
      (SELECT count(*) FROM order_events) AS events,
      (SELECT count(*) FROM audit_events) AS audits,
      (SELECT count(*) FROM payment_provider_callbacks) AS callbacks`).first();
    assert.deepEqual(after, before);
    await assert.rejects(() => repo.applyVerifiedCallback({ ...pending, outcome: "failed" }, REQUEST_ID),
      (error: unknown) => (error as { code?: string }).code === "correlation_rejected");
    assert.deepEqual(await db.prepare(`SELECT
      (SELECT count(*) FROM order_events) AS events,
      (SELECT count(*) FROM audit_events) AS audits,
      (SELECT count(*) FROM payment_provider_callbacks) AS callbacks`).first(), after);
    await assert.rejects(() => repo.applyVerifiedCallback(verified({
      ...pendingCallback, createdAt: "2027-05-10T09:02:00.000Z",
    }, "pending", "b"), REQUEST_ID), (error: unknown) =>
      (error as { code?: string }).code === "correlation_rejected");
  } finally { await mf.dispose(); }
});

test("native dormant P7 concurrent pending callbacks have one transition and one replay", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 6);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    const pending = verified(callback(created.merchantReference, {
      providerOrderId: "provider_order_native", transactionId: "txn_pending_race", pending: true,
      success: false, errorOccurred: true,
    }), "pending", "c");
    const results = await Promise.allSettled([
      repo.applyVerifiedCallback(pending, REQUEST_ID), repo.applyVerifiedCallback(pending, REQUEST_ID),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    assert.equal(fulfilled.length, 2);
    assert.equal(results.some((result) => result.status === "rejected"), false);
    const values = fulfilled.map((result) => (result as PromiseFulfilledResult<{ replayed: boolean; outcome?: string }>).value);
    assert.equal(values.filter((value) => !value.replayed).length, 1);
    assert.equal(values.filter((value) => value.replayed).length, 1);
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).orderRevision, 2);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM payment_provider_callbacks").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_events").first())!.n, 3);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 3);
  } finally { await mf.dispose(); }
});

test("native dormant P7 rejects a concurrent callback with a different outcome", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 7);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    const callbackValue = callback(created.merchantReference, {
      providerOrderId: "provider_order_native", transactionId: "txn_conflicting_outcomes", pending: true,
      success: false, errorOccurred: true,
    });
    const pending = verified(callbackValue, "pending", "d");
    const failed = { ...pending, outcome: "failed" as const };
    const results = await Promise.allSettled([
      repo.applyVerifiedCallback(pending, REQUEST_ID), repo.applyVerifiedCallback(failed, REQUEST_ID),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal((rejected[0] as PromiseRejectedResult).reason instanceof Error, true);
    assert.equal(((rejected[0] as PromiseRejectedResult).reason as { code?: string }).code, "correlation_rejected");
    assert.equal((await repo.getGatewayAttempt(created.attemptId)).orderRevision, 2);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM payment_provider_callbacks").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_events").first())!.n, 3);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 3);
  } finally {
    await mf.dispose();
  }
});

test("native dormant P7 refuses an unsafe revision increment without persisting callback evidence", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 4);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    await db.prepare("UPDATE orders SET revision = ? WHERE id = ?").bind(Number.MAX_SAFE_INTEGER, orderId).run();
    const paidCallback = callback(created.merchantReference, { providerOrderId: "provider_order_native", transactionId: "txn_overflow_native" });
    await assert.rejects(() => repo.applyVerifiedCallback(verified(paidCallback, "paid", "f"), REQUEST_ID), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(created.attemptId).first())!.state, "awaiting_gateway");
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(orderId).first())!.revision, Number.MAX_SAFE_INTEGER);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM payment_provider_callbacks").first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native dormant P7 applies every legal callback outcome and exact replay without provider I/O", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const cases = [
      { outcome: "pending", expected: "awaiting_gateway", overrides: { pending: true, success: false, errorOccurred: true } },
      { outcome: "failed", expected: "failed", overrides: { success: false, errorOccurred: true } },
      { outcome: "expired", expected: "expired", overrides: { success: false, errorOccurred: true } },
      { outcome: "voided", expected: "voided", overrides: { isVoided: true, success: false } },
    ] as const;
    for (const [index, item] of cases.entries()) {
      const { orderId } = await seedCardOrder(db, 10 + index);
      const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
      const providerOrderId = `provider_order_${item.outcome}`;
      await repo.bindCreatedIntention(created.attemptId, providerOrderId, `provider_intention_${item.outcome}`, REQUEST_ID);
      const event = callback(created.merchantReference, {
        providerOrderId, transactionId: `txn_${item.outcome}`, ...item.overrides,
      });
      const verifiedCallback = verified(event, item.outcome, String.fromCharCode(97 + index));
      assert.deepEqual(await repo.applyVerifiedCallback(verifiedCallback, REQUEST_ID), { replayed: false, outcome: item.outcome });
      assert.equal((await repo.getGatewayAttempt(created.attemptId)).state, item.expected);
      assert.deepEqual(await repo.applyVerifiedCallback(verifiedCallback, REQUEST_ID), { replayed: true });
    }
  } finally { await mf.dispose(); }
});

test("native dormant P7 rejects every correlation mutation without persisting raw provider data", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const { orderId } = await seedCardOrder(db, 30);
    const repo = repository(db);
    const created = await repo.createGatewayAttempt(orderId, REQUEST_ID);
    await repo.bindCreatedIntention(created.attemptId, "provider_order_native", "provider_intention_native", REQUEST_ID);
    const mutations = [
      { amountCents: TOTAL - 1 },
      { currency: "USD" },
      { integrationId: INTEGRATION_ID + 1 },
      { providerOrderId: "provider_order_other" },
      { merchantReference: "RF-CARD-FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF" },
    ] as const;
    for (const [index, override] of mutations.entries()) {
      const event = callback(created.merchantReference, {
        ...override, transactionId: `txn_correlation_${index}`,
      });
      assert.deepEqual(await repo.applyVerifiedCallback(verified(event, "paid", ["a", "b", "c", "d", "e"][index]!), REQUEST_ID), { replayed: false });
      assert.equal((await repo.getGatewayAttempt(created.attemptId)).state, "awaiting_gateway");
    }
    const records = await db.prepare("SELECT * FROM payment_provider_callbacks").all();
    assert.equal(records.results?.length, mutations.length);
    const serialized = JSON.stringify(records.results);
    for (const forbidden of ["synthetic", "owner_123456", "sourceData", "pan"]) {
      assert.equal(serialized.includes(forbidden), false, forbidden);
    }
  } finally { await mf.dispose(); }
});
