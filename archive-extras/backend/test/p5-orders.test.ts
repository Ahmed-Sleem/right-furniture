import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP5AdminHandler, createNodeP5PublicHandler } from "../src/adapters/p5-node.js";
import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { handleWorkerP5PublicRequest } from "../src/adapters/p5-worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { createP5PublicRequestHandler } from "../src/workflows/p5-public.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import { acceptingTurnstileVerifier } from "./support/p4-fixtures.js";
import {
  P5_CSRF_TOKEN,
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

function adminRequest(token: string, path: string, body?: unknown, overrides: RequestInit = {}): Request {
  const headers = new Headers(overrides.headers);
  if (!headers.has("Host")) headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost);
  if (!headers.has("Cf-Access-Jwt-Assertion")) headers.set("Cf-Access-Jwt-Assertion", token);
  if (body !== undefined) {
    if (!headers.has("Origin")) headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`);
    if (!headers.has("Sec-Fetch-Site")) headers.set("Sec-Fetch-Site", "same-origin");
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (!headers.has("Cookie")) headers.set("Cookie", `${ADMIN_CSRF_COOKIE}=${P5_CSRF_TOKEN}`);
    if (!headers.has(ADMIN_CSRF_HEADER)) headers.set(ADMIN_CSRF_HEADER, P5_CSRF_TOKEN);
  }
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...overrides,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function issueQuote(handler: (request: Request) => Promise<Response>, body: Record<string, unknown> = p5QuoteBody()): Promise<{
  readonly token: string;
  readonly total: number;
}> {
  const response = await handler(p5PublicRequest(QUOTE_PATH, body));
  assert.equal(response.status, 200);
  const payload = await response.json() as { data: { quote_token: string; total_piastres: number } };
  return { token: payload.data.quote_token, total: payload.data.total_piastres };
}

async function createCodOrder(handler: (request: Request) => Promise<Response>, key = p5Key("order")): Promise<{ readonly reference: string }> {
  const quote = await issueQuote(handler);
  const response = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token), {
    headers: { "Idempotency-Key": key },
  }));
  assert.equal(response.status, 201);
  const payload = await response.json() as { data: { reference: string; status: string; payment_state: string } };
  assert.equal(payload.data.status, "new");
  assert.equal(payload.data.payment_state, "pay_on_delivery");
  return { reference: payload.data.reference };
}

test("P5 validates a reviewed catalog and quotes tax-inclusive integer piastres with one exact delivery fee", async () => {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
  assert.equal(config.catalog.version, "synthetic-catalog-v1");
  assert.equal(config.catalog.deliveryFeePiastres, 100_000);
  assert.throws(
    () => validateP5WorkflowConfig({ ...TEST_P5_WORKFLOW_INPUT, catalog: { ...TEST_P5_WORKFLOW_INPUT.catalog, deliveryFeePiastres: 0 } }),
    /exactly 100000 piastres/,
  );
  assert.throws(
    () => validateP5WorkflowConfig({ ...TEST_P5_WORKFLOW_INPUT, catalog: { ...TEST_P5_WORKFLOW_INPUT.catalog, version: "bad version" } }),
    /catalog version/,
  );

  const store = await createP5SyntheticStore();
  try {
    const handler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: createSyntheticQuoteTokens(),
    });
    const quote = await handler(p5PublicRequest(QUOTE_PATH, p5QuoteBody({
      items: [
        { product_id: "right-sofa", variant_id: "standard", quantity: 2 },
        { product_id: "right-bed", variant_id: "queen", quantity: 1 },
      ],
      subtotal_piastres: 1,
      delivery_fee_piastres: 0,
      total_piastres: 1,
      status: "confirmed",
    })));
    assert.equal(quote.status, 400, "forged browser money/status fields are strict-schema rejected");

    const good = await handler(p5PublicRequest(QUOTE_PATH, p5QuoteBody({
      items: [
        { product_id: "right-sofa", variant_id: "standard", quantity: 2 },
        { product_id: "right-bed", variant_id: "queen", quantity: 1 },
      ],
    })));
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("Cache-Control"), "no-store");
    const payload = await good.json() as { data: { subtotal_piastres: number; delivery_fee_piastres: number; total_piastres: number; tax_included: boolean; currency: string } };
    assert.deepEqual({
      subtotal_piastres: payload.data.subtotal_piastres,
      delivery_fee_piastres: payload.data.delivery_fee_piastres,
      total_piastres: payload.data.total_piastres,
      currency: payload.data.currency,
      tax_included: payload.data.tax_included,
    }, {
      subtotal_piastres: 9_655_000,
      delivery_fee_piastres: 100_000,
      total_piastres: 9_755_000,
      currency: "EGP",
      tax_included: true,
    });

    assert.equal((await handler(p5PublicRequest(QUOTE_PATH, p5QuoteBody({
      items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }, { product_id: "right-sofa", variant_id: "standard", quantity: 1 }],
    })))).status, 400);
    assert.equal((await handler(p5PublicRequest(QUOTE_PATH, p5QuoteBody({
      items: [{ product_id: "not-in-reviewed-catalog", variant_id: "standard", quantity: 1 }],
    })))).status, 422);
  } finally {
    await store.database.close();
  }
});

test("P5 creates only idempotent COD orders with immutable server snapshots and no browser payment authority", async () => {
  const store = await createP5SyntheticStore();
  try {
    const tokens = createSyntheticQuoteTokens();
    const handler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: tokens,
    });
    const quote = await issueQuote(handler);
    const rejectedCard = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token, { payment_method: "card" }), {
      headers: { "Idempotency-Key": p5Key("card-disabled") },
    }));
    assert.equal(rejectedCard.status, 422);
    assert.equal((await store.repository.listOrders(10, undefined, undefined, undefined)).items.length, 0, "disabled payment method creates no order");

    const forged = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token, {
      total_piastres: 1,
      status: "completed",
      payment_state: "paid",
    }), { headers: { "Idempotency-Key": p5Key("forged-money") } }));
    assert.equal(forged.status, 400);

    const created = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token), {
      headers: { "Idempotency-Key": p5Key("created") },
    }));
    assert.equal(created.status, 201);
    const createdPayload = await created.json() as { data: { reference: string; status: string; payment_state: string } };
    assert.equal(JSON.stringify(createdPayload).includes("Synthetic Order Customer"), false);
    assert.deepEqual(createdPayload.data.status, "new");
    assert.deepEqual(createdPayload.data.payment_state, "pay_on_delivery");

    const replay = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token), {
      headers: { "Idempotency-Key": p5Key("created") },
    }));
    assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json() as { data: unknown }).data, createdPayload.data);

    const conflict = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(quote.token, { name: "Changed Name" }), {
      headers: { "Idempotency-Key": p5Key("created") },
    }));
    assert.equal(conflict.status, 409);

    const concurrentQuote = await issueQuote(handler);
    const concurrent = await Promise.all([
      handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(concurrentQuote.token), { headers: { "Idempotency-Key": p5Key("concurrent") } })),
      handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(concurrentQuote.token), { headers: { "Idempotency-Key": p5Key("concurrent") } })),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 201]);
    const concurrentBodies = await Promise.all(concurrent.map(async (response) => await response.json() as { data: { reference: string } }));
    assert.equal(concurrentBodies[0]?.data.reference, concurrentBodies[1]?.data.reference);

    const page = await store.repository.listOrders(10, undefined, undefined, undefined);
    assert.equal(page.items.length, 2);
    const detail = await store.repository.getOrder(page.items[0]!.id);
    assert.equal(detail.totalPiastres, 3_590_000);
    assert.equal(detail.deliveryFeePiastres, 100_000);
    assert.equal(detail.paymentState, "pay_on_delivery");
    assert.deepEqual(detail.contact.spareMobiles, ["+201112345678"]);
    assert.equal(detail.lines[0]?.unitPricePiastres, 3_490_000);

    const laterQuote = await issueQuote(handler);
    assert.equal((await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody(laterQuote.token, {
      name: "Updated Convenience Name",
      email: "new-email@example.test",
      address: "99 Changed Street, Zamalek",
      spare_mobiles: ["012 1234 5678"],
    }), { headers: { "Idempotency-Key": p5Key("same-primary-new-history") } }))).status, 201);
    const customers = await store.repository.listCustomers(10, undefined, undefined);
    assert.equal(customers.items.length, 1, "only the canonical primary mobile auto-merges customers");
    assert.equal(customers.items[0]?.latestName, "Updated Convenience Name");
    const oldest = await store.repository.getOrder(page.items.at(-1)!.id);
    assert.equal(oldest.contact.name, "Synthetic Order Customer", "prior submitted snapshot is immutable");
    assert.equal(oldest.delivery.address, "12 Synthetic Street, Maadi", "prior delivery snapshot is immutable");
  } finally {
    await store.database.close();
  }
});

test("P5 protected workflow requires P3 CSRF/identity, contact-before-confirmation, and explicit COD collection", async () => {
  const store = await createP5SyntheticStore();
  const fixture = await createSyntheticAccessFixture();
  const assertion = await fixture.issueAssertion();
  const logs: unknown[] = [];
  try {
    const publicHandler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: createSyntheticQuoteTokens(),
    });
    await createCodOrder(publicHandler);
    const order = (await store.repository.listOrders(1, undefined, undefined, undefined)).items[0]!;
    const admin = createNodeP5AdminHandler(TEST_ADMIN_SECURITY_INPUT, TEST_P5_WORKFLOW_INPUT, { repository: store.repository }, {
      admin: { assertionVerifier: fixture.verifier, now: () => P5_NOW, onSafeRequestLog: (record) => logs.push(record) },
    });

    const invalidCsrf = await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/contact`, {
      expected_revision: 0,
    }, { headers: { [ADMIN_CSRF_HEADER]: "x".repeat(32) } }));
    assert.equal(invalidCsrf.status, 403);
    assert.equal((await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/confirm`, { expected_revision: 0 }))).status, 422);
    assert.equal((await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/cod/confirm-collected`, {
      expected_revision: 0,
      collection_confirmed: true,
    }))).status, 422, "COD cannot be paid before protected contact/confirmation workflow");

    const contacted = await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/contact`, {
      expected_revision: 0,
      note: "Reached the customer by phone",
    }));
    assert.equal(contacted.status, 200);
    assert.equal((await contacted.json() as { data: { order: { status: string; paymentState: string; revision: number } } }).data.order.status, "contacted");

    const confirmed = await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/confirm`, {
      expected_revision: 1,
      note: "Delivery details confirmed",
    }));
    assert.equal(confirmed.status, 200);
    const confirmedBody = await confirmed.json() as { data: { order: { status: string; paymentState: string; revision: number } } };
    assert.equal(confirmedBody.data.order.status, "confirmed");
    assert.equal(confirmedBody.data.order.paymentState, "pay_on_delivery", "order confirmation does not mark COD paid");

    const paid = await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/cod/confirm-collected`, {
      expected_revision: 2,
      collection_confirmed: true,
      note: "Synthetic collection confirmed",
    }));
    assert.equal(paid.status, 200);
    const paidBody = await paid.json() as { data: { order: { status: string; paymentState: string; revision: number } } };
    assert.equal(paidBody.data.order.status, "confirmed", "collection does not implicitly complete the order");
    assert.equal(paidBody.data.order.paymentState, "paid");

    const completed = await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/complete`, { expected_revision: 3 }));
    assert.equal(completed.status, 200);
    assert.equal((await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/cancel`, {
      expected_revision: 4,
      reason: "Should be forbidden after completion",
    }))).status, 422);
    assert.equal((await admin(adminRequest(assertion, `/api/v1/admin/orders/${order.id}/contact`, { expected_revision: 3 }))).status, 409);

    const detail = await store.repository.getOrder(order.id);
    assert.deepEqual(detail.events.map((event) => event.type), ["order_requested", "order_contacted", "order_confirmed", "cod_collected", "order_completed"]);
    const audit = await store.database.query<{ action: string }>("SELECT action FROM audit_events WHERE entity_type = 'order' ORDER BY created_at, id;");
    assert.deepEqual(audit.rows.map((row) => row.action), ["order_requested", "order_contacted", "order_confirmed", "order_cod_collected", "order_completed"]);
    assert.equal(JSON.stringify(logs).includes(assertion), false);
    assert.equal(JSON.stringify(logs).includes("Synthetic Order Customer"), false);
    assert.equal(JSON.stringify(logs).includes("12 Synthetic Street"), false);
  } finally {
    await store.database.close();
  }
});

test("P5 has bounded protected order/customer/aggregate reads and public routes cannot look up orders", async () => {
  const store = await createP5SyntheticStore();
  const fixture = await createSyntheticAccessFixture();
  const assertion = await fixture.issueAssertion();
  try {
    const publicHandler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: createSyntheticQuoteTokens(),
    });
    await createCodOrder(publicHandler, p5Key("detail-one"));
    await createCodOrder(publicHandler, p5Key("detail-two"));
    const admin = createNodeP5AdminHandler(TEST_ADMIN_SECURITY_INPUT, TEST_P5_WORKFLOW_INPUT, { repository: store.repository }, {
      admin: { assertionVerifier: fixture.verifier, now: () => P5_NOW },
    });
    const orders = await admin(adminRequest(assertion, "/api/v1/admin/orders?limit=1"));
    assert.equal(orders.status, 200);
    const orderPayload = await orders.json() as { data: { orders: readonly { id: string }[]; next_cursor?: string } };
    assert.equal(orderPayload.data.orders.length, 1);
    assert.notEqual(orderPayload.data.next_cursor, undefined);
    assert.equal((await admin(adminRequest(assertion, `/api/v1/admin/orders?limit=1&cursor=${encodeURIComponent(orderPayload.data.next_cursor!)}`))).status, 200);
    assert.equal((await admin(adminRequest(assertion, "/api/v1/admin/orders?limit=99"))).status, 400);

    const customers = await admin(adminRequest(assertion, "/api/v1/admin/customers?query=2010&limit=10"));
    assert.equal(customers.status, 200);
    const customerPayload = await customers.json() as { data: { customers: readonly { id: string }[] } };
    assert.equal(customerPayload.data.customers.length, 1);
    const customer = await admin(adminRequest(assertion, `/api/v1/admin/customers/${customerPayload.data.customers[0]!.id}`));
    assert.equal(customer.status, 200);
    assert.equal((await customer.json() as { data: { customer: { orders: readonly unknown[] } } }).data.customer.orders.length, 2);

    const aggregates = await admin(adminRequest(assertion, "/api/v1/admin/analytics/orders?from=2027-04-15&to=2027-04-15"));
    assert.equal(aggregates.status, 200);
    assert.equal((await admin(adminRequest(assertion, "/api/v1/admin/analytics?from=2027-04-15&to=2027-04-15"))).status, 404, "the former ambiguous analytics path must not dispatch P5 aggregates");
    assert.equal((await admin(adminRequest(assertion, "/api/v1/admin/analytics/workflows?from=2027-04-15&to=2027-04-15"))).status, 404, "P5 must not answer P4 workflow aggregates");
    assert.deepEqual((await aggregates.json() as { data: { order_aggregates: unknown } }).data.order_aggregates, {
      orderCounts: { new: 2, contacted: 0, confirmed: 0, completed: 0, cancelled: 0 },
      requestedTotalPiastres: 7_180_000,
      codCollectedCount: 0,
    });
    assert.equal((await admin(adminRequest(assertion, "/api/v1/admin/analytics/orders?from=2027-01-01&to=2027-04-15"))).status, 400);

    const publicLookup = await publicHandler(new Request(`https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}/api/v1/public/orders/RF-ORDER-00000000000000000001`, {
      method: "GET",
      headers: { Host: TEST_P5_WORKFLOW_INPUT.expectedPublicHost },
    }));
    assert.equal(publicLookup.status, 404);
  } finally {
    await store.database.close();
  }
});

test("P5 Node/Worker seams agree while the default composition safely withholds P5 without an injected bundle", async () => {
  const nodeStore = await createP5SyntheticStore();
  const workerStore = await createP5SyntheticStore();
  try {
    const node = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: nodeStore.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: createSyntheticQuoteTokens(),
    });
    const workerTokens = createSyntheticQuoteTokens();
    const workerRequest = p5PublicRequest(QUOTE_PATH, p5QuoteBody(), { headers: { "X-Request-ID": "rf_p5adapterparity123" } });
    const nodeResponse = await node(workerRequest.clone());
    const workerResponse = await handleWorkerP5PublicRequest(workerRequest.clone(), TEST_P5_WORKFLOW_INPUT, {
      repository: workerStore.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: workerTokens,
    });
    assert.equal(nodeResponse.status, 200);
    assert.equal(workerResponse.status, 200);
    const nodeBody = await nodeResponse.json() as { data: { total_piastres: number; quote_token: string } };
    const workerBody = await workerResponse.json() as { data: { total_piastres: number; quote_token: string } };
    assert.equal(nodeBody.data.total_piastres, workerBody.data.total_piastres);
    assert.match(nodeBody.data.quote_token, /^synthetic_quote_/);
    assert.match(workerBody.data.quote_token, /^synthetic_quote_/);

    const foundation = await handleWorkerFoundationRequest(
      p5PublicRequest(ORDERS_PATH, p5OrderBody("synthetic_quote_0000000000000000000000000000000000000001"), {
        headers: { "Idempotency-Key": p5Key("foundation-unmounted") },
      }),
      TEST_FOUNDATION_CONFIG,
    );
    assert.equal(foundation.status, 503);
  } finally {
    await nodeStore.database.close();
    await workerStore.database.close();
  }
});

test("P5 order quote rejects a stale capability before any order persists", async () => {
  const store = await createP5SyntheticStore();
  try {
    const handler = createP5PublicRequestHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: {
        async issue() { return "synthetic_quote_0000000000000000000000000000000000000001"; },
        async verify() {
          return {
            catalogVersion: TEST_P5_WORKFLOW_INPUT.catalog.version,
            items: [{ productId: "right-sofa", variantId: "standard", quantity: 1 }],
            expiresAt: "2027-04-15T08:59:59.000Z",
          };
        },
      },
    });
    const response = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody("synthetic_quote_0000000000000000000000000000000000000001"), {
      headers: { "Idempotency-Key": p5Key("stale-quote") },
    }));
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: { code: string } }).error.code, "quote_stale");
    assert.equal((await store.repository.listOrders(10, undefined, undefined, undefined)).items.length, 0);
  } finally {
    await store.database.close();
  }
});

test("P5 rejects a malformed verified-quote expiry before any order persists", async () => {
  const store = await createP5SyntheticStore();
  try {
    const handler = createP5PublicRequestHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
      quoteTokens: {
        async issue() { return "synthetic_quote_0000000000000000000000000000000000000001"; },
        async verify() {
          return {
            catalogVersion: TEST_P5_WORKFLOW_INPUT.catalog.version,
            items: [{ productId: "right-sofa", variantId: "standard", quantity: 1 }],
            expiresAt: "not-a-timestamp",
          };
        },
      },
    });
    const response = await handler(p5PublicRequest(ORDERS_PATH, p5OrderBody("synthetic_quote_0000000000000000000000000000000000000001"), {
      headers: { "Idempotency-Key": p5Key("malformed-quote-expiry") },
    }));
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: { code: string } }).error.code, "quote_stale");
    assert.equal((await store.repository.listOrders(10, undefined, undefined, undefined)).items.length, 0);
  } finally {
    await store.database.close();
  }
});
