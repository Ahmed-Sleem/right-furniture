/** Hidden native staff UI/session intents; synthetic session never substitutes for server authorization. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { AdminReceiptRecoveryController, RECEIPT_PHONE_PROCEDURE } from "../src/admin/receipt-recovery.js";
import type { AdminSessionState } from "../src/admin/session.js";
import type { P8AdminRead, P8AdminCommand, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { p8AdminReadRequest, p8AdminCommandRequest } from "../src/workspace/p8-admin-client.js";
import { parseTelegramStaffReceiptSnapshot, type TelegramStaffReceiptSnapshot } from "../src/workflows/telegram-receipt-staff-contract.js";
const id = "30000000-0000-7000-8000-000000000001", order = "20000000-0000-7000-8000-000000000001", supportCode = "ABCD-EFGH-JKMP";
function snapshot(): TelegramStaffReceiptSnapshot { return { attempt_id: id, order_id: order, reference: "RF-RECEIPT-STAFF-SYNTHETIC", revision: 7, order_status: "new", payment_state: "awaiting_proof", receipt_recorded: false, delivery_complete: false, delivery_in_flight: false, can_reconcile: false, can_authorize: true, history_truncated: true, history: [{ type: "instapay_receipt_recovery_authorized", note: "<img src=forbidden> is text only", created_at: "2026-11-29T12:00:00.000Z" }] }; }
class Session {
  state: AdminSessionState = { kind: "idle" }; reads: P8AdminRead[] = []; commands: P8AdminCommand[] = []; closes = 0; connects = 0;
  data: unknown = snapshot();
  readReply: (() => Promise<P8HttpResponse>) | undefined;
  reply: (command: P8AdminCommand) => Promise<P8HttpResponse> = async c => ({ status: 200, data: { payment_state: c.kind === "instapay_reconcile_receipt" ? "awaiting_manual_check" : "awaiting_proof", revision: c.expectedRevision + 1 } });
  async connect() { this.connects++; this.state = { kind: "ready", actor: { id: "synthetic-staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(c: P8AdminRead) { this.reads.push(c); return this.readReply ? await this.readReply() : { status: 200, data: this.data }; }
  async command(c: P8AdminCommand) { this.commands.push(c); return await this.reply(c); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}
const tick = () => setImmediate();
async function until(fn: () => boolean) { for (let i = 0; i < 100; i++) { if (fn()) return; await tick(); } assert.ok(fn(), "staff view settled"); }
function button(root: HTMLElement, label: string) { const b = [...root.querySelectorAll("button")].find(b => b.textContent === label); assert.ok(b, label); return b; }
function setup(session = new Session()) {
  const dom = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/#receipt", pretendToBeVisual: true }), root = dom.window.document.getElementById("app")!;
  const controller = new AdminReceiptRecoveryController(root, id, session), state = () => root.querySelector<HTMLElement>("main")?.dataset.rfState;
  const authorize = () => button(root, "Review phone-verified receipt access").click();
  const fill = () => { root.querySelector<HTMLInputElement>('[name="support_code"]')!.value = supportCode; root.querySelector<HTMLTextAreaElement>("textarea")!.value = "Established original phone contacted; receipt access requested"; for (const c of root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) c.checked = true; };
  const submit = () => root.querySelector("form")!.requestSubmit();
  return { dom, root, controller, session, state, authorize, fill, submit, close() { controller.destroy(); dom.window.close(); } };
}

test("staff receipt UI explicit read renders bounded text-only history and established-phone guest procedure with no unsupported action", async () => {
  const f = setup(); try {
    assert.equal(f.session.connects, 0); assert.equal(f.session.reads.length, 0); assert.match(f.root.textContent!, /Customers have no account or login/u);
    await f.controller.load(); assert.deepEqual(f.session.reads, [{ kind: "instapay_receipt_recovery", attemptId: id }]); assert.equal(f.state(), "ready"); assert.match(f.root.textContent!, /latest history window/u);
    assert.equal(f.root.querySelector("img,iframe,input[type=file],a[download]"), null); assert.match(f.root.textContent!, /<img src=forbidden>/u); assert.equal(f.root.querySelector("table caption")!.textContent, "Recent order and receipt history");
    assert.equal([...f.root.querySelectorAll("button")].some(b => b.textContent === "Review saved delivery reconciliation"), false);
    for (const phrase of ["guest checkout", "established original customer phone", "do not use a replacement number", "codes or a receipt image alone are not identity proof", "stop and refer to the shop owner", "actual received funds"]) assert.ok(RECEIPT_PHONE_PROCEDURE.join(" ").includes(phrase), phrase);
    assert.equal(f.root.querySelector('[role=status]')!.getAttribute("aria-live"), "polite"); assert.equal(f.dom.window.localStorage.length + f.dom.window.sessionStorage.length, 0);
  } finally { f.close(); }
});

test("staff receipt approval requires current code reason two independent acknowledgments and sends only the canonical revision-bound intent once", async () => {
  const f = setup(); try {
    await f.controller.load(); f.authorize(); assert.equal(f.root.querySelector('input[name="confirmed"]:checked'), null); f.submit(); assert.equal(f.session.commands.length, 0);
    f.fill(); const form = f.root.querySelector("form")!, code = form.querySelector<HTMLInputElement>('[name="support_code"]')!, reason = form.querySelector("textarea")!, check = form.querySelector<HTMLInputElement>('[name="duplicate_acknowledged"]')!;
    code.value = "bad"; f.submit(); assert.equal(f.session.commands.length, 0); assert.match(f.root.textContent!, /No action was sent/u);
    code.value = supportCode; check.checked = false; f.submit(); assert.equal(f.session.commands.length, 0); check.checked = true; f.submit(); form.requestSubmit(); await until(() => f.state() === "updated");
    assert.deepEqual(f.session.commands, [{ kind: "instapay_authorize_receipt_recovery", attemptId: id, expectedRevision: 7, supportCode, reason: "Established original phone contacted; receipt access requested", customerContactConfirmed: true, duplicateDeliveryAcknowledged: true }]);
    assert.equal(code.value, ""); assert.equal(reason.value, ""); assert.equal(check.checked, false); assert.equal(f.root.querySelector("form,table"), null); assert.match(f.root.textContent!, /Payment has not been confirmed/u); assert.equal(f.session.reads.length, 1);
  } finally { f.close(); }
});

test("staff receipt reconcile control uses complete saved evidence and cannot authorize recovery or mark paid", async () => {
  const session = new Session(); session.data = { ...snapshot(), payment_state: "proof_reserved", receipt_recorded: true, delivery_complete: true, can_reconcile: true, can_authorize: false };
  const f = setup(session); try {
    await f.controller.load(); assert.equal([...f.root.querySelectorAll("button")].some(b => b.textContent === "Review phone-verified receipt access"), false);
    button(f.root, "Review saved delivery reconciliation").click(); assert.equal(f.root.querySelector("textarea,input[name=support_code]"), null); f.submit(); assert.equal(session.commands.length, 0);
    f.root.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true; f.submit(); await until(() => f.state() === "updated"); assert.deepEqual(session.commands, [{ kind: "instapay_reconcile_receipt", attemptId: id, expectedRevision: 7 }]);
    assert.match(f.root.textContent!, /Payment has not been confirmed/u);
  } finally { f.close(); }
});

test("staff receipt conflict refusal denial and unknown outcomes clear sensitive forms and require explicit fresh history before another decision", async () => {
  for (const status of [409, 422, 401, 403, 500, 200, 0]) {
    const session = new Session(); session.reply = async () => { if (status === 0) throw Error("PRIVATE network"); return { status, data: { payment_state: "paid", revision: 99, capability: "SECRET" } }; };
    const f = setup(session); try {
      await f.controller.load(); f.authorize(); f.fill(); f.submit(); await until(() => !["ready", "loading"].includes(f.state()!));
      assert.equal(f.state(), status === 409 ? "conflict" : status === 422 ? "rejected" : [401, 403].includes(status) ? "denied" : "uncertain");
      assert.equal(f.root.querySelector("form,table,input"), null); assert.doesNotMatch(f.root.textContent!, /PRIVATE|SECRET|ABCD-EFGH/u); assert.equal(session.commands.length, 1); await tick(); assert.equal(session.reads.length, 1);
      session.data = { ...snapshot(), revision: 9 }; await f.controller.load(); f.authorize(); assert.equal(f.root.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked, false); assert.equal(f.root.querySelector<HTMLTextAreaElement>("textarea")!.value, "");
    } finally { f.close(); }
  }
});

test("staff receipt lifecycle clears pending reads writes and stale forms across hide pagehide route and detachment", async () => {
  for (const action of [false, true]) for (const event of ["hidden", "pagehide", "hashchange", "popstate", "detach"]) {
    const session = new Session(), f = setup(session); let release!: (r: P8HttpResponse) => void;
    try {
      let oldForm: HTMLFormElement | null = null;
      if (action) { await f.controller.load(); f.authorize(); f.fill(); oldForm = f.root.querySelector("form"); session.reply = () => new Promise(r => { release = r; }); f.submit(); }
      else { session.readReply = () => new Promise(r => { release = r; }); void f.controller.load(); await until(() => session.reads.length === 1); }
      const closes = session.closes;
      if (event === "hidden") { Object.defineProperty(f.dom.window.document, "hidden", { configurable: true, value: true }); f.dom.window.document.dispatchEvent(new f.dom.window.Event("visibilitychange")); }
      else if (event === "detach") f.root.querySelector("main")!.remove();
      else { if (event === "hashchange" || event === "popstate") f.dom.window.history.pushState({}, "", "#other"); f.dom.window.dispatchEvent(new f.dom.window.Event(event)); }
      await tick(); assert.ok(session.closes > closes); assert.equal(f.root.querySelector("form,table,input"), null); oldForm?.requestSubmit();
      release({ status: 200, data: action ? { payment_state: "awaiting_proof", revision: 8 } : snapshot() }); await tick(); await tick(); assert.notEqual(f.state(), "ready"); assert.notEqual(f.state(), "updated"); assert.equal(session.commands.length, action ? 1 : 0);
    } finally { f.close(); }
  }
});

test("staff receipt malformed mismatched forbidden snapshots and roots fail closed before displaying data", async () => {
  for (const data of [{ ...snapshot(), capability: "SECRET" }, { ...snapshot(), attempt_id: order }, { ...snapshot(), delivery_in_flight: true }, { ...snapshot(), payment_state: "paid", can_authorize: true }, { ...snapshot(), receipt_recorded: true }, { ...snapshot(), payment_state: "rejected" }, { ...snapshot(), revision: Number.MAX_SAFE_INTEGER }]) {
    const session = new Session(); session.data = data; const f = setup(session); try { await f.controller.load(); assert.equal(f.state(), "error"); assert.equal(f.root.querySelector("table,form"), null); assert.doesNotMatch(f.root.textContent!, /SECRET/u); } finally { f.close(); }
  }
  const f = setup(); try { assert.throws(() => new AdminReceiptRecoveryController(f.root, id, f.session)); assert.throws(() => new AdminReceiptRecoveryController(f.dom.window.document.createElement("div"), id, f.session)); f.controller.destroy(); assert.equal(f.root.children.length, 0); assert.throws(() => new AdminReceiptRecoveryController(f.root, id, f.session)); } finally { f.close(); }
});

test("staff receipt P8 codecs use exact established protected endpoints CSRF and shared consent validation, never credentials or public lookup", () => {
  const csrf = "s".repeat(32), read = p8AdminReadRequest({ kind: "instapay_receipt_recovery", attemptId: id }); assert.equal(read.path, `/api/v1/admin/instapay/attempts/${id}/receipt-recovery`); assert.equal(read.method, "GET");
  const command = { kind: "instapay_authorize_receipt_recovery", attemptId: id, expectedRevision: 7, supportCode, reason: "Original phone verified", customerContactConfirmed: true, duplicateDeliveryAcknowledged: true } as const;
  const input = p8AdminCommandRequest(command, { csrfToken: csrf }); assert.equal(input.path, `/api/v1/admin/instapay/attempts/${id}/authorize-recovery-handoff`); assert.equal(input.headers["X-RF-CSRF"], csrf); assert.equal(input.method, "POST"); assert.deepEqual(input.body, { expected_revision: 7, support_code: supportCode, reason: command.reason, customer_contact_confirmed: true, duplicate_delivery_acknowledged: true });
  const reconciliation = p8AdminCommandRequest({ kind: "instapay_reconcile_receipt", attemptId: id, expectedRevision: 7 }, { csrfToken: csrf }); assert.equal(reconciliation.path, `/api/v1/admin/instapay/attempts/${id}/reconcile-receipt`); assert.deepEqual(reconciliation.body, { expected_revision: 7 });
  for (const bad of [{ supportCode: "bad" }, { customerContactConfirmed: false }, { duplicateDeliveryAcknowledged: false }, { reason: "" }, { expectedRevision: -1 }]) assert.throws(() => p8AdminCommandRequest({ ...command, ...bad } as typeof command, { csrfToken: csrf }));
  assert.throws(() => p8AdminCommandRequest(command, { csrfToken: "" })); assert.throws(() => p8AdminReadRequest({ kind: "instapay_receipt_recovery", attemptId: "../public" })); assert.throws(() => parseTelegramStaffReceiptSnapshot({ ...snapshot(), can_reconcile: true }, id));
});
