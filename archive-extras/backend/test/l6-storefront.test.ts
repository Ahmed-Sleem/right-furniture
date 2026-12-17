/** Real classic cart block + opt-in composition; native whole-catalogue journeys run separately. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { mountStorefrontCheckout, type StorefrontWindow } from "../src/checkout/storefront.js";
import { checkoutPaymentMethods } from "../src/checkout/view.js";
import { CHECKOUT_CART_KEY } from "../src/checkout/persistent-cart.js";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const source = read("../../frontend/scripts/storefront.js");
const block = source.slice(source.indexOf('let cart=[];'), source.indexOf('/* product page with frameless'));
const tick = () => new Promise<void>((yes) => setImmediate(yes));
function harness(seed: unknown = [{ i: 6, vi: 0, productId: "right-bed", variantId: "queen", q: 2 }], held?: Promise<void>) {
  const dom = new JSDOM('<!doctype html><div id=coView hidden><div class=co-main></div><aside class=co-summary><h2>Order summary</h2></aside></div><div id=items></div><b id=coItemCount></b><b id=subtotalVal></b><b id=total></b><b id=st></b><div id=ci></div><div id=sc></div><div id=dr></div><div id=ov></div><div id=shop></div><b class=cc></b>', { url: "https://www.synthetic-shop.test/", pretendToBeVisual: true, runScripts: "outside-only" });
  const rows = read("../../../runtime/index.html").match(/<div class="(?:co-row|dt cart-shipping)" data-rf-cart-shipping hidden>.*?<\/div>/gu);
  assert.equal(rows?.length, 2); dom.window.document.body.insertAdjacentHTML("beforeend", rows!.join(""));
  const window = dom.window; window.scrollTo = () => {}; window.localStorage.setItem("rf-cart", JSON.stringify(seed));
  Object.defineProperty(window, "isSecureContext", { value: true }); const calls = { locks: 0, mounts: 0, preparations: 0 };
  Object.defineProperty(window.navigator, "locks", { value: { async request(_key: string, _options: unknown, callback: () => unknown) { calls.locks++; if (held) await held; return callback(); } } });
  window.eval(read("../../../runtime/assets/product-catalog.js"));
  window.eval(`
    const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
    const ITEMS=window.RF_PRODUCT_CATALOG.map(x=>({...x,v:x.v||[{id:'standard',l:'Standard',p:x.p}]})), IX=Object.fromEntries(ITEMS.map((p,i)=>[p.id,i]));
    const fmt=n=>'LE '+n, img=p=>'', productGallery=p=>({hero:''}), POSTER={};
    const ov=$('#ov');let COP=0,ALLP=0;
    function toast(){} function applyPublicStyles(){} function closeS(){} function closeCategoryMenus(){} function closeMobNav(){} function closeO(){} function navS(){} function rv(){}
    ${block}
  `);
  const appWindow = window as unknown as StorefrontWindow & { add(i: number, vi: number, q?: number): void; chg(i: number, delta: number): void; openCheckout(): void; closeCheckout(): void };
  const prepareVerification = async () => { calls.preparations++; return { mount() { calls.mounts++; return { takeToken: () => "synthetic-storefront-verification", reset() {}, destroy() {} }; } }; };
  const mount = (paymentMethods: unknown = ["cod"]) => mountStorefrontCheckout(appWindow, { paymentMethods, prepareVerification });
  return { window, appWindow, calls, mount, close: () => window.close() };
}

test("L6 actual catalogue handoff claims the writer before async setup, seeds stable IDs once, and refreshes local relative cart actions", async () => {
  let release!: () => void; const held = new Promise<void>((yes) => { release = yes; }); const h = harness(undefined, held);
  try {
    const legacy = h.window.localStorage.getItem("rf-cart"); const app = h.mount();
    h.appWindow.add(0, 0); assert.equal(h.window.localStorage.getItem("rf-cart"), legacy); assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), null);
    release(); await app.ready; assert.match(h.window.document.getElementById("items")!.innerHTML, /right-bed.*queen/su);
    h.appWindow.add(0, 0); await tick(); await tick(); assert.equal(h.window.document.getElementById("coItemCount")!.textContent, "3 pieces");
    h.appWindow.chg(0, -1); await tick(); await tick(); assert.equal(h.window.document.getElementById("coItemCount")!.textContent, "2 pieces");
    assert.equal(h.window.localStorage.getItem("rf-cart"), legacy); assert.equal(h.calls.preparations, 0);
    assert.throws(() => h.mount()); app.destroy(); const saved = h.window.localStorage.getItem(CHECKOUT_CART_KEY); h.appWindow.add(0, 0); await tick(); assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), saved); assert.equal(h.window.localStorage.getItem("rf-cart"), legacy);
  } finally { release(); h.close(); }
});

test("L6 actual catalogue explicit invalid identities/malformed migration fail closed; an existing persistent cart never reimports legacy storage", async () => {
  for (const seed of [null, { bad: true }, [{ i: 0, vi: 0, productId: "unknown", q: 1 }], [{ i: 0, vi: 0, productId: "right-sofa", variantId: "unknown", q: 1 }]]) {
    const h = harness(seed); try { const app = h.mount(); await app.ready; assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), null); assert.match(h.window.document.body.textContent!, /Cart unavailable/u); assert.equal(h.calls.preparations, 0); h.appWindow.add(0, 0); assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), null); app.destroy(); } finally { h.close(); }
  }
  const h = harness([{ i: 0, vi: 0, q: 1 }]);
  try {
    const first = h.mount(); await first.ready; const stored = h.window.localStorage.getItem(CHECKOUT_CART_KEY)!; first.destroy();
    const other = harness([{ i: 0, vi: 0, productId: "unknown", q: 1 }]);
    try { other.window.localStorage.setItem(CHECKOUT_CART_KEY, stored); const app = other.mount(); await app.ready; assert.match(other.window.document.getElementById("items")!.innerHTML, /right-sofa/u); app.destroy(); } finally { other.close(); }
  } finally { h.close(); }
});

test("L6 real catalogue pushState/replaceState explicitly refresh the one checkout route and cannot restart it", async () => {
  const h = harness();
  try {
    const app = h.mount(); await app.ready; h.appWindow.openCheckout(); await tick(); await tick();
    assert.equal(h.window.location.hash, "#checkout"); assert.ok(h.window.document.querySelector("form")); assert.equal(h.calls.preparations, 1);
    h.appWindow.closeCheckout(); assert.equal(h.window.document.querySelector("form"), null);
    h.appWindow.openCheckout(); await tick(); assert.equal(h.window.document.querySelector("form"), null); assert.match(h.window.document.body.textContent!, /do not start another/u); assert.equal(h.calls.preparations, 1);
    app.destroy(); h.appWindow.closeCheckout(); h.appWindow.openCheckout(); assert.equal(h.window.document.querySelector("form"), null);
  } finally { h.close(); }
});

test("L6 pending catalogue setup abandoned by route exit/pagehide cannot mount late or restore legacy writes", async () => {
  for (const reason of ["route", "pagehide"]) {
    let release!: () => void; const held = new Promise<void>((yes) => { release = yes; }); const h = harness(undefined, held);
    try {
      const app = h.mount(); h.appWindow.openCheckout();
      if (reason === "route") h.appWindow.closeCheckout(); else h.window.dispatchEvent(new h.window.Event("pagehide"));
      const html = h.window.document.querySelector(".co-main")!.innerHTML; release(); await app.ready; await tick();
      assert.equal(h.window.document.querySelector(".co-main")!.innerHTML, html); assert.equal(h.calls.preparations, 0);
      const legacy = h.window.localStorage.getItem("rf-cart"); h.appWindow.add(0, 0); await tick(); assert.equal(h.window.localStorage.getItem("rf-cart"), legacy); app.destroy();
    } finally { release(); h.close(); }
  }
});

test("L6 explicit payment method configuration is bounded, snapshotted and rejects absent/card/duplicate/empty methods before handoff", () => {
  const input = ["cod"]; const methods = checkoutPaymentMethods(input); input.push("instapay"); assert.deepEqual(methods, ["cod"]); assert.ok(Object.isFrozen(methods));
  for (const value of [null, [], new Array(1), ["card"], ["cod", "cod"], ["instapay", "card"], "cod"]) {
    const h = harness(); try { assert.throws(() => mountStorefrontCheckout(h.appWindow, { paymentMethods: undefined })); assert.throws(() => h.mount(value)); assert.equal(h.calls.locks, 0); assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), null); } finally { h.close(); }
  }
});

test("L6 catalogue storage notifications re-read only the shared cart, fail closed on corrupt current state and unlisten at teardown", async () => {
  const h = harness();
  try {
    const app = h.mount(); await app.ready;
    const current = JSON.parse(h.window.localStorage.getItem(CHECKOUT_CART_KEY)!); current.lines[0].q = 5; current.revision++;
    h.window.localStorage.setItem(CHECKOUT_CART_KEY, JSON.stringify(current));
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: "rf-cart", storageArea: h.window.localStorage }));
    assert.equal(h.window.document.getElementById("coItemCount")!.textContent, "2 pieces");
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: CHECKOUT_CART_KEY, storageArea: h.window.sessionStorage }));
    assert.equal(h.window.document.getElementById("coItemCount")!.textContent, "2 pieces");
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: CHECKOUT_CART_KEY, storageArea: h.window.localStorage }));
    assert.equal(h.window.document.getElementById("coItemCount")!.textContent, "5 pieces");
    h.window.localStorage.setItem(CHECKOUT_CART_KEY, "corrupt");
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: null, storageArea: h.window.localStorage }));
    assert.match(h.window.document.body.textContent!, /Cart unavailable/u);
    h.appWindow.add(0, 0); await tick(); assert.equal(h.window.localStorage.getItem(CHECKOUT_CART_KEY), "corrupt");
    const area = h.window.localStorage; const errors: string[] = [];
    h.window.addEventListener("error", (event) => { event.preventDefault(); errors.push(event.message); });
    Object.defineProperty(h.window, "localStorage", { get() { throw new Error("PRIVATE storage denied"); } });
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: null, storageArea: area })); assert.deepEqual(errors, []);
    assert.doesNotMatch(h.window.document.body.textContent!, /PRIVATE/u);
    app.destroy(); const html = h.window.document.body.innerHTML;
    h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: null, storageArea: area }));
    assert.equal(h.window.document.body.innerHTML, html);
  } finally { h.close(); }
});


test("current-cart charge rows share one empty/add/remove/readd renderer in static and persistent modes", async () => {
  for (const persistent of [false, true]) {
    const h = harness([]);
    try {
      const rows = [...h.window.document.querySelectorAll<HTMLElement>("[data-rf-cart-shipping]")];
      assert.equal(rows.length, 2); assert.ok(rows.every((row) => row.hidden), "Safe initial markup before JS");
      const app = persistent ? h.mount() : undefined; if (app) await app.ready; else h.window.eval("rc()");
      const assertEstimate = (empty: boolean) => {
        assert.deepEqual(rows.map((row) => row.hidden), [empty, empty]);
        const amount = (id: string) => Number(h.window.document.getElementById(id)!.textContent!.replace(/[^0-9]/gu, ""));
        assert.equal(amount("total") - amount("subtotalVal"), empty ? 0 : 1000);
        if (empty) assert.equal(amount("total"), 0);
        for (const row of rows) assert.match(row.textContent!, /Fixed shippingEGP 1,000/u);
      };
      assertEstimate(true); h.appWindow.add(0, 0); await tick(); await tick(); assertEstimate(false);
      h.appWindow.chg(0, -1); await tick(); await tick(); assertEstimate(true);
      h.appWindow.add(0, 0); await tick(); await tick(); assertEstimate(false);
      if (persistent) {
        const state = JSON.parse(h.window.localStorage.getItem(CHECKOUT_CART_KEY)!); state.lines = []; state.revision++;
        h.window.localStorage.setItem(CHECKOUT_CART_KEY, JSON.stringify(state));
        h.window.dispatchEvent(new h.window.StorageEvent("storage", { key: CHECKOUT_CART_KEY, storageArea: h.window.localStorage }));
        assertEstimate(true);
      }
      app?.destroy();
    } finally { h.close(); }
  }
});
