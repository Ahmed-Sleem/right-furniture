/** Real local HTTPS/Chromium receipt subview and real HTTP/multipart seam; synthetic widget/workflow, not active profile/device/provider proof. */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { createTelegramReceiptRequestHandler } from "../src/workflows/telegram-receipt-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { P6_PROOF_ACTION } from "../src/workflows/p6-proof-contract.js";
import { TELEGRAM_RECEIPT_STATUS_ACTION } from "../src/workflows/telegram-receipt-contract.js";
const reference = "RF-RECEIPT-BROWSER-SYNTHETIC", token = "synthetic-receipt-browser-widget-token";
async function fixture() {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT); const actions: string[] = []; let sends = 0, checks = 0;
  const handler = createTelegramReceiptRequestHandler(config, { rateLimiter: { consume: async () => true }, turnstileVerifier: { verify: async (input) => { assert.equal(input.token, token); actions.push(input.expectedAction); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } }, withWorkflow: async (_signal, work) => await work({ submit: async (_cap, ref, _key, bytes) => { assert.equal(ref, reference); assert.deepEqual([...bytes], [0, 255, 7]); sends++; return { state: "uncertain", acceptedParts: 1, totalParts: 2 }; }, check: async () => { checks++; return { state: "sent", acceptedParts: 2, totalParts: 2 }; } }) });
  const script = await build({ stdin: { resolveDir: resolve(import.meta.dirname, ".."), contents: `
    import { TelegramReceiptView } from './src/checkout/telegram-receipt-view.ts';
    import { TurnstileCheckoutVerification } from './src/checkout/verification.ts';
    let time=Date.now(), clock=0, sequence=0, last;
    const adapter=new TurnstileCheckoutVerification({render(host,params){last=params;host.append(document.createTextNode('Synthetic verification'));return 'test-'+(++sequence);},getResponse(){return '${token}';},remove(){}},{sitekey:'synthetic-key',orderAction:'checkout_order',now:()=>clock});
    const view=new TelegramReceiptView(document.getElementById('app'), {continuation:{reference:'${reference}',capability:'synthetic.scoped-browser-capability',expiresAt:new Date(time+60000).toISOString()},supportPhone:'+201222290290',verification:adapter,connection:{now:()=>time,clock:()=>clock}});
    window.syntheticReceipt={solve(){last.callback();},tick(){time+=5000;clock+=5000;view.refresh();}};
  ` }, bundle: true, platform: "browser", format: "iife", target: "es2022", minify: true, write: false });
  const styles = resolve(import.meta.dirname, "../../../runtime/assets/styles");
  const filenames = await readdir(styles); const base = filenames.find((name) => name.startsWith("base."))!, checkout = filenames.find((name) => name.startsWith("product-checkout."))!;
  const css = (await readFile(resolve(styles, base), "utf8")) + (await readFile(resolve(styles, checkout), "utf8"));
  const bridge = await createNativeHttpsBrowserFixture({ adminHost: "staff.synthetic-shop.test", publicHost: config.expectedPublicHost, assertion: "", fetch: async (request) => {
    const path = new URL(request.url).pathname;
    if (request.method === "POST") return await handler(request);
    if (path === "/app.js") return new Response(script.outputFiles[0]!.text, { headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" } });
    if (path === "/app.css") return new Response(css, { headers: { "Content-Type": "text/css", "Cache-Control": "no-store" } });
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt test</title><link rel="stylesheet" href="/app.css"><script src="/app.js" defer></script></head><body class="cop"><main id="coView"><div class="co-wrap"><div class="rf-checkout-app" id="app"></div></div></main></body></html>', { headers: { "Content-Type": "text/html", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" } });
  } });
  return { ...bridge, origin: config.expectedPublicOrigin, actions, sends: () => sends, checks: () => checks };
}

test("receipt screen real HTTPS Chromium keyboard narrow RTL status-only recovery has no overflow persistence or provider requests", { timeout: 60000 }, async () => {
  const f = await fixture(); try {
    for (const width of [1280, 360]) {
      const page = await f.context.newPage(); await page.setViewportSize({ width, height: 900 }); const errors: string[] = [], failed: string[] = [], consoles: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message)); page.on("requestfailed", (request) => failed.push(new URL(request.url()).pathname)); page.on("console", (entry) => { if (entry.type() === "error") consoles.push(entry.text()); });
      await page.goto(f.origin + "/receipt-test/"); await page.waitForFunction(() => "syntheticReceipt" in window);
      assert.equal(await page.getByRole("status").getAttribute("aria-live"), "polite"); assert.equal(await page.locator("form").count(), 0);
      await page.getByLabel("Receipt file — maximum 2 MiB").setInputFiles({ name: "PRIVATE-customer-name.exe", mimeType: "application/x-msdownload", buffer: Buffer.from([0, 255, 7]) });
      assert.equal(await page.locator('input[type="file"]').inputValue(), ""); assert.doesNotMatch(await page.locator("body").textContent() ?? "", /PRIVATE-customer/u);
      const prepare = page.getByRole("button", { name: "Prepare receipt send", exact: true }); assert.match(await prepare.getAttribute("class") ?? "", /\bbtn\b/u); assert.equal(await prepare.evaluate((b) => getComputedStyle(b).minHeight), "46px");
      for (const direction of ["ltr", "rtl"]) {
        await page.locator("html").evaluate((html, value) => html.setAttribute("dir", value), direction);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
      await page.screenshot({ path: `/tmp/rf64-receipt-${width}-ready.png` });
      await prepare.focus(); await page.keyboard.press("Enter"); await page.evaluate(() => (window as unknown as { syntheticReceipt: { solve(): void } }).syntheticReceipt.solve());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.getByRole("button", { name: "Send receipt", exact: true }).focus(); await page.keyboard.press("Enter"); await page.locator('[data-rf-state="uncertain"]').waitFor();
      assert.equal(await page.getByRole("button", { name: "Prepare receipt send", exact: true }).isDisabled(), true);
      await page.evaluate(() => (window as unknown as { syntheticReceipt: { tick(): void } }).syntheticReceipt.tick());
      await page.getByRole("button", { name: "Prepare delivery check", exact: true }).click(); await page.evaluate(() => (window as unknown as { syntheticReceipt: { solve(): void } }).syntheticReceipt.solve());
      await page.getByRole("button", { name: "Check delivery status", exact: true }).focus(); await page.keyboard.press("Enter"); await page.locator('[data-rf-state="sent"]').waitFor();
      assert.equal(await page.locator('input[type="file"]').count(), 0);
      assert.match(await page.getByRole("status").innerText(), /Receipt sent — awaiting staff payment review/u);
      for (const dir of ["ltr", "rtl"]) {
        await page.locator("html").evaluate((html, direction) => { html.setAttribute("dir", direction); }, dir);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      assert.equal(await page.locator('img,input[type="hidden"],iframe,a[download]').count(), 0); assert.equal(await page.getByRole("link", { name: /Call/u }).getAttribute("href"), "tel:+201222290290");
      await page.evaluate(() => { location.hash = "#shop"; }); await page.locator('[data-rf-state="closed"]').waitFor();
      assert.equal(await page.locator("form").count(), 0); assert.deepEqual(errors, []); assert.deepEqual(failed, []); assert.deepEqual(consoles, []);
      await page.screenshot({ path: `/tmp/rf64-receipt-${width}.png` }); await page.close();
    }
    assert.equal(f.sends(), 2); assert.equal(f.checks(), 2); assert.deepEqual(f.actions, [P6_PROOF_ACTION, TELEGRAM_RECEIPT_STATUS_ACTION, P6_PROOF_ACTION, TELEGRAM_RECEIPT_STATUS_ACTION]);
    assert.equal(f.wire.filter((entry) => entry.method === "POST").length, 4); assert.deepEqual(f.errors, []);
  } finally { await f.close(); }
});
