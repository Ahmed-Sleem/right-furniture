import assert from "node:assert/strict";
import test from "node:test";

import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { validateP7WorkflowConfig } from "../src/workflows/p7-config.js";
import {
  canonicalizeP7PaymobTransactionFixture,
  P7AmbiguousCreateError,
  P7PaymobCallbackVerifier,
  type P7PaymobClient,
  type P7PaymobTransactionCallback,
} from "../src/workflows/p7-paymob.js";
import { P7PaymobRepository } from "../src/workflows/p7-repository.js";
import { createP7PaymobWebhookHandler } from "../src/workflows/p7-webhook.js";
import { P7PaymobHostedCheckoutWorkflow } from "../src/workflows/p7-workflow.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const CALLBACK_KEY = new TextEncoder().encode("synthetic-p7-paymob-hmac-key-material-0000001");
const REQUEST_ID = "rf_0123456789abcdef";
const CONFIG_INPUT = {
  environment: "test" as const,
  credentialEnvironment: "test" as const,
  integrationEnvironment: "test" as const,
  cardIntegrationId: 987654,
  callbackBodyLimitBytes: 4096,
};
const CONFIG = validateP7WorkflowConfig(CONFIG_INPUT);

function copiedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function idSequence(): () => string {
  let next = 0;
  return () => `70000000-0000-7000-8000-${String(++next).padStart(12, "0")}`;
}

async function insertCardOrder(database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>, id: string, reference: string): Promise<void> {
  await database.exec(`
    INSERT INTO customers (id, primary_mobile_e164, latest_name)
    VALUES ('10000000-0000-7000-8000-000000000001', '+201012345678', 'P7 Synthetic Customer');
    INSERT INTO orders (
      id, public_reference, customer_id, payment_method, payment_state, catalog_version,
      subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot
    ) VALUES (
      '${id}', '${reference}', '10000000-0000-7000-8000-000000000001', 'card', 'gateway_initializing', 'p7-synthetic-v1',
      3450000, 100000, 3550000, '{"name":"P7 Synthetic Customer"}'::jsonb, '{"city":"Cairo"}'::jsonb
    );
  `);
}

interface P7Store {
  readonly database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>;
  readonly repository: P7PaymobRepository;
  readonly verifier: P7PaymobCallbackVerifier;
  readonly orderId: string;
}

async function createStore(): Promise<P7Store> {
  const database = await createMigratedSyntheticDatabase();
  const orderId = "20000000-0000-7000-8000-000000000001";
  await insertCardOrder(database, orderId, "RF-P7-CARD-ORDER");
  return {
    database,
    repository: new P7PaymobRepository(pgliteExecutor(database), CONFIG, { now: () => NOW, idFactory: idSequence(), merchantReferenceFactory: () => "RF-CARD-0123456789ABCDEF0123456789ABCDEF" }),
    verifier: new P7PaymobCallbackVerifier(CALLBACK_KEY, "test"),
    orderId,
  };
}

function callback(overrides: Partial<P7PaymobTransactionCallback> = {}): P7PaymobTransactionCallback {
  return {
    amountCents: 3_550_000,
    createdAt: "2026-11-29T12:01:00.000Z",
    currency: "EGP",
    errorOccurred: false,
    hasParentTransaction: false,
    transactionId: "txn_123456",
    integrationId: CONFIG.cardIntegrationId,
    is3dSecure: true,
    isAuth: false,
    isCapture: false,
    isRefunded: false,
    isStandalonePayment: true,
    isVoided: false,
    providerOrderId: "order_123456",
    merchantReference: "RF-CARD-0123456789ABCDEF0123456789ABCDEF",
    owner: "owner_123456",
    pending: false,
    sourceData: { pan: "2346", subType: "", type: "card" },
    success: true,
    ...overrides,
  };
}

function callbackPayload(value: P7PaymobTransactionCallback): Record<string, unknown> {
  return {
    amount_cents: value.amountCents,
    created_at: value.createdAt,
    currency: value.currency,
    error_occured: value.errorOccurred,
    has_parent_transaction: value.hasParentTransaction,
    id: value.transactionId,
    integration_id: value.integrationId,
    is_3d_secure: value.is3dSecure,
    is_auth: value.isAuth,
    is_capture: value.isCapture,
    is_refunded: value.isRefunded,
    is_standalone_payment: value.isStandalonePayment,
    is_voided: value.isVoided,
    order: { id: value.providerOrderId, merchant_order_id: value.merchantReference },
    owner: value.owner,
    pending: value.pending,
    source_data: { pan: value.sourceData.pan, sub_type: value.sourceData.subType, type: value.sourceData.type },
    success: value.success,
  };
}

async function hmac(value: P7PaymobTransactionCallback): Promise<string> {
  const key = await crypto.subtle.importKey("raw", copiedArrayBuffer(CALLBACK_KEY), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const canonical = new TextEncoder().encode(canonicalizeP7PaymobTransactionFixture(value));
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, copiedArrayBuffer(canonical)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const workingClient: P7PaymobClient = {
  async createIntention() {
    return { providerOrderId: "order_123456", providerIntentionId: "intention_123456", continuationUrl: "https://checkout.synthetic-paymob.test/continue" };
  },
  async inquire(input) {
    return { merchantReference: input.merchantReference, providerOrderId: "order_123456", providerIntentionId: "intention_123456", outcome: "pending" };
  },
};

test("P7 validates test/live pairing and creates one local card attempt before only an injected hosted-checkout client", async () => {
  assert.throws(() => validateP7WorkflowConfig({ ...CONFIG_INPUT, credentialEnvironment: "live" }), /environments must match/);
  assert.throws(() => validateP7WorkflowConfig({ ...CONFIG_INPUT, cardIntegrationId: 0 }), /positive safe integer/);
  const store = await createStore();
  let creates = 0;
  try {
    const workflow = new P7PaymobHostedCheckoutWorkflow(store.repository, {
      ...workingClient,
      async createIntention(input) {
        creates += 1;
        const before = await store.database.query<{ state: string; merchant_reference: string }>("SELECT state, merchant_reference FROM payment_attempts;");
        assert.deepEqual(before.rows, [{ state: "gateway_initializing", merchant_reference: input.merchantReference }], "local attempt/reference is committed before client create");
        return await workingClient.createIntention(input);
      },
    }, CONFIG);
    const started = await workflow.start(store.orderId, REQUEST_ID);
    assert.deepEqual(started, { kind: "hosted_checkout", continuationUrl: "https://checkout.synthetic-paymob.test/continue", merchantReference: "RF-CARD-0123456789ABCDEF0123456789ABCDEF" });
    assert.equal(creates, 1);
    const payment = await store.database.query<{ state: string; provider_order_id: string; provider_intention_id: string }>("SELECT state, provider_order_id, provider_intention_id FROM payment_attempts;");
    assert.deepEqual(payment.rows, [{ state: "awaiting_gateway", provider_order_id: "order_123456", provider_intention_id: "intention_123456" }]);
    const order = await store.database.query<{ payment_state: string }>("SELECT payment_state FROM orders;");
    assert.deepEqual(order.rows, [{ payment_state: "awaiting_gateway" }]);
  } finally {
    await store.database.close();
  }
});

test("P7 marks an ambiguous create gateway_unknown, reconciles correlation without payment authority, and never creates a second intention", async () => {
  const store = await createStore();
  let creates = 0;
  try {
    const client: P7PaymobClient = {
      async createIntention() { creates += 1; throw new P7AmbiguousCreateError(); },
      async inquire(input) { return { merchantReference: input.merchantReference, providerOrderId: "order_123456", providerIntentionId: "intention_123456", outcome: "paid" }; },
    };
    const workflow = new P7PaymobHostedCheckoutWorkflow(store.repository, client, CONFIG);
    const start = await workflow.start(store.orderId, REQUEST_ID);
    assert.deepEqual(start, { kind: "recovery_required", merchantReference: "RF-CARD-0123456789ABCDEF0123456789ABCDEF" });
    assert.equal(creates, 1);
    const unknown = await store.repository.getGatewayAttempt("70000000-0000-7000-8000-000000000001");
    assert.equal(unknown.state, "gateway_unknown");
    const reconciled = await workflow.reconcile(unknown, REQUEST_ID);
    assert.equal(reconciled.state, "awaiting_gateway", "inquiry only binds/reopens callback correlation and cannot mark paid");
    assert.equal(creates, 1, "no blind second intention is attempted");
  } finally {
    await store.database.close();
  }
});

test("P7 accepts only strict SHA-512-HMAC/correlated callback fixtures, records replay safely, and return/foundation routes have no card authority", async () => {
  const store = await createStore();
  try {
    const workflow = new P7PaymobHostedCheckoutWorkflow(store.repository, workingClient, CONFIG);
    await workflow.start(store.orderId, REQUEST_ID);
    const handler = createP7PaymobWebhookHandler(CONFIG, store.verifier, store.repository);
    const event = callback();
    const good = await handler(new Request(`https://synthetic-provider.test/api/v1/webhooks/paymob?hmac=${await hmac(event)}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Request-ID": REQUEST_ID }, body: JSON.stringify(callbackPayload(event)),
    }));
    assert.equal(good.status, 200);
    assert.deepEqual(await good.json(), { data: { accepted: true, replayed: false }, request_id: REQUEST_ID });
    assert.deepEqual((await store.database.query<{ payment_state: string }>("SELECT payment_state FROM orders;")).rows, [{ payment_state: "paid" }]);
    const replay = await handler(new Request(`https://synthetic-provider.test/api/v1/webhooks/paymob?hmac=${await hmac(event)}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Request-ID": REQUEST_ID }, body: JSON.stringify(callbackPayload(event)),
    }));
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), { data: { accepted: false, replayed: true }, request_id: REQUEST_ID });
    const spoofedReturn = await handleWorkerFoundationRequest(new Request("https://www.synthetic-shop.test/api/v1/public/paymob/return?success=true"), TEST_FOUNDATION_CONFIG);
    const foundationWebhook = await handleWorkerFoundationRequest(new Request("https://www.synthetic-shop.test/api/v1/webhooks/paymob", { method: "POST" }), TEST_FOUNDATION_CONFIG);
    assert.equal(spoofedReturn.status, 404, "a browser return has no mounted payment authority");
    assert.equal(foundationWebhook.status, 404, "the local callback seam remains unmounted from foundation Worker");
  } finally {
    await store.database.close();
  }
});

test("P7 rejects altered HMAC, duplicate HMAC parameters, malformed shapes, and exact-correlation mutations without ever marking paid", async () => {
  const store = await createStore();
  try {
    await new P7PaymobHostedCheckoutWorkflow(store.repository, workingClient, CONFIG).start(store.orderId, REQUEST_ID);
    const handler = createP7PaymobWebhookHandler(CONFIG, store.verifier, store.repository);
    const event = callback();
    const signature = await hmac(event);
    const send = async (url: string, body: unknown) => await handler(new Request(url, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Request-ID": REQUEST_ID }, body: JSON.stringify(body),
    }));

    assert.equal((await send("https://synthetic-provider.test/callback?hmac=" + "0".repeat(128), callbackPayload(event))).status, 401);
    assert.equal((await send(`https://synthetic-provider.test/callback?hmac=${signature}&hmac=${signature}`, callbackPayload(event))).status, 401);
    assert.equal((await send(`https://synthetic-provider.test/callback?hmac=${signature}`, { ...callbackPayload(event), unexpected: true })).status, 401);

    for (const mutated of [
      callback({ transactionId: "txn_wrong_amount", amountCents: 1 }),
      callback({ transactionId: "txn_wrong_currency", currency: "USD" }),
      callback({ transactionId: "txn_wrong_integration", integrationId: 987655 }),
      callback({ transactionId: "txn_wrong_order", providerOrderId: "order_other" }),
      callback({ transactionId: "txn_wrong_reference", merchantReference: "RF-CARD-FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF" }),
    ]) {
      const rejected = await send(`https://synthetic-provider.test/callback?hmac=${await hmac(mutated)}`, callbackPayload(mutated));
      assert.deepEqual(await rejected.json(), { data: { accepted: false, replayed: false }, request_id: REQUEST_ID });
    }
    assert.deepEqual((await store.database.query<{ payment_state: string }>("SELECT payment_state FROM orders;")).rows, [{ payment_state: "awaiting_gateway" }]);
    const callbackRecords = await store.database.query<{ hmac_verified: boolean; decision_code: string; serialized: string }>(`
      SELECT hmac_verified, decision_code, row_to_json(payment_provider_callbacks)::text AS serialized
      FROM payment_provider_callbacks ORDER BY created_at, id;
    `);
    assert.equal(callbackRecords.rows.some((row) => row.hmac_verified === false), true);
    assert.equal(callbackRecords.rows.filter((row) => row.decision_code === "correlation_rejected").length, 5);
    assert.equal(callbackRecords.rows.some((row) => row.serialized.includes("2346") || row.serialized.includes("owner_123456")), false, "raw callback/card-derived data is never persisted");
  } finally {
    await store.database.close();
  }
});

test("P7 maps pending, failed, expired-fixture, void, and refund outcomes through legal callback-only states", async () => {
  const cases: ReadonlyArray<{ readonly name: string; readonly event: P7PaymobTransactionCallback; readonly expected: string; readonly resolver?: () => "expired" }> = [
    { name: "pending", event: callback({ transactionId: "txn_pending", pending: true, success: false }), expected: "awaiting_gateway" },
    { name: "failed", event: callback({ transactionId: "txn_failed", errorOccurred: true, success: false }), expected: "failed" },
    { name: "expired fixture", event: callback({ transactionId: "txn_expired", errorOccurred: true, success: false }), expected: "expired", resolver: () => "expired" },
    { name: "void", event: callback({ transactionId: "txn_void", isVoided: true, success: false }), expected: "voided" },
  ];
  for (const item of cases) {
    const store = await createStore();
    try {
      await new P7PaymobHostedCheckoutWorkflow(store.repository, workingClient, CONFIG).start(store.orderId, REQUEST_ID);
      const verifier = item.resolver === undefined ? store.verifier : new P7PaymobCallbackVerifier(CALLBACK_KEY, "test", item.resolver);
      const response = await createP7PaymobWebhookHandler(CONFIG, verifier, store.repository)(new Request(`https://synthetic-provider.test/callback?hmac=${await hmac(item.event)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(callbackPayload(item.event)),
      }));
      assert.equal(response.status, 200, item.name);
      assert.deepEqual((await store.database.query<{ payment_state: string }>("SELECT payment_state FROM orders;")).rows, [{ payment_state: item.expected }], item.name);
    } finally {
      await store.database.close();
    }
  }

  const refunded = await createStore();
  try {
    await new P7PaymobHostedCheckoutWorkflow(refunded.repository, workingClient, CONFIG).start(refunded.orderId, REQUEST_ID);
    const handler = createP7PaymobWebhookHandler(CONFIG, refunded.verifier, refunded.repository);
    const paid = callback({ transactionId: "txn_purchase" });
    const refund = callback({ transactionId: "txn_refund", isRefunded: true, success: false });
    assert.equal((await handler(new Request(`https://synthetic-provider.test/callback?hmac=${await hmac(paid)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(callbackPayload(paid)) }))).status, 200);
    assert.equal((await handler(new Request(`https://synthetic-provider.test/callback?hmac=${await hmac(refund)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(callbackPayload(refund)) }))).status, 200);
    assert.deepEqual((await refunded.database.query<{ payment_state: string; provider_transaction_id: string }>(`
      SELECT o.payment_state, a.provider_transaction_id FROM orders o JOIN payment_attempts a ON a.order_id = o.id;
    `)).rows, [{ payment_state: "refunded", provider_transaction_id: "txn_purchase" }], "the original purchase transaction stays correlated while refund callback has its own dedupe identity");
  } finally {
    await refunded.database.close();
  }
});

test("P7 SQL transition guard permits unknown recovery only to awaiting gateway or failed", async () => {
  const store = await createStore();
  try {
    await new P7PaymobHostedCheckoutWorkflow(store.repository, { ...workingClient, async createIntention() { throw new P7AmbiguousCreateError(); } }, CONFIG).start(store.orderId, REQUEST_ID);
    await assert.rejects(() => store.database.exec("UPDATE payment_attempts SET state = 'paid' WHERE method = 'card';"), /illegal payment transition: gateway_unknown -> paid/);
    await assert.rejects(() => store.database.exec("UPDATE payment_attempts SET state = 'expired' WHERE method = 'card';"), /illegal payment transition: gateway_unknown -> expired/);
    await assert.rejects(() => store.database.exec(`
      INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, merchant_reference)
      VALUES ('30000000-0000-7000-8000-000000000099', '${store.orderId}', 'card', 3550000, 'gateway_initializing', 'RF-CARD-99999999999999999999999999999999');
    `), /duplicate key value violates unique constraint/);
    await store.database.exec("UPDATE payment_attempts SET state = 'failed' WHERE method = 'card';");
  } finally {
    await store.database.close();
  }
});
