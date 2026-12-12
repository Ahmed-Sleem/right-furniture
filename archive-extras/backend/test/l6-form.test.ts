/** Native form/controller/cart handoff. Not mounted public runtime, actual customer browser, live CAPTCHA or payment evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CheckoutView, type CheckoutVerification } from "../src/checkout/view.js";
import { checkoutCartItems, checkoutCartRequest } from "../src/checkout/cart.js";
import { P5_PUBLIC_TEXT_LIMITS } from "../src/workflows/p5-validation.js";
import { actionButton as sharedAction, textElement as sharedText } from "../src/browser/dom.js";
import { actionButton as staffAction, textElement as staffText } from "../src/admin/dom.js";
import { formatEgp } from "../src/browser/money.js";
import { adminEgp } from "../src/admin/orders-model.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";

const cart = () => [{ productId: "right-sofa", variantId: "standard", q: 1, i: 0, vi: 0, price: 1, variantLabel: "UNTRUSTED LOCAL PRICE/LABEL" }];
const reference = "RF-SYNTHETIC-FORM-0001";
const token = "synthetic-fresh-widget-verification";
function quote(now = P5_NOW) { return { catalog_version: "synthetic-v1", quote_token: "synthetic_form_quote_" + "q".repeat(40), quote_expires_at: new Date(now + 300_000).toISOString(),
  lines: [{ product_id: "right-sofa", variant_id: "standard", product_label: "RIGHT SOFA", variant_label: "Standard", quantity: 1, unit_price_piastres: 3_490_000, line_total_piastres: 3_490_000 }],
  subtotal_piastres: 3_490_000, delivery_fee_piastres: 100_000, total_piastres: 3_590_000, currency: "EGP", tax_included: true }; }
function transfer(now = P5_NOW) { return { reference, status: "new", payment_state: "awaiting_proof", instapay: { kind: "awaiting_proof", transfer_code: "RF-ABCD2345EFGH", expected_total_piastres: 3_590_000, currency: "EGP",
  instructions: { version: "synthetic-v1", recipient_label: "Synthetic Receiver", recipient_address: "synthetic@receiver.test" }, proof_upload: { capability: "synthetic-private-form-capability", expires_at: new Date(now + 60_000).toISOString() } } }; }
function reply(data: unknown, status = 200) { return new Response(JSON.stringify({ data, request_id: "rf_synthetic_form_request_0001" }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function problem(status: number, code: string) { return new Response(JSON.stringify({ error: { code, request_id: "rf_synthetic_form_request_0001", message: "PRIVATE SQL UPSTREAM" } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
const tick = async () => { await new Promise((done) => setImmediate(done)); };
async function until(predicate: () => boolean) { const end = Date.now() + 5000; while (!predicate() && Date.now() < end) await new Promise((done) => setTimeout(done, 10)); assert.ok(predicate(), "expected form state before bounded deadline"); }
function harness(fetcher?: HttpFetch) {
  const window = new JSDOM("<!doctype html><html><body><div id=app></div></body></html>", { url: `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}/`, pretendToBeVisual: true }).window;
  const root = window.document.getElementById("app")!; const wire: { path: string; init: RequestInit }[] = [];
  let keys = 0; let clock = P5_NOW;
  const control = { cart: cart() as unknown, failMount: false, failDestroy: false, failToken: false, verificationToken: token as string | undefined, mounts: 0, takes: 0, resets: 0, destroys: 0,
    respond: async (path: string, _init: RequestInit): Promise<Response> => path.endsWith("/quote") ? reply(quote(clock)) : reply({ reference, status: "new", payment_state: "pay_on_delivery" }, 201) };
  const verification: CheckoutVerification = { mount(host) { control.mounts++; if (control.failMount) throw new Error("PRIVATE provider"); host.append(window.document.createElement("span")); return {
    takeToken() { control.takes++; if (control.failToken) throw new Error("PRIVATE provider token"); return control.verificationToken; },
    reset() { control.resets++; }, destroy() { control.destroys++; if (control.failDestroy) throw new Error("PRIVATE provider cleanup"); host.replaceChildren(); },
  }; } };
  const view = new CheckoutView(root, { cart: { read: () => control.cart }, verification, connection: { now: () => clock, keyFactory: () => `synthetic-checkout-form-intention-key-${++keys}`,
    fetcher: async (path, init) => { wire.push({ path, init }); return fetcher === undefined ? await control.respond(path, init) : await fetcher(path, init); } } });
  const state = () => root.querySelector<HTMLElement>("[data-rf-checkout]")!.dataset.rfState;
  const input = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  function delivery() { input("governorate_city").value = "Cairo"; input("district").value = "Nasr City"; input("address").value = "Synthetic address 100"; }
  function customer(method = "cod") { input("name").value = "Synthetic Customer"; input("primary_mobile").value = "01012345678"; input("email").value = "synthetic.customer@example.test"; (root.querySelector("select") as HTMLSelectElement).value = method; input("confirmed").checked = true; }
  const submit = () => root.querySelector("form")!.requestSubmit();
  async function ready() { delivery(); submit(); await until(() => state() === "ready"); }
  function selectProof() { const file = new File([new Uint8Array(p6Png()).buffer], "PRIVATE-customer-image.png", { type: "image/png" }); Object.defineProperty(input("proof"), "files", { configurable: true, value: [file] }); input("confirmed").checked = true; return file; }
  return { window, root, wire, control, view, state, input, delivery, customer, submit, ready, selectProof, keys: () => keys, advance(ms: number) { clock += ms; }, close() { view.destroy(); (Reflect.get(view, "controller") as { destroy(): void }).destroy(); window.close(); } };
}
const click = (root: HTMLElement, label: string) => { const button = [...root.querySelectorAll("button")].find((b) => b.textContent === label); assert.ok(button, label); button.click(); };

// File input validity is native in actual browsers; synthetic FileList injection supplies only the existing P8 byte path here.
function proofSubmit(h: ReturnType<typeof harness>) { h.root.querySelector("form")!.dispatchEvent(new h.window.Event("submit", { bubbles: true, cancelable: true })); }

test("L6 form cart handoff strips local metadata and shares strict sorted identities, quantity and delivery validators", () => {
  const delivery = { governorate_city: "Cairo", district: "Nasr City", address: "Synthetic address 100" };
  const body = checkoutCartRequest(cart(), delivery); assert.deepEqual(body, { items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }], ...delivery });
  let overridden: unknown;
  assert.doesNotThrow(() => { overridden = checkoutCartRequest(cart(), { ...delivery, items: [{ product_id: "forged" }] } as typeof delivery); });
  assert.deepEqual(overridden, body);
  let reads = 0; const tooMany = Array.from({ length: 31 }, () => ({ get productId() { reads++; return "right-sofa"; }, variantId: "standard", q: 1 }));
  assert.throws(() => checkoutCartItems(tooMany)); assert.equal(reads, 0, "reject an over-limit cart before iterating its lines");
  assert.deepEqual(checkoutCartItems(cart()), [{ productId: "right-sofa", variantId: "standard", quantity: 1 }]);
  for (const input of [[], null, [{ i: 0, vi: 0, q: 1 }], [{ productId: "right-sofa", variantId: "standard", q: 21 }], [...cart(), ...cart()], [null], [{ ...cart()[0], q: "1" }]]) assert.throws(() => checkoutCartRequest(input, delivery));
  assert.throws(() => checkoutCartRequest(cart(), { ...delivery, address: "bad" }));
  assert.equal(staffAction, sharedAction); assert.equal(staffText, sharedText); assert.equal(adminEgp, formatEgp); assert.equal(formatEgp(100001), "EGP 1000.01"); assert.throws(() => formatEgp(-1));
});

test("L6 form starts without IO/widget, native labels/purposes/validity and server quote review precede customer collection", async () => {
  const h = harness();
  try {
    assert.equal(h.wire.length, 0); assert.equal(h.control.mounts, 0); assert.equal(h.state(), "idle");
    h.submit(); await tick(); assert.equal(h.wire.length, 0);
    assert.equal(h.input("address").getAttribute("autocomplete"), "shipping street-address"); assert.equal(h.input("address").maxLength, P5_PUBLIC_TEXT_LIMITS.address);
    await h.ready(); assert.match(h.root.textContent!, /EGP 34900.00.*EGP 1000.00.*EGP 35900.00/su); assert.doesNotMatch(h.root.textContent!, /UNTRUSTED|LOCAL PRICE/u);
    assert.equal(h.control.mounts, 1); assert.equal(h.root.querySelectorAll("label input, label textarea, label select").length, h.root.querySelectorAll("input,textarea,select").length);
    assert.equal(h.input("name").getAttribute("autocomplete"), "shipping name"); assert.equal(h.input("email").type, "email"); assert.equal(h.input("name").maxLength, P5_PUBLIC_TEXT_LIMITS.name);
    assert.equal(h.root.querySelector('[role="status"]')!.getAttribute("aria-live"), "polite"); assert.equal(h.window.document.activeElement?.tagName, "H2");
    assert.deepEqual([...h.root.querySelectorAll("select option")].map((v) => (v as HTMLOptionElement).value), ["", "cod", "instapay"]);
    assert.match(h.root.textContent!, /Refreshing or leaving loses recovery details/u); assert.equal(h.root.querySelector('a[href^="tel:"]')!.getAttribute("href"), "tel:+201222290290");
    const body = JSON.parse(h.wire[0]!.init.body as string); assert.equal(body.items[0].product_id, "right-sofa"); assert.equal(body.address, "Synthetic address 100");
  } finally { h.close(); }
});

test("L6 form native confirmation/customer validation and widget failures cannot dispatch or expose tokens", async () => {
  const h = harness();
  try {
    await h.ready(); h.customer(); h.input("confirmed").checked = false; h.submit(); h.root.querySelector("form")!.dispatchEvent(new h.window.Event("submit", { cancelable: true })); await tick(); assert.equal(h.wire.length, 1); assert.equal(h.control.takes, 0);
    h.input("confirmed").checked = true; h.control.verificationToken = undefined; h.submit(); await tick(); assert.equal(h.wire.length, 1); assert.match(h.root.textContent!, /Complete fresh security verification/u);
    h.control.failToken = true; h.submit(); await tick(); assert.equal(h.wire.length, 1);
    h.control.failToken = false; h.control.verificationToken = token; h.input("primary_mobile").value = "bad"; h.submit(); await tick(); assert.equal(h.state(), "ready"); assert.equal(h.wire.length, 1); assert.equal(h.input("name").value, "Synthetic Customer");
    assert.doesNotMatch(h.root.innerHTML, /synthetic-fresh-widget-verification|PRIVATE provider|turnstile_token/u);
  } finally { h.close(); }
  const failed = harness();
  try { failed.control.failMount = true; await failed.ready(); failed.customer(); failed.submit(); await tick(); assert.equal(failed.wire.length, 1); assert.match(failed.root.textContent!, /verification/u); failed.control.failMount = false; const retryButton = [...failed.root.querySelectorAll("button")].find((button) => button.textContent === "Retry security verification")!; click(failed.root, "Retry security verification"); assert.equal(failed.control.mounts, 2); assert.equal(retryButton.isConnected, false); retryButton.click(); assert.equal(failed.control.mounts, 2); failed.submit(); await until(() => failed.state() === "receipt"); } finally { failed.close(); }
});

test("L6 form current-cart changes invalidate only unsubmitted quotes; detached old forms cannot send", async () => {
  const h = harness();
  try {
    await h.ready(); h.customer(); const old = h.root.querySelector("form")!; const oldName = h.input("name");
    h.control.cart = [{ ...cart()[0], q: 2 }]; h.submit(); await tick(); assert.equal(h.state(), "idle"); assert.equal(h.wire.length, 1); assert.match(h.root.textContent!, /cart changed/u); assert.equal(oldName.value, "");
    let detachedValidityChecks = 0; old.reportValidity = () => { detachedValidityChecks++; return true; };
    old.dispatchEvent(new h.window.Event("submit", { cancelable: true })); await tick(); assert.equal(detachedValidityChecks, 0); assert.equal(h.wire.length, 1); assert.equal(h.keys(), 0);
    h.control.cart = cart(); await h.ready(); click(h.root, "Edit delivery or refresh quote"); assert.equal(h.state(), "idle"); assert.equal(h.wire.length, 2);
  } finally { h.close(); }
});

test("L6 form pending order disables controls, destroys verification, excludes double submit and clears private detached fields on receipt", async () => {
  const h = harness(); const late = deferred<Response>();
  try {
    await h.ready(); h.customer(); const form = h.root.querySelector("form")!; const name = h.input("name"); h.control.respond = async () => await late.promise;
    h.submit(); assert.equal(h.state(), "submitting"); assert.equal(form.querySelector("fieldset")!.disabled, true); assert.equal(h.control.destroys, 1);
    form.dispatchEvent(new h.window.Event("submit", { cancelable: true })); await tick(); assert.equal(h.wire.length, 2); assert.equal(h.keys(), 1); assert.equal(h.control.takes, 1);
    late.resolve(reply({ reference, status: "new", payment_state: "pay_on_delivery" }, 201)); await until(() => h.state() === "receipt");
    assert.equal(name.value, ""); assert.equal(name.defaultValue, ""); assert.equal(h.root.querySelectorAll("input,textarea,select,form").length, 0); assert.match(h.root.textContent!, /Order received.*Payment is due on delivery/su); assert.match(h.root.textContent!, /Staff will call/u);
    assert.doesNotMatch(h.root.textContent!, /Synthetic Customer|PRIVATE|paid/u);
  } finally { late.resolve(reply({})); h.close(); }
});

test("L6 form definitive rejection preserves editable fields and mounts fresh verification; expiry requires a new quote", async () => {
  const h = harness();
  try {
    await h.ready(); h.customer("instapay"); h.control.respond = async () => problem(422, "payment_method_unavailable"); h.submit(); await until(() => h.state() === "ready");
    assert.equal(h.input("name").value, "Synthetic Customer"); assert.match(h.root.textContent!, /No order was created/u); assert.equal(h.control.mounts, 2);
    h.advance(300_000); h.submit(); await tick(); assert.equal(h.state(), "error"); assert.equal(h.wire.length, 2); assert.match(h.root.textContent!, /quote expired/u); assert.equal(h.root.querySelector('[name="name"]'), null);
  } finally { h.close(); }
});

test("L6 form uncertain order offers only original recovery with fresh verification, unchanged business/key despite cart edits", async () => {
  const h = harness();
  try {
    await h.ready(); h.customer(); const old = h.root.querySelector("form")!; const name = h.input("name"); h.control.respond = async () => { throw new Error("PRIVATE lost response"); };
    h.submit(); await until(() => h.state() === "uncertain"); assert.equal(name.value, ""); assert.equal(h.root.querySelector('[name="name"]'), null); assert.match(h.root.textContent!, /cannot confirm the result/u);
    h.control.cart = [{ ...cart()[0], q: 2 }]; const count = h.wire.length; old.dispatchEvent(new h.window.Event("submit", { cancelable: true })); await tick(); assert.equal(h.wire.length, count);
    h.input("confirmed").checked = true; h.control.verificationToken = token + "-fresh"; h.control.respond = async () => reply({ reference, status: "new", payment_state: "pay_on_delivery" }); h.submit(); await until(() => h.state() === "receipt");
    assert.equal(h.keys(), 1); assert.equal(new Headers(h.wire[1]!.init.headers).get("Idempotency-Key"), new Headers(h.wire[2]!.init.headers).get("Idempotency-Key"));
    const first = JSON.parse(h.wire[1]!.init.body as string); const retry = JSON.parse(h.wire[2]!.init.body as string); assert.notEqual(first.turnstile_token, retry.turnstile_token); delete first.turnstile_token; delete retry.turnstile_token; assert.deepEqual(retry, first); assert.equal(retry.items[0].quantity, 1);
    assert.equal(h.control.resets, 2); assert.doesNotMatch(h.root.textContent!, /PRIVATE/u);
  } finally { h.close(); }
});

test("L6 form app-switch clears visible proof/widget and resumes original code without IO; expired recovery is phone support", async () => {
  const h = harness(); let hidden = false; Object.defineProperty(h.window.document, "hidden", { configurable: true, get: () => hidden });
  try {
    await h.ready(); h.customer("instapay"); h.control.respond = async () => reply(transfer(), 201); h.submit(); await until(() => h.state() === "receipt");
    assert.match(h.root.textContent!, /RF-ABCD2345EFGH/u); assert.match(h.root.textContent!, /EGP 35900.00/u); const file = h.input("proof"); assert.equal(file.accept, "image/jpeg,image/png,image/webp");
    hidden = true; h.window.document.dispatchEvent(new h.window.Event("visibilitychange")); assert.equal(h.state(), "paused"); assert.equal(h.root.querySelector("input"), null); assert.doesNotMatch(h.root.textContent!, /RF-ABCD2345EFGH|synthetic@receiver/u); assert.equal(file.value, "");
    hidden = false; h.window.document.dispatchEvent(new h.window.Event("visibilitychange")); assert.equal(h.state(), "paused"); click(h.root, "Continue original transfer"); assert.equal(h.state(), "receipt"); assert.equal(h.wire.length, 2); assert.match(h.root.textContent!, /RF-ABCD2345EFGH/u);
    hidden = true; h.window.document.dispatchEvent(new h.window.Event("visibilitychange")); h.advance(60_000); hidden = false; click(h.root, "Continue original transfer");
    assert.equal(h.state(), "support"); assert.equal(h.root.querySelector("input"), null); assert.match(h.root.textContent!, /Do not place another order/u); assert.equal(h.wire.length, 2);
  } finally { h.close(); }
});

test("L6 form hidden pending/pagehide/destroy erase DOM and late private responses cannot restore checkout", async () => {
  for (const event of ["visibilitychange", "pagehide", "destroy"]) {
    const h = harness(); const late = deferred<Response>();
    try {
      await h.ready(); h.customer(); const name = h.input("name"); h.control.respond = async () => await late.promise; h.control.failDestroy = true; h.submit();
      if (event === "destroy") h.view.destroy(); else { if (event === "visibilitychange") Object.defineProperty(h.window.document, "hidden", { value: true }); (event === "pagehide" ? h.window : h.window.document).dispatchEvent(new h.window.Event(event)); }
      assert.equal(name.value, ""); assert.equal(h.root.querySelector("input"), null); assert.ok(h.wire[1]!.init.signal?.aborted);
      late.resolve(reply(transfer(), 201)); await tick(); assert.doesNotMatch(h.root.textContent!, /Synthetic Customer|RF-ABCD2345EFGH|PRIVATE/u);
      if (event === "destroy") assert.equal(h.root.childElementCount, 0); else { assert.equal(h.state(), "closed"); assert.match(h.root.textContent!, /Do not place another order/u); }
    } finally { late.resolve(reply({})); h.close(); }
  }
});

test("L6 form actual composed COD submits through native controls and creates exactly one staff-handled order", async () => {
  const store = await createL4HttpFixture();
  const h = harness(async (path, init) => { const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost; const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`); return await store.handler(new Request(`https://${host}${path}`, { ...init, headers })); });
  try {
    await h.ready(); h.customer(); h.submit(); await until(() => h.state() === "receipt"); assert.match(h.root.textContent!, /Order received/u);
    assert.deepEqual((await store.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders")).rows, [{ status: "new", payment_state: "pay_on_delivery" }]); assert.equal(h.wire.length, 2);
    assert.equal(JSON.parse(h.wire[1]!.init.body as string).name, "Synthetic Customer");
    assert.deepEqual((await store.database.query<{ name: string }>("SELECT contact_snapshot->>'name' AS name FROM orders")).rows, [{ name: "Synthetic Customer" }]);
  } finally { h.close(); await store.database.close(); }
});

test("L6 form actual composed InstaPay proof loss recovers same original file/key to staff review, without a second upload", async () => {
  const store = await createL4HttpFixture(); let loseProof = true;
  const h = harness(async (path, init) => { const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost; const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`);
    const response = await store.handler(new Request(`https://${host}${path}`, { ...init, headers }));
    if (path.endsWith("instapay-proof") && loseProof) { loseProof = false; await response.body?.cancel(); throw new Error("PRIVATE committed proof reply lost"); } return response;
  });
  try {
    await h.ready(); h.customer("instapay"); h.submit(); await until(() => h.state() === "receipt"); h.selectProof();
    // Test-only FileList object cannot satisfy jsdom's internal file constraint; native real-browser picker remains a later gate.
    h.input("proof").required = false; proofSubmit(h); await until(() => h.state() === "uncertain");
    assert.equal(h.root.querySelector('input[type="file"]'), null); assert.equal(store.calls.put, 1); h.input("confirmed").checked = true; h.control.verificationToken = token + "fresh-proof"; h.submit(); await until(() => h.state() === "receipt");
    assert.match(h.root.textContent!, /Proof received—payment awaiting staff verification/u); assert.doesNotMatch(h.root.textContent!, /payment confirmed|Payment complete/u); assert.equal(store.calls.put, 1);
    assert.deepEqual((await store.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders")).rows, [{ status: "new", payment_state: "awaiting_manual_check" }]);
    assert.equal(new Headers(h.wire[2]!.init.headers).get("Idempotency-Key"), new Headers(h.wire[3]!.init.headers).get("Idempotency-Key"));
    const a = h.wire[2]!.init.body as FormData; const b = h.wire[3]!.init.body as FormData; assert.equal(a.get("capability"), b.get("capability")); assert.equal((a.get("proof") as File).name, "proof");
    assert.deepEqual(new Uint8Array(await (a.get("proof") as Blob).arrayBuffer()), new Uint8Array(await (b.get("proof") as Blob).arrayBuffer()));
  } finally { h.close(); await store.database.close(); }
});


test("L6 form invalid cart and oversized proof are preflight errors without order/upload; no raw file metadata in markup", async () => {
  const h = harness();
  try {
    h.control.cart = [{ i: 0, vi: 0, q: 1 }]; h.delivery(); h.submit(); await tick(); assert.equal(h.wire.length, 0); assert.match(h.root.textContent!, /Review your cart/u);
    h.control.cart = cart(); await h.ready(); h.customer("instapay"); h.control.respond = async () => reply(transfer(), 201); h.submit(); await until(() => h.state() === "receipt");
    h.input("proof").required = false; Object.defineProperty(h.input("proof"), "files", { configurable: true, value: [new File([new Uint8Array(2 * 1024 * 1024 + 1)], "PRIVATE-oversized.png")] }); h.input("confirmed").checked = true;
    proofSubmit(h); await tick(); assert.equal(h.wire.length, 2); assert.equal(h.state(), "receipt"); assert.match(h.root.textContent!, /Check the proof file/u); assert.doesNotMatch(h.root.innerHTML, /PRIVATE-oversized|synthetic-private-form-capability/u);
    Object.defineProperty(h.input("proof"), "files", { configurable: true, value: [] }); proofSubmit(h); await tick(); assert.equal(h.wire.length, 2); assert.match(h.root.textContent!, /exactly one/u);
  } finally { h.close(); }
});
