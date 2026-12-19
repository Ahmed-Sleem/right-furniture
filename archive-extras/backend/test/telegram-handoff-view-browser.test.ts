/** Local real HTTPS Chromium handoff, actual HTTP handler, synthetic workflow/widget. Not hosted or physical-phone proof. */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION } from "../src/workflows/telegram-handoff-contract.js";
const reference = "RF-HANDOFF-BROWSER-SYNTHETIC", token = "synthetic-handoff-browser-widget-token", secret = "b".repeat(64), capability = "synthetic.scoped-browser-handoff-capability";
async function fixture() {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), actions: string[] = []; let creates = 0, checks = 0;
  const handler = createTelegramHandoffPublicRequestHandler(config, { admission: { global: async () => true, client: async () => true }, turnstileVerifier: { verify: async input => { assert.equal(input.token, token); actions.push(input.expectedAction); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } }, withWorkflow: async (_signal, work) => await work({ createRecoveryHandoff: async () => { creates++; return { supportCode: "ABCD-EFGH-JKMP", browserSecret: secret, expiresAt: new Date(Date.now() + 600000).toISOString(), pollAfterSeconds: 5 }; }, redeemRecoveryHandoff: async (ref, held) => { checks++; assert.equal(ref, reference); assert.equal(held, secret); return { state: "ready", reference, proofUpload: { capability, expiresAt: new Date(Date.now() + 900000).toISOString() } }; } }) });
  const script = await build({ stdin: { resolveDir: resolve(import.meta.dirname, ".."), contents: `
    import { TelegramHandoffView } from './src/checkout/telegram-handoff-view.ts';
    import { TelegramReceiptView } from './src/checkout/telegram-receipt-view.ts';
    import { TurnstileCheckoutVerification } from './src/checkout/verification.ts';
    let time=Date.now(), clock=0, sequence=0, last, receipt;
    const verification=new TurnstileCheckoutVerification({render(host,params){last=params;host.append(document.createTextNode('Synthetic verification'));return 'test-'+(++sequence);},getResponse(){return '${token}';},remove(){}},{sitekey:'synthetic-key',orderAction:'checkout_order',now:()=>clock});
    const root=document.getElementById('app'), connection={now:()=>time,clock:()=>clock};
    const view=new TelegramHandoffView(root,{reference:'${reference}',supportPhone:'+201222290290',verification,connection,onContinue(continuation){receipt=new TelegramReceiptView(root,{continuation,supportPhone:'+201222290290',verification,connection});}});
    window.syntheticHandoff={solve(){last.callback();},tick(){time+=5000;clock+=5000;view.refresh();}};
  ` }, bundle: true, platform: "browser", format: "iife", target: "es2022", minify: true, write: false });
  const styles = resolve(import.meta.dirname, "../../../runtime/assets/styles"), files = await readdir(styles);
  const css = (await Promise.all(["base.", "product-checkout."].map(prefix => readFile(resolve(styles, files.find(n => n.startsWith(prefix))!), "utf8")))).join("\n");
  const bridge = await createNativeHttpsBrowserFixture({ adminHost: "staff.synthetic-shop.test", publicHost: config.expectedPublicHost, assertion: "", fetch: async request => {
    const path = new URL(request.url).pathname;
    if (request.method === "POST") return await handler(request);
    if (path === "/app.js") return new Response(script.outputFiles[0]!.text, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/app.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Handoff test</title><link rel="stylesheet" href="/app.css"><script src="/app.js" defer></script></head><body class="cop"><main id="coView"><div class="co-wrap"><div class="rf-checkout-app" id="app"></div></div></main></body></html>', { headers: { "Content-Type": "text/html", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" } });
  } });
  return { ...bridge, origin: config.expectedPublicOrigin, actions, creates: () => creates, checks: () => checks };
}

test("handoff real HTTPS Chromium keyboard narrow RTL phone guidance and in-memory receipt transition", { timeout: 60000 }, async () => {
  const f = await fixture(); try {
    for (const width of [1280, 360]) {
      const page = await f.context.newPage(); await page.setViewportSize({ width, height: 900 }); const errors: string[] = [], failed: string[] = [], consoles: string[] = [];
      page.on("pageerror", e => errors.push(e.message)); page.on("requestfailed", r => failed.push(new URL(r.url()).pathname)); page.on("console", m => { if (m.type() === "error") consoles.push(m.text()); });
      await page.goto(f.origin + "/handoff-test/"); await page.waitForFunction(() => "syntheticHandoff" in window);
      assert.equal(await page.getByRole("status").getAttribute("aria-live"), "polite"); assert.equal(await page.locator("form").count(), 0);
      const prepare = page.getByRole("button", { name: "Prepare support code", exact: true }); assert.match(await prepare.getAttribute("class") ?? "", /\bbtn\b/u); assert.equal(await prepare.evaluate(b => getComputedStyle(b).minHeight), "46px");
      await prepare.focus(); await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), "LEGEND");
      await page.evaluate(() => (window as unknown as { syntheticHandoff: { solve(): void } }).syntheticHandoff.solve());
      await page.getByRole("button", { name: "Create support code", exact: true }).focus(); await page.keyboard.press("Enter"); await page.locator('[data-rf-state="waiting"]').waitFor();
      assert.equal(await page.locator("bdi").innerText(), "ABCD-EFGH-JKMP"); assert.equal(await page.locator("bdi").getAttribute("dir"), "ltr"); assert.match(await page.getByRole("status").innerText(), /independently verify the established customer phone/u);
      assert.equal(await page.getByRole("button", { name: "Prepare recovery check", exact: true }).isDisabled(), true);
      for (const dir of ["ltr", "rtl"]) { await page.locator("html").evaluate((html, value) => html.setAttribute("dir", value), dir); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); }
      await page.screenshot({ path: `/tmp/rf65-handoff-${width}.png` });
      await page.evaluate(() => (window as unknown as { syntheticHandoff: { tick(): void } }).syntheticHandoff.tick());
      await page.getByRole("button", { name: "Prepare recovery check", exact: true }).click(); await page.evaluate(() => (window as unknown as { syntheticHandoff: { solve(): void } }).syntheticHandoff.solve());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.getByRole("button", { name: "Check recovery approval", exact: true }).focus(); await page.keyboard.press("Enter"); await page.locator('[data-rf-state="ready"]').waitFor();
      assert.match(await page.getByRole("status").innerText(), /no receipt has been sent/u); assert.doesNotMatch(await page.locator("body").innerHTML(), new RegExp(secret + "|" + capability.replaceAll(".", "\\."), "u"));
      await page.getByRole("button", { name: "Continue to receipt selection", exact: true }).focus(); await page.keyboard.press("Enter"); await page.getByRole("heading", { name: "Send your receipt", exact: true }).waitFor();
      assert.equal(await page.locator('[data-rf-checkout="telegram-handoff"]').count(), 0); assert.equal(await page.getByLabel("Receipt file — maximum 2 MiB").count(), 1); assert.match(await page.getByRole("status").innerText(), /Payment still needs staff review/u);
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0); assert.equal(await page.locator('img,input[type="hidden"],iframe,a[download]').count(), 0); assert.equal(await page.getByRole("link", { name: /Call/u }).getAttribute("href"), "tel:+201222290290");
      await page.evaluate(() => { location.hash = "#shop"; }); await page.locator('[data-rf-state="closed"]').waitFor(); assert.deepEqual(errors, []); assert.deepEqual(failed, []); assert.deepEqual(consoles, []); await page.close();
    }
    assert.equal(f.creates(), 2); assert.equal(f.checks(), 2); assert.deepEqual(f.actions, [TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION]);
    assert.equal(f.wire.filter(e => e.method === "POST").length, 4); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});
