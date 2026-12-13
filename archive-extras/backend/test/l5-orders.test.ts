import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { actionButton, buttonElement, focusContent, textElement } from "../src/admin/dom.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { adminEgp, adminOrdersPage } from "../src/admin/orders-model.js";
import { AdminOrdersView } from "../src/admin/orders-view.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import { P8_STATE_MESSAGES, P8_VIEW_LABELS, p8PaymentStatusLabel } from "../src/workspace/p8-presentation.js";
import { renderP8ReadOnlyPaymentStatus } from "../src/workspace/p8-workspace.js";
import type { P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";

const reference = "RF-SYNTHETIC-00001";
const row = { id: "00000000-0000-4000-8000-000000000001", revision: 0, reference, status: "new", paymentState: "awaiting_manual_check" as const, totalPiastres: 100001 };
const cursor = "synthetic_cursor_000001";
const response = (orders: unknown[] = [row], next_cursor?: string): P8HttpResponse => ({ status: 200, data: { orders, ...(next_cursor === undefined ? {} : { next_cursor }) } });
function dom() {
  const window = new JSDOM("<!doctype html><html><body><div id=app></div></body></html>", { url: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/`, pretendToBeVisual: true }).window;
  return { window, document: window.document, root: window.document.getElementById("app")! };
}
class Session implements AdminOrdersSession {
  async proof(): Promise<never> { throw new Error("This test does not request private proof"); }
  state: AdminSessionState = { kind: "idle" };
  calls: P8AdminRead[] = [];
  closes = 0;
  connects = 0;
  reply: () => Promise<P8HttpResponse> = async () => response();
  connectReply = true;
  async connect() { this.connects++; this.state = this.connectReply ? { kind: "ready", actor: { id: "staff", capability: "staff" } } : { kind: "denied" }; return this.connectReply; }
  async command(): Promise<P8HttpResponse> { throw new Error("Read-only fixture must not send a command."); }
  snapshot() { return this.state; }
  async read(command: P8AdminRead) { this.calls.push(command); return await this.reply(); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}
const turn = async () => { await new Promise((resolve) => setImmediate(resolve)); };
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
const button = (root: HTMLElement, label: string) => [...root.querySelectorAll("button")].find((element) => element.textContent === label)!;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }

test("L5 Orders projection rejects malformed/oversized pages and strips records to display-only fields", () => {
  const original = { orders: [{ ...row, contact: { email: "SECRET" }, objectKey: "SECRET" }], next_cursor: cursor, token: "SECRET" };
  const page = adminOrdersPage(original);
  assert.deepEqual(page, { orders: [row], nextCursor: cursor });
  original.orders[0]!.reference = "RF-CHANGED-00001"; assert.equal(page.orders[0]?.reference, reference);
  assert.equal(adminOrdersPage({ orders: Array.from({ length: 20 }, () => row) }).orders.length, 20);
  for (const value of [null, {}, { orders: Array(21).fill(row) }, { orders: [], next_cursor: cursor }, { orders: [row], next_cursor: "../SECRET" },
    { orders: [{ ...row, reference: "<img src=x onerror=SECRET>" }] }, { orders: [{ ...row, status: "shipped" }] },
    { orders: [{ ...row, paymentState: "payment_success" }] }, { orders: [{ ...row, totalPiastres: 1.5 }] },
    { orders: [{ ...row, totalPiastres: -1 }] }, { orders: [{ ...row, totalPiastres: Number.MAX_SAFE_INTEGER + 1 }] }]) assert.throws(() => adminOrdersPage(value));
  assert.equal(adminEgp(100001), "EGP 1000.01"); assert.equal(adminEgp(0), "EGP 0.00"); assert.equal(adminEgp(Number.MAX_SAFE_INTEGER), "EGP 90071992547409.91");
  for (const value of [-1, 1.5, Infinity, NaN]) assert.throws(() => adminEgp(value));
});

test("L5 native DOM primitives render hostile text inertly with real button semantics and focus", () => {
  const { document, root, window } = dom();
  try {
    const hostile = '<img src=x onerror="SECRET()"><script>SECRET()</script>&\"';
    const element = textElement(document, "p", hostile); root.append(element);
    assert.equal(element.textContent, hostile); assert.equal(element.children.length, 0); assert.equal(root.querySelector("script,img"), null);
    let clicks = 0; const button = actionButton(document, "Run", () => { clicks++; }); root.append(button);
    assert.equal(button.type, "button"); assert.equal(buttonElement(document, "Search", "submit").type, "submit"); button.click(); assert.equal(clicks, 1);
    focusContent(element); assert.equal(element.tabIndex, -1); assert.equal(document.activeElement, element);
  } finally { window.close(); }
});

test("L5 Orders view uses shared presentation, accessible labels/live focus and only functioning read controls", () => {
  const { document, root, window } = dom();
  let query = ""; let connected = 0; let next = 0;
  const view = new AdminOrdersView(root, { showProof() {}, hideProof() {}, proofError() {}, filterInstapay() {}, openAttempt() {}, analytics() {}, selectSection() {}, openCustomer() {}, connect() { connected++; }, refresh() {}, search(value) { query = value; }, next() { next++; }, close() {}, open() {}, review() {}, submit() {}, cancelReview() {}, reload() {} });
  try {
    view.render("idle"); button(root, "Connect").click(); assert.equal(connected, 1);
    assert.equal(root.querySelector("h1")?.textContent, P8_VIEW_LABELS.orders);
    view.render("ready", { orders: [row], nextCursor: cursor });
    assert.equal(root.querySelector("[role=status]")?.textContent, P8_STATE_MESSAGES.ready);
    assert.equal(root.querySelector("[role=status]")?.getAttribute("aria-live"), "polite");
    assert.equal(document.activeElement, root.querySelector("section"));
    assert.equal(root.querySelectorAll("th[scope=col]").length, 5); assert.match(root.querySelector("caption")!.textContent!, /read-only/);
    assert.ok(root.textContent!.includes(p8PaymentStatusLabel("awaiting_manual_check")));
    assert.ok(renderP8ReadOnlyPaymentStatus("awaiting_manual_check").includes(p8PaymentStatusLabel("awaiting_manual_check")));
    const input = root.querySelector("input")!; assert.equal(input.closest("label")?.textContent, "Search reference or primary mobile"); assert.equal(input.maxLength, 80); assert.equal(input.autocomplete, "off");
    input.value = "RF-QUERY";
    const event = new window.Event("submit", { bubbles: true, cancelable: true }); root.querySelector("form")!.dispatchEvent(event);
    assert.ok(event.defaultPrevented); assert.equal(query, "RF-QUERY"); button(root, "Next page").click(); assert.equal(next, 1);
    assert.equal(root.querySelector("a,img,script,[onclick]"), null);
    assert.doesNotMatch(root.textContent!, /Settings|Products|Confirm|Reject|Export|Login|demo|local|preview/u);
    view.render("loading"); assert.equal(root.querySelector("table,input"), null); assert.equal(root.querySelector("main")?.getAttribute("aria-busy"), "true");
    view.render("empty", { orders: [] }); assert.equal(root.querySelector("table"), null); assert.equal(button(root, "Next page"), undefined);
    view.destroy(); assert.equal(root.children.length, 0);
  } finally { window.close(); }
});

test("L5 Orders controller connects, searches and paginates by explicit bounded reads without accumulating pages", async () => {
  const { document, root, window } = dom(); const session = new Session();
  session.reply = async () => response([row], cursor);
  const controller = new AdminOrdersController(root, session);
  try {
    assert.equal(session.calls.length, 0); assert.equal(state(root), "idle");
    button(root, "Connect").click(); await turn(); assert.equal(state(root), "ready"); assert.equal(session.connects, 1);
    assert.deepEqual(session.calls[0], { kind: "orders", limit: 20 });
    assert.equal(root.querySelectorAll("tbody tr").length, 1);
    session.reply = async () => response([{ ...row, reference: "RF-NEXT-PAGE-0001" }]);
    button(root, "Next page").click(); await turn();
    assert.deepEqual(session.calls[1], { kind: "orders", limit: 20, cursor });
    assert.ok(!root.textContent!.includes(reference)); assert.equal(root.querySelectorAll("tbody tr").length, 1);
    const input = root.querySelector("input")!; input.value = "  RF-FILTER  ";
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await turn();
    assert.deepEqual(session.calls[2], { kind: "orders", limit: 20, query: "RF-FILTER" });
    button(root, "Refresh first page").click(); await turn();
    assert.deepEqual(session.calls[3], { kind: "orders", limit: 20, query: "RF-FILTER" });
    assert.equal(document.activeElement, root.querySelector("section")); assert.equal(session.connects, 1); assert.equal(window.location.search, ""); assert.equal(window.location.hash, "");
  } finally { controller.destroy(); window.close(); }
});

test("L5 Orders controller safely clears invalid filters, responses and denied/network states without automatic retry", async () => {
  for (const result of [response([{ ...row, totalPiastres: "SECRET" }]), { status: 401 }, { status: 403 }, { status: 409 }, { status: 500 }]) {
    const { root, window } = dom(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.connect(); const before = session.calls.length;
      await controller.search("x"); assert.equal(state(root), "invalid_search"); assert.equal(session.calls.length, before); assert.ok(!root.textContent!.includes(reference));
      assert.match(root.textContent!, /Search must be empty/); assert.equal(root.querySelector("input")?.value, "");
      session.reply = async () => result;
      await controller.refresh(); assert.equal(state(root), result.status === 401 || result.status === 403 ? "denied" : "error");
      assert.ok(!root.textContent!.includes(reference)); assert.ok(!root.textContent!.includes("SECRET")); assert.ok(session.closes > 0);
      assert.equal(session.calls.length, before + 1); await controller.refresh(); assert.equal(session.calls.length, before + 1);
    } finally { controller.destroy(); window.close(); }
  }
  const { root, window } = dom(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    session.connectReply = false; await controller.connect(); assert.equal(state(root), "denied"); assert.equal(session.calls.length, 0);
    session.connectReply = true; session.reply = async () => { throw new Error("SECRET database detail"); };
    await controller.connect(); assert.equal(state(root), "error"); assert.ok(!root.textContent!.includes("SECRET")); assert.equal(session.calls.length, 1);
  } finally { controller.destroy(); window.close(); }
});

test("L5 Orders busy guard, synchronous clear and generations suppress stale pending results", async () => {
  const { root, window } = dom(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.connect(); const pending = deferred<P8HttpResponse>(); session.reply = async () => await pending.promise;
    const refresh = controller.refresh(); assert.equal(state(root), "loading"); assert.ok(!root.textContent!.includes(reference));
    const extras = [controller.refresh(), controller.connect(), controller.search("RF-QUERY"), controller.next()];
    assert.equal(session.calls.length, 2); assert.equal(session.connects, 1); await Promise.all(extras);
    controller.clear(); assert.equal(state(root), "paused"); assert.ok(session.closes > 0);
    session.reply = async () => response([{ ...row, reference: "RF-FRESH-STATE-001" }]); await controller.connect();
    pending.resolve(response()); await refresh;
    assert.ok(!root.textContent!.includes(reference)); assert.ok(root.textContent!.includes("RF-FRESH-STATE-001")); assert.equal(state(root), "ready");
  } finally { controller.destroy(); window.close(); }
});

test("L5 Orders pagehide/visibility clearing survives pageshow, requires explicit reconnect and releases listeners on destroy", async () => {
  const { document, root, window } = dom(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.connect(); await controller.search("RF-FILTER");
    window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true }));
    assert.equal(state(root), "paused"); assert.ok(!root.textContent!.includes(reference)); assert.equal(root.querySelector("input,table"), null);
    assert.equal(Reflect.get(controller, "query"), undefined); assert.equal(Reflect.get(controller, "nextCursor"), undefined);
    const before = session.calls.length;
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })); assert.equal(state(root), "paused"); assert.equal(session.calls.length, before);
    await controller.connect(); assert.deepEqual(session.calls.at(-1), { kind: "orders", limit: 20 });
    Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new window.Event("visibilitychange"));
    assert.equal(state(root), "paused"); await controller.connect(); assert.equal(session.calls.length, before + 1);
    Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new window.Event("visibilitychange")); assert.equal(session.calls.length, before + 1);
    let removedPage = false; let removedVisibility = false;
    const removePage = window.removeEventListener.bind(window); const removeVisibility = document.removeEventListener.bind(document);
    window.removeEventListener = (...args: Parameters<typeof window.removeEventListener>) => { if (args[0] === "pagehide") removedPage = true; removePage(...args); };
    document.removeEventListener = (...args: Parameters<typeof document.removeEventListener>) => { if (args[0] === "visibilitychange") removedVisibility = true; removeVisibility(...args); };
    const detached = button(root, "Reconnect"); controller.destroy(); const closes = session.closes;
    assert.ok(removedPage); assert.ok(removedVisibility);
    detached.click(); await controller.connect(); await controller.refresh(); controller.clear();
    window.dispatchEvent(new window.Event("pagehide")); document.dispatchEvent(new window.Event("visibilitychange"));
    assert.equal(session.closes, closes); assert.equal(root.childNodes.length, 0); assert.equal(session.calls.length, before + 1);
  } finally { controller.destroy(); window.close(); }
});

test("L5 Orders rejects nonadvancing cursors without retaining the old page", async () => {
  const { root, window } = dom(); const session = new Session(); session.reply = async () => response([row], cursor);
  const controller = new AdminOrdersController(root, session);
  try { await controller.connect(); await controller.next(); assert.equal(state(root), "error"); assert.equal(root.querySelector("table"), null); assert.equal(session.calls.length, 2); }
  finally { controller.destroy(); window.close(); }
});

test("L5 Orders native DOM and real session compose signed Access/bootstrap/P5 list/search and denied privacy cleanup", async () => {
  const access = await createSyntheticAccessFixture(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { document, root, window } = dom(); let assertion = await access.issueAssertion(); let calls = 0;
  const session = new AdminSession({ readCookies: () => document.cookie, fetcher: async (path, init) => {
    calls++; const headers = new Headers(init.headers);
    assert.equal(headers.has("Cookie"), false); assert.equal(headers.has("Cf-Access-Jwt-Assertion"), false);
    headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion); if (document.cookie) headers.set("Cookie", document.cookie);
    const result = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers }));
    const cookie = result.headers.get("Set-Cookie"); if (cookie) document.cookie = cookie;
    return result;
  } });
  const controller = new AdminOrdersController(root, session);
  try {
    const order = await fixture.order("cod"); assert.equal(order.response.status, 201);
    await controller.connect(); assert.equal(state(root), "ready"); assert.ok(root.textContent!.includes(order.receipt.reference));
    assert.ok(root.textContent!.includes(p8PaymentStatusLabel("pay_on_delivery"))); assert.equal(root.querySelectorAll("tbody tr").length, 1);
    await controller.search("RF-NO-MATCH"); assert.equal(state(root), "empty"); assert.ok(!root.textContent!.includes(order.receipt.reference));
    await controller.search(order.receipt.reference); assert.equal(state(root), "ready");
    assertion = await access.issueAssertion({ email: "outsider@example.test" }); await controller.refresh();
    assert.equal(state(root), "denied"); assert.equal(root.querySelector("table,input"), null); assert.ok(!root.textContent!.includes(order.receipt.reference));
    const before = calls; await controller.next(); await controller.refresh(); assert.equal(calls, before);
    assert.equal(fixture.calls.get, 0); assert.equal(document.activeElement, root.querySelector("section"));
    assert.equal(await fixture.database.query("SELECT 1").then(() => true), true);
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
