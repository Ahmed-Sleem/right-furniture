/** Real Chromium/native HTTPS/forms/Fetch to composed synthetic authority. Not catalogue wiring, live widget or device acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import type { Page } from "playwright-core";
import { createL5BrowserFixture, l5BrowserPng } from "./support/l5-browser-fixture.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { resolve } from "node:path";
import { CHECKOUT_CART_KEY } from "../src/checkout/persistent-cart.js";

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
