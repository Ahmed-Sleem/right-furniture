/** Local hidden DOM/widget/client/HTTP seam. Synthetic workflow, not independent phone identity or hosted acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { TelegramHandoffView } from "../src/checkout/telegram-handoff-view.js";
import { TelegramHandoffClient, HANDOFF_MAX_CHECKS } from "../src/checkout/telegram-handoff.js";
import { TurnstileCheckoutVerification, type CheckoutTurnstileParameters } from "../src/checkout/verification.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, TELEGRAM_HANDOFF_TTL_MS } from "../src/workflows/telegram-handoff-contract.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";
const base = Date.parse("2026-11-29T12:00:00Z"), reference = "RF-HANDOFF-VIEW-SYNTHETIC", code = "ABCD-EFGH-JKMP", secret = "b".repeat(64), token = "synthetic-handoff-view-token", capability = "synthetic.scoped-handoff-capability";
function response(data: unknown, status: number) { return new Response(JSON.stringify(status < 400 ? { data, request_id: "rf_syntheticHandoffView11111" } : { error: { code: "unprocessable_entity", request_id: "rf_syntheticHandoffView11111" } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
const created = (ttl = TELEGRAM_HANDOFF_TTL_MS) => response({ support_code: code, browser_secret: secret, expires_at: new Date(base + ttl).toISOString(), poll_after_seconds: 5 }, 201);
const pending = () => response({ state: "pending", retry_after_seconds: 5 }, 202);
const ready = () => response({ state: "ready", reference, proof_upload: { capability, expires_at: new Date(base + 900000).toISOString() } }, 200);
function button(root: HTMLElement, label: string) { const b = [...root.querySelectorAll("button")].find(b => b.textContent === label); assert.ok(b, label); return b; }
async function until(check: () => boolean) { for (let i = 0; i < 150; i++) { if (check()) return; await setImmediate(); } assert.ok(check(), "view settled into expected state"); }
function setup(fetcher: HttpFetch = async () => pending()) {
  const dom = new JSDOM("<div id=app></div>", { url: "https://www.synthetic-shop.test/#recovery", pretendToBeVisual: true });
  const root = dom.window.document.getElementById("app")!; let elapsed = 0, calls = 0;
  const records: CheckoutTurnstileParameters[] = [], removed: string[] = [], continuations: unknown[] = [];
  const control = { badRender: false, badRemove: false, badContinue: false, onRead: undefined as (() => void) | undefined };
  const verification = new TurnstileCheckoutVerification({ render(_host, params) { if (control.badRender) throw Error("PRIVATE provider diagnostic"); records.push(params); return "widget-" + records.length; }, getResponse() { control.onRead?.(); return token; }, remove(id) { removed.push(id); if (control.badRemove) throw Error("PRIVATE remove diagnostic"); } }, { sitekey: "synthetic-key", orderAction: "checkout_order", now: () => elapsed });
  const options = { reference, supportPhone: "+201222290290", verification, onContinue(value: unknown) { continuations.push(value); if (control.badContinue) throw Error("PRIVATE callback diagnostic"); }, connection: { now: () => base + elapsed, clock: () => elapsed, fetcher: (async (...args) => { calls++; return await fetcher(...args); }) as HttpFetch } };
  const view = new TelegramHandoffView(root, options);
  const state = () => root.querySelector<HTMLElement>("[data-rf-state]")?.dataset.rfState;
  const prepare = (op: "create" | "redeem") => button(root, op === "create" ? "Prepare support code" : "Prepare recovery check").click();
  const solve = () => records.at(-1)!.callback(); const submit = () => root.querySelector("form")!.requestSubmit();
  return { dom, root, view, options, state, prepare, solve, submit, records, removed, control, continuations, calls: () => calls, advance(n: number) { elapsed += n; }, tick(n = 5000) { elapsed += n; view.refresh(); }, close() { view.destroy(); dom.window.close(); } };
}
async function create(f: ReturnType<typeof setup>) { f.prepare("create"); f.solve(); f.submit(); await until(() => f.state() === "waiting"); }

test("handoff view real HTTP seam uses separate fresh purposes and transfers only once without exposing authority", async () => {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), actions: string[] = [];
  const handler = createTelegramHandoffPublicRequestHandler(config, { admission: { global: async () => true, client: async () => true }, turnstileVerifier: { verify: async input => { assert.equal(input.token, token); actions.push(input.expectedAction); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } }, withWorkflow: async (_signal, work) => await work({ createRecoveryHandoff: async () => ({ supportCode: code, browserSecret: secret, expiresAt: new Date(base + TELEGRAM_HANDOFF_TTL_MS).toISOString(), pollAfterSeconds: 5 }), redeemRecoveryHandoff: async (ref, held) => { assert.equal(ref, reference); assert.equal(held, secret); return { state: "ready", reference, proofUpload: { capability, expiresAt: new Date(base + 900000).toISOString() } }; } }) });
  const f = setup(async (path, init) => { const headers = new Headers(init.headers); headers.set("Origin", config.expectedPublicOrigin); headers.set("Host", config.expectedPublicHost); return await handler(new Request(config.expectedPublicOrigin + path, { ...init, headers })); });
  try {
    assert.equal(f.calls(), 0); assert.equal(f.root.querySelector("form"), null); assert.match(f.root.textContent!, /does not verify your identity/u);
    f.prepare("create"); f.submit(); assert.equal(f.calls(), 0); assert.equal(f.root.querySelector("form"), null); // unsolved token cannot start HTTP
    f.prepare("create"); f.solve(); const stale = f.root.querySelector("form")!; f.submit(); await until(() => f.state() === "waiting"); stale.requestSubmit(); assert.equal(f.calls(), 1);
    assert.match(f.root.textContent!, /independently verify the established customer phone/u); assert.equal(f.root.querySelector("bdi")!.textContent, code); assert.equal(f.root.querySelector("bdi")!.getAttribute("dir"), "ltr");
    assert.equal(button(f.root, "Prepare recovery check").disabled, true); f.tick(); f.prepare("redeem"); f.solve(); f.submit(); await until(() => f.state() === "ready");
    assert.match(f.root.textContent!, /no receipt has been sent/u); assert.doesNotMatch(f.root.outerHTML, new RegExp(secret + "|" + capability.replaceAll(".", "\\."), "u"));
    const transfer = button(f.root, "Continue to receipt selection"); transfer.click(); transfer.click(); assert.equal(f.state(), "consumed"); assert.deepEqual(f.continuations, [{ reference, capability, expiresAt: new Date(base + 900000).toISOString() }]);
    assert.deepEqual(actions, [TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION]); assert.equal(f.calls(), 2); assert.equal(f.root.querySelector("bdi,form,button,input[type=hidden],img,iframe,a[download]"), null);
    assert.equal(f.root.querySelector('[role=status]')!.getAttribute("aria-live"), "polite"); assert.equal(f.root.querySelector("a")!.getAttribute("href"), "tel:+201222290290"); assert.equal(f.dom.window.localStorage.length + f.dom.window.sessionStorage.length, 0);
  } finally { f.close(); }
});

test("handoff unknown create cannot recreate and unknown redeem stays explicit without automatic retries", async () => {
  const lost = setup(async () => { throw Error("PRIVATE network diagnostic"); });
  try { lost.prepare("create"); lost.solve(); lost.submit(); await until(() => lost.state() === "uncertain"); assert.equal(lost.root.querySelector("button,form,bdi"), null); assert.match(lost.root.textContent!, /do not recreate/u); lost.tick(600000); assert.equal(lost.calls(), 1); assert.doesNotMatch(lost.root.textContent!, /PRIVATE/u); } finally { lost.close(); }
  let calls = 0; const f = setup(async () => { if (++calls === 1) return created(); throw Error("PRIVATE redeem"); });
  try { await create(f); f.tick(); f.prepare("redeem"); f.solve(); f.submit(); await until(() => f.state() === "uncertain"); assert.match(f.root.textContent!, /result is uncertain/u); assert.equal(button(f.root, "Prepare recovery check").disabled, true); f.tick(); assert.equal(f.calls(), 2); assert.equal(button(f.root, "Prepare recovery check").disabled, false); assert.equal(f.continuations.length, 0); } finally { f.close(); }
});

test("handoff local lifetime projection and natural timer clear expired controls and never renew or perform background HTTP", async () => {
  let time = base, clock = 0;
  const client = new TelegramHandoffClient(reference, { now: () => time, clock: () => clock, fetcher: async () => created(5100) });
  try { assert.equal(client.snapshot().expiresAfterMs, 0); await client.create(token); clock = 100; assert.equal(client.snapshot().expiresAfterMs, 5000); time += 200; assert.equal(client.snapshot().expiresAfterMs, 4900); clock = 5100; assert.equal(client.snapshot().phase, "expired"); assert.equal(client.snapshot().expiresAfterMs, 0); } finally { client.close(); }
  const f = setup(async () => created(40));
  try { await create(f); f.advance(41); await delay(80); assert.equal(f.state(), "expired"); assert.equal(f.root.querySelector("button,form,bdi"), null); assert.match(f.root.textContent!, /session has expired/u); assert.equal(f.calls(), 1); } finally { f.close(); }
});

test("handoff pending bound refusal ready-expiry and callback failure never retain reusable authority", async () => {
  let calls = 0; const f = setup(async () => ++calls === 1 ? created() : pending());
  try { await create(f); for (let i = 0; i < HANDOFF_MAX_CHECKS; i++) { f.tick(); f.prepare("redeem"); f.solve(); f.submit(); await until(() => f.state() !== "checking"); } assert.equal(f.state(), "support_required"); assert.equal(f.root.querySelector("button,form,bdi"), null); assert.equal(f.calls(), HANDOFF_MAX_CHECKS + 1); } finally { f.close(); }
  for (const mode of ["refused", "expired", "callback"] as const) {
    let n = 0; const g = setup(async () => ++n === 1 ? created() : mode === "refused" ? response({}, 422) : ready());
    try { await create(g); g.tick(); g.prepare("redeem"); g.solve(); g.submit(); await until(() => g.state() !== "checking");
      if (mode === "refused") { assert.equal(g.state(), "support_required"); assert.equal(g.root.querySelector("button,bdi"), null); }
      else if (mode === "expired") { g.tick(900000); assert.equal(g.state(), "expired"); assert.equal(g.root.querySelector("button"), null); assert.equal(g.continuations.length, 0); }
      else { g.control.badContinue = true; const b = button(g.root, "Continue to receipt selection"); b.click(); b.click(); assert.equal(g.continuations.length, 1); assert.match(g.root.textContent!, /cannot be transferred again/u); assert.doesNotMatch(g.root.textContent!, /PRIVATE/u); }
    } finally { g.close(); }
  }
});

test("handoff lifecycle clears stale widgets codes and late responses on pagehide route detachment and hidden in-flight", async () => {
  for (const event of ["pagehide", "hashchange", "popstate", "detach", "hidden"] as const) {
    let release!: (r: Response) => void, signal: AbortSignal | undefined;
    const f = setup(async (_path, init) => { signal = init.signal ?? undefined; return await new Promise<Response>(r => { release = r; }); });
    try { f.prepare("create"); f.solve(); const form = f.root.querySelector("form")!, stale = f.records.at(-1)!; f.submit(); assert.equal(f.state(), "creating");
      if (event === "detach") f.root.querySelector("section")!.remove();
      else if (event === "hidden") { Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); }
      else { if (event !== "pagehide") f.dom.window.history.pushState({}, "", "#other"); f.dom.window.dispatchEvent(new f.dom.window.Event(event)); }
      await setImmediate(); assert.equal(signal!.aborted, true); stale.callback(); form.requestSubmit(); release(created()); await setImmediate(); await setImmediate(); assert.equal(f.calls(), 1); assert.equal(f.continuations.length, 0); assert.equal(f.root.querySelector("form,button,bdi"), null); assert.notEqual(f.state(), "waiting");
    } finally { f.close(); }
  }
});

test("handoff idle tab switch needs fresh verification while failed render teardown and roots fail closed", async () => {
  const f = setup(async () => created());
  try {
    assert.throws(() => new TelegramHandoffView(f.root, f.options)); const detached = f.dom.window.document.createElement("div"); assert.throws(() => new TelegramHandoffView(detached, f.options));
    f.prepare("create"); f.solve(); const stale = f.root.querySelector("form")!, old = f.records.at(-1)!;
    Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); stale.requestSubmit(); assert.equal(f.calls(), 0); assert.equal(f.root.querySelector("form"), null);
    Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: false }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); f.prepare("create"); old.callback(); f.submit(); assert.equal(f.calls(), 0);
    f.control.badRender = true; f.prepare("create"); assert.equal(f.root.querySelector("form"), null); assert.match(f.root.textContent!, /verification is unavailable/u); assert.doesNotMatch(f.root.textContent!, /PRIVATE/u);
    f.control.badRender = false; f.control.badRemove = true; f.prepare("create"); f.solve(); f.submit(); await until(() => f.state() === "waiting"); assert.ok(f.removed.length >= 2); assert.equal(f.root.querySelector("form"), null); f.view.destroy(); assert.equal(f.root.children.length, 0); assert.throws(() => new TelegramHandoffView(f.root, f.options));
  } finally { f.close(); }
});

test("handoff expiry during token read preserves terminal guidance and refuses a stale check", async () => {
  const f = setup(async () => created());
  try { await create(f); f.tick(); f.prepare("redeem"); f.solve(); f.control.onRead = () => f.advance(TELEGRAM_HANDOFF_TTL_MS); f.submit(); await until(() => f.state() === "expired"); assert.match(f.root.querySelector('[role=status]')!.textContent!, /session has expired/u); assert.equal(f.calls(), 1); assert.equal(f.root.querySelector("form,button,bdi"), null); } finally { f.close(); }
});


test("handoff lifecycle changes during provider read cannot start a hidden-page create", () => {
  const f = setup(async () => created());
  try { f.prepare("create"); f.solve(); f.control.onRead = () => { Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); }; f.submit(); assert.equal(f.calls(), 0); assert.equal(f.root.querySelector("form"), null); assert.equal(f.state(), "idle"); } finally { f.close(); }
});
