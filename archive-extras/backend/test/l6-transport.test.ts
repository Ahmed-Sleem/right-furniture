/** Native Fetch/stream and composed synthetic checkout IO; not a mounted customer browser/AT/live-payment test. */
import assert from "node:assert/strict";
import test from "node:test";
import { CheckoutTransport } from "../src/checkout/transport.js";
import { HttpConnectionError, HTTP_JSON_REQUEST_LIMIT, HTTP_JSON_RESPONSE_LIMIT, type HttpFetch } from "../src/browser/http.js";
import { p8PublicRequest, p8PublicReceipt } from "../src/workspace/p8-public-flow.js";
import { p8ProofUploadRequest } from "../src/workspace/p8-instapay.js";
import type { P8HttpRequest } from "../src/workspace/p8-contract.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, p5OrderBody, p5QuoteBody } from "./support/p5-fixtures.js";

const requestId = "rf_synthetic_checkout_transport_0001";
const key = "synthetic-checkout-idempotency-00001";
const reference = "RF-SYNTHETIC-ORDER-0001";
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const quote = (): P8HttpRequest => p8PublicRequest({ kind: "quote", body: p5QuoteBody() });
const order = (): P8HttpRequest => p8PublicRequest({ kind: "order", body: { payment_method: "cod" }, idempotencyKey: key });
function envelope(data: unknown = {}, status = 200, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify({ data, request_id: requestId }), { status, headers: { ...headers, ...extra } });
}
function failure(kind: string) { return (error: unknown) => error instanceof HttpConnectionError && error.kind === kind && !error.message.includes("SECRET"); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function form(): FormData {
  const body = new FormData(); body.set("capability", "synthetic-original-capability"); body.set("turnstile_token", "synthetic-fresh-verification");
  body.set("proof", new Blob([new Uint8Array(p6Png()).buffer], { type: "image/png" }), "SECRET-original-filename.png"); return body;
}
const proof = (body = form()): P8HttpRequest => ({ method: "POST", path: `/api/v1/public/orders/${reference}/instapay-proof`, headers: { "Idempotency-Key": key }, body });

test("L6 transport snapshots JSON and enforces native same-origin no-store request policy without staff authority", async () => {
  const seen: RequestInit[] = [];
  const transport = new CheckoutTransport({ fetcher: async (_path, init) => { seen.push(init); return envelope({ accepted: true }); } });
  const input = order(); const pending = transport.send(input);
  (input.body as Record<string, unknown>).payment_method = "instapay";
  assert.deepEqual(await pending, { status: 200, data: { accepted: true } });
  await transport.send(quote());
  assert.equal(seen.length, 2); assert.deepEqual(JSON.parse(seen[0]!.body as string), { payment_method: "cod" });
  for (const init of seen) {
    assert.equal(init.method, "POST"); assert.equal(init.mode, "same-origin"); assert.equal(init.credentials, "same-origin");
    assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(init.referrerPolicy, "no-referrer"); assert.ok(init.signal instanceof AbortSignal);
    const sent = new Headers(init.headers); assert.equal(sent.get("Accept"), "application/json"); assert.equal(sent.get("Cache-Control"), "no-store");
    assert.equal(sent.get("Content-Type"), "application/json"); assert.equal(sent.has("Cookie"), false); assert.equal(sent.has("X-RF-CSRF"), false);
  }
  assert.equal(new Headers(seen[0]!.headers).get("Idempotency-Key"), key); assert.equal(new Headers(seen[1]!.headers).has("Idempotency-Key"), false);
  transport.close();
});

test("L6 transport refuses non-checkout routes, forbidden headers, invalid keys and non-object/oversized JSON before fetch", async () => {
  let calls = 0; const transport = new CheckoutTransport({ fetcher: async () => { calls++; return envelope(); } });
  for (const path of ["https://evil.test/api/v1/public/orders", "//evil.test/", "/api/v1/admin/orders", "/api/v1/public/consultations", "/api/v1/public/newsletter-subscribers", "/api/v1/public/orders?retry=1", "/api/v1/public/checkout/quote/", "/api/v1/public/orders/RF-abc/instapay-proof", "/api/v1/public/orders/RF-../../x/instapay-proof", `/api/v1/public/orders/${reference}/instapay-proof?capability=SECRET`]) {
    await assert.rejects(transport.send({ ...order(), path }), failure("invalid_request"));
  }
  for (const extra of [{ Cookie: "SECRET" }, { Authorization: "SECRET" }, { "X-RF-CSRF": "SECRET" }, { "Cf-Access-Jwt-Assertion": "SECRET" }, { Origin: "https://evil.test" }, { "Content-Length": "0" }, { Accept: "text/html" }, { "Content-Type": "text/plain" }, { "Idempotency-Key": "short" }]) {
    await assert.rejects(transport.send({ ...order(), headers: { ...order().headers, ...extra } }), failure("invalid_request"));
  }
  const circular: Record<string, unknown> = {}; circular.self = circular;
  for (const body of [undefined, new FormData(), [], null, circular, { toJSON: () => undefined }, { toJSON: () => [] }, { message: "ب".repeat(HTTP_JSON_REQUEST_LIMIT) }]) {
    await assert.rejects(transport.send({ ...order(), body } as P8HttpRequest), failure("invalid_request"));
  }
  await assert.rejects(transport.send({ ...order(), method: "GET" }), failure("invalid_request"));
  await assert.rejects(transport.send({ ...order(), headers: { "Content-Type": "application/json" } }), failure("invalid_request"));
  await assert.rejects(transport.send({ ...quote(), headers: { ...quote().headers, "Idempotency-Key": key } }), failure("invalid_request"));
  const frame = JSON.stringify({ x: "" }).length;
  await transport.send({ ...order(), body: { x: "x".repeat(HTTP_JSON_REQUEST_LIMIT - frame) } });
  assert.equal(calls, 1, "only exact byte ceiling is admitted"); transport.close();
});

test("L6 multipart uses one canonical native form snapshot with no original filename/type or explicit boundary", async () => {
  let sent: FormData | undefined;
  const transport = new CheckoutTransport({ fetcher: async (_path, init) => {
    assert.equal(new Headers(init.headers).has("Content-Type"), false); assert.ok(init.body instanceof FormData); sent = init.body;
    return envelope({ reference, payment_state: "awaiting_manual_check" });
  } });
  const original = form(); const pending = transport.send(proof(original)); original.set("capability", "changed-after-dispatch"); original.delete("proof");
  assert.equal((await pending).status, 200); assert.ok(sent); assert.notEqual(sent, original);
  assert.deepEqual([...sent.keys()], ["capability", "turnstile_token", "proof"]); assert.equal(sent.get("capability"), "synthetic-original-capability");
  const file = sent.get("proof") as File; assert.equal(file.name, "proof"); assert.equal(file.type, "application/octet-stream"); assert.equal(file.size, p6Png().length);
  const native = new Request("https://www.synthetic-shop.test/upload", { method: "POST", body: sent });
  assert.match(native.headers.get("Content-Type")!, /^multipart\/form-data; boundary=/u);
  const wire = await native.text(); assert.doesNotMatch(wire, /SECRET-original-filename|image\/png/u);
  const max = form(); max.set("proof", new Blob([new Uint8Array(P6_MAX_PROOF_BYTES)], { type: "x".repeat(2000) }), "SECRET");
  max.set("capability", "c".repeat(4096)); max.set("turnstile_token", "v".repeat(2048)); await transport.send(proof(max));
  assert.equal((sent.get("proof") as File).size, P6_MAX_PROOF_BYTES); assert.equal((sent.get("proof") as File).type, "application/octet-stream");
  transport.close();
});

test("L6 multipart rejects duplicates, extra/missing/binary text and empty/oversized fields before dispatch", async () => {
  let calls = 0; const transport = new CheckoutTransport({ fetcher: async () => { calls++; return envelope(); } });
  const mutations: ((body: FormData) => void)[] = [
    (b) => b.append("proof", new Blob(["extra"])), (b) => b.append("capability", "extra"), (b) => b.append("other", "SECRET"), (b) => b.delete("turnstile_token"),
    (b) => b.set("capability", new Blob(["SECRET"])), (b) => b.set("capability", ""), (b) => b.set("capability", "x".repeat(4097)), (b) => b.set("capability", "has space"),
    (b) => b.set("turnstile_token", new Blob(["SECRET"])), (b) => b.set("turnstile_token", ""), (b) => b.set("turnstile_token", "x".repeat(2049)), (b) => b.set("turnstile_token", "ب".repeat(1025)),
    (b) => b.set("proof", "not a file"), (b) => b.set("proof", new Blob()), (b) => b.set("proof", new Blob([new Uint8Array(P6_MAX_PROOF_BYTES + 1)])),
  ];
  for (const change of mutations) { const body = form(); change(body); await assert.rejects(transport.send(proof(body)), failure("invalid_request")); }
  await assert.rejects(transport.send({ ...proof(), body: {} }), failure("invalid_request"));
  await assert.rejects(transport.send({ ...proof(), headers: { ...proof().headers, "Content-Type": "multipart/form-data" } }), failure("invalid_request"));
  assert.equal(calls, 0); transport.close();
});

test("L6 response policy preserves safe HTTP problems, rejects unsafe replies and cancels denied bodies", async () => {
  for (const status of [400, 409, 413, 422, 429, 500, 503]) {
    const transport = new CheckoutTransport({ fetcher: async () => new Response(JSON.stringify({ error: { code: "conflict", request_id: requestId, message: "SECRET internal SQL", extra: "SECRET" } }), { status, headers }) });
    assert.deepEqual(await transport.send(order()), { status, problem: { code: "conflict", requestId } }); transport.close();
  }
  const invalid = [
    () => envelope({}, 200, { "Cache-Control": "public, max-age=3600" }), () => new Response("SECRET HTML", { headers: { "Content-Type": "text/html" } }),
    () => new Response("{SECRET", { headers }), () => new Response(JSON.stringify({ data: {}, request_id: "unsafe" }), { headers }),
    () => new Response(JSON.stringify({ error: { code: "SECRET", request_id: requestId } }), { status: 500, headers }),
    () => new Response(null, { status: 302, headers: { Location: "https://evil.test" } }),
    () => { const r = envelope(); Object.defineProperty(r, "redirected", { value: true }); return r; },
    () => { const r = envelope(); Object.defineProperty(r, "type", { value: "opaque" }); return r; },
  ];
  for (const reply of invalid) { const transport = new CheckoutTransport({ fetcher: async () => reply() }); await assert.rejects(transport.send(order()), failure("invalid_response")); transport.close(); }
  for (const status of [401, 403]) {
    let cancelled = false;
    const transport = new CheckoutTransport({ fetcher: async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status, headers: { "Content-Type": "text/html", "X-Request-ID": requestId } }) });
    assert.deepEqual(await transport.send(order()), { status, problem: { code: "unauthorized", requestId } }); assert.ok(cancelled); transport.close();
  }
});

test("L6 response decoded-byte limits, UTF8 and reader retirement remain effective through the shared engine", async () => {
  let cancelled = 0;
  for (const length of [String(HTTP_JSON_RESPONSE_LIMIT + 1), "-1", "SECRET"]) {
    const transport = new CheckoutTransport({ fetcher: async () => new Response(new ReadableStream({ cancel() { cancelled++; } }), { headers: { ...headers, "Content-Length": length } }) });
    await assert.rejects(transport.send(quote()), failure("too_large")); transport.close();
  }
  let pushed = 0;
  const body = new ReadableStream<Uint8Array>({ pull(c) { if (pushed >= HTTP_JSON_RESPONSE_LIMIT + 4 * 65536) { c.close(); return; } c.enqueue(new Uint8Array(65536)); pushed += 65536; }, cancel() { cancelled++; } });
  const overflowing = new CheckoutTransport({ fetcher: async () => new Response(body, { headers: { ...headers, "Content-Length": "1" } }) });
  await assert.rejects(overflowing.send(quote()), failure("too_large")); assert.equal(cancelled, 4); assert.equal(body.locked, false); overflowing.close();
  const utf8 = new CheckoutTransport({ fetcher: async () => new Response(new Uint8Array([...new TextEncoder().encode('{"data":"'), 255, ...new TextEncoder().encode(`","request_id":"${requestId}"}`)]), { headers }) });
  await assert.rejects(utf8.send(quote()), failure("invalid_response")); utf8.close();
  const frame = JSON.stringify({ data: "", request_id: requestId }).length;
  const exact = new CheckoutTransport({ fetcher: async () => envelope("x".repeat(HTTP_JSON_RESPONSE_LIMIT - frame), 200, { "Content-Length": "1" }) });
  assert.equal(((await exact.send(quote())).data as string).length, HTTP_JSON_RESPONSE_LIMIT - frame); exact.close();
});

test("L6 one active request, close, late responses and fetch/body timeouts never replay or disclose an unknown outcome", { timeout: 5000 }, async () => {
  const late = deferred<Response>(); let calls = 0; let signal: AbortSignal | undefined;
  const transport = new CheckoutTransport({ timeoutMs: 500, fetcher: async (_path, init) => { calls++; signal = init.signal as AbortSignal; return await late.promise; } });
  const pending = transport.send(order()); await assert.rejects(transport.send(order()), failure("busy"));
  transport.close(); await assert.rejects(pending, failure("closed")); assert.ok(signal?.aborted); assert.equal(calls, 1);
  await assert.rejects(transport.send(order()), failure("closed"));
  let cancelled = false; late.resolve(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  await new Promise((done) => setImmediate(done)); assert.ok(cancelled);
  for (const stream of [false, true]) {
    let count = 0; let aborted: AbortSignal | undefined; let bodyCancelled = false;
    const timed = new CheckoutTransport({ timeoutMs: 15, fetcher: async (_path, init) => {
      count++; aborted = init.signal as AbortSignal;
      return stream ? new Response(new ReadableStream({ cancel() { bodyCancelled = true; } }), { headers }) : await new Promise<Response>(() => undefined);
    } });
    await assert.rejects(timed.send(order()), failure("timeout")); assert.ok(aborted?.aborted); assert.equal(count, 1); if (stream) assert.ok(bodyCancelled); timed.close();
  }
  let failedCalls = 0; const lost = new CheckoutTransport({ fetcher: async () => { failedCalls++; throw new Error("SECRET upstream"); } });
  await assert.rejects(lost.send(order()), failure("network")); assert.equal(failedCalls, 1); lost.close();
  for (const timeoutMs of [0, NaN, 60001]) assert.throws(() => new CheckoutTransport({ timeoutMs }), failure("invalid_request"));
});

/** Real composed handler; only this test bridge supplies edge Host/Origin in Node, not the product transport. */
function composedFetch(store: Awaited<ReturnType<typeof createL4HttpFixture>>, wire: string[], lose: { path?: string } = {}): HttpFetch {
  return async (path, init) => {
    wire.push(path); const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
    const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`);
    const reply = await store.handler(new Request(`https://${host}${path}`, { ...init, headers }));
    if (lose.path === path) { delete lose.path; await reply.body?.cancel(); throw new Error("SECRET reply lost after committed transaction"); }
    return reply;
  };
}
async function quotedOrder(transport: CheckoutTransport, method: "cod" | "instapay", idempotencyKey: string) {
  const reply = await transport.send(quote()); assert.equal(reply.status, 200);
  const data = reply.data as { quote_token: string; total_piastres: number; delivery_fee_piastres: number };
  assert.equal(data.total_piastres, 3_590_000); assert.equal(data.delivery_fee_piastres, 100_000);
  return p8PublicRequest({ kind: "order", body: { ...p5OrderBody(data.quote_token), payment_method: method }, idempotencyKey });
}

test("L6 native checkout transport reaches composed quote/COD/InstaPay/proof with one existing server authority", async () => {
  const store = await createL4HttpFixture(); const wire: string[] = [];
  const transport = new CheckoutTransport({ fetcher: composedFetch(store, wire) });
  try {
    const cod = await transport.send(await quotedOrder(transport, "cod", key));
    assert.equal(cod.status, 201); assert.equal(p8PublicReceipt(cod, P5_NOW).kind, "order_submitted");
    const transfer = p8PublicReceipt(await transport.send(await quotedOrder(transport, "instapay", key + "transfer")), P5_NOW);
    assert.equal(transfer.kind, "manual_transfer_awaiting_proof"); if (transfer.kind !== "manual_transfer_awaiting_proof") throw new Error("Expected original transfer receipt");
    const ack = await transport.send(p8ProofUploadRequest(transfer, new Blob([new Uint8Array(p6Png()).buffer]), "synthetic-fresh-proof-verification", key + "proof", P5_NOW));
    assert.equal(p8PublicReceipt(ack, P5_NOW, transfer.reference).kind, "manual_transfer_pending_review");
    assert.equal(store.calls.put, 1); assert.equal(store.calls.get, 1, "server verifies its private upload; client has no private-proof read route"); assert.equal(wire.length, 5);
    const rows = await store.database.query<{ status: string; payment_state: string }>("SELECT status, payment_state FROM orders ORDER BY payment_method");
    assert.deepEqual(rows.rows, [{ status: "new", payment_state: "pay_on_delivery" }, { status: "new", payment_state: "awaiting_manual_check" }]);
  } finally { transport.close(); await store.database.close(); }
});

test("L6 lost committed order/proof replies throw unknown outcomes; caller-directed same-key recovery uses no extra order or upload", async () => {
  const store = await createL4HttpFixture(); const wire: string[] = []; const lose: { path?: string } = {};
  const transport = new CheckoutTransport({ fetcher: composedFetch(store, wire, lose) });
  try {
    const input = await quotedOrder(transport, "cod", key); lose.path = input.path;
    await assert.rejects(transport.send(input), failure("network")); assert.equal(wire.filter((p) => p === input.path).length, 1);
    const before = await store.state();
    const recovery = { ...input, body: { ...(input.body as Record<string, unknown>), turnstile_token: "synthetic-fresh-order-recovery-verification" } };
    const recovered = await transport.send(recovery);
    assert.equal(recovered.status, 200); assert.equal(p8PublicReceipt(recovered, P5_NOW).kind, "order_submitted");
    assert.deepEqual(await store.state(), before); assert.equal((await store.database.query<{ n: number }>("SELECT count(*)::int AS n FROM orders")).rows[0]?.n, 1);
    const receipt = p8PublicReceipt(await transport.send(await quotedOrder(transport, "instapay", key + "transfer")), P5_NOW);
    if (receipt.kind !== "manual_transfer_awaiting_proof") throw new Error("Expected original transfer receipt");
    const upload = p8ProofUploadRequest(receipt, new Blob([new Uint8Array(p6Png()).buffer]), "synthetic-fresh-proof-verification", key + "proof", P5_NOW);
    lose.path = upload.path; await assert.rejects(transport.send(upload), failure("network"));
    assert.equal(wire.filter((p) => p === upload.path).length, 1); assert.equal(store.calls.put, 1);
    const after = await store.state();
    assert.ok(upload.body instanceof FormData); upload.body.set("turnstile_token", "synthetic-fresh-proof-recovery-verification");
    const ack = await transport.send(upload);
    assert.equal(p8PublicReceipt(ack, P5_NOW, receipt.reference).kind, "manual_transfer_pending_review");
    assert.deepEqual(await store.state(), after); assert.equal(store.calls.put, 1);
    const changed = { ...input, body: { ...(input.body as Record<string, unknown>), name: "Changed Synthetic Name" } };
    assert.equal((await transport.send(changed)).status, 409);
  } finally { transport.close(); await store.database.close(); }
});
