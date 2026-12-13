/** Customer receipt evidence only; no checkout mount, real transfer, UI/AT acceptance or live authority. */
import assert from "node:assert/strict";
import test from "node:test";
import { p8ProofUploadRequest } from "../src/workspace/p8-instapay.js";
import { p8PublicReceipt, p8PublicReceiptMessage } from "../src/workspace/p8-public-flow.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";

const pendingMessage = (reference: string) => `Proof received—payment awaiting staff verification. Reference: ${reference}. This is not payment confirmation.`;

test("L6 COD receipt says order received and due on delivery from the composed order, without advancing fulfilment", async () => {
  const store = await createL4HttpFixture();
  try {
    const placed = await store.order("cod");
    assert.equal(placed.response.status, 201);
    const before = await store.state();
    const receipt = p8PublicReceipt({ status: placed.response.status, data: placed.receipt }, P5_NOW);
    assert.deepEqual(receipt, { kind: "order_submitted", reference: placed.receipt.reference, paymentState: "pay_on_delivery" });
    assert.equal(p8PublicReceiptMessage(receipt), `Order received. Reference: ${placed.receipt.reference}. Payment is due on delivery.`);
    assert.deepEqual(await store.state(), before, "receipt projection and copy must have no side effects");
    const rows = await store.database.query<{ status: string }>("SELECT status FROM orders");
    assert.equal(rows.rows[0]?.status, "new");
  } finally { await store.database.close(); }
});

test("L6 InstaPay receipt instructs exact amount/code then accepted proof remains awaiting staff verification, not paid", async () => {
  const store = await createL4HttpFixture();
  try {
    const placed = await store.order();
    assert.equal(placed.response.status, 201);
    const receipt = p8PublicReceipt({ status: placed.response.status, data: placed.receipt }, P5_NOW);
    assert.equal(receipt.kind, "manual_transfer_awaiting_proof");
    if (receipt.kind !== "manual_transfer_awaiting_proof") throw new Error("Expected original safe continuation");
    assert.equal(receipt.transferCode, placed.receipt.instapay?.transfer_code);
    assert.equal(receipt.expectedTotalPiastres, 3_590_000);
    assert.equal(p8PublicReceiptMessage(receipt), "Pay the exact amount using the recipient details shown. Include the exact transfer code in the payment notes, then upload your proof. Staff will verify the payment.");
    const request = p8ProofUploadRequest(receipt, new Blob([new Uint8Array(p6Png()).buffer], { type: "image/png" }), "synthetic-l6-proof-verification", "synthetic-l6-proof-key-000000000001", P5_NOW);
    const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
    assert.ok(request.body instanceof FormData);
    const response = await store.handler(new Request(`https://${host}${request.path}`, {
      method: request.method, headers: { ...request.headers, Host: host, Origin: `https://${host}` }, body: request.body,
    }));
    assert.equal(response.status, 200);
    const envelope = await response.json() as { data: unknown };
    const before = await store.state();
    const pending = p8PublicReceipt({ status: response.status, data: envelope.data }, P5_NOW, receipt.reference);
    assert.deepEqual(pending, { kind: "manual_transfer_pending_review", reference: receipt.reference, paymentState: "awaiting_manual_check" });
    assert.equal(p8PublicReceiptMessage(pending), pendingMessage(receipt.reference));
    assert.deepEqual(await store.state(), before);
    assert.equal((await store.database.query<{ status: string }>("SELECT status FROM orders")).rows[0]?.status, "new");
    assert.equal((await store.database.query<{ payment_state: string }>("SELECT state AS payment_state FROM payment_attempts")).rows[0]?.payment_state, "awaiting_manual_check");
    assert.equal((await store.database.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE action = 'instapay_manually_confirmed'")).rows[0]?.n, 0);
    assert.equal(store.calls.put, 1);
  } finally { await store.database.close(); }
});

test("L6 receipt reload mapping of server awaiting-manual-check remains proof received, never payment confirmation", () => {
  const receipt = p8PublicReceipt({ status: 200, data: { reference: "RF-SYNTHETIC-RECEIPT", status: "new", payment_state: "awaiting_manual_check" } });
  assert.equal(receipt.kind, "manual_transfer_pending_review");
  assert.equal(p8PublicReceiptMessage(receipt), pendingMessage("RF-SYNTHETIC-RECEIPT"));
});

test("L6 expired original proof continuation directs support without another payment/upload or a success claim", async () => {
  const store = await createL4HttpFixture();
  try {
    const placed = await store.order();
    const before = await store.state();
    const receipt = p8PublicReceipt({ status: placed.response.status, data: placed.receipt }, P5_NOW + 60_000);
    assert.deepEqual(receipt, { kind: "manual_transfer_support_required", reference: placed.receipt.reference });
    assert.equal(p8PublicReceiptMessage(receipt), `Contact phone support about reference ${placed.receipt.reference}. Do not start another transfer or upload; payment is not confirmed here.`);
    assert.equal(store.calls.put, 0);
    assert.deepEqual(await store.state(), before);
  } finally { await store.database.close(); }
});

test("L6 paid/provider/malformed replies cannot create an order-received receipt or a proof-received receipt", () => {
  for (const state of ["paid", "gateway_unknown", "awaiting_gateway", "refunded", "rejected", "", undefined]) {
    const receipt = p8PublicReceipt({ status: 200, data: { reference: "RF-SYNTHETIC-RECEIPT", status: "new", payment_state: state } });
    assert.deepEqual(receipt, { kind: "error" }, String(state));
  }
  for (const data of [undefined, {}, { reference: "<img onerror=x>", status: "new", payment_state: "pay_on_delivery" }, { reference: "RF-SYNTHETIC", status: "confirmed", payment_state: "pay_on_delivery" }]) {
    assert.deepEqual(p8PublicReceipt({ status: 201, data }), { kind: "error" });
  }
  assert.deepEqual(p8PublicReceipt({ status: 200, data: { reference: "RF-OTHER-RECEIPT", payment_state: "awaiting_manual_check" } }, P5_NOW, "RF-ORIGINAL-RECEIPT"), { kind: "error" });
  assert.deepEqual(p8PublicReceipt({ status: 200, data: { reference: "RF-ORIGINAL-RECEIPT", payment_state: "paid" } }, P5_NOW, "RF-ORIGINAL-RECEIPT"), { kind: "error" });
});

test("L6 unsuccessful HTTP status cannot turn a plausible payload into order/proof acceptance", () => {
  for (const status of [302, 400, 401, 403, 404, 409, 413, 422, 429, 500, 503]) {
    for (const payment_state of ["pay_on_delivery", "awaiting_manual_check"]) {
      const input = { status, data: { reference: "RF-SYNTHETIC-RECEIPT", status: "new", payment_state } };
      for (const receipt of [p8PublicReceipt(input), p8PublicReceipt(input, P5_NOW, "RF-SYNTHETIC-RECEIPT")]) {
        assert.ok(!["order_submitted", "manual_transfer_pending_review", "manual_transfer_awaiting_proof"].includes(receipt.kind));
        assert.doesNotMatch(p8PublicReceiptMessage(receipt), /Order received|Proof received|Pay the exact amount/u);
      }
    }
  }
});
