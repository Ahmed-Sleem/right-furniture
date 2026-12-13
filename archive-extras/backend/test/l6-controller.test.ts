/** Per-intention checkout state and real composed synthetic authority; no mounted customer UI/AT/live payment evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CheckoutController, type CheckoutState, type CheckoutControllerOptions } from "../src/checkout/controller.js";
import { checkoutQuote } from "../src/checkout/model.js";
import { parseP5QuoteRequest } from "../src/workflows/p5-validation.js";
import { p6Png } from "./support/p6-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { P5_NOW, p5QuoteBody, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";

const requestId = "rf_synthetic_checkout_controller_0001";
const token = "synthetic-fresh-order-verification";
const reference = "RF-SYNTHETIC-ORDER-0001";
const quoteToken = "synthetic_quote_" + "q".repeat(40);
const details = (method: "cod" | "instapay" | "card" = "cod") => ({ name: "Synthetic Customer", primary_mobile: "010 1234 5678", email: "synthetic.customer@example.test", spare_mobiles: ["01112345678"], payment_method: method });
const proof = () => new File([new Uint8Array(p6Png()).buffer], "PRIVATE-original-proof.png", { type: "image/png" });
function quoteData(now = P5_NOW) {
  return { catalog_version: "synthetic-v1", quote_token: quoteToken, quote_expires_at: new Date(now + 300_000).toISOString(),
    lines: [{ product_id: "right-sofa", variant_id: "standard", product_label: "RIGHT SOFA", variant_label: "Standard", quantity: 1, unit_price_piastres: 3_490_000, line_total_piastres: 3_490_000 }],
    subtotal_piastres: 3_490_000, delivery_fee_piastres: 100_000, total_piastres: 3_590_000, currency: "EGP", tax_included: true,
    private_unused: "PRIVATE-response-material" };
}
function transferData(now = P5_NOW) {
  return { reference, status: "new", payment_state: "awaiting_proof", instapay: { kind: "awaiting_proof", transfer_code: "RF-ABCD2345EFGH", expected_total_piastres: 3_590_000, currency: "EGP",
    instructions: { version: "synthetic-v1", recipient_label: "Synthetic Recipient", recipient_address: "receipt@synthetic.test" },
    proof_upload: { capability: "synthetic-private-capability", expires_at: new Date(now + 60_000).toISOString() } } };
}
function envelope(data: unknown, status = 200): Response { return new Response(JSON.stringify({ data, request_id: requestId }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function problem(status: number, code: string): Response { return new Response(JSON.stringify({ error: { code, request_id: requestId, message: "PRIVATE SQL/PII" } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
interface Wire { path: string; init: RequestInit }
function harness(options: Pick<CheckoutControllerOptions, "document" | "keyFactory" | "now" | "onOrderAccepted"> = {}) {
  let clock = P5_NOW; let keys = 0; const wire: Wire[] = [];
  const control = { respond: async (path: string, _init: RequestInit): Promise<Response> => path.endsWith("/quote") ? envelope(quoteData(clock)) : envelope({ reference, status: "new", payment_state: "pay_on_delivery" }, 201) };
  const controller = new CheckoutController({ ...options, now: options.now ?? (() => clock), keyFactory: options.keyFactory ?? (() => `synthetic-checkout-controller-key-${++keys}`),
    fetcher: async (path, init) => { wire.push({ path, init }); return await control.respond(path, init); } });
  const transport = Reflect.get(controller, "transport") as { send: (...args: unknown[]) => Promise<unknown> }; let attempts = 0;
  const send = transport.send.bind(transport); transport.send = (...args) => { attempts++; return send(...args); };
  return { attempts: () => attempts, controller, wire, control, advance(ms: number) { clock += ms; }, keys: () => keys };
}
function publicOnly(state: CheckoutState) {
  assert.doesNotMatch(JSON.stringify(state), /PRIVATE|quote_token|proofUpload|capability|turnstile|primary_mobile|spare_mobiles|address|idempotency|Synthetic Customer|original-proof|synthetic_quote_/u);
}
function dom() { return new JSDOM("<!doctype html><html><body></body></html>", { url: "https://www.synthetic-shop.test/", pretendToBeVisual: true }).window; }

test("L6 controller quote projection matches requested lines, strict dates and safe integer facts without retaining unrelated fields", () => {
  const requested = parseP5QuoteRequest(p5QuoteBody()); const raw = quoteData();
  const result = checkoutQuote({ status: 200, data: raw }, requested, P5_NOW);
  assert.equal(result.display.total_piastres, 3_590_000); assert.equal(result.display.delivery_fee_piastres, 100_000); publicOnly({ kind: "ready", quote: result.display });
  const mutations = [
    { quote_expires_at: "2027-02-30T10:00:00Z" }, { quote_expires_at: new Date(P5_NOW).toISOString() }, { currency: "USD" }, { total_piastres: Number.MAX_SAFE_INTEGER + 1 },
    { lines: [{ ...raw.lines[0], quantity: 2 }] }, { lines: [{ ...raw.lines[0], product_id: "another-product" }] },
    { lines: [{ ...raw.lines[0], unit_price_piastres: -1 }] }, { lines: [{ ...raw.lines[0], product_label: "<img onerror=x>" }] }, { lines: [] },
  ];
  for (const patch of mutations) assert.throws(() => checkoutQuote({ status: 200, data: { ...raw, ...patch } }, requested, P5_NOW));
  assert.throws(() => checkoutQuote({ status: 201, data: raw }, requested, P5_NOW));
  assert.throws(() => checkoutQuote({ status: 200, data: raw }, requested, NaN));
});

test("L6 controller has no implicit work, excludes busy/repeated submissions, snapshots normalized details and hides private intent", async () => {
  const h = harness(); const late = deferred<Response>();
  try {
    assert.equal(h.wire.length, 0); assert.deepEqual(h.controller.snapshot(), { kind: "idle" });
    await h.controller.quote(p5QuoteBody()); const snapshot = h.controller.snapshot();
    assert.equal(snapshot.kind, "ready"); if (snapshot.kind === "ready") snapshot.quote.lines[0]!.unit_price_piastres = 1;
    assert.equal((h.controller.snapshot() as { quote: { lines: { unit_price_piastres: number }[] } }).quote.lines[0]!.unit_price_piastres, 3_490_000);
    h.control.respond = async () => await late.promise;
    const input = details(); const sent = h.controller.submit(input, token); input.name = "Changed After Dispatch";
    await h.controller.submit(details("instapay"), token); await h.controller.quote(p5QuoteBody()); await h.controller.retryOrder(token);
    assert.equal(h.wire.length, 2); assert.equal(h.keys(), 1); assert.equal(h.controller.snapshot().kind, "submitting");
    const body = JSON.parse(h.wire[1]!.init.body as string); assert.equal(body.name, "Synthetic Customer"); assert.equal(body.primary_mobile, "+201012345678");
    assert.equal(body.payment_method, "cod"); assert.equal(body.quote_token, quoteToken); assert.equal(body.items[0].quantity, 1);
    late.resolve(envelope({ reference, status: "new", payment_state: "pay_on_delivery" }, 201)); await sent;
    const state = h.controller.snapshot(); assert.equal(state.kind, "receipt"); publicOnly(state);
    await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token); assert.equal(h.wire.length, 2);
    h.controller.close(); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: false });
  } finally { h.controller.destroy(); }
});

test("L6 controller rejects invalid details, method, quote overrides, key and verification before sending; expiry never submits", async () => {
  const h = harness();
  try {
    await h.controller.quote({ ...p5QuoteBody(), items: [] }); assert.deepEqual(h.controller.snapshot(), { kind: "error", reason: "invalid_input" }); assert.equal(h.wire.length, 0);
    await h.controller.quote(p5QuoteBody());
    for (const input of [details("card"), { ...details(), primary_mobile: "bad" }, { ...details(), items: [] }, { ...details(), quote_token: "forged" }, { ...details(), spare_mobiles: ["01012345678"] }]) {
      await h.controller.submit(input, token); const state = h.controller.snapshot(); assert.equal(state.kind, "ready"); if (state.kind === "ready") assert.equal(state.issue, "invalid_input");
    }
    await h.controller.submit(details(), "short"); assert.equal(h.wire.length, 1);
    h.advance(300_000); await h.controller.submit(details(), token); assert.deepEqual(h.controller.snapshot(), { kind: "error", reason: "quote_expired" }); assert.equal(h.wire.length, 1);
  } finally { h.controller.destroy(); }
  const bad = harness({ keyFactory: () => "short" });
  try { await bad.controller.quote(p5QuoteBody()); await assert.doesNotReject(bad.controller.submit(details(), token), "bad key must remain a safe preflight error"); assert.equal(bad.controller.snapshot().kind, "ready"); assert.equal(bad.wire.length, 1); } finally { bad.controller.destroy(); }
});

test("L6 controller generates a cryptographic UUID key by default, never browser-derived payment success", async () => {
  let observedKey: string | null = null;
  const controller = new CheckoutController({ now: () => P5_NOW, fetcher: async (path, init) => {
    if (path.endsWith("/quote")) return envelope(quoteData());
    observedKey = new Headers(init.headers).get("Idempotency-Key");
    return envelope({ reference, status: "new", payment_state: "paid" }, 201);
  } });
  try { await controller.quote(p5QuoteBody()); await controller.submit(details(), token); assert.match(observedKey!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u); assert.equal(controller.snapshot().kind, "uncertain"); } finally { controller.destroy(); }
});

test("L6 controller definitive first rejection permits explicit corrected intent, but uncertainty is sticky across later rejections", async () => {
  for (const [status, code] of [[400, "bad_request"], [413, "payload_too_large"], [422, "unprocessable_entity"], [422, "payment_method_unavailable"], [429, "too_many_requests"]] as const) {
    const h = harness();
    try {
      await h.controller.quote(p5QuoteBody()); h.control.respond = async () => problem(status, code);
      await h.controller.submit(details(), token); assert.equal(h.controller.snapshot().kind, "ready");
      await h.controller.submit(details(), token + "new"); assert.equal(h.keys(), 2);
    } finally { h.controller.destroy(); }
  }
  for (const [status, code] of [[500, "internal_error"], [503, "service_unavailable"], [400, "conflict"]] as const) {
    const h = harness();
    try {
      await h.controller.quote(p5QuoteBody()); h.control.respond = async () => problem(status, code); await h.controller.submit(details(), token);
      assert.equal(h.controller.snapshot().kind, "uncertain"); h.control.respond = async () => problem(422, "unprocessable_entity");
      await h.controller.retryOrder("short"); assert.equal(h.wire.length, 2);
      await h.controller.retryOrder(token + "fresh"); assert.equal(h.controller.snapshot().kind, "uncertain");
      await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token); assert.equal(h.keys(), 1); assert.equal(h.wire.length, 3); publicOnly(h.controller.snapshot());
      h.control.respond = async () => problem(409, "conflict"); await h.controller.retryOrder(token + "fresh-again"); assert.equal(h.controller.snapshot().kind, "support");
      await h.controller.quote(p5QuoteBody()); assert.equal(h.wire.length, 4);
    } finally { h.controller.destroy(); }
  }
});

test("L6 controller stale/denied first replies clear quote; expired unknown intent locks to support without a new key or quote", async () => {
  for (const [status, code] of [[409, "quote_stale"], [401, "unauthorized"], [403, "unauthorized"], [404, "not_found"]] as const) {
    const h = harness();
    try { await h.controller.quote(p5QuoteBody()); h.control.respond = async () => problem(status, code); await h.controller.submit(details(), token); assert.equal(h.controller.snapshot().kind, "error"); publicOnly(h.controller.snapshot()); } finally { h.controller.destroy(); }
  }
  const h = harness();
  try {
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => { throw new Error("PRIVATE reply lost"); }; await h.controller.submit(details(), token);
    h.advance(300_000); await h.controller.retryOrder(token + "fresh"); assert.deepEqual(h.controller.snapshot(), { kind: "support" });
    await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token); assert.equal(h.wire.length, 2); assert.equal(h.keys(), 1);
    h.controller.close(); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: true });
  } finally { h.controller.destroy(); }
});

test("L6 controller requires method-consistent and amount-consistent receipt; initial missing/expired continuation is support only", async () => {
  const cases = [
    { method: "cod" as const, data: transferData(), expected: "uncertain" },
    { method: "instapay" as const, data: { reference, status: "new", payment_state: "pay_on_delivery" }, expected: "uncertain" },
    { method: "instapay" as const, data: { ...transferData(), instapay: { ...transferData().instapay, expected_total_piastres: 1 } }, expected: "uncertain" },
    { method: "instapay" as const, data: { reference, status: "new", payment_state: "awaiting_proof" }, expected: "support" },
    { method: "instapay" as const, data: transferData(P5_NOW - 60_000), expected: "support" },
  ];
  for (const item of cases) {
    const h = harness();
    try { await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(item.data, 201); await h.controller.submit(details(item.method), token); assert.equal(h.controller.snapshot().kind, item.expected); publicOnly(h.controller.snapshot()); } finally { h.controller.destroy(); }
  }
});

test("L6 controller deadline timer emits expiry without polling or another action", { timeout: 4000 }, async () => {
  const observed: string[] = []; const h = harness({ now: Date.now });
  try {
    h.control.respond = async () => envelope({ ...quoteData(Date.now()), quote_expires_at: new Date(Date.now() + 350).toISOString() });
    h.controller.addEventListener("change", () => observed.push(h.controller.snapshot().kind));
    await h.controller.quote(p5QuoteBody()); assert.equal(h.controller.snapshot().kind, "ready");
    await new Promise((done) => setTimeout(done, 550)); assert.ok(observed.includes("error"), "deadline must emit even without snapshot/action");
    assert.deepEqual(h.controller.snapshot(), { kind: "error", reason: "quote_expired" }); assert.equal(h.wire.length, 1);
  } finally { h.controller.destroy(); }
});

test("L6 controller reentrant close prevents dispatch; hidden/pagehide retire pending generations and remove listeners", async () => {
  for (const at of ["quoting", "submitting"]) {
    const h = harness();
    try {
      if (at === "submitting") await h.controller.quote(p5QuoteBody());
      h.controller.addEventListener("change", () => { if (h.controller.snapshot().kind === at) h.controller.close(); });
      if (at === "quoting") await h.controller.quote(p5QuoteBody()); else await h.controller.submit(details(), token);
      assert.equal(h.attempts(), at === "quoting" ? 0 : 1, "reentrant close must prevent even a closed transport call");
      assert.equal(h.wire.length, at === "quoting" ? 0 : 1); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: false });
    } finally { h.controller.destroy(); }
  }
  for (const phase of ["quote", "order"] as const) {
    const window = dom(); const document = window.document; const removed: string[] = [];
    const removeDoc = document.removeEventListener.bind(document); document.removeEventListener = ((name: string, handler: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => { removed.push(name); removeDoc(name, handler, options); }) as typeof document.removeEventListener;
    const removeWindow = window.removeEventListener.bind(window); window.removeEventListener = ((name: string, handler: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => { removed.push(name); removeWindow(name, handler, options); }) as typeof window.removeEventListener;
    const h = harness({ document }); const late = deferred<Response>();
    try {
      if (phase === "order") await h.controller.quote(p5QuoteBody()); h.control.respond = async () => await late.promise;
      const pending = phase === "order" ? h.controller.submit(details(), token) : h.controller.quote(p5QuoteBody());
      Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new window.Event("visibilitychange"));
      assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: phase === "order" }); assert.ok(h.wire.at(-1)!.init.signal?.aborted);
      late.resolve(phase === "order" ? envelope({ reference, status: "new", payment_state: "pay_on_delivery" }, 201) : envelope(quoteData())); await pending;
      assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: phase === "order" });
      assert.ok(removed.includes("pagehide") && removed.includes("visibilitychange"));
      window.dispatchEvent(new window.Event("pageshow")); await h.controller.quote(p5QuoteBody()); assert.equal(h.wire.length, phase === "order" ? 2 : 1);
    } finally { h.controller.destroy(); window.close(); }
  }
});

test("L6 controller payment-app pause retains only original continuation until explicit visible resume or expiry; navigation erases it", async () => {
  const window = dom(); let hidden = false; Object.defineProperty(window.document, "hidden", { get: () => hidden });
  const h = harness({ document: window.document });
  try {
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(transferData(), 201); await h.controller.submit(details("instapay"), token);
    const initial = h.controller.snapshot(); assert.equal(initial.kind, "receipt"); publicOnly(initial);
    hidden = true; window.document.dispatchEvent(new window.Event("visibilitychange")); assert.deepEqual(h.controller.snapshot(), { kind: "paused" });
    h.controller.resumeTransfer(); await h.controller.upload(proof(), token); assert.equal(h.wire.length, 2);
    hidden = false; window.document.dispatchEvent(new window.Event("visibilitychange")); assert.deepEqual(h.controller.snapshot(), { kind: "paused" });
    h.controller.resumeTransfer(); assert.deepEqual(h.controller.snapshot(), initial); assert.equal(h.wire.length, 2);
    hidden = true; window.document.dispatchEvent(new window.Event("visibilitychange")); h.advance(60_000);
    assert.deepEqual(h.controller.snapshot(), { kind: "support", reference }); publicOnly(h.controller.snapshot());
    hidden = false; h.controller.resumeTransfer(); assert.equal(h.wire.length, 2);
    window.dispatchEvent(new window.Event("pagehide")); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: true });
  } finally { h.controller.destroy(); window.close(); }
});

/** Test-only edge bridge; product native transport never constructs Host/Origin or synthetic server authority. */
async function composed() {
  const store = await createL4HttpFixture(); const wire: Wire[] = []; let keyCount = 0;
  const control = { lose: "", now: P5_NOW };
  const fetcher: HttpFetch = async (path, init) => {
    wire.push({ path, init }); const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
    const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`);
    const reply = await store.handler(new Request(`https://${host}${path}`, { ...init, headers }));
    if (control.lose === path) { control.lose = ""; await reply.body?.cancel(); throw new Error("PRIVATE response lost after commit"); }
    return reply;
  };
  const controller = new CheckoutController({ fetcher, now: () => control.now, keyFactory: () => `synthetic-composed-controller-key-${++keyCount}` });
  return { store, wire, controller, control, keys: () => keyCount, async close() { controller.destroy(); await store.database.close(); } };
}

test("L6 controller actual committed COD reply loss recovers one order with immutable intent/same key and caller-fresh verification", async () => {
  const h = await composed();
  try {
    await h.controller.quote(p5QuoteBody()); h.control.lose = "/api/v1/public/orders";
    const input = details(); await h.controller.submit(input, token); input.name = "Changed After Loss";
    assert.equal(h.controller.snapshot().kind, "uncertain"); publicOnly(h.controller.snapshot()); assert.equal(h.wire.length, 2);
    await h.controller.submit(details(), token); await h.controller.quote(p5QuoteBody()); assert.equal(h.wire.length, 2); assert.equal(h.keys(), 1);
    const before = await h.store.state(); await h.controller.retryOrder(token + "fresh-recovery");
    assert.equal(h.controller.snapshot().kind, "receipt"); assert.deepEqual(await h.store.state(), before);
    const original = h.wire[1]!.init; const retry = h.wire[2]!.init;
    assert.equal(new Headers(original.headers).get("Idempotency-Key"), new Headers(retry.headers).get("Idempotency-Key"));
    const firstBody = JSON.parse(original.body as string); const retriedBody = JSON.parse(retry.body as string);
    assert.notEqual(firstBody.turnstile_token, retriedBody.turnstile_token); delete firstBody.turnstile_token; delete retriedBody.turnstile_token; assert.deepEqual(retriedBody, firstBody);
    assert.equal((await h.store.database.query<{ n: number }>("SELECT count(*)::int AS n FROM orders")).rows[0]?.n, 1);
  } finally { await h.close(); }
});

test("L6 controller actual InstaPay original proof loss permits only same-file/key recovery and awaiting review, never paid/fulfilment", async () => {
  const h = await composed();
  try {
    await h.controller.quote(p5QuoteBody()); await h.controller.submit(details("instapay"), token);
    const received = h.controller.snapshot(); assert.equal(received.kind, "receipt"); publicOnly(received);
    if (received.kind !== "receipt") throw new Error("Expected transfer instructions");
    const path = `/api/v1/public/orders/${received.receipt.reference}/instapay-proof`; h.control.lose = path;
    await h.controller.upload(new Blob(), token); assert.equal(h.wire.length, 2);
    await h.controller.upload(proof(), token); assert.equal(h.controller.snapshot().kind, "uncertain"); publicOnly(h.controller.snapshot()); assert.equal(h.store.calls.put, 1);
    const count = h.keys(); await h.controller.upload(new Blob(["different file"]), token); await h.controller.submit(details(), token); assert.equal(h.keys(), count); assert.equal(h.wire.length, 3);
    const before = await h.store.state(); await h.controller.retryProof(""); assert.equal(h.wire.length, 3);
    await h.controller.retryProof(token + "fresh-recovery"); assert.deepEqual(await h.store.state(), before); assert.equal(h.store.calls.put, 1);
    const final = h.controller.snapshot(); assert.equal(final.kind, "receipt"); if (final.kind === "receipt") assert.equal(final.receipt.kind, "manual_transfer_pending_review"); publicOnly(final);
    const first = h.wire[2]!.init; const retry = h.wire[3]!.init;
    assert.equal(new Headers(first.headers).get("Idempotency-Key"), new Headers(retry.headers).get("Idempotency-Key"));
    assert.ok(first.body instanceof FormData && retry.body instanceof FormData);
    assert.equal((first.body.get("proof") as File).name, "proof"); assert.equal(first.body.get("capability"), retry.body.get("capability"));
    assert.notEqual(first.body.get("turnstile_token"), retry.body.get("turnstile_token"));
    assert.deepEqual(new Uint8Array(await (first.body.get("proof") as File).arrayBuffer()), new Uint8Array(await (retry.body.get("proof") as File).arrayBuffer()));
    assert.deepEqual((await h.store.database.query<{ status: string; payment_state: string }>("SELECT status, payment_state FROM orders")).rows, [{ status: "new", payment_state: "awaiting_manual_check" }]);
  } finally { await h.close(); }
});

function privateCleared(controller: CheckoutController) {
  for (const field of ["cart", "quoteValue", "intent", "transfer"]) assert.equal(Reflect.get(controller, field), undefined, `${field} must be dropped`);
}

test("L6 controller terminal/success privacy erases held business/files; upload busy/hidden abort never restores a late acknowledgment", async () => {
  const window = dom(); let hidden = false; Object.defineProperty(window.document, "hidden", { get: () => hidden });
  const h = harness({ document: window.document }); const late = deferred<Response>();
  try {
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(transferData(), 201); await h.controller.submit(details("instapay"), token);
    assert.equal(Reflect.get(h.controller, "cart"), undefined); assert.equal(Reflect.get(h.controller, "quoteValue"), undefined); assert.equal(Reflect.get(h.controller, "intent"), undefined);
    h.control.respond = async () => await late.promise; const pending = h.controller.upload(proof(), token);
    assert.equal(h.controller.snapshot().kind, "uploading"); await h.controller.upload(proof(), token); await h.controller.retryProof(token); assert.equal(h.wire.length, 3); assert.equal(h.keys(), 2); assert.equal(h.attempts(), 3);
    hidden = true; window.document.dispatchEvent(new window.Event("visibilitychange"));
    assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: true }); privateCleared(h.controller); assert.ok(h.wire[2]!.init.signal?.aborted);
    late.resolve(envelope({ reference, payment_state: "awaiting_manual_check" }, 201)); await pending;
    assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: true }); hidden = false; h.controller.resumeTransfer(); assert.equal(h.wire.length, 3);
  } finally { h.controller.destroy(); window.close(); }
  const cod = harness();
  try { await cod.controller.quote(p5QuoteBody()); await cod.controller.submit(details(), token); privateCleared(cod.controller); } finally { cod.controller.destroy(); }
});

test("L6 controller proof errors, wrong acknowledgments and expired capability never permit replacement file/key or payment confirmation", async () => {
  for (const outcome of ["wrong-reference", "paid", "invalid-shape", "server-error", "denied", "expired", "success"] as const) {
    const h = harness();
    try {
      await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(transferData(), 201); await h.controller.submit(details("instapay"), token);
      h.control.respond = async () => outcome === "denied" ? problem(409, "conflict") : outcome === "server-error" ? problem(503, "service_unavailable")
        : envelope({ reference: outcome === "wrong-reference" ? "RF-DIFFERENT-ORDER-0001" : reference,
          payment_state: outcome === "paid" ? "paid" : outcome === "invalid-shape" ? "awaiting_proof" : "awaiting_manual_check" }, 201);
      if (outcome === "expired") h.advance(60_000);
      await h.controller.upload(proof(), token); const state = h.controller.snapshot();
      assert.equal(state.kind, outcome === "denied" || outcome === "expired" ? "support" : outcome === "success" ? "receipt" : "uncertain"); publicOnly(state);
      if (state.kind === "uncertain") {
        h.advance(60_000); await h.controller.retryProof(token + "fresh"); assert.deepEqual(h.controller.snapshot(), { kind: "support", reference });
      }
      privateCleared(h.controller); const count = h.wire.length; const keys = h.keys(); await h.controller.upload(proof(), token); await h.controller.quote(p5QuoteBody()); assert.equal(h.wire.length, count); assert.equal(h.keys(), keys);
      h.controller.close(); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: outcome !== "success" });
    } finally { h.controller.destroy(); }
  }
});

test("L6 controller explicit app-switch return uploads the original capability, and pagehide does not retain it", async () => {
  const window = dom(); let hidden = false; Object.defineProperty(window.document, "hidden", { get: () => hidden }); const h = harness({ document: window.document });
  try {
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(transferData(), 201); await h.controller.submit(details("instapay"), token);
    hidden = true; window.document.dispatchEvent(new window.Event("visibilitychange")); hidden = false; h.controller.resumeTransfer();
    h.control.respond = async () => envelope({ reference, payment_state: "awaiting_manual_check" }, 201); await h.controller.upload(proof(), token);
    assert.equal((h.wire[2]!.init.body as FormData).get("capability"), "synthetic-private-capability"); assert.equal(h.controller.snapshot().kind, "receipt"); privateCleared(h.controller);
    window.dispatchEvent(new window.Event("pagehide")); assert.deepEqual(h.controller.snapshot(), { kind: "closed", needsSupport: false });
  } finally { h.controller.destroy(); window.close(); }
  const window2 = dom(); const h2 = harness({ document: window2.document });
  try {
    await h2.controller.quote(p5QuoteBody()); h2.control.respond = async () => envelope(transferData(), 201); await h2.controller.submit(details("instapay"), token);
    window2.dispatchEvent(new window2.Event("pagehide")); privateCleared(h2.controller); assert.deepEqual(h2.controller.snapshot(), { kind: "closed", needsSupport: true });
  } finally { h2.controller.destroy(); window2.close(); }
});

test("L6 controller malformed/failed quotes never ready and hidden-on-construction cannot dispatch", async () => {
  const h = harness();
  try {
    h.control.respond = async () => { throw new Error("PRIVATE failed"); }; await h.controller.quote(p5QuoteBody()); assert.deepEqual(h.controller.snapshot(), { kind: "error", reason: "quote_failed" });
    h.control.respond = async () => problem(403, "unauthorized"); await h.controller.quote(p5QuoteBody()); assert.deepEqual(h.controller.snapshot(), { kind: "error", reason: "denied" });
    h.control.respond = async () => envelope({ ...quoteData(), lines: [] }); await h.controller.quote(p5QuoteBody()); assert.equal(h.controller.snapshot().kind, "error"); privateCleared(h.controller);
  } finally { h.controller.destroy(); }
  const window = dom(); Object.defineProperty(window.document, "hidden", { value: true }); const h2 = harness({ document: window.document });
  try { await h2.controller.quote(p5QuoteBody()); assert.equal(h2.wire.length, 0); assert.deepEqual(h2.controller.snapshot(), { kind: "closed", needsSupport: false }); } finally { h2.controller.destroy(); window.close(); }
});


test("L6 controller byte ceiling preflights initial intent and explicit recovery before dispatch", async () => {
  const h = harness();
  const items = Array.from({ length: 30 }, (_, i) => ({ product_id: `p${String(i).padStart(2, "0")}${"a".repeat(61)}`, variant_id: "v".repeat(64), quantity: 1 }));
  const cart = { ...p5QuoteBody(), items, address: "界".repeat(500), governorate_city: "界".repeat(120), district: "界".repeat(120) };
  try {
    h.control.respond = async () => envelope({ ...quoteData(), quote_token: "q".repeat(2048), lines: items.map((item) => ({ ...quoteData().lines[0], ...item })) });
    await h.controller.quote(cart); assert.equal(h.controller.snapshot().kind, "ready");
    const customer = { ...details(), name: "界".repeat(120), delivery_notes: "界".repeat(500) };
    await h.controller.submit(customer, "界".repeat(2048));
    const state = h.controller.snapshot(); assert.equal(state.kind, "ready"); if (state.kind === "ready") assert.equal(state.issue, "invalid_input"); assert.equal(h.wire.length, 1); assert.equal(h.keys(), 0);
    h.control.respond = async () => { throw new Error("lost"); }; await h.controller.submit(customer, token);
    assert.equal(h.controller.snapshot().kind, "uncertain"); await h.controller.retryOrder("界".repeat(2048));
    const recovery = h.controller.snapshot(); assert.equal(recovery.kind, "uncertain"); if (recovery.kind === "uncertain") assert.equal(recovery.issue, "verification_required"); assert.equal(h.attempts(), 2); assert.equal(h.wire.length, 2);
  } finally { h.controller.destroy(); }
});


test("L6 controller cart invalidation clears only an unsubmitted quote, never original unknown recovery", async () => {
  const h = harness();
  try {
    await h.controller.quote(p5QuoteBody()); h.controller.invalidateQuote(); assert.deepEqual(h.controller.snapshot(), { kind: "idle" }); privateCleared(h.controller); assert.equal(h.wire.length, 1);
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => { throw new Error("lost"); }; await h.controller.submit(details(), token);
    h.controller.invalidateQuote(); assert.equal(h.controller.snapshot().kind, "uncertain"); assert.equal(h.keys(), 1);
    h.control.respond = async () => envelope({ reference, status: "new", payment_state: "pay_on_delivery" }); await h.controller.retryOrder(token + "fresh"); assert.equal(h.controller.snapshot().kind, "receipt"); assert.equal(h.wire.length, 4);
    h.controller.invalidateQuote(); assert.equal(h.controller.snapshot().kind, "receipt");
  } finally { h.controller.destroy(); }
});


test("L6 accepted-order hook exposes frozen purchased identities once, not PII/capability or proof acknowledgments", async () => {
  const received: unknown[] = []; const h = harness({ onOrderAccepted: (items) => { received.push(items); } });
  try {
    await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token);
    assert.equal(h.controller.snapshot().kind, "receipt"); assert.deepEqual(received, [[{ productId: "right-sofa", variantId: "standard", quantity: 1 }]]);
    assert.ok(Object.isFrozen(received[0])); assert.ok(Object.isFrozen((received[0] as unknown[])[0]));
    await h.controller.submit(details(), token); await h.controller.retryOrder(token); assert.equal(received.length, 1);
    assert.doesNotMatch(JSON.stringify(received), /Synthetic Customer|quote|capability|mobile|address|token|reference/u);
  } finally { h.controller.destroy(); }
});

test("L6 unaccepted/wrong-method/wrong-total/lost order responses never trigger cart acceptance", async () => {
  for (const kind of ["wrong-method", "wrong-total", "malformed", "lost", "denied"] as const) {
    let accepted = 0; const h = harness({ onOrderAccepted: () => { accepted++; } });
    try {
      await h.controller.quote(p5QuoteBody());
      h.control.respond = async () => {
        if (kind === "lost") throw new Error("PRIVATE lost order reply");
        if (kind === "denied") return problem(422, "unprocessable_entity");
        if (kind === "malformed") return envelope({ reference, status: "paid", payment_state: "paid" }, 201);
        const transfer = transferData(); if (kind === "wrong-total") transfer.instapay.expected_total_piastres++;
        return envelope(transfer, 201);
      };
      await h.controller.submit(details(kind === "wrong-total" ? "instapay" : "cod"), token); assert.equal(accepted, 0, kind);
    } finally { h.controller.destroy(); }
  }
});

test("L6 accepted bookkeeping exceptions cannot turn a server receipt into uncertain or allow another order", async () => {
  let accepted = 0; const h = harness({ onOrderAccepted: () => { accepted++; throw new Error("PRIVATE cart failed"); } });
  try {
    await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token); assert.equal(h.controller.snapshot().kind, "receipt");
    await h.controller.quote(p5QuoteBody()); assert.equal(h.controller.snapshot().kind, "receipt"); assert.equal(accepted, 1); assert.equal(h.wire.length, 2);
  } finally { h.controller.destroy(); }
});

test("L6 accepted hook reentrancy cannot revive a controller closed by local teardown", async () => {
  let h: ReturnType<typeof harness>; h = harness({ onOrderAccepted: () => h.controller.close() });
  try { await h.controller.quote(p5QuoteBody()); await h.controller.submit(details(), token); assert.equal(h.controller.snapshot().kind, "closed"); }
  finally { h.controller.destroy(); }
});


test("L6 accepted-order hook is not repeated by an InstaPay proof acknowledgment", async () => {
  let accepted = 0; const h = harness({ onOrderAccepted: () => { accepted++; } });
  try {
    await h.controller.quote(p5QuoteBody()); h.control.respond = async () => envelope(transferData(), 201);
    await h.controller.submit(details("instapay"), token); assert.equal(accepted, 1);
    h.control.respond = async () => envelope({ reference, payment_state: "awaiting_manual_check" }, 201);
    await h.controller.upload(proof(), token); const state = h.controller.snapshot();
    assert.equal(state.kind, "receipt"); if (state.kind === "receipt") assert.equal(state.receipt.kind, "manual_transfer_pending_review");
    assert.equal(accepted, 1); assert.equal(h.wire.length, 3);
  } finally { h.controller.destroy(); }
});
