/** Native document/script events with compatible fake API, never live Cloudflare acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { prepareCheckoutVerification } from "../src/checkout/bootstrap.js";
import type { CheckoutTurnstileParameters } from "../src/checkout/verification.js";

const config = { enabled: true, publicOrigin: "https://shop.example.test", sitekey: "synthetic-public-key", orderAction: "checkout_order" };
const message = { message: "Security verification is unavailable." };
function fixture() {
  const dom = new JSDOM("<!doctype html><head></head><body><div id=widget></div></body>", { url: config.publicOrigin, pretendToBeVisual: true });
  const window = dom.window; const document = window.document;
  let ready: (() => void) | undefined; let deadline: (() => void) | undefined; let delay: number | undefined; let cleared = 0;
  window.setTimeout = ((callback: () => void, ms: number) => { deadline = callback; delay = ms; return 41; }) as typeof window.setTimeout;
  window.clearTimeout = ((id: number) => { assert.equal(id, 41); cleared++; }) as typeof window.clearTimeout;
  const records: CheckoutTurnstileParameters[] = [];
  const api = { ready(callback: () => void) { ready = callback; }, render(_host: HTMLElement, parameters: CheckoutTurnstileParameters) { records.push(parameters); return "synthetic-widget"; }, getResponse() { return "synthetic-token"; }, remove() {} };
  const expose = (value: unknown = api) => Object.defineProperty(window, "turnstile", { configurable: true, value });
  const script = () => document.querySelector("script")!;
  return { window, document, api, expose, records, script, ready: () => ready!(), deadline: () => deadline!(), delay: () => delay, cleared: () => cleared, navigate: (url: string) => dom.reconfigure({ url }), close: () => window.close() };
}

test("L6 bootstrap is inert without exact opt-in HTTPS origin/config and cancellation before load", async () => {
  const f = fixture();
  try {
    for (const input of [undefined, null, [], {}, { ...config, enabled: false }, { ...config, publicOrigin: "https://other.example.test" }, { ...config, publicOrigin: config.publicOrigin + "/" }, { ...config, publicOrigin: "http://shop.example.test" }, { ...config, secret: "synthetic-not-a-secret" }, { ...config, sitekey: "<script>" }, { ...config, orderAction: "instapay_proof" }, { ...config, orderAction: "x".repeat(33) }]) {
      const rejected = assert.rejects(prepareCheckoutVerification(f.document, input), message);
      assert.equal(f.document.scripts.length, 0, "Invalid configuration must fail before provider network"); await rejected;
    }
    await assert.rejects(prepareCheckoutVerification(f.document, { ...config, get sitekey() { throw new Error("PRIVATE config getter"); } }), message);
    const abort = new AbortController(); abort.abort(); const aborted = assert.rejects(prepareCheckoutVerification(f.document, config, abort.signal), message); assert.equal(f.document.scripts.length, 0, "Pre-aborted caller must not load provider"); await aborted;
    Object.defineProperty(f.document, "hidden", { configurable: true, value: true }); const hidden = assert.rejects(prepareCheckoutVerification(f.document, config), message); assert.equal(f.document.scripts.length, 0, "Hidden document must not load provider"); await hidden;
    assert.equal(f.document.scripts.length, 0); assert.equal(f.delay(), undefined);
  } finally { f.close(); }
});

test("L6 bootstrap shares one exact official async/defer explicit script, waits for ready and reuses the existing operation adapter", async () => {
  const f = fixture();
  try {
    let resolved = false;
    const first = prepareCheckoutVerification(f.document, config).then((value) => { resolved = true; return value; });
    const second = prepareCheckoutVerification(f.document, config);
    assert.equal(f.document.scripts.length, 1); assert.equal(f.script().src, "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"); assert.equal(f.script().async, true); assert.equal(f.script().defer, true); assert.equal(f.delay(), 15_000);
    f.expose(); f.script().dispatchEvent(new f.window.Event("load")); await Promise.resolve(); assert.equal(resolved, false); assert.equal(f.records.length, 0);
    f.ready(); const [one, two] = await Promise.all([first, second]); assert.equal(f.cleared(), 1); assert.equal(f.records.length, 0);
    const widget = one.mount(f.document.getElementById("widget")!, "order"); assert.equal(f.records[0]!.action, config.orderAction); assert.equal(f.records[0]!["response-field"], false); assert.equal(widget.takeToken(), undefined); f.records[0]!.callback(); assert.equal(widget.takeToken(), "synthetic-token"); assert.equal(widget.takeToken(), undefined); widget.destroy();
    const proof = two.mount(f.document.getElementById("widget")!, "proof"); assert.equal(f.records[1]!.action, "instapay_proof"); proof.destroy();
    await prepareCheckoutVerification(f.document, config); assert.equal(f.document.scripts.length, 1);
  } finally { f.close(); }
});

test("L6 bootstrap cancels only its own waiter and never leaks abort reason or auto-mounts", async () => {
  const f = fixture();
  try {
    const abort = new AbortController(); const first = prepareCheckoutVerification(f.document, config, abort.signal); let cancelled = false;
    const rejected = assert.rejects(first, (error: Error) => { assert.equal(error.message, message.message); cancelled = true; return true; });
    const second = prepareCheckoutVerification(f.document, config); abort.abort(new Error("PRIVATE cancellation reason"));
    await new Promise<void>((resolve) => setImmediate(resolve)); assert.equal(cancelled, true, "Caller cancellation must settle before shared provider readiness"); await rejected;
    f.expose(); f.script().dispatchEvent(new f.window.Event("load")); f.ready(); await second;
    assert.equal(f.records.length, 0); assert.equal(f.document.scripts.length, 1);
  } finally { f.close(); }
});

test("L6 bootstrap timeout/error/malformed API/ready failure/append failure are redacted terminal failures with no retry", async () => {
  for (const problem of ["timeout", "error", "missing", "shape", "ready-throw", "getter", "append"] as const) {
    const f = fixture();
    try {
      if (problem === "append") f.document.head.append = () => { throw new Error("PRIVATE append failure"); };
      const waiting = prepareCheckoutVerification(f.document, config); const rejected = assert.rejects(waiting, message); const script = f.script();
      if (problem === "timeout") f.deadline();
      if (problem === "error") script.dispatchEvent(new f.window.Event("error"));
      if (problem === "shape") f.expose({ ...f.api, remove: undefined });
      if (problem === "getter") f.expose({ get ready() { throw new Error("PRIVATE provider getter"); } });
      if (problem === "ready-throw") f.expose({ ...f.api, ready() { throw new Error("PRIVATE ready failure"); } });
      if (["missing", "shape", "ready-throw", "getter"].includes(problem)) script.dispatchEvent(new f.window.Event("load"));
      assert.equal(f.document.scripts.length, 0, "Provider failure must synchronously remove the owned script");
      await rejected; assert.equal(f.cleared(), 1); assert.equal(f.document.scripts.length, 0);
      f.expose(); script?.dispatchEvent(new f.window.Event("load"));
      await assert.rejects(prepareCheckoutVerification(f.document, config), message); assert.equal(f.document.scripts.length, 0); assert.equal(f.records.length, 0);
    } finally { f.close(); }
  }
});

test("L6 bootstrap rejects unowned provider script/global without adopting, deleting or duplicating it", async () => {
  for (const problem of ["script", "global"] as const) {
    const f = fixture();
    try {
      if (problem === "script") { const old = f.document.createElement("script"); old.src = "https://challenges.cloudflare.com/turnstile/v0/api.js"; f.document.head.append(old); } else f.expose();
      const rejected = assert.rejects(prepareCheckoutVerification(f.document, config), message);
      assert.equal(f.document.scripts.length, problem === "script" ? 1 : 0, "Unknown provider ownership must not load another script"); await rejected; assert.equal(f.delay(), undefined); assert.equal(f.records.length, 0);
    } finally { f.close(); }
  }
});

test("L6 bootstrap ignores late readiness, global replacement and per-caller hidden/origin/cancel changes", async () => {
  for (const problem of ["timeout", "replacement", "hidden", "origin", "abort", "pagehide"] as const) {
    const f = fixture();
    try {
      const abort = new AbortController(); const waiting = prepareCheckoutVerification(f.document, config, abort.signal); const rejected = assert.rejects(waiting, message);
      f.expose(); const script = f.script(); script.dispatchEvent(new f.window.Event("load"));
      if (problem === "timeout") f.deadline();
      if (problem === "replacement") f.expose({ ...f.api });
      if (problem === "hidden") Object.defineProperty(f.document, "hidden", { configurable: true, value: true });
      if (problem === "origin") f.navigate("https://other.example.test");
      if (problem === "abort") abort.abort();
      if (problem === "pagehide") f.window.dispatchEvent(new f.window.Event("pagehide"));
      f.ready(); script.dispatchEvent(new f.window.Event("load")); await rejected; assert.equal(f.records.length, 0);
    } finally { f.close(); }
  }
});

test("L6 bootstrap pagehide retires even a completed load; documents have independent owners", async () => {
  const f = fixture(); const g = fixture();
  try {
    const waiting = prepareCheckoutVerification(f.document, config); f.expose(); f.script().dispatchEvent(new f.window.Event("load")); f.ready(); await waiting;
    f.window.dispatchEvent(new f.window.Event("pagehide")); await assert.rejects(prepareCheckoutVerification(f.document, config), message); assert.equal(f.document.scripts.length, 0);
    const other = prepareCheckoutVerification(g.document, config); g.expose(); g.script().dispatchEvent(new g.window.Event("load")); g.ready(); await other; assert.equal(g.document.scripts.length, 1);
  } finally { f.close(); g.close(); }
});


test("L6 bootstrap snapshots public configuration and rejects provider replacement after a completed shared load", async () => {
  const f = fixture();
  try {
    const input = { ...config }; const waiting = prepareCheckoutVerification(f.document, input); input.sitekey = "changed-after-request"; input.orderAction = "changed_action";
    f.expose(); f.script().dispatchEvent(new f.window.Event("load")); f.ready(); const adapter = await waiting;
    const widget = adapter.mount(f.document.getElementById("widget")!, "order");
    assert.equal(f.records[0]!.sitekey, config.sitekey); assert.equal(f.records[0]!.action, config.orderAction); widget.destroy();
    f.expose({ ...f.api }); await assert.rejects(prepareCheckoutVerification(f.document, config), message);
    f.expose(); await assert.rejects(prepareCheckoutVerification(f.document, config), message);
  } finally { f.close(); }
});

test("L6 bootstrap requires every official API method before ready without publishing a partial adapter", async () => {
  for (const method of ["ready", "render", "getResponse", "remove"] as const) {
    const f = fixture();
    try {
      const waiting = prepareCheckoutVerification(f.document, config); const rejected = assert.rejects(waiting, message);
      f.expose({ ...f.api, [method]: undefined }); f.script().dispatchEvent(new f.window.Event("load")); assert.equal(f.document.scripts.length, 0, "Malformed provider API must fail and clean immediately"); await rejected;
      assert.equal(f.document.scripts.length, 0); assert.equal(f.records.length, 0);
    } finally { f.close(); }
  }
});

test("L6 bootstrap releases waiter abort listeners on success/failure/cancel and removes stale script error listeners", async () => {
  for (const outcome of ["success", "failure", "cancel"] as const) {
    const f = fixture();
    try {
      const abort = new AbortController(); const listeners = new Set<EventListenerOrEventListenerObject>();
      const add = abort.signal.addEventListener.bind(abort.signal); const remove = abort.signal.removeEventListener.bind(abort.signal);
      abort.signal.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => { if (type === "abort") listeners.add(listener); add(type, listener, options); };
      abort.signal.removeEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => { if (type === "abort") listeners.delete(listener); remove(type, listener, options); };
      const waiting = prepareCheckoutVerification(f.document, config, abort.signal);
      const observed = outcome === "success" ? waiting : assert.rejects(waiting, message);
      assert.equal(listeners.size, 1); const script = f.script();
      if (outcome === "failure") script.dispatchEvent(new f.window.Event("error"));
      else {
        if (outcome === "cancel") abort.abort();
        f.expose(); script.dispatchEvent(new f.window.Event("load")); f.ready();
      }
      await observed; assert.equal(listeners.size, 0, `${outcome}: no retained abort listener`);
      if (outcome === "success") {
        script.dispatchEvent(new f.window.Event("error")); await prepareCheckoutVerification(f.document, config);
        assert.equal(f.document.scripts.length, 1, "A stale removed error listener cannot retire a ready owner");
      }
    } finally { f.close(); }
  }
});
