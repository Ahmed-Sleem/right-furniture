/** Launch-entry contract: only validated public configuration reaches the real official-loader composition. */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { CHECKOUT_CONFIG_META, checkoutBootstrapConfig, publicCheckoutConfig, publicCheckoutMetadata, readPublicCheckoutConfig } from "../src/checkout/configuration.js";
import { startPublicCheckout } from "../src/checkout/start.js";
import type { StorefrontWindow } from "../src/checkout/storefront.js";
import { buildCheckoutSite, CHECKOUT_JS_LIMIT, CHECKOUT_GZIP_LIMIT } from "../scripts/build-checkout.js";
import { parseInstapayInstructions } from "../src/workflows/instapay-instructions.js";
import { parseL4InstapayInstructions } from "../src/workflows/l4-instapay-instructions.js";
const origin = "https://www.synthetic-shop.test";
const config = () => ({ version: 1, paymentMethods: ["cod", "instapay"], verification: { enabled: true, publicOrigin: origin, sitekey: "synthetic-public-sitekey", orderAction: "checkout_order" } });
const tick = () => new Promise<void>((yes) => setImmediate(yes));
function page(metadata = publicCheckoutMetadata(config(), origin), hash = "") {
  const dom = new JSDOM(`<!doctype html><head>${metadata}</head><body><section id=coView><div class=co-main></div></section>`, { url: origin + "/" + hash, pretendToBeVisual: true });
  const window = dom.window; Object.defineProperty(window, "isSecureContext", { value: true });
  Object.defineProperty(window.navigator, "locks", { value: { async request(_key: string, _options: unknown, update: () => unknown) { return update(); } } });
  let claims = 0;
  Object.assign(window, { connectStorefrontCart() { claims++; return { container: window.document.querySelector(".co-main")!, seed: () => [{ productId: "right-sofa", variantId: "standard", q: 1 }], render() {}, notice() {} }; } });
  return { window, appWindow: window as unknown as StorefrontWindow, get claims() { return claims; }, close: () => window.close() };
}

test("L6 launch configuration is exact, deeply snapshotted, bounded and shared with the official loader", () => {
  const input = config(); const value = publicCheckoutConfig(input, origin); input.paymentMethods.length = 0; input.verification.sitekey = "changed";
  assert.deepEqual(value.paymentMethods, ["cod", "instapay"]); assert.equal(value.verification.sitekey, "synthetic-public-sitekey");
  for (const part of [value, value.paymentMethods, value.verification]) assert.ok(Object.isFrozen(part));
  for (const bad of [null, [], {}, { ...config(), version: 2 }, { ...config(), paymentMethods: undefined }, { ...config(), paymentMethods: ["card"] }, { ...config(), prepareVerification: true }, { ...config(), secret: "PRIVATE" }, { ...config(), verification: { ...config().verification, enabled: false } }, { ...config(), verification: { ...config().verification, publicOrigin: origin + "/" } }, { ...config(), verification: { ...config().verification, publicOrigin: "http://www.synthetic-shop.test" } }, { ...config(), verification: { ...config().verification, publicOrigin: "https://other.test" } }, { ...config(), verification: { ...config().verification, sitekey: "<script>" } }, { ...config(), verification: { ...config().verification, orderAction: "instapay_proof" } }, { ...config(), verification: { ...config().verification, secret: "PRIVATE" } }]) {
    assert.throws(() => publicCheckoutConfig(bad, origin));
  }
  assert.deepEqual(checkoutBootstrapConfig(config().verification, origin), value.verification);
  assert.throws(() => checkoutBootstrapConfig({ ...config().verification, publicOrigin: "http://shop.test" }, "http://shop.test"));
  const oversizedOrigin = "https://" + "a".repeat(513) + ".test";
  assert.throws(() => checkoutBootstrapConfig({ ...config().verification, publicOrigin: oversizedOrigin }, oversizedOrigin));
});

test("L6 launch metadata is inert, round trips escaped JSON, rejects duplicate/missing/oversized/body metadata and cannot carry testing ports", () => {
  const html = publicCheckoutMetadata(config(), origin); assert.ok(html.includes("&quot;")); assert.doesNotMatch(html, /<script|onload|PRIVATE/u);
  const h = page(html); try { assert.deepEqual(readPublicCheckoutConfig(h.window.document), publicCheckoutConfig(config(), origin)); } finally { h.close(); }
  for (const metadata of ["", html + html, `<meta name="${CHECKOUT_CONFIG_META}">`, `<meta name="${CHECKOUT_CONFIG_META}" content="not-json">`, `<meta name="${CHECKOUT_CONFIG_META}" content="${"x".repeat(2049)}">`]) {
    const h = page(metadata); try { assert.throws(() => readPublicCheckoutConfig(h.window.document)); } finally { h.close(); }
  }
  const oversized = page(); try { oversized.window.document.querySelector("meta")!.content += " ".repeat(2049); assert.throws(() => readPublicCheckoutConfig(oversized.window.document)); } finally { oversized.close(); }
  const moved = page(); try { moved.window.document.body.append(moved.window.document.querySelector("meta")!); assert.throws(() => readPublicCheckoutConfig(moved.window.document)); } finally { moved.close(); }
  assert.throws(() => publicCheckoutMetadata({ ...config(), connection: { now: 0 } }, origin));
});

test("L6 real startup claims once, stays lazy off-route and uses only the existing official loader on entry", async () => {
  const h = page();
  try {
    const app = startPublicCheckout(h.appWindow)!; await app.ready; assert.equal(h.claims, 1); assert.equal(h.window.document.scripts.length, 0);
    assert.equal(startPublicCheckout(h.appWindow), undefined); assert.equal(h.claims, 1);
    h.window.location.hash = "checkout"; h.window.dispatchEvent(new h.window.HashChangeEvent("hashchange")); await tick(); await tick();
    const script = h.window.document.querySelector("script")!; assert.equal(script.src, "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    script.dispatchEvent(new h.window.Event("error")); await tick(); await tick();
    assert.equal(h.window.document.querySelector("form"), null); assert.match(h.window.document.body.textContent!, /Security verification is unavailable/u);
    app.destroy(); h.window.location.hash = "shop"; assert.equal(startPublicCheckout(h.appWindow), undefined); assert.equal(h.claims, 1);
  } finally { h.close(); }
});

test("L6 malformed real-entry configuration cannot claim/mount/load a provider and cannot retry after document configuration replacement", () => {
  const h = page("", "#checkout");
  try {
    assert.equal(startPublicCheckout(h.appWindow), undefined); assert.equal(h.claims, 0); assert.equal(h.window.document.scripts.length, 0);
    assert.match(h.window.document.body.textContent!, /Ordering is unavailable.*do not start another/su);
    h.window.document.head.insertAdjacentHTML("beforeend", publicCheckoutMetadata(config(), origin)); assert.equal(startPublicCheckout(h.appWindow), undefined); assert.equal(h.claims, 0);
  } finally { h.close(); }
});

test("L6 product checkout artifact is deterministic, hashed, licensed, budgeted, centrally built and excludes synthetic/test/server/staff code", async () => {
  const a = await buildCheckoutSite(); const b = await buildCheckoutSite(); assert.deepEqual(a, b);
  assert.equal(a.script.path, `/assets/checkout/app-${createHash("sha256").update(a.script.body).digest("hex")}.js`);
  assert.ok(a.metrics.javascriptBytes <= CHECKOUT_JS_LIMIT); assert.ok(a.metrics.gzipBytes <= CHECKOUT_GZIP_LIMIT);
  assert.match(a.script.body, /Zod license[\s\S]*MIT License/u);
  assert.doesNotMatch(a.script.body, /synthetic|mock|PRIVATE|localhost|127\.0\.0\.1|sourceMappingURL|test-token|__RF_TEST/u);
  for (const input of a.inputs) {
    assert.doesNotMatch(input, /(?:test\/|admin\/|security\/|adapters\/|persistence\/|composition|worker-configuration|\/config\.ts)/u);
    if (input.startsWith("node_modules/")) assert.ok(input.startsWith("node_modules/zod/"));
  }
  assert.ok(!a.inputs.includes("src/workflows/l4-instapay-instructions.ts"), "Synthetic recipient policy must never enter the product artifact");
  for (const owner of ["entry", "start", "configuration", "storefront", "session", "bootstrap", "verification", "view", "controller"]) assert.ok(a.inputs.includes(`src/checkout/${owner}.ts`), owner);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")); assert.ok(pkg.scripts.build.includes("tsx scripts/build-checkout.ts"));
});


test("L6 launch instruction display accepts approved non-test plain text without weakening the synthetic backend recipient gate", () => {
  const input = { version: "approved-v1", recipientLabel: "Approved shop recipient", recipientAddress: "approved-recipient@instapay" };
  assert.deepEqual(parseInstapayInstructions(input), input); assert.throws(() => parseL4InstapayInstructions(input));
  assert.deepEqual(parseL4InstapayInstructions({ ...input, recipientAddress: "receipt@synthetic.test" }), { ...input, recipientAddress: "receipt@synthetic.test" });
  for (const address of ["", " ", "<script>", "bad\u0000value", "a".repeat(255)]) assert.throws(() => parseInstapayInstructions({ ...input, recipientAddress: address }));
  assert.throws(() => parseInstapayInstructions({ ...input, secret: "PRIVATE" }));
});
