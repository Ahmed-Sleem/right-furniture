/** Real Chromium/native HTTPS/forms/Fetch to composed synthetic authority. Synthetic catalogue integration and native shell journeys; not live widget or device acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import type { Page } from "playwright-core";
import { createL5BrowserFixture, l5BrowserPng } from "./support/l5-browser-fixture.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { resolve, extname, sep } from "node:path";
import { readFile } from "node:fs/promises";
import { CHECKOUT_CART_KEY } from "../src/checkout/persistent-cart.js";

import { buildCheckoutSite } from "../scripts/build-checkout.js";
import { publicCheckoutMetadata } from "../src/checkout/configuration.js";

const origin = `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}`;
const route = origin + "/checkout-test/";
async function fixture(persistent = false) {
  const built = await build({ stdin: { resolveDir: resolve(import.meta.dirname, ".."), contents: `
    import { CheckoutRouteSession } from './src/checkout/session.ts';
    import { RevisionedCheckoutCart, ReconciledCheckoutCart } from './src/checkout/cart-reconciliation.ts';
    import { PersistentCheckoutCart } from './src/checkout/persistent-cart.ts';
    void (async () => {
    const initial = [{productId:'right-sofa',variantId:'standard',q:1}];
    const store = ${persistent} ? await PersistentCheckoutCart.open(window, () => initial) : new RevisionedCheckoutCart(initial);
    const session = new CheckoutRouteSession(document.getElementById('checkout-root'), {
      cart: ${persistent} ? store.checkout : new ReconciledCheckoutCart(store), connection: {now: () => ${P5_NOW}},
      prepareVerification: async () => ({mount(host) { host.append(document.createTextNode('Synthetic verification')); return {
        takeToken: () => 'synthetic-native-customer-verification', reset() {}, destroy() {host.replaceChildren()}
      } }})
    });
    window.syntheticCheckout = { quantities: () => store.snapshot().lines.map(x => x.q), replace: q => store.replace(q === 0 ? [] : [{productId:'right-sofa',variantId:'standard',q}]), adjust: delta => store.change('right-sofa','standard',delta) };
    })();
  ` }, bundle: true, write: false, platform: "browser", format: "iife", target: "es2022", minify: true });
  const f = await createL5BrowserFixture({ publicScript: built.outputFiles[0]!.text });
  const page = await f.context.newPage(); const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(route); await page.waitForFunction(() => "syntheticCheckout" in window); return { ...f, page, browserErrors: errors };
}
const state = async (page: Page, kind: string) => { await page.locator(`[data-rf-checkout][data-rf-state="${kind}"]`).waitFor(); };
const quantities = async (page: Page) => await page.evaluate(() => (window as unknown as { syntheticCheckout: { quantities(): number[] } }).syntheticCheckout.quantities());
const replace = async (page: Page, q: number) => { await page.evaluate((quantity) => (window as unknown as { syntheticCheckout: { replace(q: number): void } }).syntheticCheckout.replace(quantity), q); };
async function ready(page: Page) {
  await page.getByRole("link", { name: "Review checkout" }).click(); await state(page, "idle");
  await page.locator('[name="governorate_city"]').fill("Cairo"); await page.locator('[name="district"]').fill("Nasr City"); await page.locator('[name="address"]').fill("Synthetic native address 100");
  await page.getByRole("button", { name: "Get current quote", exact: true }).click(); await state(page, "ready");
}
async function customer(page: Page, method = "cod") {
  await page.locator('[name="name"]').fill("Synthetic Native Customer"); await page.locator('[name="primary_mobile"]').fill("01012345678");
  await page.locator('[name="email"]').fill("synthetic.native@example.test"); await page.locator('select[name="payment_method"]').selectOption(method); await page.getByRole("checkbox").check();
}
async function safety(page: Page, errors: string[]) {
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0, "No checkout/customer/verification persistence");
  assert.equal(await page.locator('[name="turnstile_token"],input[type="hidden"]').count(), 0);
}

test("L6 native COD desktop/mobile: required fields, slow accepted response, newer cart additions, route re-entry and reload stay safe", { timeout: 90000 }, async () => {
  const f = await fixture();
  try {
    for (const width of [1280, 390]) {
      const page = width === 1280 ? f.page : await f.context.newPage(); await page.setViewportSize({ width, height: 900 }); if (width !== 1280) await page.goto(route);
      const before = f.wire.filter((wire) => wire.method === "POST").length;
      await page.getByRole("link", { name: "Review checkout" }).click(); await state(page, "idle");
      await page.getByRole("button", { name: "Get current quote", exact: true }).click(); assert.equal(f.wire.filter((wire) => wire.method === "POST").length, before, "Native required fields prevent quote IO");
      await page.locator('[name="governorate_city"]').fill("Cairo"); await page.locator('[name="district"]').fill("Nasr City"); await page.locator('[name="address"]').fill("Synthetic native address 100"); await page.getByRole("button", { name: "Get current quote", exact: true }).click(); await state(page, "ready");
      assert.equal(await page.locator('select option[value="card"]').count(), 0); await customer(page);
      let release!: () => void; f.controls.delayNextMutation = new Promise<void>((done) => { release = done; });
      await page.getByRole("button", { name: "Confirm and place this order", exact: true }).focus(); await page.keyboard.press("Enter"); await state(page, "submitting");
      await replace(page, 4); assert.equal(await page.getByRole("button", { name: "Confirm and place this order", exact: true }).isDisabled(), true); release(); await state(page, "receipt");
      assert.deepEqual(await quantities(page), [3]); await page.getByText("Staff will call you to arrange your order. Payment is due on delivery.", { exact: true }).waitFor();
      await page.screenshot({ path: `/tmp/rf-l6-cod-${width}.png` });
      await page.evaluate(() => { location.hash = "#shop"; }); await page.locator("#checkout-root").waitFor({ state: "hidden" });
      await page.getByRole("link", { name: "Review checkout" }).click(); await page.getByText(/do not start another/u).waitFor(); assert.equal(await page.locator("form").count(), 0);
      await page.reload(); await page.getByText(/do not start another/u).waitFor(); assert.equal(await page.locator("form").count(), 0);
      await page.evaluate(() => { const script = document.createElement("script"); script.textContent = "window.syntheticUnexpectedInline=true"; document.head.append(script); });
      assert.equal(await page.evaluate(() => "syntheticUnexpectedInline" in window), false, "Native customer fixture CSP rejects inline execution");
      await safety(page, f.browserErrors); if (width !== 1280) await page.close();
    }
    assert.deepEqual((await f.fixture.database.query<{ payment_state: string }>("SELECT payment_state FROM orders")).rows.map((row) => row.payment_state), ["pay_on_delivery", "pay_on_delivery"]);
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test("L6 native lost COD response: uncertain means no cart debit, original recovery one order/key, no replacement", { timeout: 60000 }, async () => {
  const f = await fixture();
  try {
    await ready(f.page); await customer(f.page); f.controls.loseNextMutation = "partial_body";
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "uncertain"); assert.deepEqual(await quantities(f.page), [1]);
    await replace(f.page, 4); await f.page.getByRole("checkbox").check(); await f.page.getByRole("button", { name: "Recover this original submission only", exact: true }).click(); await state(f.page, "receipt");
    assert.deepEqual(await quantities(f.page), [3]); assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 1);
    assert.equal(f.wire.filter((wire) => wire.path === "/api/v1/public/orders").length, 2); await safety(f.page, f.browserErrors); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test("L6 native InstaPay file picker/lost proof recovery keeps one private put and awaits manual verification", { timeout: 60000 }, async () => {
  const f = await fixture();
  try {
    await f.page.setViewportSize({ width: 390, height: 900 }); await ready(f.page); await customer(f.page, "instapay");
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "receipt"); assert.deepEqual(await quantities(f.page), []);
    await f.page.getByText(/Include this exact transfer code/u).waitFor();
    await f.page.locator('input[type="file"]').setInputFiles({ name: "PRIVATE-synthetic-native-proof.png", mimeType: "image/png", buffer: Buffer.from(l5BrowserPng()) });
    await f.page.getByRole("checkbox").check(); f.controls.loseNextMutation = "partial_body";
    await f.page.getByRole("button", { name: "Confirm and upload this proof", exact: true }).click(); await state(f.page, "uncertain"); assert.equal(f.fixture.calls.put, 1);
    assert.equal(await f.page.locator('input[type="file"]').count(), 0); assert.doesNotMatch(await f.page.locator("body").innerText(), /PRIVATE-synthetic-native-proof/u);
    await f.page.getByRole("checkbox").check(); await f.page.getByRole("button", { name: "Recover this original submission only", exact: true }).click(); await state(f.page, "receipt");
    await f.page.getByRole("status").filter({ hasText: /^Proof received—payment awaiting staff verification\. Reference: .+ This is not payment confirmation\.$/u }).waitFor(); assert.equal(f.fixture.calls.put, 1); assert.deepEqual(await quantities(f.page), []);
    assert.deepEqual((await f.fixture.database.query<{ payment_state: string; status: string }>("SELECT payment_state,status FROM orders")).rows, [{ payment_state: "awaiting_manual_check", status: "new" }]);
    await f.page.screenshot({ path: "/tmp/rf-l6-instapay-390.png" }); await safety(f.page, f.browserErrors); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test("L6 native invalid proof and stale server quote fail closed without replacement uploads/orders", { timeout: 60000 }, async () => {
  const f = await fixture();
  try {
    await ready(f.page); for (let i = 0; i < 6; i++) f.fixture.advance(); await customer(f.page);
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "error"); assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 0);
    // Fresh document with independent test clock is needed: this fixture deliberately advanced its server clock.
    await safety(f.page, f.browserErrors);
  } finally { await f.close(); }
  const g = await fixture();
  try {
    await ready(g.page); await customer(g.page, "instapay"); await g.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(g.page, "receipt");
    await g.page.locator('input[type="file"]').setInputFiles({ name: "PRIVATE-not-really-png.png", mimeType: "image/png", buffer: Buffer.from("not an actual image") }); await g.page.getByRole("checkbox").check();
    await g.page.getByRole("button", { name: "Confirm and upload this proof", exact: true }).click(); await state(g.page, "support");
    assert.equal(g.fixture.calls.put, 0); assert.equal(await g.page.locator('input[type="file"]').count(), 0); assert.doesNotMatch(await g.page.locator("body").innerText(), /PRIVATE-not-really-png/u); await safety(g.page, g.browserErrors);
  } finally { await g.close(); }
});


async function adjustment(page: Page, delta: number) {
  await page.evaluate((n) => (window as unknown as { syntheticCheckout: { adjust(delta: number): Promise<void> } }).syntheticCheckout.adjust(n), delta);
}
async function cartStorageOnly(page: Page) {
  const saved = await page.evaluate(() => ({ keys: Object.keys(localStorage), value: localStorage.getItem("rf-cart-v2"), session: sessionStorage.length }));
  assert.deepEqual(saved.keys, [CHECKOUT_CART_KEY]); assert.equal(saved.session, 0);
  assert.doesNotMatch(saved.value!, /Synthetic Native Customer|01012345678|example\.test|address|capability|turnstile|reference|payment|quote|price|token/u);
  assert.equal(JSON.parse(saved.value!).version, 1);
}

test("L6 native persistent two-tab cart serializes additions and late COD debit; reload keeps cart but cannot restart an order", { timeout: 60000 }, async () => {
  const f = await fixture(true);
  try {
    const other = await f.context.newPage(); await other.goto(route); await other.waitForFunction(() => "syntheticCheckout" in window);
    await ready(f.page); await customer(f.page);
    let release!: () => void; f.controls.delayNextMutation = new Promise<void>((yes) => { release = yes; });
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "submitting");
    await Promise.all([adjustment(f.page, 2), adjustment(other, 3)]); assert.deepEqual(await quantities(other), [6]);
    release(); await state(f.page, "receipt"); await f.page.waitForFunction(() => JSON.parse(localStorage.getItem("rf-cart-v2")!).lines[0]?.q === 5);
    assert.deepEqual(await quantities(f.page), [5]); assert.deepEqual(await quantities(other), [5]);
    assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 1); await cartStorageOnly(f.page);
    await f.page.reload(); await f.page.getByText(/do not start another/u).waitFor(); assert.equal(await f.page.locator("form").count(), 0); assert.deepEqual(await quantities(f.page), [5]);
    assert.deepEqual(f.errors, []); assert.deepEqual(f.browserErrors, []);
  } finally { await f.close(); }
});

test("L6 native persistent held Web Lock times out without late writes; other-tab remove/readd invalidates the quoted revision", { timeout: 60000 }, async () => {
  const f = await fixture(true);
  try {
    const other = await f.context.newPage(); await other.goto(route); await other.waitForFunction(() => "syntheticCheckout" in window);
    await ready(f.page); await customer(f.page);
    await other.evaluate(() => {
      const host = window as unknown as { releaseLock: () => void; held: boolean };
      void navigator.locks.request("rf-cart-v2", () => new Promise<void>((resolve) => { host.releaseLock = resolve; host.held = true; }));
    });
    await other.waitForFunction(() => (window as unknown as { held: boolean }).held);
    const before = await f.page.evaluate(() => localStorage.getItem("rf-cart-v2"));
    const error = await f.page.evaluate(async () => {
      try { await (window as unknown as { syntheticCheckout: { adjust(n: number): Promise<void> } }).syntheticCheckout.adjust(1); return "UNEXPECTED"; }
      catch (error) { return (error as Error).message; }
    });
    assert.match(error, /cart is unavailable/u); await other.evaluate(() => (window as unknown as { releaseLock(): void }).releaseLock());
    await f.page.evaluate(() => navigator.locks.request("rf-cart-v2", () => {}));
    assert.equal(await f.page.evaluate(() => localStorage.getItem("rf-cart-v2")), before, "timed-out writer cannot run late");
    await adjustment(other, -1); await adjustment(other, 1); assert.deepEqual(await quantities(f.page), [1]);
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "idle"); await f.page.getByText(/cart changed/u).waitFor();
    assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 0); await cartStorageOnly(f.page); assert.deepEqual(f.errors, []); assert.deepEqual(f.browserErrors, []);
  } finally { await f.close(); }
});


/** Actual offline catalogue/CSS/images/scripts; only the appended test mount/verification port is synthetic. */
async function catalogueFixture(width: number, methods = ["cod", "instapay"], legacy: unknown = [], productEntry = false) {
  const product = productEntry ? await buildCheckoutSite() : undefined;
  const built = productEntry ? undefined : await build({ stdin: { resolveDir: resolve(import.meta.dirname, ".."), contents: `
    import { mountStorefrontCheckout } from './src/checkout/storefront.ts';
    const app = mountStorefrontCheckout(window, { paymentMethods:${JSON.stringify(methods)}, connection:{now:()=>${P5_NOW}},
      prepareVerification:async()=>({mount(host){host.append(document.createTextNode('Synthetic verification'));return{takeToken:()=> 'synthetic-catalogue-verification',reset(){},destroy(){host.replaceChildren()}}}})
    });
    app.ready.then(()=>{window.syntheticCatalogue=true});
  ` }, bundle: true, write: false, platform: "browser", format: "iife", target: "es2022", minify: true });
  const runtime = resolve(import.meta.dirname, "../../../runtime");
  const metadata = productEntry ? publicCheckoutMetadata({ version: 1, paymentMethods: methods, verification: { enabled: true, publicOrigin: origin, sitekey: "synthetic-native-sitekey", orderAction: "checkout_order" } }, origin) : "";
  const scriptPath = product ? "/checkout-test" + product.script.path : "/checkout-test/app.js";
  const html = (await readFile(resolve(runtime, "index.html"), "utf8")).replace("</head>", metadata + "</head>").replace("</body>", `<script src="${scriptPath}" defer></script></body>`);
  const policy = JSON.parse(await readFile(resolve(import.meta.dirname, "../../frontend/public-csp.json"), "utf8")) as { directives: Record<string, string[]> };
  if (productEntry) { policy.directives["script-src"]!.push("https://challenges.cloudflare.com"); policy.directives["frame-src"] = ["https://challenges.cloudflare.com"]; }
  const csp = Object.entries(policy.directives).map(([name, values]) => name + " " + values.join(" ")).join("; ");
  const f = await createL5BrowserFixture({ publicScript: product?.script.body ?? built!.outputFiles[0]!.text, publicDocument: html, publicCsp: csp,
    publicAsset: async (path) => {
      if (product && path === scriptPath) return new Response(product.script.body, { headers: { "Content-Type": "text/javascript", "Cache-Control": "public,max-age=31536000,immutable" } });
      const file = resolve(runtime, decodeURIComponent(new URL(path, origin).pathname.slice("/checkout-test/".length)));
      if (!file.startsWith(runtime + sep)) return undefined;
      try {
        const types: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".glb": "model/gltf-binary" };
        return new Response(new Uint8Array(await readFile(file)), { headers: { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" } });
      } catch { return undefined; }
    },
  });
  await f.context.addInitScript((seed) => { if (localStorage.getItem("rf-cart") === null) localStorage.setItem("rf-cart", JSON.stringify(seed)); }, legacy);
  const page = await f.context.newPage(); await page.setViewportSize({ width, height: 1000 });
  const browserErrors: string[] = []; const violations: string[] = []; page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.exposeFunction("catalogueViolation", (directive: string) => violations.push(directive));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => { void (window as unknown as { catalogueViolation(d: string): Promise<void> }).catalogueViolation(e.effectiveDirective + ":" + e.blockedURI + ":" + e.sourceFile + ":" + e.lineNumber); }));
  if (productEntry) await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async (request) => request.fulfill({ contentType: "text/javascript", body: `
    window.turnstile={ready(callback){callback()},render(host,parameters){host.textContent='Test provider response';queueMicrotask(()=>parameters.callback());return 'test-provider-widget'},getResponse(){return 'synthetic-native-official-api-token'},remove(){}};
  ` }));
  try {
    await page.goto(route + "#shop");
    await page.waitForFunction((real) => (real ? localStorage.getItem("rf-cart-v2") !== null : "syntheticCatalogue" in window) && !document.body.classList.contains("ld"), productEntry, { timeout: 8000 });
    return { ...f, page, browserErrors, violations };
  } catch (error) { await f.close(); throw error; }
}
async function quoteCatalogue(page: Page) {
  await state(page, "idle"); await page.locator('[name="governorate_city"]').fill("Cairo"); await page.locator('[name="district"]').fill("Nasr City"); await page.locator('[name="address"]').fill("Synthetic native address 100");
  await page.getByRole("button", { name: "Get current quote", exact: true }).click(); await state(page, "ready");
}
async function catalogueStorage(page: Page) {
  const stored = await page.evaluate(() => ({ keys: Object.keys(localStorage).sort(), value: localStorage.getItem("rf-cart-v2"), session: sessionStorage.length }));
  assert.deepEqual(stored.keys, ["rf-cart", "rf-cart-v2"]); assert.equal(stored.session, 0);
  assert.doesNotMatch(stored.value!, /Synthetic Native Customer|01012345678|example\.test|address|capability|turnstile|reference|payment|quote|price|token/u);
}

test("L6 actual catalogue COD: stable migration, grid/drawer/summary actions, two-tab late additions and reload support", { timeout: 90000 }, async () => {
  const legacy = [{ i: 6, vi: 0, productId: "right-sofa", variantId: "standard", q: 1 }]; const f = await catalogueFixture(1280, ["cod"], legacy);
  try {
    await f.page.locator('#gd .pc').first().hover(); await f.page.locator('#gd [data-rf-action="add"][data-rf-index="0"]').click();
    await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "2 pieces");
    await f.page.locator('#nav [data-rf-action="openD"]').click(); await f.page.locator('#dr [data-rf-action="chg"][data-rf-delta="1"]').click();
    await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "3 pieces");
    await f.page.locator('#dr [data-rf-action="openCheckout"]').click();
    await f.page.locator('#items [data-co-delta="-1"]').click(); await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "2 pieces");
    await f.page.locator('#items [data-co-delta="1"]').click(); await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "3 pieces");
    await quoteCatalogue(f.page);
    assert.equal(await f.page.evaluate(() => document.activeElement?.textContent), "Checkout");
    assert.equal(await f.page.locator("#subscribe").isVisible(), false, "Checkout excludes catalogue contact section");
    assert.deepEqual(await f.page.locator('select[name="payment_method"] option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value)), ["", "cod"]);
    assert.match(await f.page.getByRole("table").innerText(), /RIGHT SOFA/u); assert.match(await f.page.locator('.rf-checkout-app').innerText(), /105700\.00/u);
    await f.page.evaluate(() => window.scrollTo(0, 0)); await f.page.screenshot({ fullPage: true, path: "/tmp/rf-catalogue-quote-1280.png" }); await customer(f.page);
    const other = await f.context.newPage(); await other.goto(route + "#shop"); await other.waitForFunction(() => "syntheticCatalogue" in window && !document.body.classList.contains("ld"));
    let release!: () => void; f.controls.delayNextMutation = new Promise<void>((yes) => { release = yes; });
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "submitting");
    await other.locator('#gd .pc').first().hover(); await other.locator('#gd [data-rf-action="add"][data-rf-index="0"]').click();
    await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "4 pieces"); release(); await state(f.page, "receipt");
    await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "1 piece"); await other.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "1 piece");
    assert.deepEqual(JSON.parse((await f.page.evaluate(() => localStorage.getItem("rf-cart")))!), legacy); assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 1);
    await catalogueStorage(f.page); await f.page.reload(); await f.page.getByText(/do not start another/u).waitFor(); assert.equal(await f.page.locator("form").count(), 0);
    assert.deepEqual(f.browserErrors, []); assert.deepEqual(f.violations, []); assert.deepEqual(f.wire.filter((entry) => entry.path.startsWith("/checkout-test/assets/") && entry.status !== 200), []); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test("L6 actual mobile catalogue InstaPay: variant/quantity View-cart handoff, enabled-only methods, proof recovery and manual pending", { timeout: 90000 }, async () => {
  const f = await catalogueFixture(390, ["instapay"]);
  try {
    await f.page.locator('#gd [data-rf-action="openP"][data-rf-index="2"]').click(); await f.page.locator('.rf-variant-row [data-variant-id="queen"]').click();
    await f.page.locator('[data-rf-action="qty"][data-rf-delta="1"]').click(); await f.page.locator('#rfBuyNow').click(); await quoteCatalogue(f.page);
    assert.equal(await f.page.evaluate(() => document.activeElement?.textContent), "Checkout");
    assert.equal(await f.page.locator("#subscribe").isVisible(), false, "Checkout excludes catalogue contact section");
    assert.deepEqual(await f.page.locator('select[name="payment_method"] option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value)), ["", "instapay"]);
    assert.doesNotMatch(await f.page.locator("fieldset").innerText(), /COD:/u); assert.match(await f.page.getByRole("table").innerText(), /Queen/u); assert.equal(await f.page.locator('#coItemCount').textContent(), "2 pieces");
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "No narrow page overflow");
    await f.page.evaluate(() => window.scrollTo(0, 0)); await f.page.screenshot({ fullPage: true, path: "/tmp/rf-catalogue-quote-390.png" }); await customer(f.page, "instapay");
    await f.page.evaluate(() => { const select = document.querySelector<HTMLSelectElement>('select[name="payment_method"]')!; const fake = document.createElement("option"); fake.value = "cod"; select.append(fake); select.value = "cod"; });
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await f.page.getByText("Choose an available payment method. Nothing was sent.", { exact: true }).waitFor();
    assert.equal(f.wire.filter((x) => x.path === "/api/v1/public/orders").length, 0); await f.page.locator('select[name="payment_method"]').selectOption("instapay");
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "receipt");
    await f.page.waitForFunction(() => document.getElementById("coItemCount")?.textContent === "0 pieces");
    await f.page.locator('input[type="file"]').setInputFiles({ name: "PRIVATE-native-catalogue.png", mimeType: "image/png", buffer: Buffer.from(l5BrowserPng()) }); await f.page.getByRole("checkbox").check(); f.controls.loseNextMutation = "partial_body";
    await f.page.getByRole("button", { name: "Confirm and upload this proof", exact: true }).click(); await state(f.page, "uncertain");
    await f.page.getByRole("checkbox").check(); await f.page.getByRole("button", { name: "Recover this original submission only", exact: true }).click(); await state(f.page, "receipt");
    await f.page.getByRole("status").filter({ hasText: /^Proof received—payment awaiting staff verification/u }).waitFor(); assert.equal(f.fixture.calls.put, 1);
    assert.deepEqual((await f.fixture.database.query("SELECT payment_state,status FROM orders")).rows, [{ payment_state: "awaiting_manual_check", status: "new" }]);
    await f.page.evaluate(() => window.scrollTo(0, 0)); await f.page.screenshot({ fullPage: true, path: "/tmp/rf-catalogue-receipt-390.png" }); await catalogueStorage(f.page); assert.deepEqual(f.browserErrors, []); assert.deepEqual(f.violations, []); assert.deepEqual(f.wire.filter((entry) => entry.path.startsWith("/checkout-test/assets/") && entry.status !== 200), []); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});

test("L6 actual catalogue corrupt migration blocks checkout and all old writers without any API or fresh replacement", { timeout: 60000 }, async () => {
  const legacy = [{ i: 0, vi: 0, productId: "unknown-product", variantId: "standard", q: 1 }]; const f = await catalogueFixture(390, ["cod"], legacy);
  try {
    await f.page.locator('#gd .pc').first().hover(); await f.page.locator('#gd [data-rf-action="add"][data-rf-index="0"]').click();
    await f.page.locator('#nav [data-rf-action="openD"]').click(); await f.page.locator('#dr [data-rf-action="openCheckout"]').click();
    await f.page.getByRole("status").filter({ hasText: /^Cart unavailable/u }).waitFor(); assert.equal(await f.page.locator("form").count(), 0);
    assert.deepEqual(await f.page.evaluate(() => ({ old: JSON.parse(localStorage.getItem("rf-cart")!), current: localStorage.getItem("rf-cart-v2") })), { old: legacy, current: null });
    assert.equal(f.wire.filter((x) => x.path.startsWith("/api/v1/public/")).length, 0); assert.deepEqual(f.browserErrors, []); assert.deepEqual(f.violations, []); assert.deepEqual(f.wire.filter((entry) => entry.path.startsWith("/checkout-test/assets/") && entry.status !== 200), []);
  } finally { await f.close(); }
});


for (const method of ["cod", "instapay"] as const) test(`L6 real production entry ${method}: hashed artifact, metadata and official-script lifecycle on actual catalogue`, { timeout: 60000 }, async () => {
  const f = await catalogueFixture(390, [method], [{ i: 0, vi: 0, q: 1 }], true);
  try {
    assert.equal(await f.page.evaluate(() => "syntheticCatalogue" in window), false, "No test application facade in the product entry");
    assert.equal(await f.page.locator('script[src^="https://challenges.cloudflare.com"]').count(), 0, "Provider is lazy before checkout");
    await f.page.locator('#nav [data-rf-action="openD"]').click(); await f.page.locator('#dr [data-rf-action="openCheckout"]').click(); await quoteCatalogue(f.page);
    assert.equal(await f.page.locator('script[src^="https://challenges.cloudflare.com"]').count(), 1); await customer(f.page, method);
    await f.page.getByRole("button", { name: "Confirm and place this order", exact: true }).click(); await state(f.page, "receipt");
    if (method === "instapay") {
      await f.page.locator('input[type="file"]').setInputFiles({ name: "PRIVATE-product-entry.png", mimeType: "image/png", buffer: Buffer.from(l5BrowserPng()) }); await f.page.getByRole("checkbox").check();
      await f.page.getByRole("button", { name: "Confirm and upload this proof", exact: true }).click(); await state(f.page, "receipt");
      await f.page.getByRole("status").filter({ hasText: /^Proof received—payment awaiting staff verification/u }).waitFor(); assert.equal(f.fixture.calls.put, 1);
    }
    assert.equal((await f.fixture.database.query("SELECT id FROM orders")).rows.length, 1); await catalogueStorage(f.page);
    await f.page.evaluate(() => window.scrollTo(0, 0)); await f.page.screenshot({ path: `/tmp/rf-product-entry-${method}.png`, fullPage: true });
    assert.deepEqual(f.browserErrors, []); assert.deepEqual(f.violations, []); assert.deepEqual(f.errors, []);
    assert.deepEqual(f.wire.filter((entry) => entry.path.startsWith("/checkout-test/assets/") && entry.status !== 200), []);
  } finally { await f.close(); }
});
