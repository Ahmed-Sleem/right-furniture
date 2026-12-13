/** Small storage/lock ports for fault injection; native same-origin Web Locks are tested separately in Chromium. */
import assert from "node:assert/strict";
import test from "node:test";
import { PersistentCheckoutCart, CHECKOUT_CART_KEY } from "../src/checkout/persistent-cart.js";
import { checkoutCartItems } from "../src/checkout/cart.js";
import { RevisionedCheckoutCart, ReconciledCheckoutCart } from "../src/checkout/cart-reconciliation.js";

const sofa = (q = 1) => ({ productId: "right-sofa", variantId: "standard", q });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function environment() {
  const data = new Map<string, string>(); let tail = Promise.resolve();
  const control = { writes: 0, requests: 0, denyWrite: false, denyRead: false, denyLock: false, wait: undefined as Promise<void> | undefined };
  const window = { isSecureContext: true, localStorage: {
    getItem(key: string) { if (control.denyRead) throw new Error("PRIVATE storage denied"); return data.get(key) ?? null; },
    setItem(key: string, value: string) { control.writes++; if (control.denyWrite) throw new Error("PRIVATE quota exceeded"); data.set(key, value); },
  }, navigator: { locks: { async request(name: string, options: LockOptions, callback: () => unknown) {
    assert.equal(name, CHECKOUT_CART_KEY); assert.equal(options.mode, "exclusive"); assert.ok(options.signal);
    control.requests++; if (control.denyLock) throw new Error("PRIVATE lock denied");
    const previous = tail; const release = deferred<void>(); tail = release.promise;
    const abort = deferred<never>(); const onAbort = () => abort.reject(new Error("PRIVATE queued timeout"));
    options.signal!.addEventListener("abort", onAbort, { once: true });
    try { await Promise.race([previous.then(() => control.wait), abort.promise]); if (options.signal!.aborted) throw new Error("aborted"); return callback(); }
    finally { options.signal!.removeEventListener("abort", onAbort); release.resolve(); }
  } } } } as unknown as Window;
  return { window, data, control };
}

test("L6 persistent cart seeds once, restores metadata, and persists only validated cart facts", async () => {
  const e = environment(); let seeds = 0; const a = await PersistentCheckoutCart.open(e.window, () => { seeds++; return [{ ...sofa(), price: 1, token: "PRIVATE", name: "PRIVATE" }]; });
  const b = await PersistentCheckoutCart.open(e.window, () => { seeds++; return [sofa(9)]; });
  assert.equal(seeds, 1); assert.equal(e.control.writes, 1); assert.deepEqual(a.snapshot(), b.snapshot());
  const saved = e.data.get(CHECKOUT_CART_KEY)!; assert.doesNotMatch(saved, /PRIVATE|price|name|token/u); assert.deepEqual(Object.keys(JSON.parse(saved)).sort(), ["lines", "revision", "version"]);
  const before = a.snapshot(); await b.change("right-sofa", "standard", 1); assert.equal(a.snapshot().lines[0]!.q, 2); assert.equal(a.snapshot().lines[0]!.incarnation, before.lines[0]!.incarnation);
  assert.ok(a.snapshot().revision > before.revision); assert.equal(e.data.size, 1);
});

test("L6 persistent relative identity mutations serialize without lost cross-instance additions or stale array replacement", async () => {
  const e = environment(); const a = await PersistentCheckoutCart.open(e.window, () => [sofa()]); const b = await PersistentCheckoutCart.open(e.window);
  const revision = a.snapshot().revision;
  await Promise.all([a.change("right-sofa", "standard", 2), b.change("right-sofa", "standard", 3)]); assert.equal(a.snapshot().lines[0]!.q, 6); assert.equal(a.snapshot().revision, revision + 2);
  await b.change("right-sofa", "standard", -2); assert.equal(a.snapshot().lines[0]!.removed, 2); await a.change("right-sofa", "standard", 20); assert.equal(b.snapshot().lines[0]!.q, 20);
  await a.change("right-bed", "queen", -1); assert.equal(a.snapshot().lines.length, 1);
  for (const delta of [0, 21, -21, 0.5, NaN]) await assert.rejects(a.change("right-sofa", "standard", delta), /cart is unavailable/u);
  await assert.rejects(a.change("INVALID ID", "standard", 1)); assert.equal(a.snapshot().lines[0]!.q, 20);
});

test("L6 persistent receipt debit re-reads locked current state and preserves later additions/removal reincarnations across restores", async () => {
  for (const changes of [[3], [-1, 4], [-2, 2]]) {
    const e = environment(); const a = await PersistentCheckoutCart.open(e.window, () => [sofa(2)]); const b = await PersistentCheckoutCart.open(e.window);
    const bought = checkoutCartItems(a.checkout.capture());
    for (const delta of changes) await b.change("right-sofa", "standard", delta);
    assert.equal(await a.checkout.accepted(bought), "updated"); assert.equal(a.snapshot().lines[0]!.q, changes[0] === 3 ? 3 : changes[0] === -1 ? 4 : 2);
    const saved = e.data.get(CHECKOUT_CART_KEY); assert.equal(await a.checkout.accepted(bought), "retained"); assert.equal(e.data.get(CHECKOUT_CART_KEY), saved);
  }
  let current = new RevisionedCheckoutCart([sofa()]).snapshot(); const source = new ReconciledCheckoutCart({ snapshot: () => current, compareExchange: () => true });
  source.capture(); const old = current; const replacement = new RevisionedCheckoutCart([sofa()]).snapshot();
  assert.equal(old.revision, replacement.revision); assert.notEqual(old.lines[0]!.incarnation, replacement.lines[0]!.incarnation);
  current = replacement; assert.equal(source.unchanged(), false, "same revision after reset cannot revive a capture");
});

test("L6 persistent unsupported/insecure/denied/corrupt storage fails closed without re-seeding or an unsafe write", async () => {
  for (const issue of ["insecure", "unsupported", "read", "lock", "json", "version", "extra", "line-extra", "revision", "missing-lines", "oversize"] as const) {
    const e = environment(); const valid = { version: 1, ...new RevisionedCheckoutCart([sofa()]).snapshot() };
    if (issue === "insecure") Object.assign(e.window, { isSecureContext: false });
    if (issue === "unsupported") Object.assign(e.window.navigator, { locks: undefined });
    if (issue === "read") e.control.denyRead = true; if (issue === "lock") e.control.denyLock = true;
    if (issue === "json") e.data.set(CHECKOUT_CART_KEY, "{");
    if (issue === "version") e.data.set(CHECKOUT_CART_KEY, JSON.stringify({ ...valid, version: 2 }));
    if (issue === "extra") e.data.set(CHECKOUT_CART_KEY, JSON.stringify({ ...valid, token: "PRIVATE" }));
    if (issue === "line-extra") e.data.set(CHECKOUT_CART_KEY, JSON.stringify({ ...valid, lines: valid.lines.map((x) => ({ ...x, address: "PRIVATE" })) }));
    if (issue === "revision") e.data.set(CHECKOUT_CART_KEY, JSON.stringify({ ...valid, revision: -1 }));
    if (issue === "missing-lines") e.data.set(CHECKOUT_CART_KEY, JSON.stringify({ ...valid, lines: null }));
    if (issue === "oversize") e.data.set(CHECKOUT_CART_KEY, " ".repeat(65537) + JSON.stringify(valid));
    let seeds = 0; await assert.rejects(PersistentCheckoutCart.open(e.window, () => { seeds++; return [sofa()]; }), (error: Error) => !/PRIVATE/u.test(error.message), issue);
    assert.equal(seeds, 0, issue); assert.equal(e.control.writes, 0, issue);
  }
});

test("L6 persistent write denial and missing/corrupt state retain cart acceptance without a second debit", async () => {
  for (const issue of ["write", "missing", "corrupt"]) {
    const e = environment(); const a = await PersistentCheckoutCart.open(e.window, () => [sofa()]); const bought = checkoutCartItems(a.checkout.capture());
    if (issue === "write") e.control.denyWrite = true;
    if (issue === "missing") e.data.delete(CHECKOUT_CART_KEY); if (issue === "corrupt") e.data.set(CHECKOUT_CART_KEY, "null");
    const before = e.data.get(CHECKOUT_CART_KEY); assert.equal(await a.checkout.accepted(bought), "retained"); assert.equal(e.data.get(CHECKOUT_CART_KEY), before);
    e.control.denyWrite = false; const requests = e.control.requests; assert.equal(await a.checkout.accepted(bought), "retained"); assert.equal(e.control.requests, requests);
  }
});

test("L6 queued cart lock times out, retires duplicate debit immediately, and cannot perform a late write", { timeout: 5000 }, async () => {
  const e = environment(); const a = await PersistentCheckoutCart.open(e.window, () => [sofa()]); const bought = checkoutCartItems(a.checkout.capture());
  const held = deferred<void>(); e.control.wait = held.promise; const before = e.data.get(CHECKOUT_CART_KEY);
  const heartbeat = setTimeout(() => {}, 4000); const eventualRelease = setTimeout(() => held.resolve(), 3000);
  try {
    const first = a.checkout.accepted(bought); assert.equal(await a.checkout.accepted(bought), "retained");
    assert.equal(await first, "retained"); assert.equal(e.data.get(CHECKOUT_CART_KEY), before);
    held.resolve(); await new Promise<void>((yes) => setImmediate(yes)); assert.equal(e.data.get(CHECKOUT_CART_KEY), before);
  } finally { held.resolve(); clearTimeout(heartbeat); clearTimeout(eventualRelease); }
});
