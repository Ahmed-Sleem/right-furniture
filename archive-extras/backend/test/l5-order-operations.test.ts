import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { adminOrderDetail, adminOrderCommand } from "../src/admin/order-detail-model.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import { P5_ORDER_ACTIONS, isP5OrderActionAllowed, p5AllowedOrderActions, type P5OrderAction } from "../src/workflows/p5-order-policy.js";
import type { P8AdminCommand, P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { P8_ORDER_ACTION_LABELS } from "../src/workspace/p8-presentation.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";

const id = "00000000-0000-4000-8000-000000000001";
function dto() {
  return { id, revision: 0, reference: "RF-SYNTHETIC-ORDER-001", status: "new", paymentState: "pay_on_delivery" as const, totalPiastres: 100001,
    eventHistoryTruncated: false, allowedActions: ["order_contact", "order_cancel"] as P5OrderAction[], subtotalPiastres: 1, deliveryFeePiastres: 100000,
    contact: { name: '<img src=x onerror="SECRET()">', primaryMobile: "+201000000001", email: "synthetic@example.test", spareMobiles: [] as string[] },
    delivery: { governorateCity: "Synthetic city", district: "District", address: "Synthetic address", notes: null },
    lines: [{ productLabel: "Synthetic item", variantLabel: "Variant", unitPricePiastres: 1, quantity: 1 }], events: [{ type: "order_created", note: null, createdAt: "2026-11-29T12:00:00Z" }],
  };
}
function setup() {
  const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window;
  const root = window.document.getElementById("app")!; return { window, root };
}
const turn = async () => { await new Promise((resolve) => setImmediate(resolve)); };
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
function click(root: HTMLElement, label: string) { const button = [...root.querySelectorAll("button")].find((button) => button.textContent === label); assert.ok(button, label); button.click(); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
class Session implements AdminOrdersSession {
  async proof(): Promise<never> { throw new Error("This test does not request private proof"); }
  order = dto(); reads: P8AdminRead[] = []; commands: P8AdminCommand[] = []; closes = 0;
  state: AdminSessionState = { kind: "idle" };
  reply: (command: P8AdminCommand) => Promise<P8HttpResponse> = async () => ({ status: 200, data: { order: { paymentState: "paid", status: "completed" } } });
  async connect() { this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(command: P8AdminRead): Promise<P8HttpResponse> { this.reads.push(command); return { status: 200, data: command.kind === "orders" ? { orders: [this.order] } : { order: this.order } }; }
  async command(command: P8AdminCommand) { this.commands.push(command); return await this.reply(command); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}

test("L5 one P5 action policy covers lifecycle/payment matrix including prepaid guard and explicit COD collection", () => {
  for (const status of ["new", "contacted", "confirmed", "completed", "cancelled"]) for (const paymentMethod of ["cod", "instapay", "card"]) for (const paymentState of ["pay_on_delivery", "awaiting_manual_check", "paid"]) {
    const order = { status, paymentMethod, paymentState };
    const expected: P5OrderAction[] = [];
    if (status === "new") expected.push("order_contact");
    if (status === "contacted" && (paymentMethod === "cod" || paymentState === "paid")) expected.push("order_confirm");
    if (status === "confirmed" && (paymentMethod === "cod" || paymentState === "paid")) expected.push("order_complete");
    if (["new", "contacted", "confirmed"].includes(status)) expected.push("order_cancel");
    if (paymentMethod === "cod" && paymentState === "pay_on_delivery" && ["confirmed", "completed"].includes(status)) expected.push("cod_confirm_collected");
    assert.deepEqual(p5AllowedOrderActions(order), expected, JSON.stringify(order));
    for (const action of P5_ORDER_ACTIONS) assert.equal(isP5OrderActionAllowed(order, action), expected.includes(action));
  }
});

test("L5 detail projection bounds fields, strips actor/storage material and validates selected id and commands", () => {
  const raw = dto();
  const order = adminOrderDetail({ order: { ...raw, objectKey: "SECRET", events: [{ ...raw.events[0], actorId: "SECRET" }] }, token: "SECRET" }, id);
  assert.equal(JSON.stringify(order).includes("objectKey"), false); assert.equal(JSON.stringify(order.events).includes("actorId"), false);
  raw.contact.name = "changed"; assert.notEqual(order.contact.name, "changed");
  for (const value of [{ ...dto(), id: "bad" }, { ...dto(), revision: -1 }, { ...dto(), allowedActions: ["mark_paid"] }, { ...dto(), allowedActions: ["order_contact", "order_contact"] },
    { ...dto(), lines: Array(31).fill(dto().lines[0]) }, { ...dto(), events: Array(101).fill(dto().events[0]) }, { ...dto(), contact: { ...dto().contact, name: "x".repeat(4001) } }]) assert.throws(() => adminOrderDetail({ order: value }, id));
  assert.throws(() => adminOrderDetail({ order: dto() }, "00000000-0000-4000-8000-000000000002"));
  assert.throws(() => adminOrderCommand(order, "order_contact", "", false));
  assert.throws(() => adminOrderCommand(order, "order_complete", "", true));
  assert.throws(() => adminOrderCommand(order, "order_cancel", "", true));
  assert.throws(() => adminOrderCommand(order, "order_cancel", "<unsafe>", true));
  assert.throws(() => adminOrderCommand(order, "order_contact", "x".repeat(1001), true));
  assert.deepEqual(adminOrderCommand(order, "order_contact", "  Called customer  ", true), { kind: "order_contact", orderId: id, expectedRevision: 0, note: "Called customer" });
  assert.deepEqual(adminOrderCommand(order, "order_cancel", "Customer request", true), { kind: "order_cancel", orderId: id, expectedRevision: 0, reason: "Customer request" });
});

test("L5 detail native View/review/forms expose only server actions and keep untrusted contact text inert", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.connect(); click(root, `View ${session.order.reference}`); await turn();
    assert.equal(state(root), "detail"); assert.equal(root.querySelector("img,script,[onerror],a"), null);
    assert.ok(root.textContent!.includes(session.order.contact.name)); assert.equal(root.querySelectorAll("table").length, 3);
    assert.ok(root.textContent!.includes(P8_ORDER_ACTION_LABELS.order_contact));
    for (const action of ["order_confirm", "order_complete", "cod_confirm_collected"] as const) assert.ok(![...root.querySelectorAll("button")].some((button) => button.textContent === P8_ORDER_ACTION_LABELS[action]));
    click(root, "Record contact"); assert.equal(state(root), "review");
    assert.equal(window.document.activeElement, root.querySelector('[type="checkbox"]'));
    assert.ok(root.querySelector<HTMLInputElement>('[type="checkbox"]')!.required);
    assert.equal(root.querySelector("textarea")!.maxLength, 1000); assert.equal(root.querySelector("textarea")!.required, false);
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await turn();
    assert.equal(session.commands.length, 0); assert.match(root.textContent!, /Nothing was sent/);
    const detachedForm = root.querySelector("form")!;
    click(root, "Back to order"); assert.equal(state(root), "detail"); assert.equal(session.commands.length, 0);
    click(root, "Cancel order");
    detachedForm.querySelector<HTMLTextAreaElement>("textarea")!.value = "Stale valid note must not cancel a different review";
    detachedForm.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
    detachedForm.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await turn(); assert.equal(session.commands.length, 0);
    assert.equal(state(root), "review"); assert.equal(root.querySelector("textarea")!.required, true); assert.equal(root.querySelector("textarea")!.maxLength, 500);
    root.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await turn(); assert.equal(session.commands.length, 0);
    window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true })); assert.equal(state(root), "paused");
    assert.equal(root.querySelector("textarea,table"), null); assert.equal(Reflect.get(controller, "detailOrder"), undefined); assert.equal(Reflect.get(controller, "selectedId"), undefined);
  } finally { controller.destroy(); window.close(); }
});

test("L5 one explicit command clears old detail, suppresses duplicate/detached submits and reads fresh server detail", async () => {
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.connect(); await controller.open(id); controller.review("order_contact");
    const pending = deferred<P8HttpResponse>(); session.reply = async () => await pending.promise;
    const submit = controller.submit("Called", true);
    assert.equal(state(root), "loading"); assert.equal(root.querySelector("table,textarea"), null); assert.equal(Reflect.get(controller, "detailOrder"), undefined);
    await controller.submit("Called", true); controller.review("order_cancel"); await controller.open(id); assert.equal(session.commands.length, 1);
    session.order = { ...session.order, status: "contacted", revision: 1, allowedActions: ["order_confirm", "order_cancel"] };
    pending.resolve({ status: 200, data: { order: { status: "completed", paymentState: "paid" } } }); await submit;
    assert.equal(state(root), "detail"); assert.ok(root.textContent!.includes("contacted")); assert.ok(root.textContent!.includes("Payment due on delivery"));
    assert.deepEqual(session.commands[0], { kind: "order_contact", orderId: id, expectedRevision: 0, note: "Called" });
    assert.equal(session.reads.filter((read) => read.kind === "order").length, 2);
  } finally { controller.destroy(); window.close(); }
});

test("L5 conflict/validation invalidate actionable detail and require explicit reload, never mutation replay", async () => {
  for (const status of [409, 422]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.connect(); await controller.open(id); controller.review("order_contact"); session.reply = async () => ({ status });
      const before = session.reads.length; await controller.submit("", true);
      assert.equal(state(root), status === 409 ? "conflict" : "rejected"); assert.equal(root.querySelector("table,form"), null); assert.equal(Reflect.get(controller, "detailOrder"), undefined);
      await controller.submit("", true); assert.equal(session.commands.length, 1); assert.equal(session.reads.length, before);
      click(root, "Reload order"); await turn(); assert.equal(state(root), "detail"); assert.equal(session.reads.length, before + 1); assert.equal(session.commands.length, 1);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 uncertain/denied commands and late completion cannot retain or resurrect private order state", async () => {
  for (const status of [0, 500, 401, 403]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.connect(); await controller.open(id); controller.review("order_contact");
      session.reply = async () => { if (status === 0) throw new Error("SECRET upstream failure"); return { status }; };
      await controller.submit("", true); assert.equal(state(root), status === 401 || status === 403 ? "denied" : "uncertain");
      assert.equal(root.querySelector("table,textarea"), null); assert.equal(Reflect.get(controller, "selectedId"), undefined); assert.equal(Reflect.get(controller, "detailOrder"), undefined);
      assert.ok(!root.textContent!.includes("SECRET")); await controller.reload(); await controller.submit("", true); assert.equal(session.commands.length, 1); assert.ok(session.closes > 0);
    } finally { controller.destroy(); window.close(); }
  }
  const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await controller.connect(); await controller.open(id); controller.review("order_contact"); const late = deferred<P8HttpResponse>(); session.reply = async () => await late.promise;
    const submit = controller.submit("", true); controller.clear(); const before = session.reads.length;
    late.resolve({ status: 200 }); await submit; assert.equal(state(root), "paused"); assert.equal(session.reads.length, before); assert.equal(Reflect.get(controller, "selectedId"), undefined);
  } finally { controller.destroy(); window.close(); }
});

test("L5 detail read failures fail closed, including a successful write followed by an unreadable result", async () => {
  for (const readStatus of [0, 401, 403, 404, 500, 200]) for (const afterWrite of [false, true]) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await controller.connect(); await controller.open(id); controller.review("order_contact");
      session.read = async () => { if (readStatus === 0) throw new Error("SECRET transport"); return { status: readStatus, data: { order: { id: "SECRET" } } }; };
      if (afterWrite) await controller.submit("", true); else await controller.reload();
      assert.equal(state(root), readStatus === 401 || readStatus === 403 ? "denied" : afterWrite ? "uncertain" : "error");
      assert.equal(root.querySelector("table,form"), null); assert.equal(Reflect.get(controller, "detailOrder"), undefined); assert.equal(Reflect.get(controller, "selectedId"), undefined);
      assert.equal(session.commands.length, afterWrite ? 1 : 0); assert.ok(!root.textContent!.includes("SECRET"));
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 real native UI/session/P3/P5 operations preserve revisions, COD separation, prepaid work denial and cancel audit", async () => {
  const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window } = setup(); let writes = 0;
  const session = new AdminSession({ readCookies: () => window.document.cookie, fetcher: async (path, init) => {
    if (init.method === "POST") writes++;
    const headers = new Headers(init.headers); headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion);
    if (window.document.cookie) headers.set("Cookie", window.document.cookie);
    if (init.method === "POST") { headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`); headers.set("Sec-Fetch-Site", "same-origin"); }
    const response = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers }));
    const cookie = response.headers.get("Set-Cookie"); if (cookie) window.document.cookie = cookie;
    return response;
  } });
  const controller = new AdminOrdersController(root, session);
  try {
    const receipt = await fixture.order("cod"); assert.equal(receipt.response.status, 201);
    await controller.connect(); click(root, `View ${receipt.receipt.reference}`); const openDeadline = Date.now() + 5000;
    while (state(root) === "loading") { assert.ok(Date.now() < openDeadline); await new Promise((resolve) => setTimeout(resolve, 10)); }
    assert.equal(state(root), "detail");
    const orderId = Reflect.get(controller, "selectedId") as string;
    const perform = async (action: P5OrderAction, text = "") => {
      click(root, P8_ORDER_ACTION_LABELS[action]);
      root.querySelector<HTMLTextAreaElement>("textarea")!.value = text; root.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
      root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      const deadline = Date.now() + 5000;
      while (state(root) === "loading") { assert.ok(Date.now() < deadline); await new Promise((resolve) => setTimeout(resolve, 10)); }
      assert.equal(state(root), "detail");
    };
    await perform("order_contact", "Customer contacted"); await perform("order_confirm");
    let row = (await fixture.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders WHERE id=$1", [orderId])).rows[0]!;
    assert.deepEqual(row, { status: "confirmed", payment_state: "pay_on_delivery" });
    await perform("cod_confirm_collected", "Cash actually received");
    row = (await fixture.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders WHERE id=$1", [orderId])).rows[0]!;
    assert.deepEqual(row, { status: "confirmed", payment_state: "paid" }); await perform("order_complete"); assert.equal(writes, 4);
    assert.equal([...root.querySelectorAll("button")].some((button) => button.textContent === "Record COD collected"), false);
    const prepaid = await fixture.order("instapay", "synthetic-ui-prepaid-order-key-0000001"); assert.equal(prepaid.response.status, 201);
    const prepaidRow = (await fixture.database.query<{ id: string }>("SELECT id FROM orders WHERE public_reference=$1", [prepaid.receipt.reference])).rows[0]!;
    await controller.open(prepaidRow.id); await perform("order_contact");
    assert.ok(![...root.querySelectorAll("button")].some((button) => button.textContent === "Confirm order" || button.textContent === "Record COD collected"));
    const before = writes; controller.review("order_confirm"); await controller.submit("", true); assert.equal(writes, before);
    assert.equal((await session.command({ kind: "order_confirm", orderId: prepaidRow.id, expectedRevision: 1 })).status, 422);
    await perform("order_cancel", "Customer requested cancellation");
    const saved = (await fixture.database.query<{ status: string; payment_state: string }>("SELECT status,payment_state FROM orders WHERE id=$1", [prepaidRow.id])).rows[0]!;
    assert.deepEqual(saved, { status: "cancelled", payment_state: "awaiting_proof" });
    // More than a window must not make the order unavailable or silently claim full history.
    const detailBefore = await session.read({ kind: "order", orderId: prepaidRow.id });
    assert.equal((detailBefore.data as { order: { eventHistoryTruncated: boolean } }).order.eventHistoryTruncated, false);
    await fixture.database.query(`INSERT INTO order_events (id, order_id, event_type, request_id, safe_note, created_at)
      SELECT md5($2 || n::text)::uuid, $1::uuid, 'synthetic_window', 'synthetic-history', n::text,
      base.at + n * interval '1 second' FROM generate_series(1, 102) AS n
      CROSS JOIN (SELECT max(created_at) AS at FROM order_events WHERE order_id=$1) AS base`, [prepaidRow.id, randomUUID()]);
    await controller.reload(); assert.equal(state(root), "detail"); assert.match(root.textContent!, /Only the latest order history/);
    const detailAfter = adminOrderDetail((await session.read({ kind: "order", orderId: prepaidRow.id })).data, prepaidRow.id);
    assert.equal(detailAfter.eventHistoryTruncated, true); assert.equal(detailAfter.events.length, 100);
    assert.equal(detailAfter.events[0]!.note, "3"); assert.equal(detailAfter.events.at(-1)!.note, "102");
    const audit = await fixture.database.query<{ action: string }>("SELECT action FROM audit_events WHERE entity_id=$1", [prepaidRow.id]); assert.ok(audit.rows.some((row) => row.action === "order_cancelled"));
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
