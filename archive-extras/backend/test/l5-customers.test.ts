import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { adminCustomerDetail, adminCustomersPage } from "../src/admin/customers-model.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import type { P8AdminCommand, P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p5OrderBody, p5PublicRequest, p5QuoteBody } from "./support/p5-fixtures.js";

const id = "00000000-0000-4000-8000-000000000001";
const orderId = "00000000-0000-4000-8000-000000000002";
const summary = () => ({ id, primaryMobile: "+201000000001", latestName: '<img src=x onerror="SECRET()">', latestEmail: null, lastActivityAt: "2026-11-29T12:00:00Z" });
const order = { id: orderId, reference: "RF-SYNTHETIC-ORDER-001", revision: 0, status: "new", paymentState: "pay_on_delivery", totalPiastres: 100001 };
const detail = () => ({ ...summary(), orders: [order], consultations: [{ id: orderId, reference: "SYNTHETIC-CONSULTATION", lifecycle: "new", createdAt: "2026-11-29T12:00:00Z" }] });
const page = (next_cursor?: string): P8HttpResponse => ({ status: 200, data: { customers: [summary()], ...(next_cursor === undefined ? {} : { next_cursor }) } });
function setup() { const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window; return { window, root: window.document.getElementById("app")! }; }
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
function click(root: HTMLElement, label: string) { const button = [...root.querySelectorAll("button")].find((item) => item.textContent === label); assert.ok(button, label); button.click(); }
async function waitFor(done: () => boolean) { const deadline = Date.now() + 5000; while (!done()) { assert.ok(Date.now() < deadline, "UI completion deadline"); await new Promise((resolve) => setTimeout(resolve, 10)); } }
class Session implements AdminOrdersSession {
  async proof(): Promise<never> { throw new Error("This test does not request private proof"); }
  reads: P8AdminRead[] = []; writes: P8AdminCommand[] = []; connects = 0; closes = 0;
  state: AdminSessionState = { kind: "idle" };
  reply: (read: P8AdminRead) => Promise<P8HttpResponse> = async (read) => read.kind === "customer" ? { status: 200, data: { customer: detail() } } : read.kind === "customers" ? page() : { status: 200, data: { orders: [] } };
  async connect() { this.connects++; this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(read: P8AdminRead) { this.reads.push(read); return await this.reply(read); }
  async command(command: P8AdminCommand): Promise<P8HttpResponse> { this.writes.push(command); throw new Error("Customer screen must not write"); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}

test("L5 customer display models enforce finite allowlists, normalized identity, dates, selected id and histories", () => {
  const raw = { ...detail(), objectKey: "SECRET", actor: "SECRET", orders: [{ ...order, contact: { name: "SECRET" } }] };
  const parsed = adminCustomerDetail({ customer: raw, token: "SECRET" }, id);
  assert.deepEqual(parsed, detail()); assert.ok(!JSON.stringify(parsed).includes("objectKey"));
  raw.orders[0]!.reference = "CHANGED"; assert.notEqual(parsed.orders[0]!.reference, "CHANGED");
  assert.deepEqual(adminCustomersPage({ customers: [{ ...summary(), objectKey: "SECRET" }], next_cursor: "synthetic_cursor_00001", secret: true }), { customers: [summary()], nextCursor: "synthetic_cursor_00001" });
  for (const customer of [{ ...detail(), id: "bad" }, { ...detail(), primaryMobile: "01000000001" }, { ...detail(), lastActivityAt: "2026-02-30T00:00:00Z" }, { ...detail(), latestName: "x".repeat(4001) }, { ...detail(), orders: Array(101).fill(order) }, { ...detail(), consultations: Array(101).fill(detail().consultations[0]) }]) assert.throws(() => adminCustomerDetail({ customer }, id));
  assert.throws(() => adminCustomerDetail({ customer: detail() }, orderId));
  for (const value of [{ customers: Array(21).fill(summary()) }, { customers: [], next_cursor: "synthetic_cursor_00001" }, { customers: [summary()], next_cursor: "bad cursor" }, { orders: [] }]) assert.throws(() => adminCustomersPage(value));
});

test("L5 customer native section/list/search/pagination/detail/navigation share one session and clear old private data", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("customers"); assert.equal(session.reads.length, 0); assert.equal(session.connects, 0); assert.equal(state(root), "idle");
    assert.equal(root.querySelector("h1")!.textContent, "Customers"); assert.equal(root.querySelectorAll('nav [aria-current="true"]').length, 1); assert.equal(root.querySelector('nav [aria-current="true"]')!.textContent, "Customers");
    await controller.connect(); assert.deepEqual(session.reads[0], { kind: "customers", limit: 20 });
    assert.equal(root.querySelectorAll("tbody tr").length, 1); assert.equal(root.querySelector("img,script,[onerror],a"), null); assert.ok(root.textContent!.includes(summary().latestName));
    assert.equal(root.querySelector("input")!.closest("label")!.textContent, "Search name or primary mobile");
    assert.equal(window.document.activeElement, root.querySelector("section"));
    const oldViewButton = [...root.querySelectorAll("button")].find((button) => button.textContent!.startsWith("View customer"))!;
    session.reply = async () => page("synthetic_cursor_00001");
    await controller.search("  Customer name  "); assert.deepEqual(session.reads.at(-1), { kind: "customers", limit: 20, query: "Customer name" });
    session.reply = async () => page(); click(root, "Next page"); await waitFor(() => state(root) === "ready");
    assert.deepEqual(session.reads.at(-1), { kind: "customers", limit: 20, query: "Customer name", cursor: "synthetic_cursor_00001" }); assert.equal(root.querySelectorAll("tbody tr").length, 1);
    const detachedSearch = root.querySelector("form")!;
    session.reply = async () => ({ status: 200, data: { customer: detail() } });
    click(root, `View customer ${summary().primaryMobile}`); await waitFor(() => state(root) === "customer_detail");
    const readsBeforeStale = session.reads.length; oldViewButton.click();
    detachedSearch.querySelector("input")!.value = "Valid stale query";
    detachedSearch.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setImmediate(resolve)); assert.equal(session.reads.length, readsBeforeStale); assert.equal(state(root), "customer_detail");
    assert.equal(root.querySelectorAll("table").length, 3); assert.ok(root.textContent!.includes("up to 100")); assert.match(root.textContent!, /convenience values/);
    assert.doesNotMatch(root.textContent!, /Edit|Delete|Export|Settings|Submit:|Confirm order|Reject/);
    assert.equal(root.querySelector("img,script,textarea,input,a"), null);
    await controller.submit("not a command", true); assert.equal(session.writes.length, 0);
    session.reply = async () => ({ status: 200, data: { customers: [] } }); click(root, "Back to customers"); await waitFor(() => state(root) === "empty"); assert.equal(root.querySelector("table"), null);
    session.reply = async () => ({ status: 200, data: { orders: [] } });
    await controller.selectSection("orders"); assert.equal(state(root), "empty"); assert.deepEqual(session.reads.at(-1), { kind: "orders", limit: 20 }); assert.equal(root.querySelector("h1")!.textContent, "Orders"); assert.equal(session.connects, 1); assert.equal(session.writes.length, 0);
  } finally { controller.destroy(); window.close(); }
});

test("L5 customer failed/denied/malformed list and detail reads clear PII and never retry silently", async () => {
  for (const status of [0, 401, 403, 404, 500, 200]) for (const isDetail of [false, true]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.selectSection("customers"); await controller.connect(); await controller.openCustomer(id);
      session.reply = async () => { if (status === 0) throw new Error("SECRET upstream"); return { status, data: { customer: { id: "bad" }, customers: [{ id: "bad" }] } }; };
      const before = session.reads.length;
      if (isDetail) await controller.reload(); else await controller.refresh();
      assert.equal(state(root), status === 401 || status === 403 ? "denied" : "error"); assert.equal(session.reads.length, before + 1);
      assert.equal(root.querySelector("table,input,textarea"), null); assert.ok(!root.textContent!.includes(summary().primaryMobile)); assert.ok(!root.textContent!.includes("SECRET"));
      assert.equal(Reflect.get(controller, "selectedId"), undefined); assert.equal(session.writes.length, 0); assert.ok(session.closes > 0);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 customer invalid filters/nonadvancing cursors/busy generations and hide clearing cannot resurrect records", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.selectSection("customers"); await controller.connect(); await controller.openCustomer(id);
    const before = session.reads.length; await controller.search("<bad>"); assert.equal(state(root), "invalid_search"); assert.equal(session.reads.length, before); assert.equal(Reflect.get(controller, "selectedId"), undefined); assert.equal(root.querySelector("table"), null);
    session.reply = async () => page("synthetic_cursor_00001"); await controller.refresh(); await controller.next(); assert.equal(state(root), "error"); assert.equal(root.querySelector("table"), null);
    session.reply = async () => page(); await controller.connect();
    let resolve!: (response: P8HttpResponse) => void; session.reply = async () => await new Promise((done) => { resolve = done; });
    const pending = controller.openCustomer(id); assert.equal(state(root), "loading"); assert.equal(root.querySelector("table,input"), null);
    assert.ok([...root.querySelectorAll<HTMLButtonElement>("nav button")].every((button) => button.disabled));
    const count = session.reads.length; await controller.selectSection("orders"); await controller.refresh(); assert.equal(session.reads.length, count);
    window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true })); resolve({ status: 200, data: { customer: detail() } }); await pending;
    assert.equal(state(root), "paused"); assert.equal(root.querySelector("table,input"), null); assert.equal(Reflect.get(controller, "selectedId"), undefined);
    window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })); assert.equal(session.reads.length, count);
    await controller.selectSection("orders"); assert.equal(state(root), "idle"); assert.equal(session.reads.length, count);
  } finally { controller.destroy(); window.close(); }
});

test("L5 customer real signed native session preserves phone identity and order snapshots through changed convenience fields", async () => {
  const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window } = setup(); const host = TEST_ADMIN_SECURITY_INPUT.expectedAdminHost; let writes = 0;
  const session = new AdminSession({ readCookies: () => window.document.cookie, fetcher: async (path, init) => {
    if (init.method === "POST") writes++;
    const headers = new Headers(init.headers); headers.set("Host", host); headers.set("Cf-Access-Jwt-Assertion", assertion);
    if (window.document.cookie) headers.set("Cookie", window.document.cookie);
    const response = await fixture.handler(new Request(`https://${host}${path}`, { ...init, headers }));
    const cookie = response.headers.get("Set-Cookie"); if (cookie) window.document.cookie = cookie; return response;
  } });
  const controller = new AdminOrdersController(root, session);
  try {
    const first = await fixture.order("cod"); assert.equal(first.response.status, 201);
    fixture.advance();
    const quote = await fixture.handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody())); const quoteData = await quote.json() as { data: { quote_token: string } };
    const second = await fixture.handler(p5PublicRequest("/api/v1/public/orders", p5OrderBody(quoteData.data.quote_token, { payment_method: "cod", name: "Changed Synthetic Name", email: "changed@synthetic.test", address: "Changed synthetic delivery address" }), { headers: { Host: "www.synthetic-shop.test", Origin: "https://www.synthetic-shop.test", "Content-Type": "application/json", "Idempotency-Key": "synthetic-customer-second-order-key-00001" } }));
    assert.equal(second.status, 201);
    assert.equal((await fixture.database.query<{ count: number }>("SELECT count(*)::int AS count FROM customers")).rows[0]!.count, 1);
    await controller.selectSection("customers"); await controller.connect(); assert.equal(state(root), "ready"); assert.match(root.textContent!, /Changed Synthetic Name/);
    const customer = (await fixture.database.query<{ id: string; primary_mobile_e164: string }>("SELECT id, primary_mobile_e164 FROM customers")).rows[0]!;
    await controller.search(customer.primary_mobile_e164); assert.equal(root.querySelectorAll("tbody tr").length, 1);
    click(root, `View customer ${customer.primary_mobile_e164}`); await waitFor(() => state(root) === "customer_detail");
    assert.match(root.textContent!, /changed@synthetic.test/); assert.equal(root.querySelectorAll("table")[1]!.querySelectorAll("tbody tr").length, 2);
    click(root, `View ${first.receipt.reference}`); await waitFor(() => state(root) === "detail");
    assert.equal(root.querySelector("h1")!.textContent, "Orders"); assert.ok(root.textContent!.includes(first.body.name as string)); assert.ok(!root.textContent!.includes("Changed Synthetic Name"));
    // Leaving an active order review must invalidate even a valid detached form.
    click(root, "Record contact"); const staleForm = root.querySelector("form")!; staleForm.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
    await controller.selectSection("customers");
    assert.equal(Reflect.get(controller, "detailOrder"), undefined); assert.equal(Reflect.get(controller, "selectedAction"), undefined);
    await controller.submit("Stale direct submit must not send", true);
    staleForm.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await new Promise((resolve) => setImmediate(resolve)); assert.equal(writes, 0);
    await controller.openCustomer(customer.id); assertion = await access.issueAssertion({ email: "outsider@example.test" });
    click(root, "Reload customer"); await waitFor(() => state(root) === "denied"); assert.equal(root.querySelector("table,input"), null); assert.ok(!root.textContent!.includes(customer.primary_mobile_e164));
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
