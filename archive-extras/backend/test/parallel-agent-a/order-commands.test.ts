/** Native D1 P5 lifecycle, collision, replay, and fault-campaign tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import type { D1DatabaseLike } from "../../src/parallel/agent-a-d1/binding.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";
import { parseP5OrderSubmission, type P5OrderSubmission } from "../../src/workflows/p5-validation.js";

const NOW = Date.parse("2027-08-15T09:00:00.000Z");
const DAY = 86_400_000;
const CONTEXT = { actorId: "staff:synthetic", requestId: `rf_${"a".repeat(32)}` };
const CONFIG: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test", expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order", publicBodyLimitBytes: 8192, idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300, orderListMaxLimit: 50, aggregateMaxDays: 31, cardPaymentMode: "disabled",
  catalog: { version: "native-catalog-v1", deliveryFeePiastres: 100_000, products: [
    { id: "right-sofa", label: "RIGHT SOFA", variants: [
      { id: "standard", label: "Standard", unitPricePiastres: 3_490_000 },
    ] }],
  },
};
function key(seed: string): string { return `p5-native-${seed}-${"k".repeat(32)}`; }
function submission(paymentMethod: "cod" | "instapay" | "card" = "cod", name = "Synthetic Order Customer") {
  return parseP5OrderSubmission({
    quote_token: "q".repeat(32), catalog_version: "native-catalog-v1",
    items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }],
    governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street, Maadi",
    name, primary_mobile: "010 1234 5678", email: "synthetic.customer@example.test",
    spare_mobiles: ["011 1234 5678"], delivery_notes: "Synthetic delivery", payment_method: paymentMethod,
    turnstile_token: "t".repeat(32),
  });
}
function quote(value: P5OrderSubmission, expiresAt = new Date(NOW + 300_000).toISOString()) {
  return { catalogVersion: value.catalogVersion, items: value.items, expiresAt };
}
function factories() {
  let ids = 0, references = 0;
  return {
    idFactory: () => `11000000-0000-7000-8000-${String(++ids).padStart(12, "0")}`,
    publicReferenceFactory: () => `RF-ORDER-${String(++references).padStart(20, "0")}`,
  };
}
function repository(db: D1DatabaseLike, factory: ReturnType<typeof factories>, now: () => number = () => NOW, transferCodeFactory?: () => string) {
  return new D1OrderRepository(db, validateP5WorkflowConfig(CONFIG), { ...factory, now, ...(transferCodeFactory === undefined ? {} : { transferCodeFactory }) });
}
async function create(repo: D1OrderRepository, value: P5OrderSubmission, idempotencyKey: string, verifiedQuote = quote(value)) {
  return await repo.createOrder(value, verifiedQuote, idempotencyKey, CONTEXT.requestId);
}
async function counts(db: D1DatabaseLike): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of ["orders", "order_lines", "payment_attempts", "order_events", "audit_events", "idempotency_keys"]) {
    const rows = await db.prepare(`SELECT count(*) AS n FROM ${table}`).all<{ n: number }>();
    result[table] = Number(rows.results?.[0]?.n);
  }
  return result;
}
async function orderId(db: D1DatabaseLike, repo: D1OrderRepository, reference: string): Promise<string> {
  const page = await repo.listOrders(50, undefined, reference, undefined);
  const item = page.items.find((entry) => entry.reference === reference);
  assert.ok(item);
  return item.id;
}

test("native D1 InstaPay transfer collisions retry only the intended unique conflict", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const factory = factories();
    const codes = ["RF-23456789ABCD", "RF-23456789ABCE"];
    let code = 0;
    const repo = repository(db, factory, () => NOW, () => codes[code++] ?? codes[1]!);
    const firstValue = submission("instapay", "First InstaPay Customer");
    const first = await create(repo, firstValue, key("insta-first"));
    assert.equal(first.paymentState, "awaiting_proof");
    const secondValue = submission("instapay", "Second InstaPay Customer");
    const second = await create(repo, secondValue, key("insta-second"));
    assert.notEqual(second.reference, first.reference);
    const references = await db.prepare("SELECT manual_reference FROM payment_attempts ORDER BY created_at, id").all<{ manual_reference: string }>();
    assert.deepEqual(references.results?.map((row) => row.manual_reference).sort(), [...codes].sort());
    const rows = await counts(db);
    assert.equal(rows.orders, 2); assert.equal(rows.order_lines, 2); assert.equal(rows.payment_attempts, 2);
    assert.equal(rows.order_events, 2); assert.equal(rows.audit_events, 2); assert.equal(rows.idempotency_keys, 2);
    const beforeDisabled = await counts(db);
    await assert.rejects(() => create(repo, submission("card"), key("disabled-card")), (error: unknown) =>
      (error as { code?: string }).code === "payment_method_unavailable");
    assert.deepEqual(await counts(db), beforeDisabled);
    await assert.rejects(() => create(repo, submission("cod"), key("stale-quote"), quote(submission("cod"), new Date(NOW).toISOString())),
      (error: unknown) => (error as { code?: string }).code === "quote_stale");
    assert.deepEqual(await counts(db), beforeDisabled);
  } finally { await mf.dispose(); }
});

test("native D1 COD lifecycle, collection, cancellation, and prepaid guards are revision protected", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const factory = factories();
    const repo = repository(db, factory);
    const firstValue = submission("cod", "COD Lifecycle Customer");
    const first = await create(repo, firstValue, key("cod-lifecycle"));
    const id = await orderId(db, repo, first.reference);
    let current = await repo.contactOrder(id, 0, "Calling", CONTEXT);
    assert.equal(current.status, "contacted"); assert.equal(current.revision, 1);
    await assert.rejects(() => repo.confirmOrder(id, 0, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    current = await repo.confirmOrder(id, 1, undefined, CONTEXT);
    assert.equal(current.status, "confirmed"); assert.equal(current.revision, 2);
    current = await repo.confirmCodCollection(id, 2, "Collected", CONTEXT);
    assert.equal(current.paymentState, "paid"); assert.equal(current.revision, 3);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE order_id = ?").bind(id).first())!.state, "paid");
    current = await repo.completeOrder(id, 3, undefined, CONTEXT);
    assert.equal(current.status, "completed"); assert.equal(current.revision, 4);
    await assert.rejects(() => repo.contactOrder(id, Number.MAX_SAFE_INTEGER, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");

    const secondValue = submission("cod", "Cancellation Customer");
    const second = await create(repo, secondValue, key("cod-cancel"));
    const secondId = await orderId(db, repo, second.reference);
    await repo.contactOrder(secondId, 0, undefined, CONTEXT);
    const cancelled = await repo.cancelOrder(secondId, 1, "Customer cancelled", CONTEXT);
    assert.equal(cancelled.status, "cancelled"); assert.equal(cancelled.paymentState, "pay_on_delivery");
    await assert.rejects(() => repo.confirmCodCollection(secondId, 2, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "invalid_transition");

    const prepaidValue = submission("instapay", "Prepaid Guard Customer");
    const prepaid = await create(repo, prepaidValue, key("prepaid-guard"), quote(prepaidValue));
    const prepaidId = await orderId(db, repo, prepaid.reference);
    await repo.contactOrder(prepaidId, 0, undefined, CONTEXT);
    await assert.rejects(() => repo.confirmOrder(prepaidId, 1, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "invalid_transition");
  } finally { await mf.dispose(); }
});

test("native D1 order CAS rejects a same-timestamp competing revision without an event", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db, factories());
    const value = submission("cod", "CAS Race Customer");
    const created = await create(repo, value, key("cas-race"));
    const id = await orderId(db, repo, created.reference);
    let armRace = false;
    const nativeDb = db as unknown as D1DatabaseLike;
    const racingDb: D1DatabaseLike = {
      prepare: (sql) => db.prepare(sql),
      batch: async (statements) => {
        if (armRace) {
          armRace = false;
          await db.prepare("UPDATE orders SET status = 'contacted', revision = 1, updated_at = ? WHERE id = ?").bind(NOW, id).run();
        }
        return await nativeDb.batch(statements);
      },
    };
    const racingRepo = repository(racingDb, factories());
    armRace = true;
    await assert.rejects(() => racingRepo.contactOrder(id, 0, "stale", CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT status, revision FROM orders WHERE id = ?").bind(id).first())!.revision, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_events WHERE order_id = ? AND event_type = 'order_contacted'").bind(id).first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 idempotency conflicts/expiry and induced COD failure leave no partial writes", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const factory = factories();
    const repo = repository(db, factory);
    const value = submission("cod", "Replay Customer");
    const first = await create(repo, value, key("replay-main"));
    const beforeConflict = await counts(db);
    await assert.rejects(() => create(repo, submission("cod", "Changed Customer"), key("replay-main")), (error: unknown) =>
      (error as { code?: string }).code === "idempotency_conflict");
    assert.deepEqual(await counts(db), beforeConflict);
    const later = NOW + DAY + 1;
    const laterRepo = repository(db, factory, () => later);
    const laterValue = submission("cod", "Replay Customer");
    await assert.rejects(() => create(laterRepo, laterValue, key("replay-main"), quote(laterValue, new Date(later + 300_000).toISOString())),
      (error: unknown) => (error as { code?: string }).code === "idempotency_conflict");
    assert.deepEqual(await counts(db), beforeConflict);

    const faultValue = submission("cod", "Fault Customer");
    const fault = await create(repo, faultValue, key("cod-fault"));
    const faultId = await orderId(db, repo, fault.reference);
    await repo.contactOrder(faultId, 0, undefined, CONTEXT);
    await repo.confirmOrder(faultId, 1, undefined, CONTEXT);
    await db.prepare(`CREATE TRIGGER injected_cod_event_failure
      BEFORE INSERT ON order_events FOR EACH ROW WHEN NEW.event_type = 'cod_collected'
      BEGIN SELECT RAISE(ABORT, 'injected COD event failure'); END;`).run();
    const beforeFault = await counts(db);
    await assert.rejects(() => repo.confirmCodCollection(faultId, 2, undefined, CONTEXT));
    assert.deepEqual(await counts(db), beforeFault);
    assert.equal((await db.prepare("SELECT payment_state, revision FROM orders WHERE id = ?").bind(faultId).first())!.payment_state, "pay_on_delivery");
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(faultId).first())!.revision, 2);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE order_id = ?").bind(faultId).first())!.state, "pay_on_delivery");
    await db.prepare("DROP TRIGGER injected_cod_event_failure").run();
    assert.equal(first.replayed, false);
  } finally { await mf.dispose(); }
});


test("native D1 concurrent same-key order creation writes once and replays the original receipt", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db, factories());
    const value = submission("cod", "Concurrent Customer");
    const verifiedQuote = quote(value);
    const results = await Promise.allSettled([
      create(repo, value, key("concurrent-order"), verifiedQuote),
      create(repo, value, key("concurrent-order"), verifiedQuote),
    ]);
    assert.equal(results.every((result) => result.status === "fulfilled"), true);
    const receipts = results.map((result) => (result as PromiseFulfilledResult<Awaited<ReturnType<typeof create>>>).value);
    assert.equal(receipts.filter((receipt) => !receipt.replayed).length, 1);
    assert.equal(receipts.filter((receipt) => receipt.replayed).length, 1);
    assert.equal(new Set(receipts.map((receipt) => receipt.reference)).size, 1);
    const rows = await counts(db);
    assert.equal(rows.orders, 1); assert.equal(rows.order_lines, 1); assert.equal(rows.payment_attempts, 1);
    assert.equal(rows.order_events, 1); assert.equal(rows.audit_events, 1); assert.equal(rows.idempotency_keys, 1);
  } finally { await mf.dispose(); }
});
