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
function submission(options: { readonly name?: string; readonly primaryMobile?: string } = {}) {
  const name = options.name ?? "Synthetic Order Customer";
  const primaryMobile = options.primaryMobile ?? "010 1234 5678";
  return parseP5OrderSubmission({
    quote_token: "q".repeat(32), catalog_version: "native-catalog-v1",
    items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }],
    governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street, Maadi",
    name, primary_mobile: primaryMobile,
    email: "synthetic.customer@example.test",
    spare_mobiles: [primaryMobile === "011 1234 5678" ? "012 1234 5678" : "011 1234 5678"],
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

test("native D1 order and customer search, status, keyset pages, and snapshots preserve contract meaning", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const values = [
      submission({ name: "Alpha Customer", primaryMobile: "010 1234 5678" }),
      submission({ name: "Beta Customer", primaryMobile: "011 1234 5678" }),
      submission({ name: "Alpha Second", primaryMobile: "012 1234 5678" }),
    ];
    const receipts = [];
    for (const [index, value] of values.entries()) {
      receipts.push(await repo.createOrder(value, {
        catalogVersion: value.catalogVersion, items: value.items, expiresAt: new Date(NOW + 300_000).toISOString(),
      }, `projection-${index}-${"k".repeat(32)}`, `rf_${"p".repeat(32)}`));
    }
    const firstId = (await repo.listOrders(10, undefined, receipts[0]!.reference, undefined)).items[0]!.id;
    await repo.contactOrder(firstId, 0, undefined, { actorId: "staff:synthetic", requestId: `rf_${"p".repeat(32)}` });

    const pages = [];
    let cursor: string | undefined;
    do {
      const page = await repo.listOrders(1, cursor, undefined, undefined);
      pages.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    assert.equal(pages.length, 3);
    assert.equal(new Set(pages.map((item) => item.id)).size, 3);
    assert.equal((await repo.listOrders(10, undefined, receipts[0]!.reference, undefined)).items.length, 1);
    assert.equal((await repo.listOrders(10, undefined, "2011", undefined)).items[0]!.reference, receipts[1]!.reference);
    assert.deepEqual((await repo.listOrders(10, undefined, undefined, "contacted")).items.map((item) => item.id), [firstId]);

    const customerPages = [];
    cursor = undefined;
    do {
      const page = await repo.listCustomers(1, cursor, undefined);
      customerPages.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    assert.equal(customerPages.length, 3);
    assert.equal(new Set(customerPages.map((item) => item.id)).size, 3);
    assert.equal((await repo.listCustomers(10, undefined, "Alpha")).items.length, 2);
    assert.equal((await repo.listCustomers(10, undefined, "2012")).items.length, 1);
    const beta = (await repo.listCustomers(10, undefined, "2011")).items[0]!;
    const betaDetail = await repo.getCustomer(beta.id);
    assert.equal(betaDetail.orders.length, 1);
    assert.deepEqual(betaDetail.consultations, []);
    const detail = await repo.getOrder(firstId);
    assert.equal(detail.contact.name, "Alpha Customer");
    assert.equal(detail.delivery.governorateCity, "Cairo");
    assert.equal(detail.lines.length, 1);
    assert.equal(detail.events.length, 2);
    assert.equal(detail.eventHistoryTruncated, false);
    await assert.rejects(() => repo.listOrders(10, "not-a-cursor", undefined, undefined), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
  } finally { await mf.dispose(); }
});

test("native D1 detail projections cap event, order, and consultation history without changing snapshots", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const value = submission();
    const receipt = await repo.createOrder(value, {
      catalogVersion: value.catalogVersion, items: value.items, expiresAt: new Date(NOW + 300_000).toISOString(),
    }, `history-${"k".repeat(32)}`, `rf_${"h".repeat(32)}`);
    const orderId = (await repo.listOrders(10, undefined, receipt.reference, undefined)).items[0]!.id;
    const customerId = (await repo.listCustomers(10, undefined, undefined)).items[0]!.id;
    await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 101)
      INSERT INTO orders(
        id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
        revision, created_at, updated_at
      ) SELECT printf('20000000-0000-7000-8000-%012d', i), printf('RF-ORDER-HISTORY-%020d', i), ?, 'new', 'cod',
        'pay_on_delivery', 'native-catalog-v1', 3490000, 100000, 3590000, '{}', '{}', 0, ?, ? FROM n;`
    ).bind(customerId, NOW + 1, NOW + 1).run();
    await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 101)
      INSERT INTO consultation_requests(
        id, public_reference, customer_id, source, product_context, submitted_contact_snapshot,
        lifecycle, revision, created_at, updated_at
      ) SELECT printf('30000000-0000-7000-8000-%012d', i), printf('RF-CALL-HISTORY-%020d', i), ?, 'custom_spaces',
        '{}', '{}', 'requested', 0, ?, ? FROM n;`
    ).bind(customerId, NOW + 1, NOW + 1).run();
    await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
      INSERT INTO order_events(id, order_id, event_type, request_id, created_at)
      SELECT printf('40000000-0000-7000-8000-%012d', i), ?, printf('synthetic_%03d', i),
        'rf_history_request_0001', ? FROM n;`
    ).bind(orderId, NOW + 1).run();

    const customer = await repo.getCustomer(customerId);
    assert.equal(customer.orders.length, 100);
    assert.equal(customer.consultations.length, 100);
    const detail = await repo.getOrder(orderId);
    assert.equal(detail.events.length, 100);
    assert.equal(detail.eventHistoryTruncated, true);
    assert.equal(detail.events[0]?.type, "synthetic_001");
    assert.equal(detail.events.at(-1)?.type, "synthetic_100");
    assert.equal(detail.contact.primaryMobile, "+201012345678");
    assert.equal(detail.delivery.address, "12 Synthetic Street, Maadi");
  } finally { await mf.dispose(); }
});

test("native D1 P5 merges only the canonical customer and preserves every earlier order snapshot", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const firstValue = submission();
    const create = (value: typeof firstValue, key: string, requestId: string) => repo.createOrder(value, {
      catalogVersion: value.catalogVersion, items: value.items, expiresAt: new Date(NOW + 300_000).toISOString(),
    }, key, requestId);
    const first = await create(firstValue, `snapshot-first-${"k".repeat(32)}`, `rf_${"s".repeat(32)}`);
    const firstId = (await repo.listOrders(10, undefined, first.reference, undefined)).items[0]!.id;

    const secondValue = submission({ name: "Updated Convenience Name" });
    const changed = {
      ...secondValue,
      contact: { ...secondValue.contact, email: "new-email@example.test", spareMobiles: ["+201212345678"] },
      delivery: { ...secondValue.delivery, address: "99 Changed Street, Zamalek" },
    };
    const second = await create(changed, `snapshot-second-${"k".repeat(32)}`, `rf_${"t".repeat(32)}`);
    const customers = await repo.listCustomers(10, undefined, undefined);
    assert.equal(customers.items.length, 1);
    assert.equal(customers.items[0]?.latestName, "Updated Convenience Name");
    assert.equal(customers.items[0]?.latestEmail, "new-email@example.test");

    const oldest = await repo.getOrder(firstId);
    assert.equal(oldest.contact.name, "Synthetic Order Customer");
    assert.equal(oldest.contact.email, "synthetic.customer@example.test");
    assert.deepEqual(oldest.contact.spareMobiles, ["+201112345678"]);
    assert.equal(oldest.delivery.address, "12 Synthetic Street, Maadi");
    const latestId = (await repo.listOrders(10, undefined, second.reference, undefined)).items[0]!.id;
    const latest = await repo.getOrder(latestId);
    assert.equal(latest.contact.name, "Updated Convenience Name");
    assert.equal(latest.contact.email, "new-email@example.test");
    assert.deepEqual(latest.contact.spareMobiles, ["+201212345678"]);
    assert.equal(latest.delivery.address, "99 Changed Street, Zamalek");

    await create(submission({ name: "Different Customer", primaryMobile: "011 1234 5678" }),
      `snapshot-third-${"k".repeat(32)}`, `rf_${"u".repeat(32)}`);
    assert.equal((await repo.listCustomers(10, undefined, undefined)).items.length, 2);
    assert.equal((await repo.getOrder(firstId)).contact.name, "Synthetic Order Customer");
  } finally { await mf.dispose(); }
});
