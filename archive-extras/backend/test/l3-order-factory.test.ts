import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP5PublicHandler } from "../src/adapters/p5-node.js";
import { pgliteExecutor, createMigratedSyntheticDatabase } from "./support/pglite.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import {
  L3_CATALOGUE_VERSION,
  l3CatalogueConfigInput,
} from "../src/workflows/l3-catalog.js";
import { acceptingTurnstileVerifier } from "./support/p4-fixtures.js";
import {
  P5_NOW,
  TEST_P5_WORKFLOW_INPUT,
  createP5SyntheticStore,
  createSyntheticQuoteTokens,
  p5Key,
  p5OrderBody,
  p5PublicRequest,
  p5QuoteBody,
} from "./support/p5-fixtures.js";

const QUOTE_PATH = "/api/v1/public/checkout/quote";
const ORDERS_PATH = "/api/v1/public/orders";

const L3_WORKFLOW_INPUT = {
  ...TEST_P5_WORKFLOW_INPUT,
  catalog: l3CatalogueConfigInput(),
};

async function issueL3Quote(
  handler: (request: Request) => Promise<Response>,
  items: readonly { readonly product_id: string; readonly variant_id: string; readonly quantity: number }[],
): Promise<string> {
  const response = await handler(p5PublicRequest(QUOTE_PATH, p5QuoteBody({ items })));
  assert.equal(response.status, 200);
  return (await response.json() as { data: { quote_token: string } }).data.quote_token;
}

function l3OrderBody(quoteToken: string, paymentMethod: "cod" | "instapay" | "card", items: unknown): Record<string, unknown> {
  return p5OrderBody(quoteToken, {
    catalog_version: L3_CATALOGUE_VERSION,
    payment_method: paymentMethod,
    items,
  });
}

test("L3 factory atomically creates one authoritative COD or InstaPay attempt and rejects disabled card before persistence", async () => {
  for (const cardPaymentMode of [undefined, "test", "live", "enabled"]) {
    assert.throws(() => validateP5WorkflowConfig({
      ...L3_WORKFLOW_INPUT, cardPaymentMode,
    } as unknown as typeof L3_WORKFLOW_INPUT), /cardPaymentMode must remain disabled/);
  }
  const store = await createP5SyntheticStore(L3_WORKFLOW_INPUT);
  const handler = createNodeP5PublicHandler(L3_WORKFLOW_INPUT, {
    repository: store.repository,
    turnstileVerifier: acceptingTurnstileVerifier,
    quoteTokens: createSyntheticQuoteTokens(),
  });
  const codItems = [{ product_id: "right-bed", variant_id: "queen", quantity: 2 }] as const;
  const instapayItems = [{ product_id: "drobe-3", variant_id: "180cm", quantity: 1 }] as const;
  try {
    const codQuote = await issueL3Quote(handler, codItems);
    const cod = await handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(codQuote, "cod", codItems), {
      headers: { "Idempotency-Key": p5Key("l3-cod") },
    }));
    assert.equal(cod.status, 201);
    assert.deepEqual((await cod.json() as { data: { status: string; payment_state: string } }).data, {
      status: "new",
      payment_state: "pay_on_delivery",
      reference: "RF-ORDER-00000000000000000001",
    });

    const instapayQuote = await issueL3Quote(handler, instapayItems);
    const instapayRequest = () => handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(instapayQuote, "instapay", instapayItems), {
      headers: { "Idempotency-Key": p5Key("l3-instapay") },
    }));
    const instapay = await instapayRequest();
    assert.equal(instapay.status, 201);
    const instapayReceipt = (await instapay.json() as { data: { reference: string; status: string; payment_state: string } }).data;
    assert.deepEqual(Object.keys(instapayReceipt).sort(), ["payment_state", "reference", "status"]);
    assert.equal(instapayReceipt.status, "new");
    assert.equal(instapayReceipt.payment_state, "awaiting_proof");
    assert.equal(JSON.stringify(instapayReceipt).includes("Synthetic Order Customer"), false);

    const instapayReplay = await instapayRequest();
    assert.equal(instapayReplay.status, 200);
    assert.deepEqual((await instapayReplay.json() as { data: unknown }).data, instapayReceipt);

    const changedPaymentMethod = await handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(instapayQuote, "cod", instapayItems), {
      headers: { "Idempotency-Key": p5Key("l3-instapay") },
    }));
    assert.equal(changedPaymentMethod.status, 409, "an idempotency replay cannot switch payment method");

    const cardQuote = await issueL3Quote(handler, codItems);
    const card = await handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(cardQuote, "card", codItems), {
      headers: { "Idempotency-Key": p5Key("l3-card-disabled") },
    }));
    assert.equal(card.status, 422);
    assert.equal((await card.json() as { error: { code: string } }).error.code, "payment_method_unavailable");

    const forgedBrowserMoney = await handler(p5PublicRequest(ORDERS_PATH, {
      ...l3OrderBody(codQuote, "cod", codItems),
      unit_price_piastres: 1,
      delivery_fee_piastres: 0,
      total_piastres: 1,
    }, { headers: { "Idempotency-Key": p5Key("l3-forged-money") } }));
    assert.equal(forgedBrowserMoney.status, 400, "browser price, fee, and total fields are not part of the order contract");

    const invalidVersionQuote = await issueL3Quote(handler, codItems);
    const forgedVersion = await handler(p5PublicRequest(ORDERS_PATH, {
      ...l3OrderBody(invalidVersionQuote, "cod", codItems),
      catalog_version: "browser-forged-catalog-v999",
    }, { headers: { "Idempotency-Key": p5Key("l3-forged-version-two") } }));
    assert.equal(forgedVersion.status, 409);
    assert.equal((await forgedVersion.json() as { error: { code: string } }).error.code, "quote_stale");

    const concurrentQuote = await issueL3Quote(handler, instapayItems);
    const concurrent = await Promise.all([
      handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(concurrentQuote, "instapay", instapayItems), { headers: { "Idempotency-Key": p5Key("l3-concurrent") } })),
      handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(concurrentQuote, "instapay", instapayItems), { headers: { "Idempotency-Key": p5Key("l3-concurrent") } })),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 201]);
    const concurrentReceipts = await Promise.all(concurrent.map(async (response) => (await response.json() as { data: { reference: string; payment_state: string } }).data));
    assert.equal(concurrentReceipts[0]?.reference, concurrentReceipts[1]?.reference);
    assert.equal(concurrentReceipts[0]?.payment_state, "awaiting_proof");

    const mixedMethodReplays = await Promise.all([
      handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(concurrentQuote, "instapay", instapayItems), { headers: { "Idempotency-Key": p5Key("l3-concurrent") } })),
      handler(p5PublicRequest(ORDERS_PATH, l3OrderBody(concurrentQuote, "cod", instapayItems), { headers: { "Idempotency-Key": p5Key("l3-concurrent") } })),
    ]);
    assert.deepEqual(mixedMethodReplays.map((response) => response.status).sort(), [200, 409]);

    const attempts = await store.database.query<{ method: string; state: string; amount_piastres: number | string }>(`
      SELECT method, state, amount_piastres FROM payment_attempts ORDER BY created_at, id;
    `);
    assert.deepEqual(attempts.rows.map((attempt) => ({ ...attempt, amount_piastres: Number(attempt.amount_piastres) })), [
      { method: "cod", state: "pay_on_delivery", amount_piastres: 5_450_000 },
      { method: "instapay", state: "awaiting_proof", amount_piastres: 3_100_000 },
      { method: "instapay", state: "awaiting_proof", amount_piastres: 3_100_000 },
    ]);
    for (const table of ["orders", "order_lines", "order_events", "audit_events", "idempotency_keys"]) {
      const count = await store.database.query<{ count: number | string }>(`SELECT count(*) AS count FROM ${table};`);
      assert.equal(Number(count.rows[0]?.count), 3, `${table} has no disabled-card, forged-input, or replay writes`);
    }
    const snapshots = await store.database.query<{ payment_state: string; total_piastres: string | number; unit_price_piastres: string | number; catalog_version: string }>(`
      SELECT orders.payment_state, orders.total_piastres, order_lines.unit_price_piastres, orders.catalog_version
      FROM orders JOIN order_lines ON order_lines.order_id = orders.id ORDER BY orders.id;
    `);
    assert.equal(snapshots.rows.every((row) => row.catalog_version === L3_CATALOGUE_VERSION), true);
    assert.equal(Number(snapshots.rows[0]?.unit_price_piastres), 2_675_000);
    assert.equal(Number(snapshots.rows[0]?.total_piastres), 5_450_000);
    const oneAttemptPerOrder = await store.database.query<{ order_id: string; attempts: number | string }>(`
      SELECT order_id, count(*) AS attempts FROM payment_attempts GROUP BY order_id;
    `);
    assert.equal(oneAttemptPerOrder.rows.length, 3);
    assert.equal(oneAttemptPerOrder.rows.every((row) => Number(row.attempts) === 1), true);
  } finally {
    await store.database.close();
  }
});

test("L3 factory rolls back customer, order, attempt, evidence, and idempotency writes after late line and audit failures", async () => {
  const database = await createMigratedSyntheticDatabase();
  const ids = [
    "30000000-0000-7000-8000-000000000001", // order
    "30000000-0000-7000-8000-000000000002", // idempotency claim
    "30000000-0000-7000-8000-000000000003", // customer
    "30000000-0000-7000-8000-000000000004", // first line
    "30000000-0000-7000-8000-000000000004", // duplicate second line, intentionally late
  ];
  let cursor = 0;
  const repository = new P5OrderRepository(
    pgliteExecutor(database),
    validateP5WorkflowConfig(L3_WORKFLOW_INPUT),
    {
      now: () => P5_NOW,
      idFactory: () => ids[cursor++] ?? "30000000-0000-7000-8000-000000000099",
      publicReferenceFactory: () => "RF-ORDER-L3-ROLLBACK",
    },
  );
  const items = [
    { productId: "right-bed", variantId: "queen", quantity: 1 },
    { productId: "tri", variantId: "standard", quantity: 1 },
  ] as const;
  try {
    const create = () => repository.createOrder({
      items,
      quoteToken: "x".repeat(32),
      catalogVersion: L3_CATALOGUE_VERSION,
      contact: {
        name: "Synthetic Rollback Customer",
        primaryMobile: "+201012345678",
        email: "rollback@example.test",
        spareMobiles: [],
      },
      delivery: { governorateCity: "Cairo", district: "Maadi", address: "1 Synthetic Rollback Street" },
      paymentMethod: "instapay",
      turnstileToken: "t".repeat(20),
    }, {
      catalogVersion: L3_CATALOGUE_VERSION,
      items,
      expiresAt: new Date(P5_NOW + 300_000).toISOString(),
    }, p5Key("l3-rollback"), "rf_l3_rollback");
    await assert.rejects(create, /duplicate key/i);
    assert.equal(cursor, 5, "failure occurs at the second line insert, not an earlier validation guard");

    cursor = 0;
    ids[4] = "30000000-0000-7000-8000-000000000005";
    // Synthetic-only fault after lines, attempt, and event have all been inserted.
    await database.exec(`
      CREATE FUNCTION l3_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic late audit failure'; END; $$;
      CREATE TRIGGER l3_fail_audit BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION l3_fail_audit();
    `);
    await assert.rejects(create, /synthetic late audit failure/);
    assert.ok(cursor >= 8, "the audit failure is reached after attempt and event insertion");

    for (const table of ["customers", "orders", "order_lines", "payment_attempts", "order_events", "audit_events", "idempotency_keys"]) {
      const count = await database.query<{ count: number | string }>(`SELECT count(*) AS count FROM ${table};`);
      assert.equal(Number(count.rows[0]?.count), 0, `${table} is rolled back with the failed order`);
    }
  } finally {
    await database.close();
  }
});
