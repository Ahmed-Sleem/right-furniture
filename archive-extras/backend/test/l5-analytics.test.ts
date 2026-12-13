import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { adminAnalyticsRange, adminOrderAnalytics } from "../src/admin/analytics-model.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import type { AdminOrdersView } from "../src/admin/orders-view.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import type { P8AdminCommand, P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";

const metrics = () => ({ orderCounts: { new: 1, contacted: 2, confirmed: 3, completed: 4, cancelled: 5 }, requestedTotalPiastres: 1234567, codCollectedCount: 6 });
const zeros = () => ({ orderCounts: { new: 0, contacted: 0, confirmed: 0, completed: 0, cancelled: 0 }, requestedTotalPiastres: 0, codCollectedCount: 0 });
const response = (value: unknown = metrics()): P8HttpResponse => ({ status: 200, data: { order_aggregates: value } });
const range = { from: "2026-11-01", to: "2026-11-29" };
function setup() { const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window; return { window, root: window.document.getElementById("app")! }; }
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
const tick = async () => { await new Promise((resolve) => setImmediate(resolve)); };
async function waitFor(done: () => boolean) { const deadline = Date.now() + 5000; while (!done()) { assert.ok(Date.now() < deadline); await new Promise((resolve) => setTimeout(resolve, 10)); } }
class Session implements AdminOrdersSession {
  async proof(): Promise<never> { throw new Error("This test does not request private proof"); }
  state: AdminSessionState = { kind: "idle" }; reads: P8AdminRead[] = []; writes: P8AdminCommand[] = []; connects = 0; closes = 0;
  reply: (read: P8AdminRead) => Promise<P8HttpResponse> = async (read) => read.kind === "order_analytics" ? response() : { status: 200, data: { customers: [] } };
  async connect() { this.connects++; this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(read: P8AdminRead) { this.reads.push(read); return await this.reply(read); }
  async command(command: P8AdminCommand): Promise<P8HttpResponse> { this.writes.push(command); throw new Error("Analytics must not write"); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}

test("L5 analytics shares calendar/range limits and rejects unsafe metrics while stripping raw/private data", () => {
  for (const [from, to] of [["2026-01-01", "2026-01-01"], ["2026-01-01", "2026-01-31"], ["2028-02-01", "2028-03-02"]]) assert.deepEqual(adminAnalyticsRange(from!, to!), { from, to });
  for (const [from, to] of [["", ""], ["2026-02-29", "2026-03-01"], ["2026-01-02", "2026-01-01"], ["2026-01-01", "2026-02-01"], ["2026-1-01", "2026-01-01"], ["2026-01-01T00:00:00Z", "2026-01-01"], ["<img>", "2026-01-01"]]) assert.throws(() => adminAnalyticsRange(from!, to!));
  const raw = { ...metrics(), customer: { name: "SECRET" }, orderCounts: { ...metrics().orderCounts, privateCount: "SECRET" } };
  const projected = adminOrderAnalytics({ order_aggregates: raw, token: "SECRET" }); assert.deepEqual(projected, metrics()); raw.orderCounts.new = 9; assert.equal(projected.orderCounts.new, 1);
  assert.deepEqual(adminOrderAnalytics({ order_aggregates: zeros() }), zeros());
  for (const number of [-1, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "10"]) for (const value of [{ ...metrics(), requestedTotalPiastres: number }, { ...metrics(), codCollectedCount: number }, { ...metrics(), orderCounts: { ...metrics().orderCounts, new: number } }]) assert.throws(() => adminOrderAnalytics({ order_aggregates: value }));
  assert.throws(() => adminOrderAnalytics({ order_aggregates: { ...metrics(), orderCounts: { new: 1 } } }));
});

test("L5 analytics native date form loads only explicitly, labels UTC/current metrics and drops detached inputs", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("analytics"); assert.equal(session.reads.length, 0); assert.equal(session.connects, 0);
    await controller.connect(); assert.equal(session.reads.length, 0); assert.equal(state(root), "range");
    assert.equal(root.querySelector("h1")!.textContent, "Analytics"); assert.equal(root.querySelector('nav [aria-current="true"]')!.textContent, "Analytics");
    const inputs = [...root.querySelectorAll<HTMLInputElement>('input[type="date"]')]; assert.equal(inputs.length, 2);
    assert.ok(inputs.every((input) => input.required && input.value === "" && input.autocomplete === "off"));
    assert.equal(inputs[0]!.closest("label")!.textContent, "From (UTC, inclusive)"); assert.equal(inputs[1]!.closest("label")!.textContent, "To (UTC, inclusive)");
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await tick(); assert.equal(state(root), "invalid_range"); assert.equal(session.reads.length, 0); assert.match(root.textContent!, /Nothing was sent/);
    root.querySelector<HTMLInputElement>('[name="from"]')!.value = range.from; root.querySelector<HTMLInputElement>('[name="to"]')!.value = range.to;
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await waitFor(() => state(root) === "analytics_ready");
    assert.deepEqual(session.reads, [{ kind: "order_analytics", ...range }]); assert.equal(root.querySelectorAll("table").length, 2);
    assert.equal(root.querySelectorAll("tbody tr").length, 7); assert.ok(root.textContent!.includes("EGP 12345.67")); assert.ok(root.textContent!.includes(range.from)); assert.ok(root.textContent!.includes(range.to));
    assert.match(root.textContent!, /not revenue or collected money/); assert.match(root.textContent!, /not a COD amount or collections occurring/); assert.match(root.textContent!, /not an atomic accounting snapshot/);
    assert.doesNotMatch(root.textContent!, /Export|Refund|Submit:|Settings|Products/); assert.equal(root.querySelector("img,script,a,textarea"), null); assert.equal(window.document.activeElement, root.querySelector("section"));
    const retiredForm = root.querySelector("form")!;
    await controller.analytics(range.from, range.to); const countBeforeStale = session.reads.length;
    retiredForm.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await tick(); assert.equal(session.reads.length, countBeforeStale);
    const oldForm = root.querySelector("form")!; root.querySelector<HTMLInputElement>('[name="from"]')!.value = "2025-01-01";
    assert.ok(root.querySelector('[role="status"]')!.textContent!.includes(range.from)); assert.ok(!root.querySelector('[role="status"]')!.textContent!.includes("2025-01-01"));
    await controller.selectSection("customers"); const before = session.reads.length;
    oldForm.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await tick(); assert.equal(session.reads.length, before); assert.equal(Reflect.get(controller, "range"), undefined); assert.equal(session.writes.length, 0);
  } finally { controller.destroy(); window.close(); }
});

test("L5 analytics zero results remain valid and invalid new ranges clear old results without requests", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("analytics"); await controller.connect(); session.reply = async () => response(zeros()); await controller.analytics(range.from, range.to);
    assert.equal(state(root), "analytics_ready"); assert.match(root.textContent!, /EGP 0\.00/); assert.equal(root.querySelectorAll("tbody tr").length, 7);
    const count = session.reads.length; await controller.analytics("2026-01-01", "2026-02-01"); assert.equal(state(root), "invalid_range"); assert.equal(root.querySelector("table"), null); assert.equal(Reflect.get(controller, "range"), undefined); assert.equal(session.reads.length, count);
    await controller.search("ignored"); await controller.next(); await controller.submit("ignored", true); assert.equal(session.reads.length, count); assert.equal(session.writes.length, 0);
  } finally { controller.destroy(); window.close(); }
});

test("L5 analytics failed/denied/malformed reads fail closed without retaining dates, metrics or automatic retry", async () => {
  for (const status of [0, 401, 403, 404, 422, 500, 200]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.selectSection("analytics"); await controller.connect(); await controller.analytics(range.from, range.to);
      session.reply = async () => { if (status === 0) throw new Error("SECRET upstream"); return { status, data: { order_aggregates: { requestedTotalPiastres: "SECRET" } } }; };
      const count = session.reads.length; await controller.analytics(range.from, range.to);
      assert.equal(state(root), status === 401 || status === 403 ? "denied" : "error"); assert.equal(root.querySelector("table,input"), null); assert.equal(Reflect.get(controller, "range"), undefined); assert.ok(!root.textContent!.includes("SECRET")); assert.ok(session.closes > 0);
      await tick(); assert.equal(session.reads.length, count + 1); assert.equal(session.writes.length, 0);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 analytics busy/hide generations prevent duplicate reads and late metrics; reconnect requires a new explicit range", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("analytics"); await controller.connect();
    const view = Reflect.get(controller, "view") as AdminOrdersView; const renderAnalytics = view.analytics.bind(view); let attemptedRenders = 0;
    view.analytics = (data, selected) => { attemptedRenders++; renderAnalytics(data, selected); };
    let resolve!: (value: P8HttpResponse) => void; session.reply = async () => await new Promise((done) => { resolve = done; });
    const pending = controller.analytics(range.from, range.to); assert.equal(state(root), "loading"); assert.equal(root.querySelector("input,table"), null); assert.ok([...root.querySelectorAll<HTMLButtonElement>("nav button")].every((button) => button.disabled));
    await controller.analytics("2026-12-01", "2026-12-02"); await controller.selectSection("customers"); assert.equal(session.reads.length, 1); assert.deepEqual(Reflect.get(controller, "range"), range);
    Object.defineProperty(window.document, "hidden", { value: true, configurable: true }); window.document.dispatchEvent(new window.Event("visibilitychange")); assert.equal(state(root), "paused"); assert.equal(Reflect.get(controller, "range"), undefined);
    resolve(response()); await pending; assert.equal(attemptedRenders, 0); assert.equal(state(root), "paused"); assert.equal(root.querySelector("table,input"), null);
    Object.defineProperty(window.document, "hidden", { value: false, configurable: true }); window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })); assert.equal(session.reads.length, 1);
    await controller.connect(); assert.equal(state(root), "range"); assert.equal(session.reads.length, 1); assert.ok([...root.querySelectorAll<HTMLInputElement>("input")].every((input) => input.value === ""));
  } finally { controller.destroy(); window.close(); }
});

test("L5 analytics real signed UI/session/API bounds UTC creation days and distinguishes requested total from recorded COD", async () => {
  const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window } = setup(); const host = TEST_ADMIN_SECURITY_INPUT.expectedAdminHost; let reads = 0; let writes = 0;
  const session = new AdminSession({ readCookies: () => window.document.cookie, fetcher: async (path, init) => {
    if (path.includes("analytics/")) reads++; if (init.method === "POST") writes++;
    const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Cf-Access-Jwt-Assertion", assertion);
    if (window.document.cookie) headers.set("Cookie", window.document.cookie);
    if (init.method === "POST") { headers.set("Origin", `https://${host}`); headers.set("Sec-Fetch-Site", "same-origin"); }
    const response = await fixture.handler(new Request(`https://${host}${path}`, { ...init, headers })); const cookie = response.headers.get("Set-Cookie"); if (cookie) window.document.cookie = cookie; return response;
  } });
  const controller = new AdminOrdersController(root, session);
  try {
    const cod = await fixture.order("cod"); const cancelled = await fixture.order("cod", "synthetic-analytics-cancelled-order-0001"); const unpaid = await fixture.order("instapay", "synthetic-analytics-unpaid-order-00001");
    for (const order of [cod, cancelled, unpaid]) assert.equal(order.response.status, 201);
    const rows = await fixture.database.query<{ id: string; public_reference: string }>("SELECT id, public_reference FROM orders");
    const codId = rows.rows.find((row) => row.public_reference === cod.receipt.reference)!.id; const cancelId = rows.rows.find((row) => row.public_reference === cancelled.receipt.reference)!.id;
    await controller.selectSection("analytics"); await controller.connect(); assert.equal(reads, 0);
    for (const command of [
      { kind: "order_contact", orderId: codId, expectedRevision: 0 }, { kind: "order_confirm", orderId: codId, expectedRevision: 1 },
      { kind: "cod_confirm_collected", orderId: codId, expectedRevision: 2 }, { kind: "order_complete", orderId: codId, expectedRevision: 3 },
      { kind: "order_cancel", orderId: cancelId, expectedRevision: 0, reason: "Synthetic customer requested cancellation" },
    ] as const) assert.equal((await session.command(command)).status, 200);
    // P5 fixture starts at 2027-04-15 09:00 UTC. An order exactly next-day midnight is outside April 15.
    for (let minute = 0; minute < 900; minute++) fixture.advance();
    assert.equal((await fixture.order("cod", "synthetic-analytics-next-day-order-0001")).response.status, 201);
    const beforeWrites = writes;
    root.querySelector<HTMLInputElement>('[name="from"]')!.value = "2027-04-15"; root.querySelector<HTMLInputElement>('[name="to"]')!.value = "2027-04-15";
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await waitFor(() => state(root) === "analytics_ready");
    const visible = [...root.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent));
    assert.deepEqual(visible, [["new", "1"], ["contacted", "0"], ["confirmed", "0"], ["completed", "1"], ["cancelled", "1"], ["Requested order total (not revenue)", "EGP 107700.00"], ["Orders with COD recorded collected", "1"]]);
    assert.equal(reads, 1); assert.equal(writes, beforeWrites); assert.ok(!root.textContent!.includes(cod.receipt.reference)); assert.ok(!root.textContent!.includes("Synthetic Order Customer"));
    await controller.analytics("2027-04-16", "2027-04-16"); assert.ok(root.textContent!.includes("EGP 35900.00"));
    await controller.analytics("2027-04-14", "2027-04-14"); assert.ok(root.textContent!.includes("EGP 0.00"));
    assertion = await access.issueAssertion({ email: "outsider@example.test" }); await controller.analytics("2027-04-15", "2027-04-15"); assert.equal(state(root), "denied"); assert.equal(root.querySelector("table,input"), null);
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
