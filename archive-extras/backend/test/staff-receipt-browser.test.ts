/** Real local HTTPS Chromium -> existing AdminSession -> protected HTTP -> native SQL. Synthetic staff edge/provider, not hosted/GitHub/physical-phone proof. */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { createStaffReceiptFixture } from "./support/staff-receipt-fixture.js";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { createAdminShellRequestHandler } from "../src/security/admin-shell.js";
import { createAdminSiteRequestHandler } from "../src/admin-site/handler.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { buildAdminSite } from "../scripts/build-admin.js";

test("staff receipt Chromium keyboard narrow RTL native approval lost-response history recovery uses real cookies CSRF and no files or payment mutation", { timeout: 90000 }, async () => {
  const f = await createStaffReceiptFixture(); let bridge: Awaited<ReturnType<typeof createNativeHttpsBrowserFixture>> | undefined;
  try {
    const handoff = await f.receipts.createRecoveryHandoff(f.initial.reference); f.advance(Math.max(0, Date.now() - f.now()) + 1000);
    const { bundle } = await buildAdminSite();
    const built = await build({ stdin: { resolveDir: process.cwd(), contents: `import {AdminReceiptRecoveryController} from './src/admin/receipt-recovery.ts'; new AdminReceiptRecoveryController(document.getElementById('rf-admin-app'),'${f.id}');` }, bundle: true, write: false, platform: "browser", format: "iife", target: "es2022", minify: true });
    const body = built.outputFiles[0]!.text, script = { body, path: `/staff/assets/app-${createHash("sha256").update(body).digest("hex")}.js` };
    const site = createAdminSiteRequestHandler(TEST_ADMIN_SECURITY_INPUT, f.admin, { script, style: bundle.style }), bootstrap = createAdminShellRequestHandler(TEST_ADMIN_SECURITY_INPUT, f.admin);
    bridge = await createNativeHttpsBrowserFixture({ adminHost: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, assertion: f.assertion, fetch: request => {
      const path = new URL(request.url).pathname;
      return path.startsWith("/staff/") ? site(request) : path === "/api/v1/admin/bootstrap" ? bootstrap(request) : f.handler(request);
    } });
    const page = await bridge.context.newPage(), errors: string[] = [], failed: string[] = [], consoles: string[] = [];
    page.on("pageerror", e => errors.push(e.message)); page.on("requestfailed", r => failed.push(new URL(r.url()).pathname)); page.on("console", m => { if (m.type() === "error") consoles.push(m.text()); });
    await page.goto("https://admin.synthetic.test/staff/"); await page.locator('main[data-rf-state="paused"]').waitFor();
    const connect = page.getByRole("button", { name: "Connect and load receipt history", exact: true }); await connect.focus(); await page.keyboard.press("Enter"); await page.locator('main[data-rf-state="ready"]').waitFor();
    assert.equal(await page.getByRole("status").getAttribute("aria-live"), "polite");
    await page.getByText("Established-phone receipt support procedure", { exact: true }).click(); assert.match(await page.locator("main").innerText(), /Customers use guest checkout/u); assert.match(await page.locator("main").innerText(), /do not use a replacement number/u);
    for (const width of [1280, 360]) { await page.setViewportSize({ width, height: 950 }); for (const dir of ["ltr", "rtl"]) { await page.locator("html").evaluate((html, value) => html.setAttribute("dir", value), dir); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); } await page.screenshot({ path: `/tmp/rf66-staff-receipt-${width}.png` }); }
    const review = page.getByRole("button", { name: "Review phone-verified receipt access", exact: true }); assert.equal(await review.evaluate(e => getComputedStyle(e).minHeight), "44px"); await review.focus(); await page.keyboard.press("Enter"); assert.equal(await page.evaluate(() => document.activeElement?.tagName), "H2");
    await page.getByLabel("Customer's current browser support code").fill(handoff.supportCode); await page.getByLabel("Brief non-sensitive recovery reason").fill("Established original phone contacted; customer requested receipt access");
    const first = page.getByRole("checkbox", { name: /independently verified/u }), second = page.getByRole("checkbox", { name: /may duplicate/u });
    assert.equal(await first.isChecked(), false); assert.equal(await second.isChecked(), false); await first.focus(); await page.keyboard.press("Space");
    const submit = page.getByRole("button", { name: "Submit: Approve receipt access", exact: true }); await submit.click(); assert.equal(bridge.wire.filter(r => r.method === "POST").length, 0);
    await second.focus(); await page.keyboard.press("Space"); bridge.controls.loseNextMutation = "partial_body";
    await submit.focus(); await page.keyboard.press("Enter"); await page.locator('main[data-rf-state="uncertain"]').waitFor(); assert.match(await page.getByRole("status").innerText(), /may have committed/u); assert.equal(await page.locator("form,table,input").count(), 0);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM telegram_receipt_recoveries").first<{n:number}>())!.n, 1);
    await page.getByRole("button", { name: "Connect and load receipt history", exact: true }).click(); await page.locator('main[data-rf-state="ready"]').waitFor();
    assert.match(await page.getByRole("table").innerText(), /instapay_receipt_recovery_authorized/u); assert.equal(bridge.wire.filter(r => r.method === "POST").length, 1); assert.ok(bridge.wire.some(r => r.method === "POST" && r.hasCsrf && r.hasCookie && r.status === 200));
    assert.doesNotMatch(await page.locator("main").innerHTML(), new RegExp(handoff.browserSecret + "|proof_upload|synthetic-private-provider-file|/proof", "u")); assert.equal(await page.locator('img,input[type="file"],iframe,a[download]').count(), 0); assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal((await f.orders.getOrder(f.order_id)).paymentState, "awaiting_proof"); assert.equal(f.sends(), 0); assert.deepEqual(errors, []); assert.deepEqual(bridge.errors, []);
    assert.deepEqual(failed, [`${f.base}/${f.id}/authorize-recovery-handoff`]); assert.equal(consoles.length, 1); assert.match(consoles[0]!, /ERR_CONTENT_LENGTH_MISMATCH/u);
    await page.evaluate(() => { location.hash = "#other"; }); await page.locator('main[data-rf-state="paused"]').waitFor(); assert.equal(await page.locator("table,form,input,nav button").count(), 0);
  } finally { if (bridge) await bridge.close(); await f.mf.dispose(); }
});
