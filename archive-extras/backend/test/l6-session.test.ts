/** Opt-in route + real form/controller, synthetic verification and composed application. Not public activation. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { CheckoutRouteSession } from "../src/checkout/session.js";
import { ReconciledCheckoutCart, RevisionedCheckoutCart, type CheckoutCartPort } from "../src/checkout/cart-reconciliation.js";
import type { CheckoutVerification } from "../src/checkout/view.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";

const origin = `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}`;
const sofa = (q = 1) => ({ productId: "right-sofa", variantId: "standard", q });
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function until(predicate: () => boolean) { const deadline = Date.now() + 5000; while (!predicate() && Date.now() < deadline) await tick(); assert.ok(predicate(), "expected bounded checkout route state"); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((yes) => { resolve = yes; }); return { promise, resolve }; }
function envelope(data: unknown, status = 200) { return new Response(JSON.stringify({ data, request_id: "rf_synthetic_session_0001" }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function fixture(options: { commit?: (update: () => "updated" | "retained") => Promise<"updated" | "retained">; fetcher?: HttpFetch; port?: (store: RevisionedCheckoutCart) => CheckoutCartPort; navigation?: string; prepare?: (signal: AbortSignal) => Promise<CheckoutVerification> } = {}) {
  const window = new JSDOM('<!doctype html><body><button id=open>Open checkout</button><div id=root></div></body>', { url: origin, pretendToBeVisual: true }).window;
  if (options.navigation !== undefined) Object.defineProperty(window.performance, "getEntriesByType", { value: () => [{ type: options.navigation }] });
  const root = window.document.getElementById("root")!; const store = new RevisionedCheckoutCart([sofa()]); const source = new ReconciledCheckoutCart(options.port?.(store) ?? store, options.commit);
  const control = { preparations: 0, mounts: 0, destroys: 0, keys: 0, signal: undefined as AbortSignal | undefined };
  const verification: CheckoutVerification = { mount(host) { control.mounts++; host.append(window.document.createElement("span")); return { takeToken: () => "synthetic-fresh-session-token", reset() {}, destroy() { control.destroys++; host.replaceChildren(); } }; } };
  const prepare = async (signal: AbortSignal) => { control.preparations++; control.signal = signal; return options.prepare === undefined ? verification : await options.prepare(signal); };
  const wire: { path: string; init: RequestInit }[] = [];
  const fetcher: HttpFetch = async (path, init) => {
    wire.push({ path, init }); if (options.fetcher !== undefined) return await options.fetcher(path, init);
    if (path.endsWith("/quote")) {
      const items = (JSON.parse(init.body as string) as { items: { product_id: string; variant_id: string; quantity: number }[] }).items;
      const subtotal = items.reduce((sum, line) => sum + line.quantity * 3_490_000, 0);
      return envelope({ catalog_version: "synthetic-v1", quote_token: "synthetic-session-quote-" + "q".repeat(40), quote_expires_at: new Date(P5_NOW + 300_000).toISOString(),
        lines: items.map((line) => ({ ...line, product_label: "RIGHT SOFA", variant_label: "Standard", unit_price_piastres: 3_490_000, line_total_piastres: line.quantity * 3_490_000 })),
        subtotal_piastres: subtotal, delivery_fee_piastres: 100_000, total_piastres: subtotal + 100_000, currency: "EGP", tax_included: true });
    }
    return envelope({ reference: "RF-SYNTHETIC-SESSION-0001", status: "new", payment_state: "pay_on_delivery" }, 201);
  };
  const session = new CheckoutRouteSession(root, { cart: source, prepareVerification: prepare, connection: { fetcher, now: () => P5_NOW, keyFactory: () => `synthetic-checkout-session-intention-key-${++control.keys}` } });
  const route = (hash: string) => { window.history.pushState(null, "", hash || "/"); window.dispatchEvent(new window.Event("popstate")); };
  const input = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const state = () => root.querySelector<HTMLElement>("[data-rf-checkout]")?.dataset.rfState;
  const submit = () => root.querySelector("form")!.requestSubmit();
  async function ready() { route("#checkout"); await until(() => state() === "idle"); input("governorate_city").value = "Cairo"; input("district").value = "Nasr City"; input("address").value = "Synthetic address 100"; submit(); await until(() => state() === "ready"); }
  function customer(method = "cod") { input("name").value = "Synthetic Customer"; input("primary_mobile").value = "01012345678"; input("email").value = "synthetic@example.test"; (root.querySelector("select") as HTMLSelectElement).value = method; input("confirmed").checked = true; }
  return { window, root, store, source, control, wire, verification, session, route, input, state, submit, ready, customer, close() { session.destroy(); window.close(); } };
}

test("L6 route is opt-in, shares one document intention, focuses native checkout and retires/re-entry never restarts", async () => {
  const h = fixture();
  try {
    assert.equal(h.control.preparations, 0); assert.equal(h.root.hidden, true); h.window.document.getElementById("open")!.focus();
    h.route("#checkout"); h.window.dispatchEvent(new h.window.Event("hashchange")); await until(() => h.state() === "idle");
    assert.equal(h.control.preparations, 1); assert.equal(h.window.document.activeElement, h.root.querySelector("h2"));
    assert.throws(() => new CheckoutRouteSession(h.root, { cart: h.source }));
    h.input("address").value = "PRIVATE address"; const detached = h.input("address");
    h.route("#shop"); assert.equal(h.root.hidden, true); assert.equal(detached.value, ""); assert.equal(h.window.document.activeElement?.id, "open");
    h.route("#checkout"); assert.equal(h.root.querySelector("form"), null); assert.match(h.root.textContent!, /do not start another/u); assert.equal(h.control.preparations, 1); assert.equal(h.wire.length, 0);
  } finally { h.close(); }
});

test("L6 route late bootstrap after leave/hidden/detach/pagehide/destroy cannot mount or retain customer controls", async () => {
  for (const reason of ["leave", "hidden", "detach", "pagehide", "destroy"] as const) {
    const late = deferred<CheckoutVerification>(); const h = fixture({ prepare: async () => await late.promise });
    try {
      h.route("#checkout"); await until(() => h.control.preparations === 1);
      if (reason === "leave") h.route("#shop");
      if (reason === "hidden") { Object.defineProperty(h.window.document, "hidden", { value: true }); h.window.document.dispatchEvent(new h.window.Event("visibilitychange")); }
      if (reason === "detach") h.root.remove();
      if (reason === "pagehide") h.window.dispatchEvent(new h.window.Event("pagehide"));
      if (reason === "destroy") h.session.destroy();
      late.resolve(h.verification); await tick(); await tick();
      assert.equal(h.root.querySelector("form"), null, reason); assert.equal(h.control.mounts, 0); assert.equal(h.wire.length, 0);
      assert.equal(h.control.signal?.aborted, true, `${reason}: abandoned preparation is aborted`);
    } finally { late.resolve(h.verification); h.close(); }
  }
});

test("L6 reload/history-return and failed/default bootstrap are support-only, never a silent fresh intention", async () => {
  for (const navigation of ["reload", "back_forward"]) {
    const h = fixture({ navigation }); try { h.route("#checkout"); await tick(); assert.equal(h.control.preparations, 0); assert.equal(h.root.querySelector("form"), null); assert.match(h.root.textContent!, /do not start another/u); } finally { h.close(); }
  }
  const h = fixture({ prepare: async () => { throw new Error("PRIVATE bootstrap failure"); } });
  try { h.route("#checkout"); await tick(); await tick(); assert.equal(h.root.querySelector("form"), null); assert.match(h.root.textContent!, /verification is unavailable/u); assert.doesNotMatch(h.root.innerHTML, /PRIVATE/u); h.route("#shop"); h.route("#checkout"); assert.equal(h.control.preparations, 1); } finally { h.close(); }
  const window = new JSDOM('<div id=root></div>', { url: origin + "/#checkout", pretendToBeVisual: true }).window;
  const session = new CheckoutRouteSession(window.document.getElementById("root")!, { cart: new ReconciledCheckoutCart(new RevisionedCheckoutCart([sofa()])) });
  try { await tick(); await tick(); assert.equal(window.document.scripts.length, 0); assert.equal(window.document.querySelector("form"), null); assert.match(window.document.body.textContent!, /verification is unavailable/u); } finally { session.destroy(); window.close(); }
});

test("L6 cart revision changes block stale quote submission even when identities/quantities are unchanged", async () => {
  const h = fixture();
  try { await h.ready(); h.store.replace([]); h.store.replace([sofa()]); h.customer(); h.submit(); await tick(); assert.equal(h.wire.length, 1); assert.equal(h.state(), "idle"); assert.match(h.root.textContent!, /cart changed/u); assert.equal(h.control.keys, 0); } finally { h.close(); }
});

test("L6 accepted late COD receipt reconciles then-current cart only once; cart failure cannot erase receipt", async () => {
  for (const fault of [false, true]) {
    const late = deferred<Response>(); let mutations = 0;
    const h = fixture({ ...(fault ? { port: (store: RevisionedCheckoutCart) => ({ snapshot: () => store.snapshot(), compareExchange() { mutations++; return false; } }) } : {}) });
    // Keep the existing quote adapter; hold the actual order transport only.
    const connection = Reflect.get(Reflect.get(h.session, "options"), "connection") as { fetcher: HttpFetch };
    const send = connection.fetcher; connection.fetcher = async (path, init) => path.endsWith("/orders") ? await late.promise : await send(path, init);
    try {
      await h.ready(); h.customer(); h.submit(); h.store.replace([sofa(3)]); late.resolve(envelope({ reference: "RF-SYNTHETIC-SESSION-0001", status: "new", payment_state: "pay_on_delivery" }, 201));
      await until(() => h.state() === "receipt"); assert.match(h.root.textContent!, /Order received/u); assert.equal(h.store.snapshot().lines[0]!.q, fault ? 3 : 2);
      if (fault) { assert.equal(mutations, 3); assert.match(h.root.textContent!, /cart could not be updated automatically/u); }
      h.route("#shop"); h.route("#checkout"); assert.equal(h.root.querySelector("form"), null);
    } finally { late.resolve(envelope({})); h.close(); }
  }
});

test("L6 composed lost COD order recovers only original key/business then debits once without losing later additions", async () => {
  const store = await createL4HttpFixture(); let lost = false; const keys: (string | null)[] = [];
  const h = fixture({ fetcher: async (path, init) => {
    const headers = new Headers(init.headers); headers.set("Host", TEST_P5_WORKFLOW_INPUT.expectedPublicHost); headers.set("Origin", origin);
    const response = await store.handler(new Request(origin + path, { ...init, headers }));
    if (path.endsWith("/orders")) { keys.push(headers.get("Idempotency-Key")); if (!lost) { lost = true; await response.body?.cancel(); throw new Error("PRIVATE accepted order response lost"); } }
    return response;
  } });
  try {
    await h.ready(); h.customer(); h.submit(); await until(() => h.state() === "uncertain"); assert.equal(h.store.snapshot().lines[0]!.q, 1, "unknown intent cannot debit cart");
    h.store.replace([sofa(4)]); h.input("confirmed").checked = true; h.submit(); await until(() => h.state() === "receipt");
    assert.deepEqual(keys, [keys[0], keys[0]]); assert.equal(h.control.keys, 1); assert.equal(h.store.snapshot().lines[0]!.q, 3);
    assert.equal((await store.database.query("SELECT id FROM orders")).rows.length, 1); assert.match(h.root.textContent!, /Payment is due on delivery/u);
  } finally { h.close(); await store.database.close(); }
});

test("L6 composed InstaPay accepted order debits before proof, app-switch resumes only original transfer and pagehide scrubs", async () => {
  const store = await createL4HttpFixture();
  const h = fixture({ fetcher: async (path, init) => { const headers = new Headers(init.headers); headers.set("Host", TEST_P5_WORKFLOW_INPUT.expectedPublicHost); headers.set("Origin", origin); return await store.handler(new Request(origin + path, { ...init, headers })); } });
  try {
    await h.ready(); h.customer("instapay"); h.submit(); await until(() => h.state() === "receipt"); assert.equal(h.store.snapshot().lines.length, 0); assert.match(h.root.textContent!, /Include this exact transfer code/u);
    Object.defineProperty(h.window.document, "hidden", { configurable: true, value: true }); h.window.document.dispatchEvent(new h.window.Event("visibilitychange")); assert.equal(h.state(), "paused"); assert.doesNotMatch(h.root.textContent!, /receipt@synthetic|RF-[A-Z0-9]{12}/u);
    Object.defineProperty(h.window.document, "hidden", { configurable: true, value: false }); h.window.document.dispatchEvent(new h.window.Event("visibilitychange"));
    const resume = [...h.root.querySelectorAll("button")].find((button) => button.textContent === "Continue original transfer")!; resume.click(); assert.equal(h.state(), "receipt"); assert.match(h.root.textContent!, /Include this exact transfer code/u);
    h.window.dispatchEvent(new h.window.Event("pagehide")); assert.equal(h.root.querySelector("form"), null); assert.doesNotMatch(h.root.textContent!, /receipt@synthetic|RF-[A-Z0-9]{12}/u); assert.equal((await store.database.query("SELECT id FROM orders")).rows.length, 1);
  } finally { h.close(); await store.database.close(); }
});


test("L6 route rejects disconnected roots and non-revisioned cart ports before any bootstrap or form", () => {
  for (const problem of ["root", "cart"]) {
    const window = new JSDOM('<div id=root></div>', { url: origin, pretendToBeVisual: true }).window;
    try {
      const root = window.document.getElementById("root")!; if (problem === "root") root.remove();
      const cart = problem === "cart" ? { read: () => [sofa()] } as unknown as ReconciledCheckoutCart : new ReconciledCheckoutCart(new RevisionedCheckoutCart([sofa()]));
      assert.throws(() => new CheckoutRouteSession(root, { cart }), /Checkout is unavailable/u); assert.equal(window.document.scripts.length, 0); assert.equal(root.querySelector("form"), null);
    } finally { window.close(); }
  }
});


test("L6 async cart bookkeeping cannot delay or erase a known COD receipt, leak errors, or revive a destroyed view", async () => {
  for (const exit of [false, true]) {
    const late = deferred<"updated" | "retained">(); const h = fixture({ commit: () => late.promise });
    try {
      await h.ready(); h.customer(); h.submit(); await until(() => h.state() === "receipt");
      assert.match(h.root.textContent!, /Order received/u); assert.equal(h.wire.length, 2);
      const status = h.root.querySelector('[role="status"]')!;
      if (exit) h.session.destroy(); const html = h.root.innerHTML; const detachedStatus = status.textContent;
      late.resolve("retained"); await tick(); await tick();
      if (exit) { assert.equal(h.root.innerHTML, html, "late cart result cannot revive retired UI"); assert.equal(status.textContent, detachedStatus, "no late mutation of detached receipt"); }
      else { assert.match(h.root.textContent!, /cart could not be updated automatically/u); assert.equal(h.state(), "receipt"); assert.equal(h.wire.length, 2); }
    } finally { late.resolve("retained"); h.close(); }
  }
});

test("L6 asynchronous cart failure preserves native InstaPay controls and cannot reset the original proof form", async () => {
  let reject!: (error: Error) => void; const late = new Promise<"updated" | "retained">((_, no) => { reject = no; });
  const store = await createL4HttpFixture();
  const h = fixture({ commit: () => late, fetcher: async (path, init) => { const headers = new Headers(init.headers); headers.set("Host", TEST_P5_WORKFLOW_INPUT.expectedPublicHost); headers.set("Origin", origin); return await store.handler(new Request(origin + path, { ...init, headers })); } });
  h.source.accepted = () => late; // Explicitly exercise a rejecting application cart port, outside the reconciler's own catch.
  try {
    await h.ready(); h.customer("instapay"); h.submit(); await until(() => h.state() === "receipt");
    const file = h.input("proof"); h.input("confirmed").checked = true; const mounts = h.control.mounts;
    reject(new Error("PRIVATE storage failure")); await tick(); await tick();
    assert.equal(h.input("proof"), file); assert.equal(h.input("confirmed").checked, true); assert.equal(h.control.mounts, mounts);
    assert.match(h.root.textContent!, /cart could not be updated automatically/u); assert.doesNotMatch(h.root.textContent!, /PRIVATE/u); assert.equal(h.state(), "receipt"); assert.equal(h.wire.length, 2);
  } finally { reject(new Error("cancel")); h.close(); await store.database.close(); }
});
