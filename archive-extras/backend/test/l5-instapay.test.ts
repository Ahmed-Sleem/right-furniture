/** Synthetic native review reads; no real transfers, objects or operational activation. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { adminInstapayAttempt, adminInstapayFilter, adminInstapayPage } from "../src/admin/instapay-model.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import type { AdminOrdersView } from "../src/admin/orders-view.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import { encodeP6ReviewCursor, P6_REVIEW_STATES } from "../src/workflows/p6-review.js";
import type { P8AdminCommand, P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";

const id = "30000000-0000-7000-8000-000000000001";
const other = "30000000-0000-7000-8000-000000000002";
const at = "2027-04-15T09:00:00.123456Z";
const row = () => ({ attempt_id: id, order_id: other, reference: "RF-REVIEW-SYNTHETIC", order_status: "new", revision: 0, transfer_code: "RF-EXACT+A/1", expected_amount_piastres: 3590000, currency: "EGP", payment_state: "awaiting_manual_check", created_at: at, has_proof: true, can_confirm: true, can_reject: true, proof_path: `/api/v1/admin/instapay/attempts/${id}/proof`, object_key: "SECRET", contact: "SECRET" });
const cursor = (state: typeof P6_REVIEW_STATES[number] | "all" = "awaiting_manual_check", code: string | null = null) => encodeP6ReviewCursor({ at, id, state, code });
const response = (data: unknown = [row()], nextCursor?: string): P8HttpResponse => ({ status: 200, data, ...(nextCursor === undefined ? {} : { nextCursor }) });
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
const tick = async () => { await new Promise((resolve) => setImmediate(resolve)); };
async function waitFor(done: () => boolean) { const deadline = Date.now() + 5000; while (!done()) { assert.ok(Date.now() < deadline); await new Promise((resolve) => setTimeout(resolve, 10)); } }
function setup() { const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window; return { window, root: window.document.getElementById("app")! }; }
function button(root: HTMLElement, label: string) { const button = [...root.querySelectorAll("button")].find((item) => item.textContent === label); assert.ok(button, label); return button; }
class Session implements AdminOrdersSession {
  async proof(): Promise<never> { throw new Error("This test does not request private proof"); }
  state: AdminSessionState = { kind: "idle" }; reads: P8AdminRead[] = []; writes: P8AdminCommand[] = []; closes = 0; connects = 0;
  reply: (read: P8AdminRead) => Promise<P8HttpResponse> = async (read) => read.kind === "instapay_attempt" ? response(row()) : read.kind === "instapay_attempts" ? response() : response({ customers: [] });
  async connect() { this.connects++; this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(read: P8AdminRead) { this.reads.push(read); return await this.reply(read); }
  async command(command: P8AdminCommand): Promise<P8HttpResponse> { this.writes.push(command); throw new Error("Review reads cannot write"); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}

test("L5 InstaPay projects finite exact records, validates domain filters and canonical bound microsecond cursors", () => {
  assert.deepEqual(adminInstapayFilter(), { state: "awaiting_manual_check" });
  for (const state of [...P6_REVIEW_STATES, "all"]) assert.deepEqual(adminInstapayFilter(state, "Ab+/%_"), { state, code: "Ab+/%_" });
  assert.equal(adminInstapayFilter("all", "A".repeat(128)).code!.length, 128);
  for (const code of [" ", " A", "A ", "A\nB", "أ", "A".repeat(129)]) assert.throws(() => adminInstapayFilter("all", code));
  assert.throws(() => adminInstapayFilter("gateway_unknown"));
  const raw = row(); const attempt = adminInstapayAttempt(raw, id); assert.equal(attempt.created_at, at); assert.equal(attempt.transfer_code, raw.transfer_code);
  for (const key of ["proof_path", "can_confirm", "can_reject", "object_key", "contact"]) assert.equal(Reflect.get(attempt, key), undefined);
  raw.reference = "RF-CHANGED"; assert.equal(attempt.reference, "RF-REVIEW-SYNTHETIC");
  assert.throws(() => adminInstapayAttempt(row(), other));
  for (const invalid of [{ attempt_id: "../proof" }, { order_id: "bad" }, { expected_amount_piastres: -1 }, { expected_amount_piastres: Number.MAX_SAFE_INTEGER + 1 }, { expected_amount_piastres: "1" }, { revision: -1 }, { payment_state: "gateway_unknown" }, { currency: "USD" }, { transfer_code: "bad code" }, { created_at: "2027-02-30T00:00:00.123456Z" }, { has_proof: "true" }]) assert.throws(() => adminInstapayAttempt({ ...row(), ...invalid }, id));
  assert.equal(adminInstapayPage(Array.from({ length: 20 }, row), cursor(), adminInstapayFilter()).attempts.length, 20);
  assert.throws(() => adminInstapayPage(Array.from({ length: 21 }, row), undefined, adminInstapayFilter()));
  assert.throws(() => adminInstapayPage([], cursor(), adminInstapayFilter()));
  for (const bad of ["bad", cursor() + "=", cursor("all"), cursor("awaiting_manual_check", "other")]) assert.throws(() => adminInstapayPage([row()], bad, adminInstapayFilter()));
  const filtered = adminInstapayFilter("all", "Ab+/%_"); const next = cursor("all", filtered.code!);
  assert.equal(adminInstapayPage([row()], next, filtered).nextCursor, next);
});

test("L5 InstaPay native state/exact-code filters paginate replace-only and detail reloads without resources or payment controls", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("instapay"); assert.equal(session.reads.length, 0); assert.equal(session.connects, 0); await controller.connect();
    assert.equal(root.querySelector("h1")!.textContent, "InstaPay review"); assert.equal(root.querySelector('nav [aria-current="true"]')!.textContent, "InstaPay review");
    const select = root.querySelector("select")!; assert.equal(select.name, "state"); assert.equal(select.value, "awaiting_manual_check"); assert.equal(select.closest("label")!.firstChild!.textContent, "Payment review state"); assert.equal(select.options.length, 6);
    const input = root.querySelector("input")!; assert.equal(input.maxLength, 128); assert.equal(input.autocomplete, "off"); assert.equal(input.closest("label")!.firstChild!.textContent, "Exact transfer code (optional)");
    session.reply = async () => response([row()], cursor("all", "Ab+/%_")); select.value = "all"; input.value = "Ab+/%_";
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { cancelable: true })); await tick();
    assert.deepEqual(session.reads.at(-1), { kind: "instapay_attempts", limit: 20, state: "all", code: "Ab+/%_" }); assert.match(root.textContent!, /exact transfer code: Ab\+\/%_/);
    const retired = root.querySelector("form")!; const retiredOpen = button(root, `View attempt ${id}`); const oldCursor = cursor("all", "Ab+/%_");
    root.querySelector("input")!.value = "unsubmitted"; assert.match(root.querySelector("section")!.textContent!, /Ab\+\/%_/);
    session.reply = async () => response([{ ...row(), attempt_id: other, transfer_code: null, has_proof: false }]); button(root, "Next page").click(); await tick();
    assert.deepEqual(session.reads.at(-1), { kind: "instapay_attempts", limit: 20, state: "all", code: "Ab+/%_", cursor: oldCursor }); assert.equal(root.querySelectorAll("tbody tr").length, 1); assert.ok(!root.querySelector("section")!.textContent!.includes(id)); assert.match(root.textContent!, /Not recorded/);
    const before = session.reads.length; retired.dispatchEvent(new window.Event("submit", { cancelable: true })); retiredOpen.click(); await tick(); assert.equal(session.reads.length, before);
    await controller.refresh(); assert.equal(Reflect.get(session.reads.at(-1)!, "cursor"), undefined); assert.equal(Reflect.get(session.reads.at(-1)!, "code"), "Ab+/%_");
    session.reply = async () => response(row()); await controller.openAttempt(id); assert.equal(state(root), "attempt_detail"); assert.deepEqual(session.reads.at(-1), { kind: "instapay_attempt", attemptId: id });
    assert.equal(root.querySelectorAll("tbody tr").length, 9); assert.match(root.textContent!, /EGP 35900\.00/); assert.match(root.textContent!, /recorded proof does not establish payment/); assert.equal(window.document.activeElement, root.querySelector("section"));
    button(root, "Reload attempt").click(); await tick(); assert.equal(state(root), "attempt_detail");
    assert.equal(root.querySelector("img,a,textarea,form"), null); assert.doesNotMatch(root.textContent!, /SECRET|Download|Confirm payment|Reject payment|Submit:|recipient@/);
    await controller.submit("not allowed", true); assert.equal(session.writes.length, 0);
    session.reply = async () => response([]); button(root, "Back to InstaPay queue").click(); await tick(); assert.equal(state(root), "empty"); assert.equal(root.querySelector("select")!.value, "awaiting_manual_check"); assert.equal(root.querySelector("input")!.value, "");
    assert.equal(window.location.pathname, "/staff/"); assert.equal(window.location.search + window.location.hash, ""); assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
  } finally { controller.destroy(); window.close(); }
});

test("L5 InstaPay invalid filters remove previous data/cursors and never invoke generic search or writes", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("instapay"); await controller.connect(); const before = session.reads.length;
    await controller.filterInstapay("all", " A"); assert.equal(state(root), "invalid_filter"); assert.equal(root.querySelector("table"), null); assert.equal(Reflect.get(controller, "instapayFilter"), undefined);
    await controller.next(); await controller.search("RF-SHOULD-NOT-SEARCH"); await controller.openAttempt("../proof"); assert.equal(session.reads.length, before);
    session.reply = async () => response([{ ...row(), transfer_code: "<img/onerror=evil>" }]); await controller.filterInstapay("all", "<img/onerror=evil>");
    assert.equal(state(root), "ready"); assert.equal(root.querySelector("img,script"), null); assert.ok(root.textContent!.includes("<img/onerror=evil>")); assert.equal(session.writes.length, 0);
    session.reply = async () => response({ customers: [] });
    await controller.selectSection("customers"); assert.equal(state(root), "empty"); assert.equal(Reflect.get(controller, "instapayFilter"), undefined);
    const count = session.reads.length; await controller.filterInstapay("all", "ignored"); assert.equal(session.reads.length, count);
  } finally { controller.destroy(); window.close(); }
});

test("L5 InstaPay denied/failed/malformed and repeating-cursor reads clear private state without retry", async () => {
  for (const detail of [false, true]) for (const status of [0, 401, 403, 404, 500, 200]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.selectSection("instapay"); await controller.connect(); await controller.filterInstapay("all", "PRIVATE-FILTER");
      session.reply = async () => { if (status === 0) throw new Error("SECRET upstream"); return { status, data: detail ? { ...row(), attempt_id: other } : { SECRET: "private" } }; };
      const before = session.reads.length; if (detail) await controller.openAttempt(id); else await controller.refresh();
      assert.equal(state(root), status === 401 || status === 403 ? "denied" : "error"); assert.equal(root.querySelector("table,input,select"), null); assert.equal(Reflect.get(controller, "instapayFilter"), undefined); assert.equal(Reflect.get(controller, "nextCursor"), undefined); assert.ok(session.closes > 0); assert.doesNotMatch(root.textContent!, /SECRET|PRIVATE-FILTER/);
      await tick(); assert.equal(session.reads.length, before + 1);
    } finally { controller.destroy(); window.close(); }
  }
  const { root, window } = setup(); const session = new Session(); session.reply = async () => response([row()], cursor()); const controller = new AdminOrdersController(root, session);
  try { await controller.selectSection("instapay"); await controller.connect(); await controller.next(); assert.equal(state(root), "error"); assert.equal(root.querySelector("table"), null); }
  finally { controller.destroy(); window.close(); }
});

test("L5 InstaPay busy/privacy generations discard pending queue and detail work and do not auto-resume", async () => {
  for (const detail of [false, true]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.selectSection("instapay"); await controller.connect(); await controller.filterInstapay("all", "PRIVATE-FILTER");
      let resolve!: (response: P8HttpResponse) => void; session.reply = async () => await new Promise((done) => { resolve = done; });
      const view = Reflect.get(controller, "view") as AdminOrdersView; let attempted = 0;
      const render = view.render.bind(view); view.render = (...args) => { if (args[0] === "ready") attempted++; return render(...args); };
      const attemptDetail = view.attemptDetail.bind(view); view.attemptDetail = (...args) => { attempted++; return attemptDetail(...args); };
      const pending = detail ? controller.openAttempt(id) : controller.refresh(); const count = session.reads.length;
      assert.equal(state(root), "loading"); assert.ok([...root.querySelectorAll<HTMLButtonElement>("nav button")].every((button) => button.disabled));
      await controller.filterInstapay("paid", "changed"); await controller.openAttempt(other); await controller.selectSection("orders"); await controller.refresh(); assert.equal(session.reads.length, count);
      assert.equal(Reflect.get(controller, "instapayFilter")?.code, detail ? undefined : "PRIVATE-FILTER");
      Object.defineProperty(window.document, "hidden", { configurable: true, value: true }); window.document.dispatchEvent(new window.Event("visibilitychange"));
      assert.equal(state(root), "paused"); assert.equal(Reflect.get(controller, "instapayFilter"), undefined); assert.equal(Reflect.get(controller, "selectedId"), undefined); assert.equal(root.querySelector("table,input,select"), null);
      resolve(detail ? response(row()) : response()); await pending; assert.equal(attempted, 0); assert.equal(state(root), "paused");
      Object.defineProperty(window.document, "hidden", { configurable: true, value: false }); window.document.dispatchEvent(new window.Event("visibilitychange")); window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })); await tick(); assert.equal(session.reads.length, count);
      session.reply = async () => response([]); await controller.connect(); assert.equal(root.querySelector("input")!.value, ""); assert.equal(state(root), "empty");
      window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true })); assert.equal(state(root), "paused");
      controller.destroy(); assert.equal(root.children.length, 0);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 InstaPay real signed session/P6 database queue resolves exact code and historical order without private-object access", async () => {
  const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window } = setup(); let cookies = ""; const paths: string[] = []; let writes = 0;
  const session = new AdminSession({ readCookies: () => cookies, fetcher: async (path, init) => {
    paths.push(path); if (init.method !== "GET") writes++;
    const headers = new Headers(init.headers); headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion); if (cookies) headers.set("Cookie", cookies);
    const response = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers }));
    const cookie = response.headers.get("Set-Cookie"); if (cookie) cookies = cookie.split(";")[0]!; return response;
  } }); const controller = new AdminOrdersController(root, session);
  try {
    const created = await fixture.order(); assert.equal(created.response.status, 201); const code = created.receipt.instapay!.transfer_code!;
    await fixture.workflow.submitProof(created.receipt.instapay!.proof_upload!.capability, [p6Png()]);
    // Twenty-one exact-timestamp siblings force a real envelope cursor through both database and native pages.
    for (let n = 1; n <= 21; n++) {
      const orderId = `20000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
      const attemptId = `40000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
      await fixture.database.query(`INSERT INTO orders (id, public_reference, customer_id, payment_method, payment_state, catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot)
        SELECT $1, $2, customer_id, 'instapay', 'awaiting_proof', catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot FROM orders WHERE public_reference=$3`, [orderId, `RF-L5-REVIEW-SEED-${n}`, created.receipt.reference]);
      await fixture.database.query("INSERT INTO payment_attempts (id,order_id,method,amount_piastres,state,manual_reference,created_at) VALUES ($1,$2,'instapay',3590000,'awaiting_proof',$3,$4)", [attemptId, orderId, `RF-L5-QUEUE-${n}`, at]);
    }
    const databaseBefore = await fixture.state(); const objectsBefore = { ...fixture.calls };
    await controller.selectSection("instapay"); await controller.connect(); assert.equal(state(root), "ready"); assert.ok(root.textContent!.includes(code)); assert.equal(root.querySelectorAll("tbody tr").length, 1);
    await controller.filterInstapay("awaiting_proof", ""); assert.equal(root.querySelectorAll("tbody tr").length, 20);
    const firstIds = [...root.querySelectorAll("tbody button")].map((button) => button.textContent!); const next = Reflect.get(controller, "nextCursor") as string;
    assert.ok(atob(next.replaceAll("-", "+").replaceAll("_", "/")).includes(at));
    button(root, "Next page").click(); await waitFor(() => state(root) === "ready" && root.querySelectorAll("tbody tr").length === 1);
    assert.ok(paths.at(-1)!.includes(`cursor=${next}`)); assert.ok(!firstIds.includes(root.querySelector("tbody button")!.textContent!)); assert.equal(Reflect.get(controller, "nextCursor"), undefined);
    await controller.filterInstapay("all", code.toLowerCase()); assert.equal(state(root), "empty");
    await controller.filterInstapay("all", code); assert.equal(state(root), "ready"); assert.ok(paths.at(-1)!.includes(`code=${code}`));
    const attemptId = (await fixture.database.query<{ id: string }>("SELECT id FROM payment_attempts WHERE state='awaiting_manual_check'")).rows[0]!.id;
    button(root, `View attempt ${attemptId}`).click(); await waitFor(() => state(root) === "attempt_detail"); assert.match(root.textContent!, /EGP 35900\.00/); assert.doesNotMatch(root.textContent!, /Synthetic Order Customer|receipt@|proof\/|capability|SECRET/);
    assert.equal(root.querySelector("img,a,form"), null);
    button(root, `View ${created.receipt.reference}`).click(); await waitFor(() => state(root) === "detail"); assert.match(root.textContent!, /Synthetic Order Customer/); assert.equal(root.querySelector('nav [aria-current="true"]')!.textContent, "Orders"); assert.equal(Reflect.get(controller, "instapayFilter"), undefined);
    await controller.selectSection("instapay"); assert.doesNotMatch(root.textContent!, /Synthetic Order Customer/);
    assertion = await access.issueAssertion({ email: "outsider@example.test" }); await controller.openAttempt(attemptId); assert.equal(state(root), "denied"); assert.equal(root.querySelector("table,input,select"), null);
    assert.equal(writes, 0); assert.ok(paths.every((path) => !path.endsWith("/proof"))); assert.deepEqual(fixture.calls, objectsBefore); assert.deepEqual(await fixture.state(), databaseBefore);
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
