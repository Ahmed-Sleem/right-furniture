import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../../src/parallel/agent-a-d1/binding.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../../src/workflows/p5-validation.js";

const NOW = Date.parse("2027-09-01T09:00:00.000Z");
const products = Array.from({ length: 30 }, (_, index) => ({
  id: `product-${index + 1}`,
  label: `Product ${index + 1}`,
  variants: [{ id: "standard", label: "Standard", unitPricePiastres: 100_000 + index }],
}));
const CONFIG: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test", expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order", publicBodyLimitBytes: 16_384, idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300, orderListMaxLimit: 50, aggregateMaxDays: 31, cardPaymentMode: "disabled",
  catalog: { version: "completion-catalog-v1", deliveryFeePiastres: 100_000, products },
};
type CartInput = { readonly product_id: string; readonly variant_id: string; readonly quantity: number };
const defaultItems = (): CartInput[] => products.map((product) => ({ product_id: product.id, variant_id: "standard", quantity: 1 }));
function rawSubmission(items: readonly CartInput[] = defaultItems()) {
  return {
    quote_token: "q".repeat(32), catalog_version: "completion-catalog-v1", items,
    governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street, Maadi",
    name: "Completion Customer", primary_mobile: "010 1234 5678", email: "completion@example.test",
    spare_mobiles: [], delivery_notes: "Synthetic", payment_method: "cod", turnstile_token: "t".repeat(32),
  };
}
function submission(items: readonly CartInput[] = defaultItems()) {
  return parseP5OrderSubmission(rawSubmission(items));
}
function repository(db: D1DatabaseLike) {
  let ids = 0;
  let references = 0;
  return new D1OrderRepository(db, validateP5WorkflowConfig(CONFIG), {
    now: () => NOW,
    idFactory: () => `70000000-0000-7000-8000-${String(++ids).padStart(12, "0")}`,
    publicReferenceFactory: () => `RF-ORDER-${String(++references).padStart(20, "0")}`,
  });
}
function counting(db: D1DatabaseLike) {
  const stats = { batches: 0, statements: 0, maxBindings: 0, totalBindings: 0 };
  const rawStatements = new WeakMap<D1PreparedStatementLike, D1PreparedStatementLike>();
  const wrap = (statement: D1PreparedStatementLike): D1PreparedStatementLike => {
    const wrapped: D1PreparedStatementLike = {
      bind(...values) {
        stats.maxBindings = Math.max(stats.maxBindings, values.length);
        stats.totalBindings += values.length;
        const bound = statement.bind(...values);
        rawStatements.set(bound, bound);
        return wrap(bound);
      },
      all: () => statement.all(),
      run: () => statement.run(),
    };
    rawStatements.set(wrapped, statement);
    return wrapped;
  };
  const wrapped: D1DatabaseLike = {
    prepare: (sql) => wrap(db.prepare(sql)),
    batch: (statements) => {
      stats.batches += 1;
      stats.statements += statements.length;
      return db.batch(statements.map((statement) => rawStatements.get(statement) ?? statement));
    },
  };
  return { db: wrapped, stats };
}
async function counts(db: D1DatabaseLike) {
  const result: Record<string, number> = {};
  for (const table of ["customers", "orders", "order_lines", "payment_attempts", "order_events", "audit_events", "idempotency_keys"]) {
    const rows = await db.prepare(`SELECT count(*) AS n FROM ${table}`).all<{ n: number }>();
    result[table] = Number(rows.results?.[0]?.n);
  }
  return result;
}

test("native D1 maximum 30-line order stays within batch and parameter budgets", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const counted = counting(db);
    const repo = repository(counted.db);
    const value = submission();
    const verifiedQuote = { catalogVersion: value.catalogVersion, items: value.items, expiresAt: new Date(NOW + 300_000).toISOString() };
    const key = `completion-${"k".repeat(32)}`;
    const requestId = `rf_${"m".repeat(32)}`;
    const first = await repo.createOrder(value, verifiedQuote, key, requestId);
    assert.equal(first.replayed, false);
    assert.equal(counted.stats.batches, 1);
    assert.ok(counted.stats.statements <= 50, JSON.stringify(counted.stats));
    assert.ok(counted.stats.maxBindings <= 100, JSON.stringify(counted.stats));
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_lines").first())!.n, 30);
    const page = await repo.listOrders(10, undefined, undefined, undefined);
    const detail = await repo.getOrder(page.items[0]!.id);
    assert.equal(detail.lines.length, 30);
    assert.equal(detail.totalPiastres, products.reduce((sum, product) => sum + product.variants[0]!.unitPricePiastres, 100_000));
    const replay = await repo.createOrder(value, verifiedQuote, key, requestId);
    assert.deepEqual(replay, { ...first, replayed: true });
    assert.equal((await db.prepare("SELECT count(*) AS n FROM orders").first())!.n, 1);

    const before = await counts(db);
    const tooMany = rawSubmission(Array.from({ length: 31 }, (_, index) => ({
      product_id: `product-${index + 1}`, variant_id: "standard", quantity: 1,
    })));
    await assert.rejects(() => repo.createOrder(tooMany as never, verifiedQuote, `completion-${"x".repeat(32)}`, requestId),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    assert.deepEqual(await counts(db), before);
  } finally { await mf.dispose(); }
});

test("native D1 rejects malformed, stale, and changed verified quotes without writes", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const value = submission();
    const key = `quote-${"k".repeat(32)}`;
    const requestId = `rf_${"n".repeat(32)}`;
    const future = new Date(NOW + 300_000).toISOString();
    const quotes = [
      { catalogVersion: value.catalogVersion, items: value.items, expiresAt: "not-a-date" },
      { catalogVersion: value.catalogVersion, items: value.items, expiresAt: new Date(NOW).toISOString() },
      { catalogVersion: "other-catalog", items: value.items, expiresAt: future },
      { catalogVersion: value.catalogVersion, items: [], expiresAt: future },
    ];
    for (const verifiedQuote of quotes) {
      await assert.rejects(() => repo.createOrder(value, verifiedQuote, key, requestId),
        (error: unknown) => (error as { code?: string }).code === "quote_stale");
    }
    assert.deepEqual(await counts(db), {
      customers: 0, orders: 0, order_lines: 0, payment_attempts: 0, order_events: 0, audit_events: 0, idempotency_keys: 0,
    });
  } finally { await mf.dispose(); }
});
