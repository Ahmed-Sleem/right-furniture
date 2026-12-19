/** Hidden staff-only receipt-support screen over the existing session/transport. Guest customers have no login; no payment action is exposed here. */
import { AdminSession } from "./session.js";
import type { AdminOrdersSession } from "./orders-controller.js";
import { actionButton, confirmedActionForm, focusContent, tableElement, textElement } from "./dom.js";
import { p8PaymentStatusLabel } from "../workspace/p8-presentation.js";
import { assertP8Uuid, type P8AdminCommand } from "../workspace/p8-contract.js";
import { parseTelegramStaffReceiptSnapshot, type TelegramStaffReceiptSnapshot } from "../workflows/telegram-receipt-staff-contract.js";
import { isTelegramHandoffCode, TELEGRAM_HANDOFF_CODE_LENGTH } from "../workflows/telegram-handoff-contract.js";
import { P6_REJECTION_REASON_MAX, parseTelegramReceiptRecovery } from "../workflows/p6-validation.js";

export const RECEIPT_PHONE_PROCEDURE = Object.freeze([
  "Customers use guest checkout; this is receipt-access help, not account recovery or customer login.",
  "Open the saved order in the existing protected order screen. Independently call its established original customer phone; do not use a replacement number supplied by the caller or trust caller ID alone.",
  "Confirm the customer requested receipt access and match the saved order and current browser support code during that established-phone contact. Order/support codes or a receipt image alone are not identity proof.",
  "If established-phone contact cannot be verified, details conflict, or a number change is requested, stop and refer to the shop owner. Do not approve recovery or invent another verification channel.",
  "Check current receipt history first. Reconcile complete saved delivery evidence instead of resetting it. Never request another order or money transfer because forwarding is uncertain.",
  "For an allowed recovery, enter only a brief non-sensitive operational reason, acknowledge possible duplicate messages, and approve the customer's current support code. Never copy or send a receipt capability; it transfers only to that browser.",
  "After a lost/unknown action response, reconnect and reload history before deciding anything else. Receipt delivery/recovery never confirms payment; actual received funds require the separate existing exact-code/amount staff review.",
]);
type Session = Pick<AdminOrdersSession, "connect" | "read" | "command" | "snapshot" | "close">;
const owners = new WeakSet<HTMLElement>();
type Action = "reconcile" | "authorize";
export class AdminReceiptRecoveryController {
  private readonly document: Document;
  private readonly main: HTMLElement;
  private readonly status: HTMLElement;
  private readonly content: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly location: string;
  private readonly observer: MutationObserver;
  private detail: TelegramStaffReceiptSnapshot | undefined;
  private generation = 0;
  private busy = false;
  private disposed = false;
  private readonly pagehide = () => this.clear();
  private readonly visibility = () => { if (this.document.hidden) this.clear(); };
  private readonly route = () => { if (this.document.location.href !== this.location) this.retire(); };
  public constructor(private readonly root: HTMLElement, private readonly attemptId: string, private readonly session: Session = new AdminSession()) {
    assertP8Uuid(attemptId, "payment attempt ID"); this.document = root.ownerDocument;
    if (!root.isConnected || !this.document.defaultView || this.document.hidden || owners.has(root)) throw new Error("Staff receipt screen is unavailable.");
    owners.add(root); this.location = this.document.location.href;
    const d = this.document; this.main = d.createElement("main"); this.main.className = "rf-admin";
    this.main.setAttribute("aria-label", "Staff receipt support");
    this.status = textElement(d, "p", ""); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite"); this.status.setAttribute("aria-atomic", "true");
    this.content = d.createElement("section"); this.controls = d.createElement("nav"); this.controls.setAttribute("aria-label", "Receipt support connection");
    this.main.append(textElement(d, "h1", "Staff receipt support"), this.status, this.controls, this.content); root.replaceChildren(this.main);
    const window = d.defaultView!; window.addEventListener("pagehide", this.pagehide); window.addEventListener("hashchange", this.route); window.addEventListener("popstate", this.route); d.addEventListener("visibilitychange", this.visibility);
    this.observer = new window.MutationObserver(() => { if (!this.main.isConnected) this.retire(); }); this.observer.observe(d.documentElement, { childList: true, subtree: true });
    this.render("paused", "Staff only. Connect to load current receipt history. Customers have no account or login.");
  }
  private active(): boolean { return !this.disposed && !this.busy && !this.document.hidden && this.main.isConnected && this.document.location.href === this.location; }
  private scrub(): void {
    this.detail = undefined;
    for (const input of this.content.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")) { if (input instanceof this.document.defaultView!.HTMLInputElement) { input.checked = false; input.defaultChecked = false; } input.value = ""; input.defaultValue = ""; }
    this.content.replaceChildren();
  }
  private render(state: string, message: string): void {
    this.scrub(); this.main.dataset.rfState = state; this.main.setAttribute("aria-busy", String(this.busy)); this.status.textContent = message;
    this.controls.replaceChildren();
    if (this.disposed) return;
    if (!this.busy) this.controls.append(actionButton(this.document, this.session.snapshot().kind === "ready" ? "Reload receipt history" : "Connect and load receipt history", () => { void this.load(); }));
    this.controls.append(actionButton(this.document, "Clear staff receipt view", () => this.clear()));
  }
  public async load(): Promise<void> {
    if (!this.active()) return;
    const generation = ++this.generation; this.busy = true; this.render("loading", "Loading current protected receipt history.");
    try {
      if (this.session.snapshot().kind !== "ready" && !await this.session.connect()) throw new Error();
      if (generation !== this.generation || this.disposed) return;
      const result = await this.session.read({ kind: "instapay_receipt_recovery", attemptId: this.attemptId });
      if (generation !== this.generation || this.disposed) return;
      if (result.status === 401 || result.status === 403) { this.session.close(); this.busy = false; this.render("denied", "Staff authorization is required. No receipt details retained."); return; }
      if (result.status !== 200) throw new Error();
      const row = parseTelegramStaffReceiptSnapshot(result.data, this.attemptId);
      this.busy = false; this.render("ready", "Current receipt metadata loaded. Delivery is not payment confirmation."); this.show(row);
    } catch {
      if (generation === this.generation && !this.disposed) { this.session.close(); this.busy = false; this.render("error", "Receipt history could not be loaded. Reconnect explicitly; no automatic retry."); }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  private show(row: TelegramStaffReceiptSnapshot): void {
    this.detail = row; const d = this.document;
    this.content.append(textElement(d, "h2", `Order ${row.reference}`), textElement(d, "p", `Payment: ${p8PaymentStatusLabel(row.payment_state)} — revision ${row.revision}`),
      textElement(d, "p", row.delivery_complete ? "Complete saved receipt delivery evidence. Not proof of received money." : row.delivery_in_flight ? "Receipt forwarding is in flight. Recovery is unavailable." : "Receipt delivery is not confirmed for this generation."));
    const procedure = d.createElement("details"); procedure.append(textElement(d, "summary", "Established-phone receipt support procedure"));
    const steps = d.createElement("ol"); for (const step of RECEIPT_PHONE_PROCEDURE) steps.append(textElement(d, "li", step)); procedure.append(steps); this.content.append(procedure);
    this.content.append(tableElement(d, "Recent order and receipt history", ["Event", "Note", "Time"], row.history.map(event => [event.type, event.note ?? "", event.created_at])));
    if (row.history_truncated) this.content.append(textElement(d, "p", "Only the latest history window is shown. Older evidence remains in protected records; do not treat this as complete history."));
    if (row.can_reconcile) this.content.append(actionButton(d, "Review saved delivery reconciliation", () => this.review("reconcile")));
    if (row.can_authorize) this.content.append(actionButton(d, "Review phone-verified receipt access", () => this.review("authorize")));
  }
  private review(action: Action): void {
    const row = this.detail;
    if (!this.active() || !row || !(action === "reconcile" ? row.can_reconcile : row.can_authorize)) return;
    this.scrub(); this.detail = row; const d = this.document;
    this.content.append(textElement(d, "h2", action === "reconcile" ? "Review saved delivery reconciliation" : "Review phone-verified receipt access"), textElement(d, "p", "This action never marks payment received. Reload history after any unknown outcome; do not repeat blindly."));
    let code: HTMLInputElement | undefined, duplicate: HTMLInputElement | undefined;
    const form = confirmedActionForm(d, { label: action === "reconcile" ? "Reconcile saved delivery" : "Approve receipt access", ...(action === "authorize" ? { textLabel: "Brief non-sensitive recovery reason" } : {}),
      confirmationLabel: action === "reconcile" ? "I understand this only reconciles complete saved receipt delivery, not received funds." : "I independently verified the customer's request using the established original order phone, not caller ID, codes alone or a replacement number.",
      requiredText: action === "authorize", maxLength: P6_REJECTION_REASON_MAX,
      cancelLabel: "Cancel review and reload history", cancel: () => { void this.load(); },
      submit: (reason, confirmed) => {
        if (!this.active() || this.detail !== row || !form.isConnected || !form.reportValidity() || !confirmed) return;
        const command: P8AdminCommand = action === "reconcile" ? { kind: "instapay_reconcile_receipt", attemptId: this.attemptId, expectedRevision: row.revision }
          : { kind: "instapay_authorize_receipt_recovery", attemptId: this.attemptId, expectedRevision: row.revision, reason, supportCode: code!.value, customerContactConfirmed: true, duplicateDeliveryAcknowledged: duplicate!.checked as true };
        // Shared domain parser is UX preflight only. Session reads the real CSRF cookie at command time.
        try { if (command.kind === "instapay_authorize_receipt_recovery") { if (!isTelegramHandoffCode(command.supportCode)) throw new Error(); parseTelegramReceiptRecovery({ expected_revision: row.revision, reason, customer_contact_confirmed: confirmed, duplicate_delivery_acknowledged: duplicate!.checked }); } } catch { this.status.textContent = "Complete the support code, reason and both acknowledgements. No action was sent."; return; }
        void this.submit(command, row);
      },
    });
    form.setAttribute("aria-label", action === "reconcile" ? "Reconcile saved delivery" : "Approve receipt access");
    if (action === "authorize") {
      const label = textElement(d, "label", "Customer's current browser support code"); code = d.createElement("input"); code.name = "support_code"; code.required = true; code.maxLength = TELEGRAM_HANDOFF_CODE_LENGTH; code.autocomplete = "off"; code.dir = "ltr"; label.append(code);
      const consent = textElement(d, "label", "I understand recovery may duplicate previously delivered messages. I will not request another money transfer."); duplicate = d.createElement("input"); duplicate.type = "checkbox"; duplicate.name = "duplicate_acknowledged"; duplicate.required = true; consent.prepend(duplicate);
      form.prepend(label, consent);
    }
    this.content.append(form); focusContent(this.content.querySelector("h2")!);
  }
  private async submit(command: P8AdminCommand, row: TelegramStaffReceiptSnapshot): Promise<void> {
    if (!this.active()) return;
    const generation = ++this.generation; this.busy = true; this.render("loading", "Submitting one staff receipt action. Its outcome may be uncertain if the connection is lost.");
    try {
      const response = await this.session.command(command);
      if (generation !== this.generation || this.disposed) return;
      this.busy = false;
      if (response.status === 401 || response.status === 403) { this.session.close(); this.render("denied", "Staff authorization is required. Reload after reconnecting; no details retained."); return; }
      if (response.status === 409 || response.status === 422) { this.render(response.status === 409 ? "conflict" : "rejected", "The receipt action was refused or the record changed. Reload current history before deciding again."); return; }
      const value = response.data as { payment_state?: unknown; revision?: unknown } | undefined;
      if (response.status !== 200 || value?.revision !== row.revision + 1 || value.payment_state !== (command.kind === "instapay_reconcile_receipt" ? "awaiting_manual_check" : "awaiting_proof")) throw new Error();
      this.render("updated", "Receipt metadata updated. Reload current history before another action. Payment has not been confirmed by this action.");
    } catch {
      if (generation === this.generation && !this.disposed) { this.session.close(); this.busy = false; this.render("uncertain", "The action outcome is unknown; it may have committed. Reconnect and reload history before deciding again. Do not repeat an order or money transfer."); }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  public clear(): void { if (this.disposed) return; this.generation++; this.busy = false; this.session.close(); this.render("paused", "Staff receipt details cleared. Reconnect explicitly to load current history; this is not staff logout."); }
  private retire(): void {
    if (this.disposed) return;
    this.clear(); this.disposed = true; this.controls.replaceChildren(); this.observer.disconnect();
    const window = this.document.defaultView; window?.removeEventListener("pagehide", this.pagehide); window?.removeEventListener("hashchange", this.route); window?.removeEventListener("popstate", this.route); this.document.removeEventListener("visibilitychange", this.visibility);
  }
  public destroy(): void { this.retire(); this.root.replaceChildren(); }
}
