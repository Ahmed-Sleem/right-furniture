/** Synthetic native private-proof lifecycle; Blob URL stubs model ownership, not real browser decoding/CSP. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { privateProofImage } from "../src/admin/dom.js";
import type { AdminProofResponse } from "../src/admin/json-transport.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { AdminSession, type AdminSessionState } from "../src/admin/session.js";
import type { P8AdminCommand, P8AdminRead, P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { p6Png } from "./support/p6-fixtures.js";

const id = "30000000-0000-7000-8000-000000000001";
const row = () => ({ attempt_id: id, order_id: id, reference: "RF-PROOF-SYNTHETIC", order_status: "new", revision: 0, transfer_code: "RF-EXACT-CODE", expected_amount_piastres: 3590000, currency: "EGP", payment_state: "awaiting_manual_check", created_at: "2027-04-15T09:00:00.123456Z", has_proof: true, can_confirm: true, can_reject: true });
const state = (root: HTMLElement) => root.querySelector("main")?.getAttribute("data-rf-state");
const tick = async () => { await new Promise((resolve) => setImmediate(resolve)); };
async function waitFor(done: () => boolean) { const deadline = Date.now() + 5000; while (!done()) { assert.ok(Date.now() < deadline); await new Promise((resolve) => setTimeout(resolve, 10)); } }
function button(root: HTMLElement, label: string) { const button = [...root.querySelectorAll("button")].find((item) => item.textContent === label); assert.ok(button, label); return button; }
function setup() {
  const window = new JSDOM("<div id=app></div>", { url: "https://admin.synthetic.test/staff/", pretendToBeVisual: true }).window; const root = window.document.getElementById("app")!;
  const active = new Map<string, Blob>(); const revoked: string[] = []; let created = 0;
  window.URL.createObjectURL = (blob: Blob) => { const url = `blob:${window.location.origin}/synthetic-${++created}`; active.set(url, blob); return url; };
  window.URL.revokeObjectURL = (url: string) => { assert.equal(root.querySelector("img"), null, "remove image before revoking"); assert.ok(active.delete(url), "revoke once"); revoked.push(url); };
  return { window, root, active, revoked, created: () => created };
}
class Session implements AdminOrdersSession {
  state: AdminSessionState = { kind: "idle" }; reads: P8AdminRead[] = []; proofs: string[] = []; writes: P8AdminCommand[] = []; hasProof = true; closes = 0;
  reply: () => Promise<AdminProofResponse> = async () => ({ status: 200, image: new Blob([p6Png() as Uint8Array<ArrayBuffer>], { type: "image/png" }) });
  async connect() { this.state = { kind: "ready", actor: { id: "staff", capability: "staff" } }; return true; }
  snapshot() { return this.state; }
  async read(command: P8AdminRead): Promise<P8HttpResponse> { this.reads.push(command); return { status: 200, data: command.kind === "instapay_attempt" ? { ...row(), has_proof: this.hasProof } : command.kind === "instapay_attempts" ? [row()] : { customers: [] } }; }
  async proof(attemptId: string) { this.proofs.push(attemptId); return await this.reply(); }
  async command(command: P8AdminCommand): Promise<P8HttpResponse> { this.writes.push(command); throw new Error("Proof viewing cannot mutate payment"); }
  close() { this.closes++; this.state = { kind: "closed" }; }
}
async function detail(controller: AdminOrdersController) { await controller.selectSection("instapay"); await controller.connect(); await controller.openAttempt(id); }

test("L5 proof view is explicit, native, safe-alt and one-URL-only; hide/decoder errors release without retries or payment controls", async () => {
  const { root, window, active, revoked, created } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await detail(controller); assert.equal(session.proofs.length, 0); assert.equal(root.querySelector("img"), null);
    button(root, "View private proof").click(); await tick(); const image = root.querySelector("img")!; assert.ok(image); assert.equal(state(root), "attempt_detail");
    assert.equal(image.src, [...active.keys()][0]); assert.equal(image.alt, `Private receipt image for ${row().reference}; not confirmation of payment.`); assert.equal(image.referrerPolicy, "no-referrer"); assert.equal(window.document.activeElement, root.querySelector("section"));
    assert.deepEqual(session.proofs, [id]); assert.equal(created(), 1); await controller.showProof(); assert.equal(created(), 1); assert.equal(session.proofs.length, 1);
    image.dispatchEvent(new window.Event("load")); assert.equal(active.size, 1, "not revoked prematurely on load");
    assert.doesNotMatch(root.textContent!, /Submit:|Confirm payment|Reject payment|Download|Mark paid/); assert.equal(root.querySelector("a,iframe,object,embed,form"), null);
    const retiredHide = button(root, "Hide private proof"); retiredHide.click(); assert.equal(active.size, 0); assert.equal(revoked.length, 1); assert.equal(root.querySelector("img"), null);
    const stableStatus = root.querySelector("[role=status]")!.textContent;
    const before = session.proofs.length; image.dispatchEvent(new window.Event("error")); retiredHide.click(); assert.equal(session.proofs.length, before); assert.equal(created(), 1); assert.equal(root.querySelector("[role=status]")!.textContent, stableStatus);
    await controller.showProof(); root.querySelector("img")!.dispatchEvent(new window.Event("error")); assert.equal(active.size, 0); assert.match(root.textContent!, /could not be displayed/); assert.equal(session.proofs.length, 2);
    await controller.showProof(); assert.equal(active.size, 1); assert.equal(created(), 3); assert.equal(session.writes.length, 0);
    assert.equal(window.location.pathname, "/staff/"); assert.equal(window.location.hash + window.location.search, ""); assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
    for (const url of ["data:image/png;base64,SECRET", "https://evil.test/proof", `/api/v1/admin/instapay/attempts/${id}/proof`, "blob:https://other.synthetic.test/x"]) assert.throws(() => privateProofImage(window.document, url, "safe", () => undefined));
  } finally { controller.destroy(); assert.equal(active.size, 0); window.close(); }
});

test("L5 proof URL and attempt ownership clear on every navigation, privacy and invalid-filter boundary", async () => {
  for (const event of ["refresh", "reload", "section", "invalid", "clear", "hide", "pagehide", "destroy"] as const) {
    const { root, window, active, revoked } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      await detail(controller); await controller.showProof(); assert.equal(active.size, 1);
      if (event === "refresh") await controller.refresh(); else if (event === "reload") await controller.reload(); else if (event === "section") await controller.selectSection("customers");
      else if (event === "invalid") await controller.filterInstapay("all", "bad code"); else if (event === "clear") controller.clear(); else if (event === "hide") { Object.defineProperty(window.document, "hidden", { value: true, configurable: true }); window.document.dispatchEvent(new window.Event("visibilitychange")); }
      else if (event === "pagehide") window.dispatchEvent(new window.PageTransitionEvent("pagehide", { persisted: true })); else controller.destroy();
      assert.equal(active.size, 0, event); assert.equal(revoked.length, 1, event); assert.equal(root.querySelector("img"), null); assert.equal(Reflect.get(controller, "proofUrl"), undefined);
      if (event !== "reload") assert.equal(Reflect.get(controller, "detailAttempt"), undefined);
      const count = session.proofs.length; window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true })); await tick(); assert.equal(session.proofs.length, count);
    } finally { controller.destroy(); window.close(); }
  }
});

test("L5 proof no-proof/failed/denied requests do not allocate URLs; busy and late results cannot resurrect cleared content", async () => {
  for (const status of [0, 401, 403, 404, 500, 200]) {
    const { root, window, active, created } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
    try {
      session.hasProof = false; await detail(controller); assert.ok(![...root.querySelectorAll("button")].some((button) => button.textContent === "View private proof")); await controller.showProof(); assert.equal(session.proofs.length, 0);
      session.hasProof = true; await controller.openAttempt(id); session.reply = async () => { if (status === 0) throw new Error("SECRET"); return { status }; };
      await controller.showProof(); assert.equal(state(root), status === 401 || status === 403 ? "denied" : "error"); assert.equal(created(), 0); assert.equal(root.querySelector("img,table"), null); assert.equal(Reflect.get(controller, "detailAttempt"), undefined); assert.ok(session.closes > 0); assert.ok(!root.textContent!.includes("SECRET"));
    } finally { controller.destroy(); assert.equal(active.size, 0); window.close(); }
  }
  const { root, window, active, created } = setup(); const session = new Session(); const controller = new AdminOrdersController(root, session);
  try {
    await detail(controller); let resolve!: (value: AdminProofResponse) => void; session.reply = async () => await new Promise((done) => { resolve = done; });
    const pending = controller.showProof(); assert.equal(state(root), "loading"); assert.equal(root.querySelector("img,table"), null); assert.ok([...root.querySelectorAll<HTMLButtonElement>("nav button")].every((button) => button.disabled));
    await controller.showProof(); await controller.selectSection("orders"); await controller.reload(); assert.equal(session.proofs.length, 1);
    button(root, "Clear workspace").click(); assert.equal(state(root), "paused"); resolve({ status: 200, image: new Blob([p6Png() as Uint8Array<ArrayBuffer>]) }); await pending; assert.equal(created(), 0); assert.equal(active.size, 0); assert.equal(state(root), "paused");
  } finally { controller.destroy(); window.close(); }
});

test("L5 proof signed session/P3/P6/private store performs only explicit bounded read and leaves payment/database unchanged", async () => {
  const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { root, window, active, revoked } = setup(); let cookies = ""; let writes = 0; const paths: string[] = [];
  const session = new AdminSession({ readCookies: () => cookies, fetcher: async (path, init) => {
    paths.push(path); if (init.method !== "GET") writes++; const headers = new Headers(init.headers); headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion); if (cookies) headers.set("Cookie", cookies);
    const response = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers })); const cookie = response.headers.get("Set-Cookie"); if (cookie) cookies = cookie.split(";")[0]!; return response;
  } }); const controller = new AdminOrdersController(root, session);
  try {
    const created = await fixture.order(); await fixture.workflow.submitProof(created.receipt.instapay!.proof_upload!.capability, [p6Png()]);
    const attemptId = (await fixture.database.query<{ id: string }>("SELECT id FROM payment_attempts")).rows[0]!.id; const before = await fixture.state(); const gets = fixture.calls.get;
    await controller.selectSection("instapay"); await controller.connect(); await controller.openAttempt(attemptId); assert.equal(fixture.calls.get, gets);
    button(root, "View private proof").click(); await waitFor(() => active.size === 1); assert.equal(fixture.calls.get, gets + 1); assert.ok(paths.at(-1)!.endsWith(`/${attemptId}/proof`));
    const blob = [...active.values()][0]!; assert.equal(blob.type, "image/png"); assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), p6Png()); assert.ok(root.textContent!.includes(created.receipt.instapay!.transfer_code!));
    assert.match(root.textContent!, /recorded proof does not establish payment/); assert.doesNotMatch(root.textContent!, /receipt@|capability|object_key|Submit:|Confirm payment|Reject payment/);
    button(root, "Hide private proof").click(); assert.equal(revoked.length, 1);
    assertion = await access.issueAssertion({ email: "outsider@example.test" }); button(root, "View private proof").click(); await waitFor(() => state(root) === "denied"); assert.equal(active.size, 0); assert.equal(root.querySelector("img,table"), null); assert.equal(fixture.calls.get, gets + 1);
    assert.equal(writes, 0); assert.deepEqual(await fixture.state(), before);
  } finally { controller.destroy(); window.close(); await fixture.database.close(); }
});
