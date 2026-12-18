/** Synthetic protected decisions, not real-bank matching or operational browser evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { adminInstapayAttempt, adminInstapayCommand } from "../src/admin/instapay-model.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import type { P8AdminRead, P8AdminCommand, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { p8AdminCommandRequest } from "../src/workspace/p8-admin-client.js";
import { P8_INSTAPAY_ACTION_LABELS as labels } from "../src/workspace/p8-presentation.js";
import { ADMIN_CSRF_HEADER, readAdminCsrfCookie } from "../src/security/admin-contract.js";
import { P6_REJECTION_REASON_MAX } from "../src/workflows/p6-validation.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";
const id = "30000000-0000-7000-8000-000000000001";
const other = "30000000-0000-7000-8000-000000000002";
const row = () => ({ attempt_id: id, order_id: other, reference: "RF-DECISION-SYNTHETIC", order_status: "new", revision: 7, transfer_code: "RF-EXACT+A/1", expected_amount_piastres: 3590000, currency: "EGP", payment_state: "awaiting_manual_check", created_at: "2027-04-15T09:00:00.123456Z", has_proof: true, can_confirm: true, can_reject: true });
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
const tick = async () => { await new Promise((resolve) => setImmediate(resolve)); };
function button(root: HTMLElement, label: string) { const found = [...root.querySelectorAll("button")].find((button) => button.textContent === label); assert.ok(found, label); return found; }
function setup() {
  const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window;
  const root = window.document.getElementById("app")!; const active = new Set<string>(); let serial = 0;
  window.URL.createObjectURL = () => { const url = `blob:${window.location.origin}/${++serial}`; active.add(url); return url; };
  window.URL.revokeObjectURL = (url: string) => { assert.equal(root.querySelector("img"), null); assert.ok(active.delete(url)); };
  return { root, window, active };
}
class Session implements AdminOrdersSession {
  state: AdminSessionState = { kind: "idle" }; reads: P8AdminRead[] = []; commands: P8AdminCommand[] = []; proofs = 0; closes = 0;
  attempt: Record<string, unknown> = row();
  reply: () => Promise<P8HttpResponse> = async () => ({ status: 200, data: { payment_state: "paid", revision: 8 } });
  readReply: (input: P8AdminRead) => Promise<P8HttpResponse> = async (input) => ({ status: 200, data: input.kind === "instapay_attempt" ? this.attempt : [] });
  async connect() { this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(input: P8AdminRead) { this.reads.push(input); return await this.readReply(input); }
  async command(input: P8AdminCommand) { this.commands.push(input); return await this.reply(); }
  async proof() { this.proofs++; return { status: 200, image: new Blob([p6Png() as Uint8Array<ArrayBuffer>], { type: "image/png" }) }; }
  close() { this.closes++; this.state = { kind: "closed" }; }
}
async function detail(controller: AdminOrdersController) { await controller.selectSection("instapay"); await controller.connect(); await controller.openAttempt(id); }

test("L5 decisions validate server flags and explicit bounded intents using P6/P8 authority", () => {
  for (const confirm of [false, true]) for (const reject of [false, true]) {
    const input = { ...row(), can_confirm: confirm, can_reject: reject, object_key: "SECRET", proof_path: "SECRET" };
    const detail = adminInstapayAttempt(input, id);
    assert.deepEqual(detail.allowedActions, [...(confirm ? ["instapay_confirm"] : []), ...(reject ? ["instapay_reject"] : [])]);
    assert.ok(!JSON.stringify(detail).includes("SECRET")); assert.ok(!("can_confirm" in detail));
  }
  for (const flags of [{ can_confirm: undefined }, { can_reject: "true" }]) assert.throws(() => adminInstapayAttempt({ ...row(), ...flags }, id));
  const detail = adminInstapayAttempt(row(), id);
  assert.throws(() => adminInstapayCommand(adminInstapayAttempt({ ...row(), transfer_code: null }, id), "instapay_confirm", "ignored", true), /missing transfer code/u);
  assert.throws(() => adminInstapayCommand(adminInstapayAttempt({ ...row(), expected_amount_piastres: 0 }, id), "instapay_confirm", "ignored", true));
  for (const kind of ["instapay_confirm", "instapay_reject"] as const) {
    assert.throws(() => adminInstapayCommand(detail, kind, "Reason", false));
    assert.throws(() => adminInstapayCommand({ ...detail, allowedActions: [] }, kind, "Reason", true));
    assert.throws(() => adminInstapayCommand({ ...detail, revision: Number.MAX_SAFE_INTEGER + 1 }, kind, "Reason", true));
  }
  assert.deepEqual(adminInstapayCommand(detail, "instapay_confirm", "ignored", true), { kind: "instapay_confirm", attemptId: id, expectedRevision: 7, externalMatchConfirmed: true, transferCode: "RF-EXACT+A/1", amountPiastres: 3590000 });
  const command = adminInstapayCommand(detail, "instapay_reject", "  Cafe\u0301 unmatched  ", true);
  assert.deepEqual(command, { kind: "instapay_reject", attemptId: id, expectedRevision: 7, reason: "Café unmatched" });
  const request = p8AdminCommandRequest(command, { csrfToken: "a".repeat(43) });
  assert.equal(request.path, `/api/v1/admin/instapay/attempts/${id}/reject`); assert.equal(request.method, "POST");
  assert.deepEqual(request.body, { expected_revision: 7, rejection_reason: "Café unmatched" });
  for (const reason of ["", " ", "<img>", "x\u0000y", "x".repeat(P6_REJECTION_REASON_MAX + 1)]) {
    assert.throws(() => adminInstapayCommand(detail, "instapay_reject", reason, true));
    assert.throws(() => p8AdminCommandRequest({ kind: "instapay_reject", attemptId: id, expectedRevision: 7, reason }, { csrfToken: "a".repeat(43) }));
  }
  assert.equal((adminInstapayCommand(detail, "instapay_reject", "x".repeat(P6_REJECTION_REASON_MAX), true) as { reason: string }).reason.length, P6_REJECTION_REASON_MAX);
});

test("L5 decisions show only eligible native reviews, external code/amount acknowledgment, safe reason and proof retirement", async () => {
  const { root, window, active } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await detail(controller); await controller.showProof(); assert.equal(active.size, 1);
    const retiredProof = button(root, "Hide private proof");
    button(root, labels.instapay_confirm).click(); assert.equal(state(root), "review"); assert.equal(active.size, 0); assert.equal(root.querySelector("img,textarea"), null);
    assert.match(root.textContent!, /external collected-payment records.*RF-EXACT\+A\/1.*EGP 35900\.00/); assert.match(root.textContent!, /screenshot is not a payment match/);
    const check = root.querySelector<HTMLInputElement>('[name="confirmed"]')!;
    assert.equal(check.required, true); assert.equal(check.checked, false); assert.equal(window.document.activeElement, check);
    assert.match(check.parentElement!.textContent!, /external collected-payment records.*RF-EXACT\+A\/1.*EGP 35900\.00 match/);
    await controller.showProof(); retiredProof.click(); assert.equal(session.proofs, 1); assert.equal(state(root), "review");
    root.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await tick();
    assert.equal(session.commands.length, 0); assert.match(root.textContent!, /Nothing was sent/);
    const detached = root.querySelector("form")!; button(root, "Back to attempt").click();
    // Old checked form must not submit a newly selected action after cancel/review.
    button(root, labels.instapay_confirm).click();
    detached.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true; detached.dispatchEvent(new window.Event("submit")); await tick(); assert.equal(session.commands.length, 0);
    button(root, "Back to attempt").click(); button(root, labels.instapay_reject).click(); const reason = root.querySelector("textarea")!;
    assert.equal(reason.required, true); assert.equal(reason.maxLength, P6_REJECTION_REASON_MAX); assert.match(root.textContent!, /no bank-account/);
    for (const value of ["", "<script>bad</script>", "x".repeat(501)]) { await controller.submit(value, true); assert.equal(session.commands.length, 0); assert.equal(root.querySelector("script"), null); }
    for (const flags of [{ can_confirm: false, can_reject: false }, { transfer_code: null, can_confirm: false, can_reject: true }]) {
      session.attempt = { ...row(), ...flags }; await controller.reload();
      assert.ok(![...root.querySelectorAll("button")].some((b) => b.textContent === labels.instapay_confirm));
      controller.review("instapay_confirm"); assert.equal(state(root), "attempt_detail");
      assert.equal([...root.querySelectorAll("button")].some((b) => b.textContent === labels.instapay_reject), flags.can_reject);
    }
    session.attempt = { ...row(), transfer_code: "<img-onerror=BAD>" }; await controller.reload(); controller.review("instapay_confirm");
    assert.equal(root.querySelector("img"), null); assert.ok(root.textContent!.includes("<img-onerror=BAD>"));
    assert.equal(window.localStorage.length + window.sessionStorage.length, 0); assert.equal(window.location.search + window.location.hash, "");
  } finally { controller.destroy(); window.close(); }
});

test("L5 decisions share one busy write and authoritative selected-attempt reload, never acknowledgment projection or replay", async () => {
  for (const kind of ["instapay_confirm", "instapay_reject"] as const) {
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await detail(controller); controller.review(kind); const form = root.querySelector("form")!;
      let resolve!: (result: P8HttpResponse) => void; session.reply = async () => await new Promise((done) => { resolve = done; });
      const before = session.reads.length; const pending = controller.submit("  Unmatched  ", true);
      assert.equal(state(root), "loading"); assert.equal(root.querySelector("table,form,img"), null); assert.equal(Reflect.get(controller, "detailAttempt"), undefined); assert.equal(Reflect.get(controller, "selectedAction"), undefined);
      await controller.submit("Unmatched", true); controller.review("instapay_reject"); controller.cancelReview(); await controller.openAttempt(other); await controller.selectSection("orders"); await controller.showProof();
      form.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true; form.dispatchEvent(new window.Event("submit")); assert.equal(session.commands.length, 1);
      assert.equal(root.querySelector('nav [aria-current="true"]')!.textContent, "InstaPay review"); assert.equal(session.reads.length, before);
      session.attempt = { ...row(), payment_state: kind === "instapay_confirm" ? "paid" : "rejected", revision: 8, can_confirm: false, can_reject: false };
      resolve({ status: 200, data: { payment_state: "FAKE-REPLY", revision: 900 } }); await pending;
      assert.equal(state(root), "attempt_detail"); assert.equal(session.reads.length, before + 1); assert.deepEqual(session.reads.at(-1), { kind: "instapay_attempt", attemptId: id });
      assert.ok(!root.textContent!.includes("FAKE-REPLY")); assert.equal(root.querySelector("form"), null); assert.deepEqual(Reflect.get(controller, "detailAttempt").allowedActions, []);
      assert.deepEqual(session.commands[0], kind === "instapay_confirm" ? { kind, attemptId: id, expectedRevision: 7, externalMatchConfirmed: true, transferCode: "RF-EXACT+A/1", amountPiastres: 3590000 } : { kind, attemptId: id, expectedRevision: 7, reason: "Unmatched" });
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 decisions conflict/422 require explicit attempt reload; denied/unknown/unreadable outcomes clear and never replay", async () => {
  for (const afterWrite of [false, true]) for (const status of [0, 401, 403, 409, 422, 500, 200]) {
    if (!afterWrite && status === 200) continue;
    const { root, window } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await detail(controller); controller.review("instapay_reject");
      const reply = async () => { if (status === 0) throw new Error("SECRET"); return { status, data: { ...row(), attempt_id: other } }; };
      if (afterWrite) session.readReply = reply; else session.reply = reply;
      const count = session.reads.length; await controller.submit("Unmatched", true);
      const recoverable = !afterWrite && [409, 422].includes(status);
      assert.equal(state(root), [401, 403].includes(status) ? "denied" : recoverable ? status === 409 ? "conflict" : "rejected" : "uncertain");
      assert.equal(root.querySelector("form,img,table"), null); assert.equal(Reflect.get(controller, "detailAttempt"), undefined); assert.equal(Reflect.get(controller, "selectedAction"), undefined); assert.ok(!root.textContent!.includes("SECRET"));
      await controller.submit("Unmatched", true); await tick(); assert.equal(session.commands.length, 1); assert.equal(session.reads.length, count + Number(afterWrite));
      session.readReply = async () => ({ status: 200, data: row() });
      if (recoverable) { assert.ok(button(root, "Back to InstaPay queue")); button(root, "Reload attempt").click(); await tick(); assert.equal(state(root), "attempt_detail"); }
      else { assert.equal(Reflect.get(controller, "selectedId"), undefined); assert.ok(session.closes > 0); }
      assert.equal(session.commands.length, 1);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 decisions privacy/navigation retire review and pending-write generations without restoring late state", async () => {
  for (const phase of ["review", "write", "read"]) for (const event of ["clear", "hide", "pagehide", "destroy", ...(phase === "review" ? ["section", "refresh", "reload"] : [])]) {
    const { root, window, active } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await detail(controller); await controller.showProof(); controller.review("instapay_reject"); const form = root.querySelector("form")!;
      root.querySelector("textarea")!.value = "PRIVATE REASON"; root.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true;
      assert.equal(active.size, 0); let resolve!: (result: P8HttpResponse) => void;
      if (phase === "write") session.reply = async () => await new Promise((done) => { resolve = done; });
      if (phase === "read") session.readReply = async () => await new Promise((done) => { resolve = done; });
      const pending = phase !== "review" ? controller.submit("PRIVATE REASON", true) : undefined;
      if (phase === "read") await tick();
      if (event === "clear") controller.clear(); else if (event === "hide") { Object.defineProperty(window.document, "hidden", { configurable: true, value: true }); window.document.dispatchEvent(new window.Event("visibilitychange")); }
      else if (event === "pagehide") window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true }));
      else if (event === "destroy") controller.destroy(); else if (event === "section") await controller.selectSection("customers"); else if (event === "reload") await controller.reload(); else await controller.refresh();
      const reads = session.reads.length; if (pending) { resolve({ status: 200, data: row() }); await pending; }
      form.dispatchEvent(new window.Event("submit")); await tick(); assert.equal(session.commands.length, Number(phase !== "review")); assert.equal(session.reads.length, reads); assert.equal(Reflect.get(controller, "selectedAction"), undefined); assert.equal(root.querySelector("form textarea"), null); assert.ok(!root.textContent!.includes("PRIVATE REASON"));
      assert.equal(active.size, 0); if (phase !== "review") assert.equal(root.querySelector("table"), null);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 decisions signed Access+CSRF+P6 transactions preserve payment/order separation, revision, append-only events and no-code rejection", async () => {
  const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window } = setup(); let cookies = ""; const posts: { path: string; body: unknown }[] = []; let stripCsrf = false;
  const session = new AdminSession({ readCookies: () => cookies, fetcher: async (path, init) => {
    const headers = new Headers(init.headers); headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion); if (cookies) headers.set("Cookie", cookies);
    if (init.method === "POST") { headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`); headers.set("Sec-Fetch-Site", "same-origin"); posts.push({ path, body: JSON.parse(init.body as string) }); if (stripCsrf) headers.delete(ADMIN_CSRF_HEADER); }
    const response = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers })); const cookie = response.headers.get("Set-Cookie"); if (cookie) cookies = cookie.split(";")[0]!; return response;
  } }); const controller = new AdminOrdersController(root, session);
  async function accepted(key: string) {
    const created = await fixture.order("instapay", key); assert.equal(created.response.status, 201); await fixture.workflow.submitProof(created.receipt.instapay!.proof_upload!.capability, [p6Png()]);
    return (await fixture.database.query<{ id: string; order_id: string; manual_reference: string; amount_piastres: number }>("SELECT id,order_id,manual_reference,amount_piastres FROM payment_attempts WHERE manual_reference=$1", [created.receipt.instapay!.transfer_code])).rows[0]!;
  }
  async function databaseRecord(attemptId: string) { return (await fixture.database.query<{ payment_state: string; status: string; revision: number; state: string }>("SELECT o.payment_state,o.status,o.revision,p.state FROM orders o JOIN payment_attempts p ON p.order_id=o.id WHERE p.id=$1", [attemptId])).rows[0]!; }
  try {
    const first = await accepted("synthetic-l5-decision-confirm-00001"); const gets = fixture.calls.get; const initialRevision = (await databaseRecord(first.id)).revision;
    await controller.selectSection("instapay"); await controller.connect(); await controller.openAttempt(first.id);
    const snapshotBefore = await fixture.state();
    const direct = async (attemptId: string, body: unknown) => await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/${attemptId}/confirm`, {
      method: "POST", headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, Origin: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": assertion, Cookie: cookies, [ADMIN_CSRF_HEADER]: readAdminCsrfCookie(cookies)! }, body: JSON.stringify(body),
    }));
    assert.equal((await direct(first.id, { expected_revision: initialRevision, external_match_confirmed: false, transfer_code: first.manual_reference, amount_piastres: first.amount_piastres })).status, 400);
    assert.deepEqual(await fixture.state(), snapshotBefore);
    controller.review("instapay_confirm"); await controller.submit("", false); assert.equal(posts.length, 0);
    await controller.submit("", true); assert.equal(state(root), "attempt_detail");
    const paid = await databaseRecord(first.id); assert.equal(paid.payment_state, "paid"); assert.equal(paid.state, "paid"); assert.equal(paid.status, "new"); assert.equal(paid.revision, initialRevision + 1);
    assert.deepEqual(posts[0], { path: `/api/v1/admin/instapay/attempts/${first.id}/confirm`, body: { expected_revision: initialRevision, external_match_confirmed: true, transfer_code: first.manual_reference, amount_piastres: first.amount_piastres } });
    assert.deepEqual(Reflect.get(controller, "detailAttempt").allowedActions, []); assert.equal(fixture.calls.get, gets);
    const paidSnapshot = await fixture.state(); assert.equal((await direct(first.id, { expected_revision: paid.revision, external_match_confirmed: true, transfer_code: first.manual_reference, amount_piastres: first.amount_piastres })).status, 422); assert.deepEqual(await fixture.state(), paidSnapshot);
    for (const action of ["instapay_manually_confirmed", "instapay_manually_rejected"]) {
      if (action.endsWith("rejected")) {
        // Seed a historical code-less attempt on INSERT; immutable reference trigger stays enabled.
        const next = { id, order_id: other };
        await fixture.database.query(`INSERT INTO orders (id,public_reference,customer_id,payment_method,payment_state,catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot)
          SELECT $1,'RF-LEGACY-NO-CODE',customer_id,'instapay','awaiting_proof',catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot FROM orders WHERE id=$2`, [other, first.order_id]);
        await fixture.database.query("INSERT INTO payment_attempts (id,order_id,method,amount_piastres,state,manual_reference) VALUES ($1,$2,'instapay',3590000,'awaiting_proof',NULL)", [id, other]);
        const capability = await fixture.workflow.issueUploadCapability(id, "RF-LEGACY-NO-CODE"); await fixture.workflow.submitProof(capability.capability, [p6Png()]);
        await controller.openAttempt(next.id); assert.deepEqual(Reflect.get(controller, "detailAttempt").allowedActions, ["instapay_reject"]);
        controller.review("instapay_reject"); await controller.submit("  No external match  ", true); const rejected = await databaseRecord(next.id); assert.equal(rejected.payment_state, "rejected"); assert.equal(rejected.state, "rejected"); assert.equal(rejected.status, "new");
      }
      const event = (await fixture.database.query<{ note: string; actor_id: string; request_id: string }>("SELECT safe_note AS note,actor_id,request_id FROM order_events WHERE event_type=$1", [action])).rows;
      const audit = (await fixture.database.query<{ actor_id: string; request_id: string; metadata: unknown }>("SELECT actor_id,request_id,safe_metadata AS metadata FROM audit_events WHERE action=$1", [action])).rows;
      assert.equal(event.length, 1); assert.equal(audit.length, 1); assert.ok(event[0]!.actor_id); assert.ok(event[0]!.request_id); assert.equal(event[0]!.actor_id, audit[0]!.actor_id); assert.equal(event[0]!.request_id, audit[0]!.request_id);
      assert.deepEqual(audit[0]!.metadata, { payment_state: action.endsWith("confirmed") ? "paid" : "rejected", reconciliation: action.endsWith("confirmed") ? "externally_confirmed" : "rejected" });
      if (action.endsWith("rejected")) assert.equal(event[0]!.note, "No external match");
    }
    const noProof = await fixture.order("instapay", "synthetic-l5-decision-no-proof-001"); const unproven = (await fixture.database.query<{ id: string }>("SELECT id FROM payment_attempts WHERE manual_reference=$1", [noProof.receipt.instapay!.transfer_code])).rows[0]!.id;
    await controller.openAttempt(unproven); assert.deepEqual(Reflect.get(controller, "detailAttempt").allowedActions, []); const unprovenSnapshot = await fixture.state();
    assert.equal((await direct(unproven, { expected_revision: (await databaseRecord(unproven)).revision, external_match_confirmed: true, transfer_code: noProof.receipt.instapay!.transfer_code, amount_piastres: noProof.receipt.instapay!.expected_total_piastres })).status, 422); assert.deepEqual(await fixture.state(), unprovenSnapshot);
    const stale = await accepted("synthetic-l5-decision-stale-000001"); await controller.openAttempt(stale.id); controller.review("instapay_confirm");
    await fixture.database.query("UPDATE orders SET revision=revision+1 WHERE id=$1", [stale.order_id]); const snapshot = await fixture.state();
    await controller.submit("", true); assert.equal(state(root), "conflict"); assert.deepEqual(await fixture.state(), snapshot);
    await controller.reload(); controller.review("instapay_confirm"); stripCsrf = true; const before = posts.length; await controller.submit("", true); assert.equal(state(root), "denied"); assert.equal(posts.length, before + 1); assert.deepEqual(await fixture.state(), snapshot);
    stripCsrf = false; await controller.connect(); await controller.openAttempt(stale.id); controller.review("instapay_confirm"); assertion = await access.issueAssertion({ email: "outsider@example.test" }); await controller.submit("", true); assert.equal(state(root), "denied"); assert.deepEqual(await fixture.state(), snapshot);
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
