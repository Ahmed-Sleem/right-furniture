/** Hidden view/widget/client/real multipart seam; synthetic verification/workflow, not hosted or physical-phone acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { TelegramReceiptView } from "../src/checkout/telegram-receipt-view.js";
import { TelegramReceiptClient } from "../src/checkout/telegram-receipt.js";
import { TurnstileCheckoutVerification, type CheckoutTurnstileParameters, type CheckoutTurnstileApi } from "../src/checkout/verification.js";
import { TELEGRAM_RECEIPT_STATUS_ACTION } from "../src/workflows/telegram-receipt-contract.js";
import { P6_PROOF_ACTION } from "../src/workflows/p6-proof-contract.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { createTelegramReceiptRequestHandler } from "../src/workflows/telegram-receipt-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";
const base = Date.parse("2026-11-29T12:00:00Z"), reference = "RF-RECEIPT-VIEW-SYNTHETIC";
const continuation = () => ({ reference, capability: "synthetic.scoped-capability", expiresAt: new Date(base + 60000).toISOString() });
const token = "synthetic-receipt-widget-token";
function reply(state = "uncertain", accepted = 1, total = 2) { return new Response(JSON.stringify({ data: { reference, delivery: { state, accepted_parts: accepted, total_parts: total } }, request_id: "rf_syntheticReceiptRequest1111" }), { status: state === "sent" ? 200 : 202, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function button(root: HTMLElement, label: string) { const value = [...root.querySelectorAll("button")].find((b) => b.textContent === label); assert.ok(value, label); return value; }
async function until(check: () => boolean) { for (let i = 0; i < 100; i++) { if (check()) return; await setImmediate(); } assert.ok(check(), "view settled into expected state"); }
function setup(fetcher: HttpFetch = async () => reply(), lifetimeMs = 60000) {
  const dom = new JSDOM("<div id=app></div>", { url: "https://www.synthetic-shop.test/#receipt", pretendToBeVisual: true });
  const root = dom.window.document.getElementById("app")!; let elapsed = 0, calls = 0;
  const records: CheckoutTurnstileParameters[] = []; const removed: string[] = [];
  const control = { badRender: false, badRemove: false, response: token, onRead: undefined as (() => void) | undefined };
  const api: CheckoutTurnstileApi = { render: (_host, params) => { if (control.badRender) throw new Error("PRIVATE render"); records.push(params); return `widget-${records.length}`; }, getResponse: () => { control.onRead?.(); return control.response; },
    remove: (id) => { removed.push(id); if (control.badRemove) throw new Error("PRIVATE teardown"); } };
  const verification = new TurnstileCheckoutVerification(api, { sitekey: "synthetic-key", orderAction: "checkout_order", now: () => elapsed });
  const view = new TelegramReceiptView(root, { continuation: { ...continuation(), expiresAt: new Date(base + lifetimeMs).toISOString() }, supportPhone: "+201222290290", verification, connection: { now: () => base + elapsed, clock: () => elapsed, idempotencyKey: () => "synthetic-receipt-view-key-" + "x".repeat(32), fetcher: async (...args) => { calls++; return await fetcher(...args); } } });
  const state = () => root.querySelector<HTMLElement>("[data-rf-state]")?.dataset.rfState;
  const select = (files = [new File([new Uint8Array([0, 255, 7])], "PRIVATE-customer.exe", { type: "application/x-msdownload" })]) => {
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!; Object.defineProperty(input, "files", { configurable: true, value: files }); input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); return input;
  };
  const prepare = (purpose: "send" | "status") => { button(root, purpose === "send" ? "Prepare receipt send" : "Prepare delivery check").click(); };
  const solve = () => records.at(-1)!.callback();
  const submit = () => root.querySelector("form")!.requestSubmit();
  return { dom, root, view, api, verification, records, removed, control, state, select, prepare, solve, submit, calls: () => calls, advanceOnly(n: number) { elapsed += n; }, tick(n = 5000) { elapsed += n; view.refresh(); }, close() { view.destroy(); dom.window.close(); } };
}

test("receipt verification fixed send/status purposes preserve action isolation and shared single-use ownership", () => {
  const f = setup(); try {
    const host = f.dom.window.document.createElement("div"); f.root.append(host);
    for (const [purpose, action] of [["send", P6_PROOF_ACTION], ["status", TELEGRAM_RECEIPT_STATUS_ACTION]] as const) {
      const widget = f.verification.mountReceipt(host, purpose); assert.equal(f.records.at(-1)!.action, action); assert.equal(f.records.at(-1)!["response-field"], false);
      assert.equal(widget.takeToken(), undefined); f.solve(); assert.equal(widget.takeToken(), token); assert.equal(widget.takeToken(), undefined);
      assert.throws(() => f.verification.mount(host, "order")); const stale = f.records.at(-1)!; widget.reset(); stale.callback(); assert.equal(widget.takeToken(), undefined); f.solve(); assert.equal(widget.takeToken(), token); widget.destroy();
    }
    assert.throws(() => new TurnstileCheckoutVerification(f.api, { sitekey: "synthetic-key", orderAction: TELEGRAM_RECEIPT_STATUS_ACTION }));
    assert.throws(() => f.verification.mountReceipt(host, "unknown" as "send"));
    const widget = f.verification.mountReceipt(host, "status"); f.control.response = "invalid token"; f.solve(); assert.equal(widget.takeToken(), undefined); widget.destroy();
  } finally { f.close(); }
});

test("receipt screen uses real widget client multipart HTTP seam and only whole acknowledgment renders sent awaiting review", async () => {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT); const actions: string[] = []; let sends = 0, checks = 0;
  const handler = createTelegramReceiptRequestHandler(config, { rateLimiter: { consume: async () => true }, turnstileVerifier: { verify: async (input) => { actions.push(input.expectedAction); assert.equal(input.token, token); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } }, withWorkflow: async (_signal, work) => await work({ submit: async (_cap, ref, _key, bytes) => { sends++; assert.equal(ref, reference); assert.deepEqual([...bytes], [0, 255, 7]); return { state: "uncertain", acceptedParts: 1, totalParts: 2 }; }, check: async () => { checks++; return { state: "sent", acceptedParts: 2, totalParts: 2 }; } }) });
  const f = setup(async (path, init) => { const headers = new Headers(init.headers); headers.set("Host", config.expectedPublicHost); headers.set("Origin", config.expectedPublicOrigin); return await handler(new Request(config.expectedPublicOrigin + path, { ...init, headers })); });
  try {
    assert.match(f.root.textContent!, /Order saved:/u); assert.equal(f.root.querySelector("form"), null); assert.equal(f.calls(), 0); assert.equal([...f.root.querySelectorAll("button")].some(b => b.textContent === "Remove selected receipt"), false);
    assert.equal(f.root.querySelector('input[type="file"]')!.parentElement!.firstChild!.textContent, `Receipt file — maximum ${P6_MAX_PROOF_BYTES / (1024 * 1024)} MiB`);
    const file = f.select(); assert.equal(file.value, ""); assert.doesNotMatch(f.root.outerHTML, /PRIVATE-customer|synthetic\.scoped-capability/u);
    f.prepare("send"); f.solve(); f.submit(); await until(() => f.state() === "uncertain"); assert.match(f.root.textContent!, /delivery is uncertain/u); assert.doesNotMatch(f.root.textContent!, /Receipt sent —/u);
    f.tick(); f.prepare("status"); f.solve(); f.submit(); await until(() => f.state() === "sent");
    assert.match(f.root.textContent!, /Receipt sent — awaiting staff payment review/u); assert.match(f.root.textContent!, /does not confirm that money was received/u); assert.equal(f.root.querySelector("fieldset"), null); assert.equal(f.root.querySelector("form"), null);
    assert.deepEqual(actions, [P6_PROOF_ACTION, TELEGRAM_RECEIPT_STATUS_ACTION]); assert.equal(sends, 1); assert.equal(checks, 1); assert.equal(f.calls(), 2);
    assert.equal(f.root.querySelector('[role="status"]')!.getAttribute("aria-live"), "polite"); assert.equal(f.dom.window.localStorage.length + f.dom.window.sessionStorage.length, 0); assert.equal(f.root.querySelector('img,a[download],input[type="hidden"],iframe'), null);
  } finally { f.close(); }
});

test("receipt screen invalid selection and unsolved verification never dispatch and recover deliberately", async () => {
  const f = setup(); try {
    for (const supportPhone of ["javascript:bad", "tel:+201222290290", "", "+" + "1".repeat(16)]) {
      const candidate = f.dom.window.document.createElement("div"); f.root.append(candidate);
      assert.throws(() => new TelegramReceiptView(candidate, { continuation: continuation(), supportPhone, verification: f.verification, connection: { now: () => base, clock: () => 0 } })); candidate.remove();
    }
    for (const files of [[], [new File([], "empty")], [new File([new Uint8Array(P6_MAX_PROOF_BYTES + 1)], "oversized")]]) { f.select(files); assert.match(f.root.textContent!, /Select one nonempty file/u); assert.equal(f.root.querySelector('form'), null); }
    f.select(); f.prepare("send"); f.submit(); assert.match(f.root.textContent!, /Complete fresh security verification/u); assert.equal(f.calls(), 0);
    f.control.badRender = true; f.prepare("send"); assert.match(f.root.textContent!, /Security verification is unavailable/u); assert.equal(f.root.querySelector("form"), null);
    f.control.badRender = false; f.prepare("send"); f.solve(); f.submit(); await until(() => f.state() === "uncertain"); assert.equal(f.calls(), 1); assert.doesNotMatch(f.root.textContent!, /PRIVATE/u);
  } finally { f.close(); }
});

test("receipt screen deliberate retry requires status cooldown duplicate consent and original-file reselection", async () => {
  const f = setup(); try {
    f.select(); f.prepare("send"); f.solve(); f.submit(); await until(() => f.state() === "uncertain");
    assert.equal(button(f.root, "Prepare delivery check").disabled, true); f.tick(); assert.equal(button(f.root, "Prepare receipt send").disabled, true);
    button(f.root, "Remove selected receipt").click(); assert.match(f.root.textContent!, /No receipt file selected/u); f.prepare("status"); f.solve(); f.submit(); await until(() => f.state() === "uncertain");
    f.tick(); f.select(); f.prepare("send"); const checkbox = f.root.querySelector<HTMLInputElement>('input[type="checkbox"]')!; assert.ok(checkbox.required); assert.match(f.root.textContent!, /retry may duplicate/u);
    f.solve(); f.submit(); assert.equal(f.calls(), 2); checkbox.checked = true; f.submit(); await until(() => f.calls() === 3 && f.state() === "uncertain");
    assert.equal(checkbox.checked, false); assert.equal(checkbox.isConnected, false); assert.equal(f.root.querySelector("form"), null);
  } finally { f.close(); }
});

test("receipt screen local expiry projection and timer repaint never perform background network or renew authority", async () => {
  const client = new TelegramReceiptClient(continuation(), { now: () => base, clock: () => 0 }); assert.equal(client.snapshot().expiresAfterMs, 60000); client.close(); assert.equal(client.snapshot().expiresAfterMs, 0);
  const f = setup(); try {
    const file = f.select(); f.prepare("send"); const old = f.records.at(-1)!; f.tick(60000);
    file.dispatchEvent(new f.dom.window.Event("change")); assert.match(f.root.textContent!, /session has expired/u);
    assert.equal(f.state(), "expired"); assert.equal(f.root.querySelector("form"), null); assert.equal(f.root.querySelector("fieldset"), null); assert.match(f.root.textContent!, /session has expired/u);
    old.callback(); await setImmediate(); assert.equal(f.calls(), 0); assert.equal(f.root.querySelector("form"), null);
  } finally { f.close(); }
  const raced = setup(); try {
    raced.select(); raced.prepare("send"); raced.solve(); raced.control.onRead = () => raced.advanceOnly(60000); raced.submit();
    await until(() => raced.state() === "expired"); await setImmediate(); assert.match(raced.root.textContent!, /session has expired/u); assert.equal(raced.calls(), 0);
  } finally { raced.close(); }
  const timed = setup(undefined, 15); try { timed.advanceOnly(15); await delay(40); assert.equal(timed.state(), "expired"); assert.equal(timed.calls(), 0); } finally { timed.close(); }
});

test("receipt screen exhausted send budget hides impossible send control but preserves explicit status", async () => {
  const f = setup(); try {
    f.select();
    for (let i = 0; i < 5; i++) {
      f.prepare("send"); const consent = f.root.querySelector<HTMLInputElement>('input[type="checkbox"]'); if (consent) consent.checked = true;
      f.solve(); f.submit(); await until(() => f.state() === "uncertain"); f.tick();
      f.prepare("status"); f.solve(); f.submit(); await until(() => f.state() === "uncertain"); f.tick();
    }
    assert.equal([...f.root.querySelectorAll("button")].some((b) => b.textContent === "Prepare receipt send"), false);
    assert.equal(button(f.root, "Prepare delivery check").disabled, false); assert.match(f.root.textContent!, /Receipt send limit reached/u); assert.equal(f.calls(), 10);
  } finally { f.close(); }
});

test("receipt screen retires busy hidden pagehide route and detached owners and ignores late success", async () => {
  for (const leave of ["hidden", "pagehide", "route", "detach"] as const) {
    let release!: (value: Response) => void; let signal: AbortSignal | null | undefined;
    const f = setup(async (_path, init) => { signal = init.signal; return await new Promise<Response>((resolve) => { release = resolve; }); });
    try {
      f.select(); f.prepare("send"); f.solve(); f.submit(); assert.equal(f.state(), "sending"); assert.equal(f.root.querySelector("fieldset")!.disabled, true);
      if (leave === "hidden") { Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); }
      if (leave === "pagehide") f.dom.window.dispatchEvent(new f.dom.window.PageTransitionEvent("pagehide"));
      if (leave === "route") { f.dom.window.history.replaceState(null, "", "#shop"); f.dom.window.dispatchEvent(new f.dom.window.HashChangeEvent("hashchange")); }
      if (leave === "detach") { f.root.remove(); await setImmediate(); }
      assert.equal(f.state(), "closed"); assert.equal(signal!.aborted, true); release(reply("sent", 2, 2)); await setImmediate(); assert.equal(f.state(), "closed"); assert.equal(f.root.querySelector("form"), null); assert.doesNotMatch(f.root.textContent!, /Receipt sent —/u);
    } finally { f.close(); }
  }
});

test("receipt screen idle app switch retains selected file but retires stale verification and teardown cannot bypass cleanup", async () => {
  const f = setup(); try {
    f.select(); f.prepare("send"); const stale = f.records.at(-1)!;
    Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange"));
    assert.equal(f.root.querySelector("form"), null); assert.equal(f.calls(), 0);
    Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: false }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange"));
    f.prepare("send"); stale.callback(); f.submit(); assert.equal(f.calls(), 0); assert.match(f.root.textContent!, /Complete fresh security verification/u);
    f.prepare("send"); f.control.badRemove = true; f.view.destroy(); assert.equal(f.root.childElementCount, 0); stale.callback(); assert.equal(f.calls(), 0);
    assert.throws(() => new TelegramReceiptView(f.root, { continuation: continuation(), supportPhone: "+201222290290", verification: f.verification, connection: { now: () => base, clock: () => 0 } }));
  } finally { f.close(); }
});
