/** Official-API-compatible fake widget + real form/composed server, not live Turnstile/CSP/mobile evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { TurnstileCheckoutVerification, type CheckoutTurnstileApi, type CheckoutTurnstileParameters } from "../src/checkout/verification.js";
import { CheckoutView } from "../src/checkout/view.js";
import { P6_PROOF_ACTION } from "../src/workflows/p6-proof-contract.js";
import { P6_PROOF_ACTION as serverProofAction } from "../src/workflows/p6-public.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";

function fixture() {
  const window = new JSDOM("<!doctype html><body><div id=app></div><div id=widget></div></body>", { url: `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}/`, pretendToBeVisual: true }).window;
  const host = window.document.getElementById("widget")!; let clock = 1000;
  const records: { id: string; options: CheckoutTurnstileParameters; host: HTMLElement }[] = []; const removed: string[] = [];
  const control = { renderFails: false, removeFails: false, getFails: false, reads: 0, token: undefined as string | undefined };
  const api: CheckoutTurnstileApi = {
    render(container, options) { if (control.renderFails) { container.append(window.document.createElement("span")); throw new Error("PRIVATE provider render details"); } const id = `synthetic-widget-${records.length + 1}`; records.push({ id, options, host: container }); container.append(window.document.createElement("span")); return id; },
    getResponse(id) { control.reads++; if (control.getFails) throw new Error("PRIVATE provider token details"); assert.ok(records.some((item) => item.id === id)); return control.token; },
    remove(id) { removed.push(id); if (control.removeFails) throw new Error("PRIVATE provider removal details"); },
  };
  const adapter = new TurnstileCheckoutVerification(api, { sitekey: "synthetic-public-sitekey", orderAction: TEST_P5_WORKFLOW_INPUT.orderTurnstileAction, now: () => clock });
  function solve(index = records.length - 1) { control.token = `synthetic-widget-verification-token-${index + 1}`; records[index]!.options.callback(); }
  return { window, host, api, adapter, records, removed, control, solve, advance(ms: number) { clock += ms; }, time(value: number) { clock = value; }, close() { window.close(); } };
}

test("L6 verification uses explicit action-bound compact/light widgets without response fields or automatic refresh", () => {
  const f = fixture();
  try {
    const widget = f.adapter.mount(f.host, "order"); const parameters = f.records[0]!.options;
    assert.equal(parameters.action, TEST_P5_WORKFLOW_INPUT.orderTurnstileAction); assert.equal(parameters["response-field"], false); assert.equal(parameters.size, "compact"); assert.equal(parameters.theme, "light"); assert.equal(parameters.retry, "never"); assert.equal(parameters["refresh-expired"], "manual"); assert.equal(parameters["refresh-timeout"], "manual");
    assert.equal(widget.takeToken(), undefined); f.solve(); const token = widget.takeToken(); assert.equal(token, "synthetic-widget-verification-token-1"); assert.equal(widget.takeToken(), undefined); assert.equal(f.control.reads, 1); assert.doesNotMatch(f.host.innerHTML, /synthetic-widget-verification-token|input/u);
    widget.destroy(); assert.equal(f.host.childElementCount, 0); assert.deepEqual(f.removed, ["synthetic-widget-1"]);
    const proof = f.adapter.mount(f.host, "proof"); assert.equal(f.records[1]!.options.action, P6_PROOF_ACTION); assert.equal(P6_PROOF_ACTION, serverProofAction); assert.equal(P6_PROOF_ACTION, "instapay_proof"); proof.destroy();
  } finally { f.close(); }
});

test("L6 verification rejects invalid provider configuration, unknown purpose, hidden/detached or duplicate container ownership", () => {
  const f = fixture();
  try {
    for (const config of [{ sitekey: "", orderAction: "checkout_order" }, { sitekey: "synthetic-public-key", orderAction: "x".repeat(33) }, { sitekey: "synthetic-public-key", orderAction: P6_PROOF_ACTION }, { sitekey: "<script>", orderAction: "checkout_order" }, { sitekey: "synthetic-public-key", orderAction: "bad action" }]) assert.throws(() => new TurnstileCheckoutVerification(f.api, config), /Security verification is unavailable/u);
    assert.throws(() => new TurnstileCheckoutVerification({ ...f.api, remove: undefined } as unknown as CheckoutTurnstileApi, { sitekey: "synthetic-public-key", orderAction: "checkout_order" }));
    assert.throws(() => f.adapter.mount(f.host, "card" as "order"));
    const widget = f.adapter.mount(f.host, "order"); assert.throws(() => f.adapter.mount(f.host, "proof"));
    const another = new TurnstileCheckoutVerification(f.api, { sitekey: "synthetic-other-key", orderAction: "checkout_order" }); assert.throws(() => another.mount(f.host, "order"));
    widget.destroy(); f.host.remove(); assert.throws(() => f.adapter.mount(f.host, "order")); f.window.document.body.append(f.host);
    Object.defineProperty(f.window.document, "hidden", { configurable: true, value: true }); assert.throws(() => f.adapter.mount(f.host, "order"));
    assert.equal(f.records.length, 1);
  } finally { f.close(); }
});

test("L6 verification error/expired/timeout/unsupported callbacks permanently invalidate that challenge epoch", () => {
  for (const event of ["error-callback", "expired-callback", "timeout-callback", "unsupported-callback"] as const) {
    const f = fixture();
    try { const widget = f.adapter.mount(f.host, "proof"); f.solve(); f.records[0]!.options[event](); f.records[0]!.options.callback(); assert.equal(widget.takeToken(), undefined); assert.equal(f.control.reads, 0); widget.reset(); f.solve(); assert.ok(widget.takeToken()); widget.destroy(); } finally { f.close(); }
  }
});

test("L6 verification explicit reset replaces callbacks and ignores stale success/error without token retention", () => {
  const f = fixture();
  try {
    const widget = f.adapter.mount(f.host, "order"); f.solve(); widget.reset(); assert.deepEqual(f.removed, ["synthetic-widget-1"]); assert.equal(f.records.length, 2);
    f.records[0]!.options.callback(); assert.equal(widget.takeToken(), undefined); f.solve(1); f.records[0]!.options["expired-callback"](); assert.equal(widget.takeToken(), "synthetic-widget-verification-token-2");
    f.records[1]!.options.callback(); assert.equal(widget.takeToken(), undefined); widget.destroy(); f.records[1]!.options.callback(); assert.equal(widget.takeToken(), undefined); widget.reset(); assert.equal(f.records.length, 2); widget.destroy(); assert.equal(f.removed.length, 2);
  } finally { f.close(); }
});

test("L6 verification enforces local age/clock/token byte bounds and failed getResponse never becomes authorization", () => {
  for (const issue of ["expiry", "rollback", "infinite", "issued-infinite", "empty", "oversize", "utf8", "get-fails"] as const) {
    const f = fixture();
    try {
      const widget = f.adapter.mount(f.host, "order"); if (issue === "issued-infinite") f.time(Infinity); f.solve(); if (issue === "issued-infinite") { f.time(1000); f.records[0]!.options.callback(); }
      if (issue === "expiry") f.advance(300_000); if (issue === "rollback") f.time(0); if (issue === "infinite") f.time(Infinity);
      if (issue === "empty") f.control.token = ""; if (issue === "oversize") f.control.token = "x".repeat(2049); if (issue === "utf8") f.control.token = "界".repeat(700); if (issue === "get-fails") f.control.getFails = true;
      assert.equal(widget.takeToken(), undefined, issue); assert.equal(widget.takeToken(), undefined); widget.destroy();
    } finally { f.close(); }
  }
});

test("L6 verification detach/hidden take and reset erase widget state without new provider work", () => {
  for (const event of ["hidden", "detached"]) {
    const f = fixture();
    try {
      const widget = f.adapter.mount(f.host, "proof"); f.solve();
      if (event === "hidden") Object.defineProperty(f.window.document, "hidden", { value: true }); else f.host.remove();
      assert.equal(widget.takeToken(), undefined); widget.reset(); assert.equal(f.records.length, 1); assert.equal(f.control.reads, 0); assert.equal(f.host.childElementCount, 0); assert.equal(widget.takeToken(), undefined);
    } finally { f.close(); }
  }
});

test("L6 verification render/remove failures clear local DOM, suppress private details and poison unsafe remount", () => {
  for (const operation of ["render", "reset", "destroy"] as const) {
    const f = fixture();
    try {
      if (operation === "render") { f.control.renderFails = true; assert.throws(() => f.adapter.mount(f.host, "order"), { message: "Security verification is unavailable." }); }
      else { const widget = f.adapter.mount(f.host, "order"); f.solve(); f.control.removeFails = true; assert.throws(() => operation === "reset" ? widget.reset() : widget.destroy(), { message: "Security verification is unavailable." }); assert.equal(widget.takeToken(), undefined); widget.destroy(); }
      assert.equal(f.host.childElementCount, 0); f.control.removeFails = false; f.control.renderFails = false; assert.throws(() => f.adapter.mount(f.host, "order"));
    } finally { f.close(); }
  }
});

const wait = async (predicate: () => boolean) => { const end = Date.now() + 5000; while (!predicate() && Date.now() < end) await new Promise((done) => setTimeout(done, 10)); assert.ok(predicate(), "native form state reached before deadline"); };

test("L6 verification actual form/composed InstaPay uses order/proof actions including lost-proof recovery, one private put", async () => {
  const f = fixture(); const store = await createL4HttpFixture(); const root = f.window.document.getElementById("app")!; let lose = true; let key = 0;
  const wire: { path: string; body: unknown }[] = [];
  const view = new CheckoutView(root, { cart: { read: () => [{ productId: "right-sofa", variantId: "standard", q: 1 }] }, verification: f.adapter,
    connection: { now: () => P5_NOW, keyFactory: () => `synthetic-operation-aware-widget-key-${++key}`, fetcher: async (path, init) => {
      wire.push({ path, body: init.body }); const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost; const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`);
      const response = await store.handler(new Request(`https://${host}${path}`, { ...init, headers }));
      if (lose && path.endsWith("instapay-proof")) { lose = false; await response.body?.cancel(); throw new Error("synthetic committed response loss"); } return response;
    } } });
  const input = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const state = () => root.querySelector<HTMLElement>("[data-rf-checkout]")!.dataset.rfState;
  const submit = () => root.querySelector("form")!.requestSubmit();
  try {
    input("governorate_city").value = "Cairo"; input("district").value = "Nasr City"; input("address").value = "Synthetic widget address"; submit(); await wait(() => state() === "ready");
    assert.equal(f.records.at(-1)!.options.action, TEST_P5_WORKFLOW_INPUT.orderTurnstileAction);
    input("name").value = "Synthetic Widget Customer"; input("primary_mobile").value = "01012345678"; input("email").value = "widget@example.test"; (root.querySelector("select") as HTMLSelectElement).value = "instapay"; input("confirmed").checked = true; f.solve(); submit(); await wait(() => state() === "receipt");
    assert.equal(f.records.at(-1)!.options.action, P6_PROOF_ACTION);
    const file = new File([new Uint8Array(p6Png()).buffer], "PRIVATE-proof.png", { type: "image/png" }); Object.defineProperty(input("proof"), "files", { value: [file] }); input("proof").required = false; input("confirmed").checked = true; f.solve(); submit(); await wait(() => state() === "uncertain");
    assert.equal(f.records.at(-1)!.options.action, P6_PROOF_ACTION); assert.equal(root.querySelector('[type="file"]'), null); input("confirmed").checked = true; f.solve(); submit(); await wait(() => state() === "receipt");
    assert.match(root.textContent!, /Proof received—payment awaiting staff verification/u); assert.equal(store.calls.put, 1); assert.equal(wire.length, 4);
    assert.notEqual((wire[2]!.body as FormData).get("turnstile_token"), (wire[3]!.body as FormData).get("turnstile_token"));
    assert.deepEqual((await store.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders")).rows, [{ status: "new", payment_state: "awaiting_manual_check" }]);
  } finally { view.destroy(); f.close(); await store.database.close(); }
});

test("L6 verification order recovery keeps order purpose and server action/hostname denial creates no order", async () => {
  for (const result of ["lost", "action", "host"] as const) {
    const f = fixture(); const store = await createL4HttpFixture(); const root = f.window.document.getElementById("app")!; let lose = result === "lost";
    if (result !== "lost") store.controls.turnstile = result;
    const view = new CheckoutView(root, { cart: { read: () => [{ productId: "right-sofa", variantId: "standard", q: 1 }] }, verification: f.adapter,
      connection: { now: () => P5_NOW, keyFactory: () => "synthetic-widget-cod-order-intention-key", fetcher: async (path, init) => {
        const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost; const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Origin", `https://${host}`);
        const response = await store.handler(new Request(`https://${host}${path}`, { ...init, headers }));
        if (lose && path === "/api/v1/public/orders") { lose = false; await response.body?.cancel(); throw new Error("synthetic committed COD reply lost"); } return response;
      } } });
    const input = (name: string) => root.querySelector<HTMLInputElement>(`[name="${name}"]`)!; const submit = () => root.querySelector("form")!.requestSubmit(); const state = () => root.querySelector<HTMLElement>("[data-rf-checkout]")!.dataset.rfState;
    try {
      input("governorate_city").value = "Cairo"; input("district").value = "Nasr City"; input("address").value = "Synthetic widget address"; submit(); await wait(() => state() === "ready");
      input("name").value = "Synthetic COD Customer"; input("primary_mobile").value = "01012345678"; input("email").value = "widget@example.test"; (root.querySelector("select") as HTMLSelectElement).value = "cod"; input("confirmed").checked = true; f.solve(); submit();
      await wait(() => state() === (result === "lost" ? "uncertain" : "ready"));
      assert.equal(f.records.at(-1)!.options.action, TEST_P5_WORKFLOW_INPUT.orderTurnstileAction);
      if (result === "lost") { input("confirmed").checked = true; f.solve(); submit(); await wait(() => state() === "receipt"); assert.match(root.textContent!, /Order received/u); }
      assert.equal((await store.database.query<{ n: number }>("SELECT count(*)::int AS n FROM orders")).rows[0]?.n, result === "lost" ? 1 : 0);
      assert.ok(store.calls.turnstile >= 1);
    } finally { view.destroy(); f.close(); await store.database.close(); }
  }
});
