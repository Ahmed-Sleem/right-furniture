/** Native request models plus a complete synthetic customer/staff trace; no browser or real payment. */
import assert from "node:assert/strict";
import test from "node:test";
import { createNodeApplicationHandler } from "../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { ADMIN_CSRF_COOKIE } from "../src/security/admin-security.js";
import { encodeP6ReviewCursor } from "../src/workflows/p6-review.js";
import { p8AdminCommandRequest, p8AdminReadRequest, P8AdminClient } from "../src/workspace/p8-admin-client.js";
import { assertP8RelativeApiPath, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport, type P8AdminCommand } from "../src/workspace/p8-contract.js";
import { p8ProofUploadRequest, type P8AwaitingProofReceipt } from "../src/workspace/p8-instapay.js";
import { p8PublicReceipt, p8PublicReceiptMessage, p8PublicRequest, P8PublicFlowClient } from "../src/workspace/p8-public-flow.js";
import { renderP8WorkspaceScreen } from "../src/workspace/p8-workspace.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, p5OrderBody, p5QuoteBody } from "./support/p5-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";

const reference = "RF-ORDER-00000000000000000001";
const id = "30000000-0000-7000-8000-000000000001";
const key = "synthetic-model-upload-0000000001";
const csrf = "m".repeat(32);
const proof = () => new Blob([new Uint8Array(p6Png()).buffer], { type: "application/pdf" });
function wire() {
  return { reference, status: "new", payment_state: "awaiting_proof", instapay: {
    kind: "awaiting_proof", transfer_code: "RF-ABCDEFGH2345", expected_total_piastres: 3590000, currency: "EGP",
    instructions: { version: "synthetic-v1", recipient_label: "Synthetic Recipient", recipient_address: "receipt@synthetic.test" },
    proof_upload: { capability: "synthetic.opaque.capability", expires_at: new Date(P5_NOW + 60000).toISOString() },
  } };
}
function active(): P8AwaitingProofReceipt {
  const value = p8PublicReceipt({ status: 201, data: wire() }, P5_NOW);
  assert.equal(value.kind, "manual_transfer_awaiting_proof");
  if (value.kind !== "manual_transfer_awaiting_proof") throw new Error("fixture must be an initial receipt");
  return value;
}

test("L4 models distinguish safe original instructions, pending review and support without retaining unrelated response material", () => {
  const raw = wire();
  const receipt = p8PublicReceipt({ status: 201, data: { ...raw, contact_snapshot: "do-not-retain", instapay: { ...raw.instapay, object_key: "do-not-retain", proof_upload: { ...raw.instapay.proof_upload, secret: "do-not-retain" } } } }, P5_NOW);
  assert.deepEqual(receipt, active()); assert.ok(!JSON.stringify(receipt).includes("do-not-retain"));
  assert.match(p8PublicReceiptMessage(receipt), /exact amount.*exact transfer code.*payment notes.*Staff will verify/);
  assert.ok(!p8PublicReceiptMessage(receipt).includes(raw.instapay.proof_upload.capability));
  assert.ok(!p8PublicReceiptMessage(receipt).includes(raw.instapay.transfer_code));
  raw.instapay.instructions.recipient_label = "Changed";
  if (receipt.kind !== "manual_transfer_awaiting_proof") throw new Error("receipt required");
  assert.equal(receipt.instructions.recipientLabel, "Synthetic Recipient");
  const approved = wire(); approved.instapay.instructions.recipient_address = "approved-recipient@instapay";
  const displayed = p8PublicReceipt({ status: 201, data: approved }, P5_NOW);
  assert.equal(displayed.kind, "manual_transfer_awaiting_proof");
  if (displayed.kind !== "manual_transfer_awaiting_proof") throw new Error("Expected bounded original transfer display");
  assert.equal(displayed.instructions.recipientAddress, "approved-recipient@instapay");
  assert.equal(displayed.paymentState, "awaiting_proof");
  for (const instapay of [undefined, { kind: "support_required", proof_upload: { capability: "discard" } }]) {
    assert.deepEqual(p8PublicReceipt({ status: 200, data: { ...wire(), instapay } }, P5_NOW), { kind: "manual_transfer_support_required", reference });
  }
  assert.deepEqual(p8PublicReceipt({ status: 200, data: wire() }, P5_NOW + 60000), { kind: "manual_transfer_support_required", reference });
  for (const instapay of [null, {}, { ...wire().instapay, transfer_code: "bad code" }, { ...wire().instapay, expected_total_piastres: 1.1 }, { ...wire().instapay, currency: "USD" }, { ...wire().instapay, proof_upload: { capability: "", expires_at: "not-date" } }, { ...wire().instapay, proof_upload: { capability: "a", expires_at: "2027-02-30T10:00:00Z" } }, { ...wire().instapay, instructions: { ...wire().instapay.instructions, recipient_address: "<script>" } }]) {
    assert.deepEqual(p8PublicReceipt({ status: 200, data: { ...wire(), instapay } }, P5_NOW), { kind: "error" });
  }
  for (const badReference of ["RF-short", `RF-${"A".repeat(129)}`]) assert.deepEqual(p8PublicReceipt({ status: 200, data: { ...wire(), reference: badReference } }, P5_NOW), { kind: "error" });
  for (const state of ["paid", "rejected", "proof_reserved", "awaiting_gateway"]) assert.deepEqual(p8PublicReceipt({ status: 200, data: { ...wire(), payment_state: state } }, P5_NOW), { kind: "error" });
  assert.equal(p8PublicRequest({ kind: "order", body: { payment_method: "instapay" }, idempotencyKey: key }).path, "/api/v1/public/orders");
  assert.throws(() => p8PublicRequest({ kind: "order", body: { payment_method: "card" }, idempotencyKey: key } as unknown as Parameters<typeof p8PublicRequest>[0]), /payment method/);
  assert.throws(() => p8PublicRequest({ kind: "order", body: { payment_method: "instapay" }, idempotencyKey: "k".repeat(24) }), /idempotency/);
  const pending = p8PublicReceipt({ status: 200, data: { reference, payment_state: "awaiting_manual_check" } }, P5_NOW, reference);
  assert.deepEqual(pending, { kind: "manual_transfer_pending_review", reference, paymentState: "awaiting_manual_check" });
  assert.match(p8PublicReceiptMessage(pending), /not payment confirmation/);
  assert.match(p8PublicReceiptMessage({ kind: "manual_transfer_support_required", reference }), /phone support.*Do not start another transfer or upload/);
});

test("L4 models build exactly one bounded native multipart upload with no bearer URL, content type override or original filename", () => {
  const receipt = active();
  const file = new File([new Uint8Array(p6Png()).buffer], "sensitive-original.jpg", { type: "text/plain" });
  const request = p8ProofUploadRequest(receipt, file, "fresh-verification", key, P5_NOW);
  assert.equal(request.path, `/api/v1/public/orders/${reference}/instapay-proof`); assert.equal(request.method, "POST");
  assert.deepEqual(request.headers, { "Idempotency-Key": key, "Cache-Control": "no-store" });
  assert.ok(request.body instanceof FormData);
  assert.deepEqual([...request.body.keys()], ["capability", "turnstile_token", "proof"]);
  assert.equal(request.body.get("capability"), receipt.proofUpload.capability);
  assert.equal(request.body.get("turnstile_token"), "fresh-verification");
  const uploaded = request.body.get("proof") as File;
  assert.equal(uploaded.name, "proof"); assert.equal(uploaded.size, p6Png().length);
  assert.ok(!JSON.stringify({ path: request.path, headers: request.headers }).includes(receipt.proofUpload.capability));
  assert.throws(() => p8ProofUploadRequest(receipt, file, "fresh", key, P5_NOW + 60000), /support/);
  for (const file of [new Blob(), new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]), {} as Blob]) assert.throws(() => p8ProofUploadRequest(receipt, file, "fresh", key, P5_NOW), /bounded file/);
  for (const token of ["", "x".repeat(2049)]) assert.throws(() => p8ProofUploadRequest(receipt, file, token, key, P5_NOW), /verification/);
  assert.throws(() => p8ProofUploadRequest(receipt, file, "fresh", "short", P5_NOW), /idempotency/);
  assert.throws(() => p8ProofUploadRequest({ ...receipt, reference: "RF-../../steal" }, file, "fresh", key, P5_NOW), /support/);
  assert.throws(() => p8ProofUploadRequest({ ...receipt, paymentState: "paid" } as unknown as P8AwaitingProofReceipt, file, "fresh", key, P5_NOW), /active original/);
});

test("L4 models expose bounded exact-code review reads and never manufacture external-match confirmation", () => {
  const code = "%+&'".repeat(32);
  const cursor = encodeP6ReviewCursor({ at: "2027-04-15T09:00:00.123456Z", id, state: "all", code });
  const request = p8AdminReadRequest({ kind: "instapay_attempts", limit: 50, state: "all", code, cursor });
  const url = new URL(request.path, "https://admin.synthetic.test");
  assert.equal(url.pathname, "/api/v1/admin/instapay/attempts"); assert.equal(url.searchParams.get("code"), code); assert.equal(url.searchParams.get("cursor"), cursor);
  assert.ok(url.search.length > 512); assert.equal(request.headers["Cache-Control"], "no-store");
  assert.equal(p8AdminReadRequest({ kind: "instapay_attempt", attemptId: id }).path, `/api/v1/admin/instapay/attempts/${id}`);
  assert.equal(new URL(p8AdminReadRequest({ kind: "instapay_attempts" }).path, url).searchParams.get("state"), "awaiting_manual_check");
  for (const command of [{ kind: "instapay_attempts", limit: 51 }, { kind: "instapay_attempts", code: " trailing " }, { kind: "instapay_attempts", state: "paid", code, cursor }, { kind: "instapay_attempt", attemptId: "not-a-uuid" }]) assert.throws(() => p8AdminReadRequest(command as Parameters<typeof p8AdminReadRequest>[0]));
  const confirmed = { kind: "instapay_confirm", attemptId: id, expectedRevision: 2, externalMatchConfirmed: true, transferCode: "RF-EXACT+CODE", amountPiastres: 3590000 } as const;
  assert.deepEqual(p8AdminCommandRequest(confirmed, { csrfToken: csrf }).body, { expected_revision: 2, external_match_confirmed: true, transfer_code: "RF-EXACT+CODE", amount_piastres: 3590000 });
  for (const explicit of [undefined, false, "true"]) assert.throws(() => p8AdminCommandRequest({ ...confirmed, externalMatchConfirmed: explicit } as unknown as P8AdminCommand, { csrfToken: csrf }));
  assert.throws(() => assertP8RelativeApiPath(`/api/v1/admin/orders?x=${"x".repeat(1536)}`));
  for (const path of ["https://evil.test/api/v1/admin/orders", "//evil.test/path", "/api/v1/admin/../orders"]) assert.throws(() => assertP8RelativeApiPath(path));
  const markup = renderP8WorkspaceScreen({ view: "instapay", state: "empty" });
  assert.match(markup, /InstaPay review/); assert.match(markup, /aria-current="page"/); assert.match(markup, /No matching records/);
});

test("L4 models handle upload errors and mismatched acknowledgments without auto retry, renewal or paid claims", async () => {
  let count = 0;
  let response: P8HttpResponse = { status: 200, data: { reference: "RF-OTHER-0000000001", payment_state: "awaiting_manual_check" } };
  const client = new P8PublicFlowClient({ async send() { count++; return response; } }, () => P5_NOW);
  const input = { receipt: active(), proof: proof(), turnstileToken: "fresh", idempotencyKey: key };
  assert.deepEqual(await client.uploadProof(input), { kind: "error" });
  response = { status: 200, data: { reference, payment_state: "paid" } };
  assert.deepEqual(await client.uploadProof(input), { kind: "error" });
  for (const [status, kind] of [[503, "unavailable"], [409, "conflict"], [422, "rejected"], [429, "rate_limited"], [413, "file_too_large"], [500, "error"]] as const) {
    response = { status };
    assert.deepEqual(await client.uploadProof(input), { kind }); assert.ok(p8PublicReceiptMessage({ kind }).length > 10);
  }
  assert.equal(count, 8);
  const expired = new P8PublicFlowClient({ async send() { throw new Error("expired must not call transport"); } }, () => P5_NOW + 60000);
  assert.deepEqual(await expired.uploadProof(input), { kind: "manual_transfer_support_required", reference });
  let failures = 0;
  const failed = new P8PublicFlowClient({ async send() { failures++; throw new Error(input.receipt.proofUpload.capability); } }, () => P5_NOW);
  assert.deepEqual(await failed.uploadProof(input), { kind: "error" }); assert.equal(failures, 1);
  assert.deepEqual(await failed.submit({ kind: "quote", body: {} }), { kind: "error" }); assert.equal(failures, 2);
});

/** Local test-only adapter forwards native multipart unchanged; it is not a shipping browser transport. */
function composedTransport(handler: (request: Request) => Promise<Response>, assertion?: string): P8SameOriginTransport {
  return { async send(input: P8HttpRequest): Promise<P8HttpResponse> {
    const admin = input.path.startsWith("/api/v1/admin/");
    const host = admin ? TEST_ADMIN_SECURITY_INPUT.expectedAdminHost : TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
    const headers = new Headers(input.headers); headers.set("Host", host);
    if (admin && assertion !== undefined) headers.set("Cf-Access-Jwt-Assertion", assertion);
    if (input.method === "POST") { headers.set("Origin", `https://${host}`); headers.set("Sec-Fetch-Site", "same-origin"); if (admin) headers.set("Cookie", `${ADMIN_CSRF_COOKIE}=${csrf}`); }
    const response = await handler(new Request(`https://${host}${input.path}`, { method: input.method, headers,
      ...(input.body === undefined ? {} : { body: input.body instanceof FormData ? input.body : JSON.stringify(input.body) }),
    }));
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    if (response.headers.get("Content-Type")?.startsWith("image/")) { assert.deepEqual(new Uint8Array(await response.arrayBuffer()), p6Png()); return { status: response.status }; }
    const body = await response.json() as { data?: unknown; next_cursor?: string; error?: { code: NonNullable<P8HttpResponse["problem"]>["code"]; request_id: string } };
    return { status: response.status, ...(body.data === undefined ? {} : { data: body.data }), ...(body.next_cursor === undefined ? {} : { nextCursor: body.next_cursor }), ...(body.error === undefined ? {} : { problem: { code: body.error.code, requestId: body.error.request_id } }) };
  } };
}

test("L4 storyboard: P8 original code and upload reach protected external-match review, then separate staff work through one composed authority", async () => {
  const access = await createSyntheticAccessFixture();
  const logs: unknown[] = [];
  const store = await createL4HttpFixture({ assertionVerifier: access.verifier, now: () => P5_NOW, csrfTokenFactory: () => csrf, onSafeRequestLog: (record) => { logs.push(record); } });
  try {
    const publicTransport = composedTransport(store.handler);
    const customer = new P8PublicFlowClient(publicTransport, () => P5_NOW);
    const quote = await customer.submit({ kind: "quote", body: p5QuoteBody() });
    assert.equal(quote.kind, "quote_ready"); if (quote.kind !== "quote_ready") throw new Error("quote required");
    const orderBody = { ...p5OrderBody(quote.quoteToken), payment_method: "instapay" as const };
    const submission = { kind: "order" as const, body: orderBody, idempotencyKey: "synthetic-story-order-000000000001" };
    const receipt = await customer.submit(submission);
    assert.equal(receipt.kind, "manual_transfer_awaiting_proof"); if (receipt.kind !== "manual_transfer_awaiting_proof") throw new Error("receipt required");
    assert.equal(receipt.expectedTotalPiastres, quote.totalPiastres); assert.equal(receipt.currency, "EGP");
    const copiedCode = receipt.transferCode;
    const beforeUpload = await store.database.query<{ manual_reference: string; payment_state: string; status: string }>("SELECT a.manual_reference,o.payment_state,o.status FROM payment_attempts a JOIN orders o ON o.id=a.order_id");
    assert.deepEqual(beforeUpload.rows, [{ manual_reference: copiedCode, payment_state: "awaiting_proof", status: "new" }]);
    assert.match(p8PublicReceiptMessage(receipt), /Staff will verify the payment/);
    const uploadInput = { receipt, proof: proof(), turnstileToken: "fresh-story-verification", idempotencyKey: key };
    const pending = await customer.uploadProof(uploadInput);
    assert.equal(pending.kind, "manual_transfer_pending_review"); assert.match(p8PublicReceiptMessage(pending), /not payment confirmation/);
    assert.equal((await new P8AdminClient(publicTransport, { csrfToken: csrf }).read({ kind: "instapay_attempts" })).status, 401);
    const assertion = await access.issueAssertion();
    const staffTransport = composedTransport(store.handler, assertion);
    const staff = new P8AdminClient(staffTransport, { csrfToken: csrf });
    const bootstrap = await store.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/bootstrap`, { headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, "Cf-Access-Jwt-Assertion": assertion } }));
    assert.equal(bootstrap.status, 200); assert.match(bootstrap.headers.get("Set-Cookie") ?? "", /HttpOnly|SameSite=Strict/u);
    const queue = await staff.read({ kind: "instapay_attempts", code: copiedCode });
    assert.equal(queue.status, 200);
    const rows = queue.data as { attempt_id: string; order_id: string; transfer_code: string; expected_amount_piastres: number; currency: string; revision: number }[];
    assert.equal(rows.length, 1); const row = rows[0]!;
    assert.equal(row.transfer_code, copiedCode); assert.equal(row.expected_amount_piastres, receipt.expectedTotalPiastres); assert.equal(row.currency, receipt.currency);
    const detail = await staff.read({ kind: "instapay_attempt", attemptId: row.attempt_id });
    assert.equal((detail.data as { proof_path: string }).proof_path, `/api/v1/admin/instapay/attempts/${row.attempt_id}/proof`);
    assert.equal((await staff.requestPrivateProof(row.attempt_id)).status, 200);
    assert.equal((await staff.command({ kind: "order_confirm", orderId: row.order_id, expectedRevision: row.revision })).status, 422);
    const confirm = { kind: "instapay_confirm" as const, attemptId: row.attempt_id, expectedRevision: row.revision, externalMatchConfirmed: true as const, transferCode: row.transfer_code, amountPiastres: row.expected_amount_piastres };
    assert.equal((await staff.command({ ...confirm, expectedRevision: row.revision - 1 })).status, 409);
    // Explicitly simulated external business record, not a bank API or screenshot assertion.
    const externalReceivedTransfer = { code: copiedCode, amount: receipt.expectedTotalPiastres, currency: "EGP" };
    assert.equal(externalReceivedTransfer.code, row.transfer_code); assert.equal(externalReceivedTransfer.amount, row.expected_amount_piastres);
    assert.equal((await staff.command(confirm)).status, 200);
    const paidDetail = await staff.read({ kind: "instapay_attempt", attemptId: row.attempt_id });
    assert.equal((paidDetail.data as { payment_state: string; order_status: string }).payment_state, "paid");
    assert.equal((paidDetail.data as { order_status: string }).order_status, "new");
    assert.deepEqual((await staff.read({ kind: "instapay_attempts", code: copiedCode })).data, []);
    let revision = row.revision + 1;
    for (const kind of ["order_contact", "order_confirm", "order_complete"] as const) {
      const result = await staff.command({ kind, orderId: row.order_id, expectedRevision: revision++ }); assert.equal(result.status, 200, kind);
    }
    assert.equal((await store.database.query<{ status: string }>("SELECT status FROM orders WHERE id=$1", [row.order_id])).rows[0]?.status, "completed");
    const beforeReplay = await store.state();
    assert.equal((await customer.uploadProof({ ...uploadInput, turnstileToken: "fresh-again" })).kind, "manual_transfer_pending_review");
    assert.deepEqual(await store.state(), beforeReplay); assert.equal(store.calls.put, 1);
    const replay = await customer.submit(submission); assert.deepEqual(replay, { kind: "manual_transfer_support_required", reference: receipt.reference });
    assert.ok(!JSON.stringify(replay).includes(copiedCode)); assert.ok(!JSON.stringify(logs).includes(copiedCode)); assert.ok(!JSON.stringify(logs).includes(receipt.proofUpload.capability));
    const audit = await store.database.query<{ action: string }>("SELECT action FROM audit_events ORDER BY created_at,id");
    for (const event of ["instapay_manually_confirmed", "order_contacted", "order_confirmed", "order_completed"]) assert.ok(audit.rows.some((entry) => entry.action === event), event);
    const def = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG);
    assert.equal((await composedTransport(def).send(p8PublicRequest(submission))).status, 503);
    assert.equal((await store.handler(new Request(`https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}/api/v1/public/instapay/attempts?code=${copiedCode}`))).status, 404);
  } finally { await store.database.close(); }
});

test("L4 storyboard: explicit rejection retains private proof, original receipt replay is support-only and no new capability appears", async () => {
  const access = await createSyntheticAccessFixture();
  const store = await createL4HttpFixture({ assertionVerifier: access.verifier, now: () => P5_NOW });
  try {
    const original = await store.order();
    const receipt = p8PublicReceipt({ status: original.response.status, data: original.receipt }, P5_NOW);
    if (receipt.kind !== "manual_transfer_awaiting_proof") throw new Error("initial receipt required");
    const customer = new P8PublicFlowClient(composedTransport(store.handler), () => P5_NOW);
    assert.equal((await customer.uploadProof({ receipt, proof: proof(), turnstileToken: "fresh", idempotencyKey: key })).kind, "manual_transfer_pending_review");
    const staff = new P8AdminClient(composedTransport(store.handler, await access.issueAssertion()), { csrfToken: csrf });
    const row = ((await staff.read({ kind: "instapay_attempts", code: receipt.transferCode })).data as { attempt_id: string; revision: number }[])[0]!;
    assert.equal((await staff.command({ kind: "instapay_reject", attemptId: row.attempt_id, expectedRevision: row.revision, reason: "No matching synthetic received transfer" })).status, 200);
    const detail = (await staff.read({ kind: "instapay_attempt", attemptId: row.attempt_id })).data as { payment_state: string; has_proof: boolean; order_status: string };
    assert.equal(detail.payment_state, "rejected"); assert.equal(detail.has_proof, true); assert.equal(detail.order_status, "new");
    assert.equal((await staff.requestPrivateProof(row.attempt_id)).status, 200);
    assert.equal((await customer.submit({ kind: "order", body: { ...original.body, payment_method: "instapay" }, idempotencyKey: "synthetic-http-order-key-00000001" })).kind, "manual_transfer_support_required");
    assert.equal(store.calls.put, 1); assert.equal(store.calls.delete, 0);
  } finally { await store.database.close(); }
});

test("L4 prepaid work guard refuses contacted/unpaid confirmation and confirmed/unpaid completion without blocking COD or support contact", async () => {
  const access = await createSyntheticAccessFixture();
  const store = await createL4HttpFixture({ assertionVerifier: access.verifier, now: () => P5_NOW });
  try {
    const original = await store.order();
    const staff = new P8AdminClient(composedTransport(store.handler, await access.issueAssertion()), { csrfToken: csrf });
    const all = (await staff.read({ kind: "instapay_attempts", state: "awaiting_proof" })).data as { order_id: string; revision: number }[];
    const row = all[0]!;
    assert.equal((await staff.command({ kind: "order_contact", orderId: row.order_id, expectedRevision: row.revision })).status, 200);
    const before = await store.state();
    assert.equal((await staff.command({ kind: "order_confirm", orderId: row.order_id, expectedRevision: row.revision + 1 })).status, 422);
    assert.deepEqual(await store.state(), before);
    // A historical bad confirmed/unpaid record must not complete either; status precondition is deliberately satisfied.
    const legacyId = "70000000-0000-7000-8000-000000000001";
    await store.database.query(`INSERT INTO orders (id, public_reference, customer_id, status, payment_method, payment_state, catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot)
      SELECT $1,'RF-SYNTHETIC-LEGACY-WORK',customer_id,'confirmed',payment_method,payment_state,catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot FROM orders WHERE id=$2`, [legacyId, row.order_id]);
    const actor = { actorId: "synthetic-staff", requestId: "rf_workguard00000001" };
    const legacyBefore = await store.state();
    await assert.rejects(() => store.repository.completeOrder(legacyId, 0, undefined, actor), /invalid_transition/u);
    assert.deepEqual(await store.state(), legacyBefore);
    const cod = await store.order("cod", "synthetic-story-cod-order-00000001");
    const codRow = (await store.database.query<{ id: string; revision: number }>("SELECT id,revision FROM orders WHERE public_reference=$1", [cod.receipt.reference])).rows[0]!;
    let revision = Number(codRow.revision);
    for (const kind of ["order_contact", "order_confirm", "order_complete"] as const) assert.equal((await staff.command({ kind, orderId: codRow.id, expectedRevision: revision++ })).status, 200);
    assert.equal(original.receipt.payment_state, "awaiting_proof");
  } finally { await store.database.close(); }
});
