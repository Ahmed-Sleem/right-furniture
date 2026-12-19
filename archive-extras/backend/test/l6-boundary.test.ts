/** Central source/build boundary: checkout is browser-safe, unmounted and reuses native IO, not staff/business authority. */
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const { publicDocument } = createRequire(import.meta.url)("../../development/tests/support/public-document.js") as { publicDocument: (page?: string) => string };

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => path === "../../runtime/index.html" ? publicDocument() : readFileSync(resolve(root, path), "utf8");

test("L6 checkout graph excludes staff/server/provider/storage and has no mounted public surface or new dependency", async () => {
  const result = await build({ absWorkingDir: root, entryPoints: ["src/checkout/view.ts", "src/checkout/telegram-receipt-view.ts", "src/checkout/telegram-handoff-view.ts", "src/checkout/verification.ts", "src/checkout/bootstrap.ts", "src/checkout/session.ts", "src/checkout/persistent-cart.ts", "src/checkout/storefront.ts", "src/checkout/entry.ts"], outdir: "dist/boundary-only", bundle: true, write: false, platform: "browser", format: "esm", target: "es2022", metafile: true });
  const allowedWorkflows = new Set(["p4-validation.ts", "p5-validation.ts", "p5-quote-token.ts", "p6-image.ts", "p6-reference.ts", "p6-proof-contract.ts", "p6-capability-contract.ts", "telegram-handoff-contract.ts", "telegram-receipt-contract.ts", "p6-review.ts", "p6-validation.ts", "instapay-instructions.ts"]);
  for (const input of Object.keys(result.metafile!.inputs)) {
    if (input.startsWith("node_modules/")) { assert.ok(input.startsWith("node_modules/zod/"), input); continue; }
    assert.ok(input.startsWith("src/")); assert.doesNotMatch(input, /(?:admin\/|security\/|adapters\/|persistence\/|repository|composition)/u);
    if (input !== "src/checkout/configuration.ts") assert.doesNotMatch(input, /config/u);
    if (input.startsWith("src/workflows/")) assert.ok(allowedWorkflows.has(input.slice("src/workflows/".length)), input);
    const source = read(input);
    assert.doesNotMatch(source, /sessionStorage|indexedDB|caches\.|console\.|process\.|innerHTML|createObjectURL|readAsDataURL|\bimport\s*\(|\brequire\s*\(/u, input);
    if (input !== "src/checkout/persistent-cart.ts") assert.doesNotMatch(source, /localStorage(?:\.|\[)/u, input);
    if (input !== "src/browser/http.ts") assert.doesNotMatch(source, /globalThis\.fetch|\bfetch\s*\(/u, input);
  }
  assert.ok(result.metafile!.inputs["src/workflows/telegram-handoff-contract.ts"]);
  assert.doesNotMatch(read("src/workflows/telegram-handoff-contract.ts"), /\bimport\b/u, "handoff protocol must not pull server code into public widget graph");
  assert.ok(result.metafile!.inputs["src/browser/http.ts"]);
  assert.ok(result.metafile!.inputs["src/workspace/p8-instapay.ts"]);
  assert.ok(result.metafile!.inputs["src/checkout/controller.ts"]);
  assert.ok(result.metafile!.inputs["src/checkout/model.ts"]);
  for (const shared of ["browser/dom.ts", "browser/money.ts", "browser/validation.ts", "checkout/cart.ts", "workflows/p6-proof-contract.ts"]) assert.ok(result.metafile!.inputs[`src/${shared}`]);
  assert.ok(result.metafile!.inputs["src/checkout/telegram-receipt-view.ts"]);
  assert.ok(result.metafile!.inputs["src/checkout/telegram-handoff-view.ts"]);
  assert.doesNotMatch(read("src/workflows/telegram-receipt-contract.ts"), /\bimport\b/u, "receipt vocabulary must remain browser-safe");
  assert.doesNotMatch(read("src/checkout/entry.ts"), /TelegramReceiptView|telegram-receipt-view|TelegramHandoffView|telegram-handoff-view/u, "receipt UI remains unselected until full composition");
  for (const file of ["src/checkout/view.ts", "src/checkout/telegram-receipt-view.ts", "src/checkout/telegram-handoff-view.ts"]) assert.match(read(file), /styleCheckoutButtons/u, "checkout button styling has one owner");
  assert.equal(result.outputFiles.length, 9); assert.ok(Object.values(result.metafile!.outputs).every((out) => out.imports.length === 0));
  for (const file of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "src/admin/entry.ts", "../../runtime/index.html"]) {
    assert.doesNotMatch(read(file), /CheckoutTransport|CheckoutController|CheckoutView|checkout\/(?:transport|controller|view)/u, "no hidden/default public checkout activation");
  }
  const pkg = JSON.parse(read("package.json")); assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["@remix-run/multipart-parser", "hono", "jose", "pg", "zod"]);
});

test("L6 staff and checkout share one fetch/byte/JSON/abort owner and one canonical proof-body primitive", () => {
  const engine = read("src/browser/http.ts"); const admin = read("src/admin/json-transport.ts"); const checkout = read("src/checkout/transport.ts");
  assert.equal((engine.match(/globalThis\.fetch\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/this\.fetcher\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/new AbortController\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/new TextDecoder\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/JSON\.parse\(/gu) ?? []).length, 1);
  for (const wrapper of [admin, checkout]) {
    for (const name of ["../browser/http.js", "NativeHttpTransport", "boundedJsonBody", "jsonResponseValue", "this.http.perform", "this.http.close"]) assert.ok(wrapper.includes(name), name);
    assert.doesNotMatch(wrapper, /globalThis\.fetch|this\.fetcher|new AbortController|new TextDecoder|JSON\.parse|\.arrayBuffer\(|\.json\(|setTimeout/u);
  }
  for (const name of ["assertP8RelativeApiPath", "requireIdempotencyKey", "isP6OrderReference", "copyP8ProofUploadBody"]) assert.ok(checkout.includes(name), name);
  assert.match(checkout, /new NativeHttpTransport\(options, 1\)/u);
  const model = read("src/workspace/p8-instapay.ts");
  assert.equal((model.match(/new FormData\(/gu) ?? []).length, 1);
  assert.match(model, /proofForm\(active\.proofUpload\.capability, proof, turnstileToken\)/u);
  assert.match(model, /proofForm\(input\.get\("capability"\), input\.get\("proof"\), input\.get\("turnstile_token"\)\)/u);
});


test("L6 controller/projection reuse quote/order/proof and native transport owners without persistence or a shadow flow", () => {
  const controller = read("src/checkout/controller.ts"); const projection = read("src/checkout/model.ts");
  for (const owner of ["CheckoutTransport", "p8PublicRequest", "p8PublicReceipt", "p8ProofUploadRequest", "requireIdempotencyKey", "crypto.randomUUID()", "parseP5QuoteRequest", "parseP5OrderSubmission"]) assert.ok(controller.includes(owner), owner);
  for (const owner of ["parseP5OrderSubmission", "parseP5QuoteRequest", "sameP5CartLines", "p8PublicReceipt", "parseStrictExplicitOffsetTimestamp", "isP8CheckoutPaymentMethod"]) assert.ok(projection.includes(owner), owner);
  for (const source of [controller, projection]) assert.doesNotMatch(source, /P8PublicFlowClient|new FormData|new AbortController|JSON\.parse|new TextDecoder|\.arrayBuffer\(|localStorage|sessionStorage|indexedDB|sendBeacon|setInterval|fetch\(/u);
  const flow = read("src/workspace/p8-public-flow.ts"); assert.match(flow, /!isP8CheckoutPaymentMethod\(submission\.body\.payment_method\)/u);
});


test("L6 native form uses shared DOM, EGP, browser validation and cart/controller authority without fake verification or price storage", () => {
  const view = read("src/checkout/view.ts"); const cart = read("src/checkout/cart.ts");
  for (const owner of ["../browser/dom.js", "../browser/money.js", "../browser/validation.js", "CheckoutController", "P5_PUBLIC_TEXT_LIMITS", "p8PublicReceiptMessage", "P6_MAX_PROOF_BYTES", "checkoutCartRequest", "sameP5CartLines", "reportValidity()", "takeToken()"] ) assert.ok(view.includes(owner), owner);
  assert.doesNotMatch(view, /(?:createElement|textElement)\([^)]*"(?:button|table)"|new FormData|fetch\(|new CheckoutTransport|localStorage|sessionStorage|innerHTML|createObjectURL|readAsDataURL/u);
  assert.match(cart, /parseP5CartLines\(cartWireItems\(cart\)\)/u); assert.match(cart, /parseP5QuoteRequest\(/u);
  assert.doesNotMatch(cart, /localStorage|sessionStorage|JSON\.|parseFloat|Math\.|\.price|\.label|\.i\b|\.vi\b/u);
  const staff = read("src/admin/dom.ts"); const shared = read("src/browser/dom.ts");
  assert.match(staff, /export \{ textElement, buttonElement, actionButton, focusContent, tableElement \} from "\.\.\/browser\/dom.js"/u);
  assert.doesNotMatch(staff, /export function (?:textElement|buttonElement|actionButton|focusContent|tableElement)/u);
  assert.match(shared, /element\.textContent = text/u);
  assert.match(read("src/admin/orders-model.ts"), /formatEgp as adminEgp/u);
  assert.match(read("src/admin/browser-validation.ts"), /import "\.\.\/browser\/validation.js"/u);
  assert.match(read("src/browser/validation.ts"), /config\(\{ jitless: true \}\)/u);
});


test("L6 explicit widget adapter shares proof action/token bound and cannot load a script, verify payment or mount by default", () => {
  const adapter = read("src/checkout/verification.ts"); const view = read("src/checkout/view.ts");
  for (const owner of ["P6_PROOF_ACTION", "../workflows/p6-proof-contract.js", "P8_PROOF_VERIFICATION_MAX_BYTES", "WeakSet<HTMLElement>", "api.getResponse(widgetId)", "api.remove(id)"]) assert.ok(adapter.includes(owner), owner);
  assert.doesNotMatch(adapter, /fetch\(|createElement|localStorage|sessionStorage|innerHTML|console\.|process\.|P6Public|p6-public|["']https:\/\//u);
  assert.match(view, /verification\.mount\(host, operation\)/u);
  assert.match(view, /"Recover this original submission only", state\.operation/u);
  assert.match(read("src/workflows/p6-public.ts"), /export \{ P6_PROOF_ACTION \} from "\.\/p6-proof-contract.js"/u);
  for (const path of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "../../runtime/index.html"]) assert.doesNotMatch(read(path), /TurnstileCheckoutVerification|checkout\/verification/u);
});


test("L6 bootstrap has one official script owner, shared pre-network configuration validation and no default/public activation", () => {
  const bootstrap = read("src/checkout/bootstrap.ts");
  for (const owner of ["checkoutBootstrapConfig", "new WeakMap<Document, LoadState>", 'document.createElement("script")', "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", "new TurnstileCheckoutVerification(api, config)", 'addEventListener("pagehide", failed)', 'removeEventListener("abort", abort)']) assert.ok(bootstrap.includes(owner), owner);
  assert.equal((bootstrap.match(/createElement\(/gu) ?? []).length, 1);
  assert.doesNotMatch(bootstrap, /fetch\(|\.mount\(|getResponse\(|localStorage|sessionStorage|innerHTML|console\.|process\.|siteverify|secret|setInterval|\beval\(|new Function/u);
  for (const file of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "src/admin/entry.ts", "../../runtime/index.html"]) assert.doesNotMatch(read(file), /prepareCheckoutVerification|checkout\/bootstrap/u);
});


test("L6 session/cart reconciliation reuse controller/quote/verification owners without persistence or public default activation", () => {
  const session = read("src/checkout/session.ts"); const reconciliation = read("src/checkout/cart-reconciliation.ts"); const view = read("src/checkout/view.ts"); const controller = read("src/checkout/controller.ts");
  for (const owner of ["new WeakSet<Document>", "prepareCheckoutVerification", "new CheckoutView", "ReconciledCheckoutCart", '"hashchange"', '"popstate"', '"pagehide"', '"visibilitychange"', '"reload"', '"back_forward"']) assert.ok(session.includes(owner), owner);
  for (const owner of ["checkoutCartItems", "sameP5CartLines", "this.port.compareExchange(current.revision, next)", "line.incarnation === before.incarnation", "line.removed - before.removed", "this.acceptedOnce = true"]) assert.ok(reconciliation.includes(owner), owner);
  for (const source of [session, reconciliation]) assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|innerHTML|fetch\(|new CheckoutController|new CheckoutTransport|Math\.random|\.price|console\.|JSON\./u);
  for (const owner of ["cart.capture?.()", "cart.unchanged?.()", "cart.accepted?.(items)"]) assert.ok(view.includes(owner), owner);
  assert.ok(controller.includes("this.onOrderAccepted?.(purchased)"));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts["test:checkout-browser"], "tsx --test test/l6-customer.browser.ts");
  assert.ok(read("../development/scripts/verify_project.py").includes('"run", "test:checkout-browser"'), "central verification must execute native customer journeys");
  for (const path of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "../../runtime/index.html"]) assert.doesNotMatch(read(path), /CheckoutRouteSession|RevisionedCheckoutCart|ReconciledCheckoutCart|checkout\/session/u);
});


test("L6 persistent cart has one native exclusive storage owner, shared quantity/CAS rules and no business persistence or default activation", () => {
  const source = read("src/checkout/persistent-cart.ts");
  for (const owner of ["navigator.locks.request", 'mode: "exclusive"', "AbortSignal.timeout(2000)", "checkedCheckoutCartSnapshot", "RevisionedCheckoutCart.restore", "new ReconciledCheckoutCart", "checkoutCartItems", "this.write(cart.snapshot())"]) assert.ok(source.includes(owner), owner);
  assert.equal((source.match(/localStorage\.setItem\(/gu) ?? []).length, 1);
  assert.doesNotMatch(source, /sessionStorage|indexedDB|fetch\(|console\.|innerHTML|\.price|\.token|payment_state|new CheckoutController|new CheckoutTransport|setInterval|steal:|ifAvailable:/u);
  for (const path of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "../../runtime/index.html"]) assert.doesNotMatch(read(path), /PersistentCheckoutCart|checkout\/persistent-cart/u);
});


test("L6 actual storefront handoff reuses one storage/resolver/session/view owner and cannot activate in the published or default server entry", () => {
  const source = read("src/checkout/storefront.ts");
  for (const owner of ['import "../browser/validation.js"', "connectStorefrontCart", "PersistentCheckoutCart.open", "new CheckoutRouteSession", "checkoutPaymentMethods", "cart.change", "cart.snapshot", "persistent.checkout.accepted", "session.refreshRoute()", '"storage"', '"pagehide"']) assert.ok(source.includes(owner), owner);
  assert.doesNotMatch(source, /localStorage\.|setInterval|JSON\.|new CheckoutController|new CheckoutView|fetch\(|innerHTML|\.price|sessionStorage/u);
  for (const path of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "src/admin/entry.ts", "../../runtime/index.html"]) assert.doesNotMatch(read(path), /mountStorefrontCheckout|checkout\/storefront/u);
  const classic = read("../frontend/scripts/storefront.js");
  assert.equal((classic.match(/function resolveCartLine\(/gu) ?? []).length, 1);
  assert.equal((classic.match(/localStorage\.setItem\("rf-cart"/gu) ?? []).length, 1);
  assert.doesNotMatch(classic, /rf-cart-v2|PersistentCheckoutCart|mountStorefrontCheckout|fetch\(/u);
});
