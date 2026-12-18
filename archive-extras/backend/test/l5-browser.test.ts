/** Real headless Chromium/HTTPS evidence using only synthetic records; not physical-device, AT or staff approval. */
import assert from "node:assert/strict";
import test from "node:test";
import { type Page, type Locator } from "playwright-core";
import { observeL5Browser, createL5BrowserFixture, L5_BROWSER_ORIGIN as origin, l5BrowserPng } from "./support/l5-browser-fixture.js";
import { p6Png } from "./support/p6-fixtures.js";
import { ADMIN_WORKSPACE_CSP } from "../src/security/admin-headers.js";

async function state(page: Page, expected: string) { await page.locator(`main[data-rf-state="${expected}"]`).waitFor(); }
async function activate(page: Page, target: Locator) {
  // Actual Tab traversal, not element.focus() or scripted click; bounded to detect unreachable controls.
  for (let step = 0; step < 80; step++) {
    if (await target.evaluate((element) => document.activeElement === element)) { await page.keyboard.press("Enter"); return; }
    await page.keyboard.press("Tab");
  }
  assert.fail("Expected native control was not keyboard reachable.");
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function noPageOverflow(page: Page) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "narrow layout must scroll inside result section, not the page"); }
async function accepted(f: Awaited<ReturnType<typeof createL5BrowserFixture>>, key: string, image: Uint8Array = l5BrowserPng()) {
  const receipt = await f.fixture.order("instapay", key); assert.equal(receipt.response.status, 201);
  await f.fixture.workflow.submitProof(receipt.receipt.instapay!.proof_upload!.capability, [image]);
  const attempt = (await f.fixture.database.query<{ id: string; order_id: string; amount_piastres: number }>("SELECT id,order_id,amount_piastres FROM payment_attempts WHERE manual_reference=$1", [receipt.receipt.instapay!.transfer_code])).rows[0]!;
  return { ...attempt, code: receipt.receipt.instapay!.transfer_code!, reference: receipt.receipt.reference };
}
async function openAttempt(page: Page, id: string) { await activate(page, button(page, `View attempt ${id}`)); await state(page, "attempt_detail"); }

test("L5 browser enforces real HTTPS cookies, protected assets, header CSP and decodes/revokes private proof", { timeout: 60000 }, async () => {
  const f = await createL5BrowserFixture();
  try {
    const record = await accepted(f, "synthetic-browser-csp-proof-000001"); const corrupt = await accepted(f, "synthetic-browser-bad-codec-000001", p6Png()); const before = await f.fixture.state(); const gets = f.fixture.calls.get;
    const page = await f.context.newPage(); const pageErrors: string[] = []; page.on("pageerror", (error) => pageErrors.push(error.message));
    await observeL5Browser(page);
    const response = await page.goto(`${origin}/staff/`); assert.equal(response!.status(), 200); assert.equal(response!.headers()["content-security-policy"], ADMIN_WORKSPACE_CSP);
    assert.equal(response!.headers()["cache-control"], "no-store"); await state(page, "idle");
    assert.equal(f.wire.filter((request) => request.path.startsWith("/api/v1/admin/")).length, 0);
    await activate(page, button(page, "InstaPay review")); await activate(page, button(page, "Connect")); await state(page, "ready");
    const cookies = await f.context.cookies(); const csrf = cookies.find((cookie) => cookie.name === "__Host-rf-csrf")!;
    assert.ok(csrf); assert.equal(csrf.secure, true); assert.equal(csrf.path, "/"); assert.equal(csrf.domain, "admin.synthetic.test"); assert.equal(csrf.sameSite, "Strict"); assert.equal(csrf.httpOnly, false);
    await openAttempt(page, record.id); assert.equal(f.fixture.calls.get, gets);
    await activate(page, button(page, "View private proof")); const image = page.getByRole("img"); await image.waitFor();
    await page.waitForFunction(() => { const image = document.querySelector("img"); return image?.complete && image.naturalWidth === 2 && image.naturalHeight === 2; });
    assert.match((await image.getAttribute("src"))!, /^blob:https:\/\/admin\.synthetic\.test\//u); assert.equal(f.fixture.calls.get, gets + 1);
    const proof = f.wire.find((request) => request.path.endsWith("/proof"))!; assert.equal(proof.status, 200); assert.equal(proof.hasCookie, true);
    await activate(page, button(page, "Hide private proof")); assert.equal(await image.count(), 0);
    assert.deepEqual(await page.evaluate(() => { const o = (window as unknown as { rfBrowserObservations: { created: number; revoked: number; active: number } }).rfBrowserObservations; return [o.created, o.revoked, o.active]; }), [1, 1, 0]);
    await activate(page, button(page, "Back to InstaPay queue")); await state(page, "ready"); await openAttempt(page, corrupt.id);
    await activate(page, button(page, "View private proof")); await page.getByText(/The private image could not be displayed/u).waitFor();
    assert.equal(await page.locator("img").count(), 0); assert.equal(f.fixture.calls.get, gets + 2);
    assert.deepEqual(await page.evaluate(() => { const o = (window as unknown as { rfBrowserObservations: { created: number; revoked: number; active: number } }).rfBrowserObservations; return [o.created, o.revoked, o.active]; }), [2, 2, 0]);
    await page.evaluate(async () => {
      const script = document.createElement("script"); script.textContent = "window.rfUnexpectedInline = true"; document.body.append(script);
      const node = document.createElement("button"); node.setAttribute("onclick", "window.rfUnexpectedHandler = true"); document.body.append(node); node.click(); node.remove();
      const image = document.createElement("img"); image.src = "data:image/png;base64,AA=="; document.body.append(image);
      await new Promise<void>((resolve) => { image.onload = image.onerror = () => { image.remove(); resolve(); }; });
      await fetch("https://blocked.invalid/test-csp", { cache: "no-store" }).catch(() => undefined);
    });
    await page.waitForFunction(() => (window as unknown as { rfBrowserObservations: { violations: string[] } }).rfBrowserObservations.violations.length >= 4);
    assert.equal(await page.evaluate(() => "rfUnexpectedInline" in window || "rfUnexpectedHandler" in window), false);
    const violations = await page.evaluate(() => (window as unknown as { rfBrowserObservations: { violations: string[] } }).rfBrowserObservations.violations);
    for (const directive of ["script-src-elem", "script-src-attr", "img-src", "connect-src"]) assert.ok(violations.includes(directive), directive);
    const csrfDenied = await page.evaluate(async (attempt) => {
      const response = await fetch(`/api/v1/admin/instapay/attempts/${attempt.id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expected_revision: 2, external_match_confirmed: true, transfer_code: attempt.code, amount_piastres: attempt.amount_piastres }) }); return response.status;
    }, record);
    assert.equal(csrfDenied, 403); assert.equal(f.wire.at(-1)!.hasCookie, true); assert.equal(f.wire.at(-1)!.hasCsrf, false);
    assert.deepEqual(pageErrors, []); assert.deepEqual(f.errors, []); assert.deepEqual(await f.fixture.state(), before);
    f.controls.assertion = await f.access.issueAssertion({ email: "outsider@example.test" });
    for (const path of ["/staff/", f.bundle.script.path, f.bundle.style.path, "/api/v1/admin/bootstrap", `/api/v1/admin/instapay/attempts/${record.id}/proof`]) {
      const denied = await page.evaluate(async (path) => { const response = await fetch(path, { cache: "no-store" }); return { status: response.status, cache: response.headers.get("Cache-Control"), body: await response.text() }; }, path);
      assert.equal(denied.status, 401); assert.equal(denied.cache, "no-store"); assert.ok(!denied.body.includes("RF-"));
    }
    assert.equal(f.fixture.calls.get, gets + 2); assert.deepEqual(await f.fixture.state(), before);
  } finally { await f.close(); }
});

test("L5 browser keyboard storyboard preserves native validation/focus and independent order/payment across desktop and narrow screens", { timeout: 90000 }, async () => {
  const f = await createL5BrowserFixture();
  try {
    const page = await f.context.newPage(); const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    const cod = await f.fixture.order("cod", "synthetic-browser-keyboard-cod-001"); assert.equal(cod.response.status, 201);
    const records = [await accepted(f, "synthetic-browser-keyboard-1280-01"), await accepted(f, "synthetic-browser-keyboard-0320-01")];
    await page.goto(`${origin}/staff/`); await state(page, "idle");
    await activate(page, button(page, "Connect")); await state(page, "ready");
    await activate(page, button(page, `View ${cod.receipt.reference}`)); await state(page, "detail");
    assert.equal(await page.locator("section").evaluate((element) => document.activeElement === element), true);
    await activate(page, button(page, "Record contact")); await state(page, "review");
    assert.equal(await page.getByRole("checkbox").evaluate((element) => document.activeElement === element), true);
    await page.keyboard.press("Space"); await activate(page, button(page, "Submit: Record contact")); await state(page, "detail");
    assert.match((await page.locator("section").textContent())!, /contacted/); assert.match((await page.locator("section").textContent())!, /Payment due on delivery/);
    await activate(page, button(page, "Customers")); await state(page, "ready");
    await activate(page, page.getByRole("button", { name: /^View customer /u })); await state(page, "customer_detail");
    assert.match((await page.locator("section").textContent())!, /Synthetic Order Customer/);
    await activate(page, button(page, `View ${cod.receipt.reference}`)); await state(page, "detail");
    await activate(page, button(page, "Analytics")); await state(page, "range");
    await page.getByLabel("From (UTC, inclusive)").fill("2027-04-15"); await page.getByLabel("To (UTC, inclusive)").fill("2027-04-15");
    await activate(page, button(page, "Load order analytics")); await state(page, "analytics_ready");
    assert.match((await page.locator("section").textContent())!, /not revenue or collected money/);
    for (const [index, width] of [1280, 320].entries()) {
      const record = records[index]!; await page.setViewportSize({ width, height: 800 });
      await activate(page, button(page, "InstaPay review")); await state(page, "ready");
      await page.getByRole("searchbox", { name: "Exact transfer code (optional)" }).fill(record.code);
      await activate(page, button(page, "Search")); await state(page, "ready");
      await openAttempt(page, record.id); await noPageOverflow(page);
      assert.equal(await page.locator("tbody td").first().evaluate((element) => getComputedStyle(element).overflowWrap), "normal", "Shared table labels must not break mid-word at narrow widths.");
      await activate(page, button(page, "Record external payment match")); await state(page, "review"); await noPageOverflow(page);
      const check = page.getByRole("checkbox"); assert.equal(await check.isChecked(), false); assert.match((await check.getAttribute("type"))!, /checkbox/u);
      assert.equal(await check.evaluate((element) => document.activeElement === element), true);
      assert.ok((await check.getAttribute("required")) !== null); assert.equal(await page.locator("textarea").count(), 0);
      const label = await check.evaluate((element) => element.parentElement!.textContent!); assert.ok(label.includes(record.code)); assert.ok(label.includes("EGP 35900.00")); assert.match(label, /external collected-payment records/);
      const before = f.wire.filter((request) => request.method === "POST").length;
      await activate(page, button(page, "Submit: Record external payment match")); assert.equal(await page.locator("main").getAttribute("data-rf-state"), "review");
      assert.equal(await check.evaluate((element) => (element as HTMLInputElement).validity.valueMissing), true); assert.equal(f.wire.filter((request) => request.method === "POST").length, before);
      assert.equal(await check.evaluate((element) => document.activeElement === element), true); await page.keyboard.press("Space");
      await activate(page, button(page, "Submit: Record external payment match")); await state(page, "attempt_detail");
      assert.match((await page.locator("section").textContent())!, /Payment recorded by an authorized server workflow/);
      assert.equal(await button(page, "Record external payment match").count(), 0); assert.equal(f.wire.filter((request) => request.method === "POST").length, before + 1);
      assert.ok(f.wire.filter((request) => request.method === "POST").every((request) => request.status === 200 && request.hasCsrf && request.hasCookie));
      const database = (await f.fixture.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders WHERE id=$1", [record.order_id])).rows[0]!;
      assert.deepEqual(database, { status: "new", payment_state: "paid" });
      const box = await button(page, "Reload attempt").boundingBox(); assert.ok(box && box.height >= 44 && box.width >= 44); await noPageOverflow(page);
    }
    assert.deepEqual(errors, []); assert.deepEqual(f.errors, []);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.search, location.hash]), [0, 0, "", ""]);
  } finally { await f.close(); }
});

test("L5 browser real navigation/reload clears loaded proof; lost rejection response requires explicit reconnect without replay", { timeout: 60000 }, async (t) => {
  const f = await createL5BrowserFixture();
  try {
    const record = await accepted(f, "synthetic-browser-history-proof-01"); const page = await f.context.newPage(); await observeL5Browser(page); const lifecycle = f.lifecycle;
    const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${origin}/staff/`); await state(page, "idle"); await activate(page, button(page, "InstaPay review")); await activate(page, button(page, "Connect")); await state(page, "ready"); await openAttempt(page, record.id);
    await activate(page, button(page, "View private proof")); await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 2);
    const before = f.wire.filter((request) => request.path.endsWith("/proof")).length;
    await page.goto(`${origin}/api/v1/health`); await page.goBack(); await page.waitForFunction(() => ["paused", "idle"].includes(document.querySelector("main")?.getAttribute("data-rf-state") ?? ""));
    assert.equal(await page.locator("img,table,textarea").count(), 0); assert.equal(f.wire.filter((request) => request.path.endsWith("/proof")).length, before);
    const hides = lifecycle.filter((event) => event.event === "pagehide"); assert.ok(hides.length > 0); assert.ok(hides.every((event) => event.images === 0 && event.active === 0 && (event.state === "paused" || event.state === null)));
    t.diagnostic(`Observed native pagehide and history return; actual persisted pageshow hit: ${lifecycle.some((event) => event.event === "pageshow" && event.persisted)}. Not cross-browser/bfcache coverage.`);
    await page.reload(); await state(page, "idle"); assert.equal(await page.locator("table,img,textarea").count(), 0);
    await activate(page, button(page, "InstaPay review")); await activate(page, button(page, "Connect")); await state(page, "ready"); await openAttempt(page, record.id);
    await activate(page, button(page, "View private proof")); await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 2);
    await activate(page, button(page, "Reject InstaPay payment")); await state(page, "review"); assert.equal(await page.locator("img").count(), 0);
    assert.deepEqual(await page.evaluate(() => { const o = (window as unknown as { rfBrowserObservations: { active: number; created: number; revoked: number } }).rfBrowserObservations; return [o.active, o.created, o.revoked]; }), [0, 1, 1]);
    const posts = f.wire.filter((request) => request.method === "POST").length;
    await page.keyboard.press("Space"); await activate(page, button(page, "Submit: Reject InstaPay payment"));
    assert.equal(await page.getByRole("textbox").evaluate((element) => (element as HTMLTextAreaElement).validity.valueMissing), true); assert.equal(f.wire.filter((request) => request.method === "POST").length, posts);
    await page.keyboard.insertText("No external payment match"); f.controls.loseNextMutation = "partial_body";
    await activate(page, button(page, "Submit: Reject InstaPay payment"));
    await state(page, "uncertain");
    assert.equal(await page.locator("table,form,img").count(), 0); assert.match((await page.getByRole("status").textContent())!, /latest attempt/);
    assert.equal(f.wire.filter((request) => request.method === "POST").length, posts + 1);
    await activate(page, button(page, "Retry connection")); await state(page, "empty");
    await page.getByLabel("Payment review state").selectOption("all"); await page.getByRole("searchbox").fill(record.code); await activate(page, button(page, "Search")); await state(page, "ready");
    await openAttempt(page, record.id); assert.match((await page.locator("section").textContent())!, /Payment review rejected/); assert.equal(await button(page, "Reject InstaPay payment").count(), 0);
    assert.equal(f.wire.filter((request) => request.method === "POST").length, posts + 1);
    await activate(page, button(page, "View private proof")); await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 2);
    f.controls.assertion = await f.access.issueAssertion({ email: "outsider@example.test" }); await activate(page, button(page, "Reload attempt")); await state(page, "denied");
    assert.equal(await page.locator("table,form,img").count(), 0); assert.equal(await page.evaluate(() => (window as unknown as { rfBrowserObservations: { active: number } }).rfBrowserObservations.active), 0);
    assert.deepEqual(errors, []); assert.deepEqual(f.errors, []);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.search, location.hash]), [0, 0, "", ""]);
  } finally { await f.close(); }
});

test("L5 browser early socket closure cannot duplicate a committed payment even if Chromium retries below fetch", { timeout: 45000 }, async (t) => {
  const f = await createL5BrowserFixture();
  try {
    const record = await accepted(f, "synthetic-browser-early-close-0001"); const page = await f.context.newPage();
    await page.goto(`${origin}/staff/`); await state(page, "idle"); await activate(page, button(page, "InstaPay review")); await activate(page, button(page, "Connect")); await state(page, "ready"); await openAttempt(page, record.id);
    const before = (await f.fixture.database.query<{ revision: number }>("SELECT revision FROM orders WHERE id=$1", [record.order_id])).rows[0]!.revision;
    await activate(page, button(page, "Reject InstaPay payment")); await page.keyboard.press("Space"); await page.getByRole("textbox").fill("No external match");
    f.controls.loseNextMutation = "before_headers"; await activate(page, button(page, "Submit: Reject InstaPay payment"));
    await page.waitForFunction(() => ["rejected", "uncertain"].includes(document.querySelector("main")?.getAttribute("data-rf-state") ?? ""));
    const posts = f.wire.filter((request) => request.method === "POST"); assert.ok(posts.length >= 1 && posts.length <= 2);
    assert.equal(posts[0]!.status, 200);
    if (posts.length === 2) { assert.equal(posts[1]!.status, 422); await state(page, "rejected"); } else await state(page, "uncertain");
    assert.equal(await page.locator("table,form,img").count(), 0);
    const result = (await f.fixture.database.query<{ status: string; payment_state: string; revision: number }>("SELECT status,payment_state,revision FROM orders WHERE id=$1", [record.order_id])).rows[0]!;
    assert.deepEqual(result, { status: "new", payment_state: "rejected", revision: before + 1 });
    const events = (await f.fixture.database.query<{ count: number }>("SELECT count(*)::int AS count FROM order_events WHERE order_id=$1 AND event_type='instapay_manually_rejected'", [record.order_id])).rows[0]!.count;
    const audits = (await f.fixture.database.query<{ count: number }>("SELECT count(*)::int AS count FROM audit_events WHERE entity_id=$1 AND action='instapay_manually_rejected'", [record.id])).rows[0]!.count;
    assert.equal(events, 1); assert.equal(audits, 1);
    await page.reload(); await state(page, "idle"); assert.equal(f.wire.filter((request) => request.method === "POST").length, posts.length);
    assert.deepEqual(f.errors, []); t.diagnostic(`Early-close native POST count ${posts.length}; one committed transition/event/audit, no application replay on reload.`);
  } finally { await f.close(); }
});
