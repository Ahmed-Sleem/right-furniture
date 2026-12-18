/** Real local Miniflare/D1 tests for native Agent A order commands. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture, duplicateRows } from "../support/d1.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import type { D1DatabaseLike } from "../../src/parallel/agent-a-d1/binding.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../../src/workflows/p5-validation.js";

const NOW = Date.parse("2027-04-15T09:00:00.000Z");
const CONFIG_INPUT: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test",
  expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order",
  publicBodyLimitBytes: 8192,
  idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300,
  orderListMaxLimit: 50,
  aggregateMaxDays: 31,
  cardPaymentMode: "disabled",
  catalog: {
    version: "native-catalog-v1", deliveryFeePiastres: 100_000,
    products: [{ id: "right-sofa", label: "RIGHT SOFA", variants: [
      { id: "standard", label: "Standard", unitPricePiastres: 3_490_000 },
    ] }],
  },
};

function sequenceFactory(): () => string {
  let sequence = 0;
  return () => `10000000-0000-7000-8000-${String(++sequence).padStart(12, "0")}`;
}
function referenceFactory(): () => string {
  let sequence = 0;
  return () => `RF-ORDER-${String(++sequence).padStart(20, "0")}`;
}
function submission() {
  return parseP5OrderSubmission({
    quote_token: "q".repeat(32), catalog_version: "native-catalog-v1",
    items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }],
    governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street, Maadi",
    name: "Synthetic Order Customer", primary_mobile: "010 1234 5678",
    email: "synthetic.customer@example.test", spare_mobiles: ["011 1234 5678"],
    delivery_notes: "Please contact before arrival.", payment_method: "cod",
    turnstile_token: "t".repeat(32),
  });
}
function repository(db: D1DatabaseLike) {
  return new D1OrderRepository(db, validateP5WorkflowConfig(CONFIG_INPUT), {
    now: () => NOW, idFactory: sequenceFactory(), publicReferenceFactory: referenceFactory(),
    transferCodeFactory: () => "RF-23456789ABCD",
  });
}

test("native D1 creates one atomic order and returns the original exact replay", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const value = submission();
    const verifiedQuote = {
      catalogVersion: CONFIG_INPUT.catalog.version, items: value.items,
      expiresAt: new Date(NOW + 300_000).toISOString(),
    };
    const key = `native-order-${"k".repeat(32)}`;
    const requestId = `rf_${"a".repeat(32)}`;
    const first = await repo.createOrder(value, verifiedQuote, key, requestId);
    assert.equal(first.replayed, false);
    assert.equal(first.status, "new");
    assert.equal(first.paymentState, "pay_on_delivery");
    assert.equal((await db.prepare("SELECT count(*) AS n FROM orders").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_lines").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM payment_attempts").first())!.n, 1);
    const replay = await repo.createOrder(value, verifiedQuote, key, requestId);
    assert.deepEqual(replay, { ...first, replayed: true });
    assert.equal((await db.prepare("SELECT count(*) AS n FROM orders").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_events").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM idempotency_keys").first())!.n, 1);
    const page = await repo.listOrders(10, undefined, undefined, undefined);
    assert.equal(page.items.length, 1);
    const detail = await repo.getOrder(page.items[0]!.id);
    assert.equal(detail.reference, first.reference);
    assert.equal(detail.totalPiastres, 3_590_000);
    assert.equal(detail.lines.length, 1);
  } finally {
    await mf.dispose();
  }
});

test("native D1 quote rejects malformed server-owned catalogue and unsafe totals", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const valid = validateP5WorkflowConfig(CONFIG_INPUT);
    const value = submission();
    const input = { items: value.items, delivery: value.delivery };
    const badFee = { ...valid, catalog: { ...valid.catalog, deliveryFeePiastres: 99_999 } } as never;
    const badFeeRepo = new D1OrderRepository(db, badFee, { now: () => NOW });
    assert.throws(() => badFeeRepo.quote(input), (error: unknown) =>
      (error as { code?: string }).code === "service_unavailable");
    const line = [...valid.catalog.lines.values()][0]!;
    const badPrice = {
      ...valid,
      catalog: { ...valid.catalog, lines: new Map([[`${line.productId}:${line.variantId}`,
        { ...line, unitPricePiastres: Number.MAX_SAFE_INTEGER }]]) },
    } as never;
    const badPriceRepo = new D1OrderRepository(db, badPrice, { now: () => NOW });
    assert.throws(() => badPriceRepo.quote(input), (error: unknown) =>
      (error as { code?: string }).code === "service_unavailable");
  } finally { await mf.dispose(); }
});

test("native D1 rejects malformed inputs and ambiguous primary-key results without writes", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const value = submission();
    const verifiedQuote = {
      catalogVersion: CONFIG_INPUT.catalog.version, items: value.items,
      expiresAt: new Date(NOW + 300_000).toISOString(),
    };
    const requestId = `rf_${"d".repeat(32)}`;
    assert.throws(() => repo.quote({ items: [null], delivery: value.delivery } as never), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.createOrder({ ...value, items: [null] } as never, verifiedQuote, `bad-order-${"k".repeat(32)}`, requestId),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.createOrder(value, null as never, `bad-quote-${"k".repeat(32)}`, requestId),
      (error: unknown) => (error as { code?: string }).code === "quote_stale");
    const invalidReadInputs: Array<() => Promise<unknown>> = [
      () => repo.listOrders(10, null as never, undefined, undefined),
      () => repo.listOrders(10, undefined, {} as never, undefined),
      () => repo.listCustomers(10, null as never, undefined),
      () => repo.listCustomers(10, undefined, [] as never),
    ];
    for (const read of invalidReadInputs) {
      await assert.rejects(read, (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    }
    assert.equal((await db.prepare("SELECT count(*) AS n FROM orders").first())!.n, 0);

    const first = await repo.createOrder(value, verifiedQuote, `valid-order-${"k".repeat(32)}`, requestId);
    const page = await repo.listOrders(10, undefined, undefined, undefined);
    const customers = await repo.listCustomers(10, undefined, undefined);
    const ambiguous = new D1OrderRepository(duplicateRows(db), validateP5WorkflowConfig(CONFIG_INPUT));
    await assert.rejects(() => ambiguous.getOrder(page.items[0]!.id), (error: unknown) =>
      (error as { name?: string }).name === "D1ServiceUnavailableError");
    await assert.rejects(() => ambiguous.getCustomer(customers.items[0]!.id), (error: unknown) =>
      (error as { name?: string }).name === "D1ServiceUnavailableError");
    assert.equal(first.replayed, false);
  } finally { await mf.dispose(); }
});
