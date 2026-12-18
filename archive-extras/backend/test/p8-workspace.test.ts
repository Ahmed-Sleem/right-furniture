import assert from "node:assert/strict";
import test from "node:test";

import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { assertP8RouteManifestIsUnactivated } from "../src/routes.js";
import { p8AdminCommandRequest, p8AdminReadRequest, P8AdminClient } from "../src/workspace/p8-admin-client.js";
import { p8PublicReceiptMessage, P8PublicFlowClient, p8PublicReceipt, p8PublicRequest } from "../src/workspace/p8-public-flow.js";
import { renderP8ReadOnlyPaymentStatus, renderP8WorkspaceScreen, type P8WorkspaceScreen } from "../src/workspace/p8-workspace.js";
import { assertP8OffsetTimestamp, P8_READ_ONLY_PAYMENT_STATES, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport } from "../src/workspace/p8-contract.js";

const ID = "20000000-0000-7000-8000-000000000001";
const OTHER_ID = "20000000-0000-7000-8000-000000000002";
const CSRF = "x".repeat(32);
const IDEMPOTENCY = "k".repeat(32);

class CaptureTransport implements P8SameOriginTransport {
  public readonly requests: P8HttpRequest[] = [];
  public constructor(private readonly response: P8HttpResponse = { status: 200, data: {} }) {}
  public async send(request: P8HttpRequest): Promise<P8HttpResponse> {
    this.requests.push(request);
    return this.response;
  }
}

test("P8 protected workspace renders only allowed operational views, safe text, accessible focus, and read-only payment states", () => {
  const screens: readonly P8WorkspaceScreen[] = [
    { view: "orders", state: "loading" },
    { view: "customers", state: "empty" },
    { view: "consultations", state: "error" },
    { view: "subscribers", state: "conflict" },
    { view: "analytics", state: "denied" },
  ];
  for (const screen of screens) {
    const markup = renderP8WorkspaceScreen(screen);
    assert.match(markup, /data-rf-workspace="local-unmounted"/);
    assert.match(markup, /aria-label="Protected workspace"/);
    assert.match(markup, /Skip navigation/);
    assert.match(markup, /id="rf-workspace-content" tabindex="-1"/);
    assert.match(markup, /role="status" aria-live="polite"/);
    assert.doesNotMatch(markup, /Products|Inventory|Users|Roles|Settings|Secrets|Card refund|Sample customer/iu);
  }
  const escaped = renderP8WorkspaceScreen({ view: "orders", state: "ready", message: "<unsafe>" });
  assert.match(escaped, /&lt;unsafe&gt;/);
  assert.doesNotMatch(escaped, /(?<!&lt;)<unsafe>/u);
  assert.deepEqual(P8_READ_ONLY_PAYMENT_STATES, [
    "pay_on_delivery", "awaiting_proof", "proof_reserved", "awaiting_manual_check", "paid", "rejected",
    "gateway_initializing", "awaiting_gateway", "gateway_unknown", "failed", "expired", "voided", "refunded",
  ]);
  for (const state of P8_READ_ONLY_PAYMENT_STATES) {
    const payment = renderP8ReadOnlyPaymentStatus(state);
    assert.match(payment, /data-rf-payment-status="read-only"/);
    assert.doesNotMatch(payment, /<button|<form|onclick=/iu, `P8 must only display ${state}; it cannot expose a payment control`);
  }
  assert.match(renderP8ReadOnlyPaymentStatus("awaiting_manual_check"), /manual payment review/);
  assert.match(renderP8ReadOnlyPaymentStatus("paid"), /authorized server workflow/);
  assert.match(renderP8ReadOnlyPaymentStatus("refunded"), /refunded/);
});

test("P8 maps only current P4–P6 protected reads and commands to bounded same-origin CSRF/revision contracts", async () => {
  assert.deepEqual(p8AdminReadRequest({ kind: "orders", limit: 20, query: "RF order", status: "new" }), {
    method: "GET",
    path: "/api/v1/admin/orders?limit=20&query=RF+order&status=new",
    headers: { "Cache-Control": "no-store" },
  });
  assert.deepEqual(p8AdminReadRequest({ kind: "subscriber_csv", from: "2027-03-01", to: "2027-03-15", source: "site_newsletter" }), {
    method: "GET",
    path: "/api/v1/admin/subscribers/export.csv?from=2027-03-01&to=2027-03-15&source=site_newsletter",
    headers: { "Cache-Control": "no-store", Accept: "text/csv" },
  });
  assert.equal(p8AdminReadRequest({ kind: "order", orderId: ID }).path, `/api/v1/admin/orders/${ID}`);
  assert.equal(p8AdminReadRequest({ kind: "customers", limit: 20, query: "2011" }).path, "/api/v1/admin/customers?limit=20&query=2011");
  assert.equal(p8AdminReadRequest({ kind: "customer", customerId: ID }).path, `/api/v1/admin/customers/${ID}`);
  assert.equal(p8AdminReadRequest({ kind: "consultations", limit: 20 }).path, "/api/v1/admin/consultations?limit=20");
  assert.equal(p8AdminReadRequest({ kind: "consultation", consultationId: ID }).path, `/api/v1/admin/consultations/${ID}`);
  assert.equal(p8AdminReadRequest({ kind: "subscribers", query: "٢٠١١", limit: 20 }).path, "/api/v1/admin/subscribers?limit=20&query=%D9%A2%D9%A0%D9%A1%D9%A1");
  assert.equal(p8AdminReadRequest({ kind: "order_analytics", from: "2027-03-01", to: "2027-03-15" }).path, "/api/v1/admin/analytics/orders?from=2027-03-01&to=2027-03-15");
  assert.equal(p8AdminReadRequest({ kind: "workflow_analytics", from: "2027-03-01", to: "2027-03-15" }).path, "/api/v1/admin/analytics/workflows?from=2027-03-01&to=2027-03-15");
  assert.throws(() => p8AdminReadRequest({ kind: "orders", query: "x" }), /protected search/);
  assert.throws(() => p8AdminReadRequest({ kind: "subscriber_csv", from: "2027-03-15", to: "2027-03-01" }), /span one through 31/);
  assert.throws(() => assertP8OffsetTimestamp("2027-02-30T10:00:00+02:00", "appointment start"), /timestamp/);

  const order = p8AdminCommandRequest({ kind: "cod_confirm_collected", orderId: ID, expectedRevision: 2, note: "Collected" }, { csrfToken: CSRF });
  assert.equal(order.path, `/api/v1/admin/orders/${ID}/cod/confirm-collected`);
  assert.deepEqual(order.body, { expected_revision: 2, collection_confirmed: true, note: "Collected" });
  assert.deepEqual(p8AdminCommandRequest({ kind: "order_cancel", orderId: ID, expectedRevision: 3, reason: "Customer declined" }, { csrfToken: CSRF }).body, { expected_revision: 3, reason: "Customer declined" });
  for (const kind of ["order_contact", "order_confirm", "order_complete"] as const) {
    assert.equal(p8AdminCommandRequest({ kind, orderId: ID, expectedRevision: 3 }, { csrfToken: CSRF }).path, `/api/v1/admin/orders/${ID}/${kind.replace("order_", "")}`);
  }
  assert.deepEqual(p8AdminCommandRequest({ kind: "instapay_confirm", attemptId: ID, expectedRevision: 3, externalMatchConfirmed: true, transferCode: "RF-EXACT+CODE", amountPiastres: 3590000 }, { csrfToken: CSRF }).body, { expected_revision: 3, external_match_confirmed: true, transfer_code: "RF-EXACT+CODE", amount_piastres: 3590000 });
  assert.deepEqual(p8AdminCommandRequest({ kind: "instapay_reject", attemptId: ID, expectedRevision: 3, reason: "No matching transfer" }, { csrfToken: CSRF }).body, { expected_revision: 3, rejection_reason: "No matching transfer" });
  assert.deepEqual(p8AdminCommandRequest({ kind: "consultation_note", consultationId: ID, expectedRevision: 3, note: "Call after lunch" }, { csrfToken: CSRF }), {
    method: "POST",
    path: `/api/v1/admin/consultations/${ID}/notes`,
    headers: { "Content-Type": "application/json", "X-RF-CSRF": CSRF },
    body: { expected_revision: 3, note: "Call after lunch" },
  });
  assert.deepEqual(p8AdminCommandRequest({ kind: "consultation_appointment", consultationId: ID, expectedRevision: 3, startsAt: "2027-01-01T10:00:00+02:00", endsAt: "2027-01-01T11:00:00+02:00" }, { csrfToken: CSRF }).body, {
    expected_revision: 3,
    starts_at: "2027-01-01T10:00:00+02:00",
    time_zone: "Africa/Cairo",
    ends_at: "2027-01-01T11:00:00+02:00",
  });
  assert.equal(p8AdminCommandRequest({ kind: "consultation_follow_up", consultationId: ID, expectedRevision: 3, followUpAt: "2027-01-02T10:00:00+02:00" }, { csrfToken: CSRF }).path, `/api/v1/admin/consultations/${ID}/follow-up`);
  for (const kind of ["consultation_contact", "consultation_complete"] as const) {
    assert.equal(p8AdminCommandRequest({ kind, consultationId: ID, expectedRevision: 3 }, { csrfToken: CSRF }).path, `/api/v1/admin/consultations/${ID}/${kind.replace("consultation_", "")}`);
  }
  assert.deepEqual(p8AdminCommandRequest({ kind: "consultation_close", consultationId: ID, expectedRevision: 3, outcome: "won" }, { csrfToken: CSRF }).body, { expected_revision: 3, outcome: "won" });
  assert.equal(p8AdminCommandRequest({ kind: "consultation_cancel_appointment", consultationId: ID, appointmentId: OTHER_ID, expectedRevision: 3 }, { csrfToken: CSRF }).path, `/api/v1/admin/consultations/${ID}/appointments/${OTHER_ID}/cancel`);
  assert.throws(() => p8AdminCommandRequest({ kind: "consultation_note", consultationId: ID, expectedRevision: 0, note: " " }, { csrfToken: CSRF }), /bounded plain text/);
  assert.throws(() => p8AdminCommandRequest({ kind: "order_cancel", orderId: "wrong", expectedRevision: 0, reason: "x" }, { csrfToken: CSRF }), /opaque UUID/);
  assert.doesNotMatch(JSON.stringify(order), /refund|void|card.*paid/iu);

  const transport = new CaptureTransport();
  const client = new P8AdminClient(transport, { csrfToken: CSRF });
  await client.read({ kind: "customer", customerId: ID });
  await client.requestPrivateProof(ID);
  assert.equal(transport.requests[0]?.path, `/api/v1/admin/customers/${ID}`);
  assert.equal(transport.requests[0]?.headers["Cache-Control"], "no-store");
  assert.equal(transport.requests[1]?.path, `/api/v1/admin/instapay/attempts/${ID}/proof`);
  assert.equal(transport.requests[1]?.headers["Cache-Control"], "no-store");
  assert.equal(transport.requests[1]?.headers.Accept, "image/jpeg, image/png, image/webp");
});

test("P8 public client permits only established relative contracts and renders truthful receipt, Turnstile, conflict, stale-quote, and unavailable states", async () => {
  assert.deepEqual(p8PublicRequest({ kind: "quote", body: { items: [] } }), {
    method: "POST",
    path: "/api/v1/public/checkout/quote",
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: { items: [] },
  });
  const orderRequest = p8PublicRequest({ kind: "order", body: { payment_method: "cod", turnstile_token: "transient-only" }, idempotencyKey: IDEMPOTENCY });
  assert.equal(orderRequest.path, "/api/v1/public/orders");
  assert.equal(orderRequest.headers["Idempotency-Key"], IDEMPOTENCY);
  assert.throws(() => p8PublicRequest({ kind: "consultation", body: {}, idempotencyKey: "short" }), /idempotency/);

  const quote = p8PublicReceipt({ status: 200, data: { catalog_version: "catalog-v1", quote_token: "q".repeat(32), quote_expires_at: "2027-01-01T10:00:00.000Z", total_piastres: 200000, currency: "EGP" } });
  assert.deepEqual(quote, { kind: "quote_ready", catalogVersion: "catalog-v1", quoteToken: "q".repeat(32), quoteExpiresAt: "2027-01-01T10:00:00.000Z", totalPiastres: 200000, currency: "EGP" });
  assert.deepEqual(p8PublicReceipt({ status: 201, data: { reference: "RF-ORDER", status: "new", payment_state: "pay_on_delivery" } }), { kind: "order_submitted", reference: "RF-ORDER", paymentState: "pay_on_delivery" });
  assert.deepEqual(p8PublicReceipt({ status: 201, data: { reference: "RF-TRANSFER", status: "new", payment_state: "awaiting_manual_check" } }), { kind: "manual_transfer_pending_review", reference: "RF-TRANSFER", paymentState: "awaiting_manual_check" });
  assert.deepEqual(p8PublicReceipt({ status: 200, data: { reference: "RF-ORDER", status: "new", payment_state: "paid" } }), { kind: "error" });
  assert.deepEqual(p8PublicReceipt({ status: 422, problem: { code: "unprocessable_entity", requestId: "rf_0123456789abcdef" } }), { kind: "rejected" });
  assert.match(p8PublicReceiptMessage({ kind: "rejected" }), /complete verification again/);
  assert.match(p8PublicReceiptMessage({ kind: "manual_transfer_pending_review", reference: "RF-TRANSFER", paymentState: "awaiting_manual_check" }), /not payment confirmation/);
  const transport = new CaptureTransport({ status: 503, problem: { code: "service_unavailable", requestId: "rf_0123456789abcdef" } });
  assert.deepEqual(await new P8PublicFlowClient(transport).submit({ kind: "consultation", body: { name: "Transient" }, idempotencyKey: IDEMPOTENCY }), { kind: "unavailable" });
  assert.equal((await handleWorkerFoundationRequest(new Request("https://www.synthetic-shop.test/api/v1/admin/orders"), TEST_FOUNDATION_CONFIG)).status, 503);
  assert.doesNotThrow(assertP8RouteManifestIsUnactivated);
});
