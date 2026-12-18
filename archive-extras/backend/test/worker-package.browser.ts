/** Unmodified production bundle in workerd + actual HTTPS Chromium journeys. Only external authorities are synthetic. */
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import type { Page } from "playwright-core";
import { buildWorkerPackage } from "../scripts/build-worker.js";
import { createWorkerPackageFixture } from "./support/worker-package-fixture.js";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { l5BrowserPng, observeL5Browser } from "./support/l5-browser-fixture.js";
import { host, adminHost } from "./support/worker-bound-fixtures.js";
import { p5QuoteBody, p5OrderBody } from "./support/p5-fixtures.js";
import { ADMIN_WORKSPACE_CSP } from "../src/security/admin-headers.js";

let temporary: string | undefined; let build: ReturnType<typeof buildWorkerPackage> | undefined;
async function artifact() { if (!build) { temporary = await mkdtemp(join(tmpdir(), "rf-packaged-browser-")); build = buildWorkerPackage(temporary); } return await build; }
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }); });
const publicOrigin = `https://${host}`; const adminOrigin = `https://${adminHost}`;
const checkoutState = async (page: Page, value: string) => { await page.locator(`[data-rf-checkout][data-rf-state="${value}"]`).waitFor(); };
const staffState = async (page: Page, value: string) => { await page.locator(`main[data-rf-state="${value}"]`).waitFor(); };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function cartQuantity(page: Page, n: number) {
  const actual = await page.evaluate(() => navigator.locks.request("rf-cart-v2", () => JSON.parse(localStorage.getItem("rf-cart-v2")!).lines.reduce((sum: number, line: { q: number }) => sum + line.q, 0)));
  assert.equal(actual, n, "Only the accepted original cart units may be debited.");
}
async function browserFixture(width: number) {
  const built = await artifact(); const application = await createWorkerPackageFixture(built);
  let browser: Awaited<ReturnType<typeof createNativeHttpsBrowserFixture>> | undefined;
  try {
    browser = await createNativeHttpsBrowserFixture({ publicHost: host, adminHost, assertion: await application.access.issueAssertion(), fetch: application.fetch, cleanup: application.close });
    const pageErrors: string[] = []; const failures: string[] = []; const violations: string[] = [];
    browser.context.on("page", (page) => {
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("response", (response) => { if (response.status() >= 400 && new URL(response.url()).pathname.startsWith("/assets/")) failures.push(new URL(response.url()).pathname); });
    });
    // The only browser response interception: provider JavaScript, not application HTML/assets/API/SQL/storage.
    await browser.context.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async (route) => route.fulfill({ contentType: "text/javascript", body: `
      const widgets=new Map();window.turnstile={ready(callback){callback()},render(host,parameters){const id=String(widgets.size);widgets.set(id,parameters.action);host.textContent='Synthetic provider widget';queueMicrotask(()=>parameters.callback());return id},getResponse(id){return widgets.get(id)==='instapay_proof'?'synthetic-proof-provider-token':'synthetic-order-provider-token'},remove(id){widgets.delete(id)}};
    ` }));
    const page = await browser.context.newPage(); await page.setViewportSize({ width, height: 1000 });
    await page.exposeFunction("packageViolation", (value: string) => violations.push(value));
    await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => { void (window as unknown as { packageViolation(v: string): Promise<void> }).packageViolation(`${e.effectiveDirective}:${e.blockedURI}`); }));
    const response = await page.goto(publicOrigin + "/#shop");
    assert.equal(response!.status(), 200); assert.equal(response!.headers()["cache-control"], "no-store");
    assert.equal(response!.headers()["content-security-policy"], built.artifacts.publicCsp);
    await page.waitForFunction(() => localStorage.getItem("rf-cart-v2") !== null && !document.body.classList.contains("ld"));
    assert.equal(await page.evaluate(() => "syntheticCatalogue" in window || "syntheticCheckout" in window), false);
    assert.equal(await page.locator('script[src^="https://challenges.cloudflare.com"]').count(), 0);
    assert.equal(await page.locator(`script[src="${built.artifacts.checkoutPath}"]`).count(), 1);
    const cspDenied = await page.evaluate(async () => {
      const directive = new Promise<string>((resolve) => document.addEventListener("securitypolicyviolation", (event) => resolve(event.effectiveDirective), { once: true }));
      const script = document.createElement("script"); script.textContent = "window.packageUnexpectedInline=true"; document.head.append(script);
      // If policy is broken, return immediately so a deliberate fault yields an assertion, not a timeout.
      if ("packageUnexpectedInline" in window) return "executed";
      return await directive;
    });
    assert.equal(cspDenied, "script-src-elem");
    const script = await page.evaluate(async (path) => { const response = await fetch(path); return { status: response.status, cache: response.headers.get("Cache-Control"), body: await response.text() }; }, built.artifacts.checkoutPath);
    assert.equal(script.status, 200); assert.equal(script.cache, "public, max-age=31536000, immutable");
    assert.equal(createHash("sha256").update(script.body).digest("hex"), createHash("sha256").update(await readFile(resolve(built.publicRoot, built.artifacts.checkoutPath.slice(1)))).digest("hex"));
    return { ...browser, application, page, pageErrors, failures, violations, built };
  } catch (error) { if (browser) await browser.close(); else await application.close(); throw error; }
}
async function purchase(page: Page, method: "cod" | "instapay") {
  await page.locator('#gd .pc').first().hover(); await page.locator('#gd [data-rf-action="add"][data-rf-index="0"]').click(); await cartQuantity(page, 1);
  await page.locator('#nav [data-rf-action="openD"]').click(); await page.locator('#dr [data-rf-action="openCheckout"]').click(); await checkoutState(page, "idle");
  await page.locator('[name="governorate_city"]').fill("Cairo"); await page.locator('[name="district"]').fill("Nasr City"); await page.locator('[name="address"]').fill("Synthetic packaged address 100");
  await button(page, "Get current quote").click(); await checkoutState(page, "ready");
  assert.deepEqual(await page.locator('select[name="payment_method"] option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value)), ["", "cod", "instapay"]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('[name="name"]').fill("Synthetic Packaged Customer"); await page.locator('[name="primary_mobile"]').fill("01012345678");
  await page.locator('[name="email"]').fill("synthetic.packaged@example.test"); await page.locator('select[name="payment_method"]').selectOption(method); await page.getByRole("checkbox").check();
}
async function safe(f: Awaited<ReturnType<typeof browserFixture>>) {
  assert.deepEqual(f.pageErrors, []); assert.deepEqual(f.errors, []); assert.deepEqual(f.failures, []); assert.deepEqual(f.violations, ["script-src-elem:inline"]);
  assert.deepEqual(f.application.errors, []); assert.deepEqual(f.application.unexpectedOutbound, []);
  const saved = await f.page.evaluate(() => ({ keys: Object.keys(localStorage).sort(), value: localStorage.getItem("rf-cart-v2"), session: sessionStorage.length }));
  assert.deepEqual(saved.keys, ["rf-cart-v2"]); assert.equal(saved.session, 0);
  assert.doesNotMatch(saved.value!, /Synthetic Packaged Customer|01012345678|example\.test|address|capability|turnstile|reference|payment|quote|price|token/u);
  assert.ok(f.application.calls.verify > 0);
}

test("packaged runtime reaches real pg and signed remote JWKS while verification deny/redirect fail closed", { timeout: 60000 }, async () => {
  const f = await createWorkerPackageFixture(await artifact());
  try {
    const post = (path: string, body: unknown) => f.fetch(new Request(publicOrigin + path, { method: "POST", headers: { Host: host, Origin: publicOrigin, "Content-Type": "application/json", "Idempotency-Key": "synthetic-package-negative-order-001" }, body: JSON.stringify(body) }));
    const quote = await post("/api/v1/public/checkout/quote", p5QuoteBody()); assert.equal(quote.status, 200);
    const { data } = await quote.json() as { data: { quote_token: string } };
    for (const mode of ["deny", "redirect"]) {
      f.controls.verify = mode;
      assert.equal((await post("/api/v1/public/orders", p5OrderBody(data.quote_token, { turnstile_token: "synthetic-order-provider-token" }))).status, 422);
      assert.deepEqual((await f.database.query("SELECT id FROM orders")).rows, []);
    }
    f.controls.verify = "allow";
    assert.equal((await post("/api/v1/public/orders", p5OrderBody(data.quote_token, { turnstile_token: "synthetic-order-provider-token" }))).status, 201);
    assert.equal((await f.database.query("SELECT id FROM orders")).rows.length, 1);
    for (const [token, expected] of [["", 401], [await f.access.issueAssertion({ useUntrustedKey: true }), 401], [await f.access.issueAssertion({ expiresAt: Math.floor(Date.now() / 1000) - 5 }), 401], [await f.access.issueAssertion({ email: "outsider@example.test" }), 401], [await f.access.issueAssertion(), 200]] as const) {
      const response = await f.fetch(new Request(adminOrigin + "/staff/", { headers: { Host: adminHost, "Cf-Access-Jwt-Assertion": token } }));
      assert.equal(response.status, expected); assert.equal(response.headers.get("Cache-Control"), "no-store");
      if (expected !== 200) assert.doesNotMatch(await response.text(), /Synthetic Packaged Customer|app-[a-f0-9]{64}/u);
    }
    assert.ok(f.calls.jwks > 0); assert.equal(f.calls.verify, 3); assert.deepEqual(f.errors, []); assert.deepEqual(f.unexpectedOutbound, []);
    assert.equal((await f.fetch(new Request(publicOrigin + "/staff/", { headers: { Host: host } }))).status, 404);
    assert.equal((await f.fetch(new Request(adminOrigin + "/", { headers: { Host: adminHost } }))).status, 404);
  } finally { await f.close(); }
});

test("packaged desktop COD lost-response recovery keeps one SQL order and debits original cart units only", { timeout: 90000 }, async () => {
  const f = await browserFixture(1280);
  try {
    await purchase(f.page, "cod");
    const other = await f.context.newPage(); await other.goto(publicOrigin + "/#shop"); await other.waitForFunction(() => !document.body.classList.contains("ld"));
    f.controls.loseNextMutation = "partial_body"; await button(f.page, "Confirm and place this order").click(); await checkoutState(f.page, "uncertain"); await cartQuantity(f.page, 1);
    assert.equal((await f.application.database.query("SELECT id FROM orders")).rows.length, 1);
    await other.locator('#gd .pc').first().hover(); await other.locator('#gd [data-rf-action="add"][data-rf-index="0"]').click(); await cartQuantity(other, 2);
    await f.page.getByRole("checkbox").check();
    const replay = f.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/public/orders");
    await button(f.page, "Recover this original submission only").click(); assert.equal((await replay).status(), 200, "Recovery replays the original order, never creates a replacement.");
    await checkoutState(f.page, "receipt"); await cartQuantity(f.page, 1); await cartQuantity(other, 1);
    assert.deepEqual((await f.application.database.query("SELECT payment_state,status FROM orders")).rows, [{ payment_state: "pay_on_delivery", status: "new" }]);
    assert.equal(f.wire.filter((entry) => entry.path === "/api/v1/public/orders").length, 2);
    assert.equal((await f.application.database.query("SELECT id FROM payment_attempts")).rows.length, 1);
    await f.page.evaluate(() => window.scrollTo(0, 0));
    await f.page.screenshot({ path: "/tmp/rf-packaged-cod-1280.png", fullPage: true });
    await f.page.reload(); await f.page.getByText(/do not start another/u).waitFor(); assert.equal(await f.page.locator('[data-rf-checkout] form').count(), 0);
    await safe(f);
  } finally { await f.close(); }
});

test("packaged mobile InstaPay private R2 proof recovery and signed-Access staff confirmation preserve manual authority", { timeout: 90000 }, async () => {
  const f = await browserFixture(390);
  try {
    await purchase(f.page, "instapay"); await button(f.page, "Confirm and place this order").click(); await checkoutState(f.page, "receipt"); await cartQuantity(f.page, 0);
    assert.deepEqual(await f.page.locator('[data-rf-cart-shipping]').evaluateAll((rows) => rows.map((row) => [(row as HTMLElement).hidden, getComputedStyle(row).display])), [[true, "none"], [true, "none"]]);
    assert.equal((await f.page.locator('#total').innerText()).replace(/[^0-9]/g, ""), "0");
    assert.match(await f.page.locator('.co-row.grand').innerText(), /Estimated total/u);
    const acceptedAmount = (await f.application.database.query<{ total_piastres: number }>("SELECT total_piastres FROM orders;")).rows[0]!.total_piastres;
    assert.ok(acceptedAmount > 100000); assert.match(await f.page.locator('.co-main').innerText(), new RegExp(`Transfer exactly EGP ${(acceptedAmount / 100).toFixed(2).replace(".", "\\.")}`), "Original accepted transfer amount remains authoritative, not zero estimate");
    await f.page.locator('input[type="file"]').setInputFiles({ name: "PRIVATE-packaged-proof.png", mimeType: "image/png", buffer: Buffer.from(l5BrowserPng()) });
    await f.page.getByRole("checkbox").check(); f.controls.loseNextMutation = "partial_body";
    await button(f.page, "Confirm and upload this proof").click(); await checkoutState(f.page, "uncertain");
    await f.page.getByRole("checkbox").check(); await button(f.page, "Recover this original submission only").click(); await checkoutState(f.page, "receipt");
    await f.page.getByRole("status").filter({ hasText: /^Proof received—payment awaiting staff verification/u }).waitFor();
    assert.deepEqual((await f.application.database.query("SELECT payment_state,status FROM orders")).rows, [{ payment_state: "awaiting_manual_check", status: "new" }]);
    assert.deepEqual((await f.application.database.query("SELECT state FROM proof_objects")).rows, [{ state: "accepted" }]);
    await f.page.evaluate(() => window.scrollTo(0, 0));
    await f.page.screenshot({ path: "/tmp/rf-packaged-instapay-390.png", fullPage: true });
    const record = (await f.application.database.query<{ id: string; order_id: string }>("SELECT id,order_id FROM payment_attempts")).rows[0]!;
    const staff = await f.context.newPage(); await staff.setViewportSize({ width: 390, height: 1000 }); await observeL5Browser(staff);
    const response = await staff.goto(adminOrigin + "/staff/"); assert.equal(response!.status(), 200); assert.equal(response!.headers()["content-security-policy"], ADMIN_WORKSPACE_CSP); assert.equal(response!.headers()["cache-control"], "no-store");
    await staffState(staff, "idle"); await button(staff, "InstaPay review").click();
    const bootstrap = staff.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/admin/bootstrap");
    await button(staff, "Connect").click(); await (await bootstrap).finished();
    const cookie = (await f.context.cookies()).find((value) => value.name === "__Host-rf-csrf")!;
    assert.ok(cookie); assert.equal(cookie.domain, adminHost); assert.equal(cookie.secure, true); assert.equal(cookie.sameSite, "Strict"); await staffState(staff, "ready");
    await button(staff, `View attempt ${record.id}`).click(); await staffState(staff, "attempt_detail");
    await button(staff, "View private proof").click(); await staff.waitForFunction(() => document.querySelector("img")?.naturalWidth === 2);
    const csrfDenied = await staff.evaluate(async (id) => (await fetch(`/api/v1/admin/instapay/attempts/${id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expected_revision: 2, external_match_confirmed: true }) })).status, record.id);
    assert.equal(csrfDenied, 403);
    assert.deepEqual((await f.application.database.query("SELECT payment_state FROM orders")).rows, [{ payment_state: "awaiting_manual_check" }]);
    await button(staff, "Hide private proof").click(); assert.equal(await staff.locator("img").count(), 0);
    await button(staff, "Record external payment match").click(); await staffState(staff, "review");
    const before = f.wire.filter((entry) => entry.method === "POST" && entry.path.endsWith("/confirm")).length;
    await button(staff, "Submit: Record external payment match").click(); assert.equal(f.wire.filter((entry) => entry.method === "POST" && entry.path.endsWith("/confirm")).length, before);
    await staff.getByRole("checkbox").check(); await button(staff, "Submit: Record external payment match").click(); await staffState(staff, "attempt_detail");
    assert.deepEqual((await f.application.database.query("SELECT payment_state,status FROM orders")).rows, [{ payment_state: "paid", status: "new" }]);
    for (const [table, idColumn, kindColumn] of [["order_events", "order_id", "event_type"], ["audit_events", "entity_id", "action"]]) {
      assert.equal((await f.application.database.query(`SELECT id FROM ${table} WHERE ${idColumn}=$1 AND ${kindColumn}='instapay_manually_confirmed'`, [table === "order_events" ? record.order_id : record.id])).rows.length, 1);
    }
    const accepted = f.wire.filter((entry) => entry.method === "POST" && entry.path.endsWith("/confirm") && entry.status === 200);
    assert.equal(accepted.length, 1); assert.ok(accepted[0]!.hasCsrf && accepted[0]!.hasCookie);
    assert.equal(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await staff.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    assert.deepEqual(await staff.evaluate(() => { const o = (window as unknown as { rfBrowserObservations: { active: number; created: number; revoked: number; violations: string[] } }).rfBrowserObservations; return [o.active, o.created, o.revoked, o.violations]; }), [0, 1, 1, []]);
    await staff.evaluate(() => window.scrollTo(0, 0));
    await staff.screenshot({ path: "/tmp/rf-packaged-staff-390.png", fullPage: true });
    f.controls.assertion = await f.application.access.issueAssertion({ email: "outsider@example.test" }); await button(staff, "Reload attempt").click(); await staffState(staff, "denied"); assert.equal(await staff.locator("img,table,form").count(), 0);
    assert.equal((await f.application.database.query("SELECT id FROM proof_objects")).rows.length, 1); await safe(f);
  } finally { await f.close(); }
});
