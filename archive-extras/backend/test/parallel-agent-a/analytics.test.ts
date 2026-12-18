/** Real local D1 analytics, bounds, index, and scan-metadata tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";

const DAY = 86_400_000;
const START = Date.parse("2027-07-01T00:00:00.000Z");
const END = START + DAY;
const TOTAL = 3_590_000;
const CONFIG: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test", expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order", publicBodyLimitBytes: 8192, idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300, orderListMaxLimit: 50, aggregateMaxDays: 31, cardPaymentMode: "disabled",
  catalog: { version: "analytics-v1", deliveryFeePiastres: 100_000, products: [
    { id: "right-sofa", label: "RIGHT SOFA", variants: [
      { id: "standard", label: "Standard", unitPricePiastres: 3_490_000 },
    ] }],
  },
};
const AGGREGATE_SQL = `
  SELECT
    COALESCE(SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END), 0) AS new_count,
    COALESCE(SUM(CASE WHEN status = 'contacted' THEN 1 ELSE 0 END), 0) AS contacted_count,
    COALESCE(SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END), 0) AS confirmed_count,
    COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
    COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count,
    COALESCE(SUM(total_piastres), 0) AS requested_total,
    COALESCE(SUM(CASE WHEN payment_method = 'cod' AND payment_state = 'paid' THEN 1 ELSE 0 END), 0) AS cod_count
  FROM orders WHERE created_at >= ? AND created_at < ?;
`;
function id(sequence: number): string {
  return `90000000-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}
async function seedOrder(
  db: Awaited<ReturnType<typeof createD1Fixture>>["db"],
  sequence: number,
  createdAt: number,
  status: "new" | "confirmed" | "completed" | "cancelled",
  method: "cod" | "instapay",
  paymentState: string,
): Promise<void> {
  const customerId = id(sequence * 2), orderId = id(sequence * 2 + 1);
  const mobile = `+20${["10", "11", "12", "15"][(sequence - 1) % 4]}${String(20_000_000 + sequence).padStart(8, "0")}`;
  await db.prepare(`INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
    VALUES (?, ?, 'Analytics Synthetic', ?, ?);`).bind(customerId, mobile, createdAt, createdAt).run();
  await db.prepare(`INSERT INTO orders(
    id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
    subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
    revision, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'analytics-v1', 3490000, 100000, ?, '{}', '{}', 0, ?, ?);`).bind(
    orderId, `RF-ORDER-ANALYTICS-${String(sequence).padStart(8, "0")}`, customerId, status, method, paymentState, TOTAL, createdAt, createdAt,
  ).run();
}

test("native D1 order analytics is fused, bounded, zero-filled, covering, and read-only", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    await seedOrder(db, 1, START, "new", "cod", "pay_on_delivery");
    await seedOrder(db, 2, START + 1000, "confirmed", "cod", "paid");
    await seedOrder(db, 3, END, "cancelled", "instapay", "rejected");
    await seedOrder(db, 4, END + DAY, "completed", "cod", "paid");
    await seedOrder(db, 5, START - DAY, "completed", "cod", "paid");
    const repo = new D1OrderRepository(db, validateP5WorkflowConfig(CONFIG));
    const aggregate = await repo.aggregateOrders(new Date(START), new Date(END));
    assert.deepEqual(aggregate, {
      orderCounts: { new: 1, contacted: 0, confirmed: 1, completed: 0, cancelled: 1 },
      requestedTotalPiastres: TOTAL * 3, codCollectedCount: 1,
    });
    assert.deepEqual(Object.keys(aggregate).sort(), ["codCollectedCount", "orderCounts", "requestedTotalPiastres"]);
    const plan = await db.prepare(`EXPLAIN QUERY PLAN ${AGGREGATE_SQL}`).bind(START, END + DAY).all();
    const detail = plan.results?.map((row) => String(row.detail)).join(" ") ?? "";
    assert.match(detail, /COVERING INDEX orders_analytics_created_at_covering_idx/u);
    const measured = await db.prepare(AGGREGATE_SQL).bind(START, END + DAY).all();
    assert.ok((measured.meta?.rows_read ?? 0) >= 3, `rows_read=${measured.meta?.rows_read}`);
    assert.equal(measured.meta?.rows_written, 0);
    await assert.rejects(() => repo.aggregateOrders(new Date(START + 1), new Date(END)), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.aggregateOrders(new Date(END), new Date(START)), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.aggregateOrders(new Date(START), new Date(START + 31 * DAY)), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
  } finally { await mf.dispose(); }
});
