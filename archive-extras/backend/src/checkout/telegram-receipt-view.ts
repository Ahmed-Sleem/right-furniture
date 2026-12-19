/** Explicitly constructed receipt subview only. No active entry/profile selection, order creation or phone recovery authority. */
import "../browser/validation.js";
import { P6_MAX_PROOF_BYTES } from "../workflows/p6-image.js";
import { styleCheckoutButtons } from "./presentation.js";
import { actionButton, buttonElement, focusContent, textElement } from "../browser/dom.js";
import { TelegramReceiptClient, type ReceiptClientSnapshot, type ReceiptClientPhase } from "./telegram-receipt.js";
import type { HandoffContinuation } from "./telegram-handoff.js";
import type { TurnstileCheckoutVerification } from "./verification.js";

export interface TelegramReceiptViewOptions {
  readonly continuation: HandoffContinuation;
  readonly verification: Pick<TurnstileCheckoutVerification, "mountReceipt">;
  /** Trusted shop configuration, not a customer-supplied destination or recovery identity. */
  readonly supportPhone: string;
  readonly connection?: ConstructorParameters<typeof TelegramReceiptClient>[1];
}
const messages: Record<ReceiptClientPhase, string> = {
  ready: "Your order is saved. Select a receipt to send, or check an earlier delivery. Payment still needs staff review.",
  sending: "Sending receipt. Keep this page open. This is not payment confirmation.",
  checking: "Checking saved delivery evidence. No receipt file is being resent.",
  pending: "Receipt delivery is not yet complete. Check delivery before deciding whether to retry.",
  retry: "Receipt delivery is not confirmed. Wait for the retry delay, then check delivery before retrying.",
  uncertain: "Receipt delivery is uncertain. Some or all parts may have arrived. Check delivery first; a deliberate retry may duplicate messages.",
  sent: "Receipt sent — awaiting staff payment review. This does not confirm that money was received.",
  failed: "Receipt forwarding has stopped. Earlier parts may have arrived. Call the shop for help.",
  support_required: "This receipt session needs staff help. Call the shop using your saved order code.",
  expired: "This receipt session has expired. Call the shop; recovery may require reselecting the original file.",
  closed: "Receipt session cleared. Delivery may still have happened. Call the shop before trying again.",
};
type Operation = "send" | "status";
const owners = new WeakSet<HTMLElement>();
const maximumFile = `${P6_MAX_PROOF_BYTES / (1024 * 1024)} MiB`;
const warning = "Keep this page open: reloading or leaving loses the memory-only file and recovery authority. Do not place another order or transfer money again because receipt delivery is uncertain.";

export class TelegramReceiptView {
  private readonly client: TelegramReceiptClient;
  private readonly verification: TelegramReceiptViewOptions["verification"];
  private readonly document: Document;
  private readonly section: HTMLElement;
  private readonly status: HTMLParagraphElement;
  private readonly selection: HTMLParagraphElement;
  private readonly file: HTMLInputElement;
  private readonly removeFile: HTMLButtonElement;
  private readonly picker: HTMLFieldSetElement;
  private readonly actions: HTMLElement;
  private readonly formHost: HTMLElement;
  private widget: ReturnType<TurnstileCheckoutVerification["mountReceipt"]> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retired = false;
  private paused = false;
  private readonly location: string;
  private readonly observer: MutationObserver;
  private readonly pagehide = () => this.retire();
  private readonly route = () => { if (this.document.location.href !== this.location) this.retire(); };
  private readonly visibility = () => {
    if (this.document.hidden) {
      const phase = this.client.snapshot().phase;
      if (phase === "sending" || phase === "checking") { this.retire(); return; }
      this.paused = true; this.clearForm(); clearTimeout(this.timer); this.timer = undefined;
    } else { this.paused = false; this.refresh(); }
  };
  public constructor(private readonly root: HTMLElement, options: TelegramReceiptViewOptions) {
    this.document = root.ownerDocument;
    if (!root.isConnected || !this.document.defaultView || this.document.hidden || owners.has(root)
      || !/^\+[1-9]\d{7,14}$/u.test(options.supportPhone) || typeof options.verification?.mountReceipt !== "function") throw new Error("Receipt screen is unavailable.");
    this.client = new TelegramReceiptClient(options.continuation, options.connection);
    this.verification = options.verification; this.location = this.document.location.href; owners.add(root);
    const d = this.document;
    this.section = d.createElement("section"); this.section.dataset.rfCheckout = "telegram-receipt"; this.section.setAttribute("aria-label", "Send your receipt");
    this.status = textElement(d, "p", ""); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite"); this.status.setAttribute("aria-atomic", "true");
    this.selection = textElement(d, "p", "No receipt file selected.");
    this.picker = d.createElement("fieldset"); this.picker.className = "co-inactive co-fields"; this.picker.append(textElement(d, "legend", "Receipt selection"));
    // Purpose-specific native file control uses the existing checkout field/checkbox styling and shared DOM primitives.
    const label = textElement(d, "label", `Receipt file — maximum ${maximumFile}`); label.className = "co-field full";
    this.file = d.createElement("input"); this.file.type = "file"; this.file.name = "receipt"; this.file.accept = "image/*"; this.file.setAttribute("autocomplete", "off");
    label.append(this.file); this.removeFile = actionButton(d, "Remove selected receipt", () => {
      if (!this.active()) return;
      try { this.client.clearFile(); this.file.value = ""; this.clearForm(); this.refresh(); } catch { this.refresh(); }
    }); this.picker.append(label, this.selection);
    this.file.addEventListener("change", () => {
      if (!this.active()) { this.file.value = ""; return; }
      try {
        const files = this.file.files;
        if (!files || files.length !== 1) throw new Error();
        this.client.selectFile(files[0]!); this.clearForm(); this.refresh();
      } catch { this.client.clearFile(); this.clearForm(); this.refresh(); if (this.client.snapshot().expiresAfterMs > 0) this.status.textContent = `Select one nonempty file no larger than ${maximumFile}. No receipt request was sent.`; }
      finally { this.file.value = ""; }
    });
    this.actions = d.createElement("p"); this.actions.className = "co-fields"; this.formHost = d.createElement("div");
    const help = textElement(d, "a", `Call ${options.supportPhone} for help`); help.href = `tel:${options.supportPhone}`;
    this.section.append(textElement(d, "h2", "Send your receipt"), textElement(d, "p", `Order saved: ${options.continuation.reference}`),
      textElement(d, "p", warning), this.status, this.picker, this.actions, this.formHost, help);
    root.replaceChildren(this.section);
    const window = d.defaultView!; window.addEventListener("pagehide", this.pagehide); window.addEventListener("hashchange", this.route); window.addEventListener("popstate", this.route);
    d.addEventListener("visibilitychange", this.visibility);
    this.observer = new window.MutationObserver(() => { if (!this.section.isConnected) this.retire(); });
    this.observer.observe(d.documentElement, { childList: true, subtree: true }); this.refresh();
  }
  private active(): boolean { const phase = this.client.snapshot().phase; return phase !== "sending" && phase !== "checking" && !this.retired && !this.paused && !this.document.hidden && this.section.isConnected && this.document.location.href === this.location; }
  private clearForm(): void {
    const widget = this.widget; this.widget = undefined;
    try { widget?.destroy(); } catch { /* Shared widget owner poisons a failed teardown; local privacy cleanup still runs. */ }
    for (const input of this.formHost?.querySelectorAll("input") ?? []) { input.value = ""; input.defaultValue = ""; input.checked = false; input.defaultChecked = false; }
    this.formHost?.replaceChildren();
  }
  private prepare(operation: Operation): void {
    if (!this.active()) return;
    const state = this.client.snapshot();
    if (!(operation === "send" ? state.canSend : state.canCheck)) { this.refresh(); return; }
    this.clearForm();
    const d = this.document, form = d.createElement("form"), fields = d.createElement("fieldset"); fields.className = "co-inactive co-fields";
    const title = operation === "send" ? "Send receipt" : "Check delivery status"; form.setAttribute("aria-label", title);
    const legend = textElement(d, "legend", title); fields.append(legend);
    let consent: HTMLInputElement | undefined;
    if (operation === "send" && state.retryRequiresAcknowledgment) {
      const label = textElement(d, "label", "I understand this retry may duplicate messages. I am reselecting the same original file, not transferring money again."); label.className = "rf-checkout-confirm";
      consent = d.createElement("input"); consent.type = "checkbox"; consent.name = "duplicate_acknowledged"; consent.required = true; consent.autocomplete = "off"; label.append(consent); fields.append(label);
    }
    const host = d.createElement("div"); host.dataset.checkoutVerification = ""; host.setAttribute("aria-label", "Fresh security verification");
    fields.append(host, buttonElement(d, title, "submit")); form.append(fields); this.formHost.append(form);
    styleCheckoutButtons(fields);
    try { this.widget = this.verification.mountReceipt(host, operation); }
    catch { this.clearForm(); this.status.textContent = "Security verification is unavailable. No receipt request was sent. Choose an action to try fresh verification, or call the shop."; return; }
    const widget = this.widget;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.active() || !form.isConnected || fields.disabled || this.widget !== widget || !form.reportValidity()) return;
      const latest = this.client.snapshot();
      if (!(operation === "send" ? latest.canSend : latest.canCheck)) { this.clearForm(); this.refresh(); return; }
      let token: string | undefined;
      try { token = widget.takeToken(); } catch { /* No raw verification diagnostic enters the UI. */ }
      if (token === undefined) { this.clearForm(); this.refresh(); this.status.textContent = "Complete fresh security verification. No receipt request was sent. Choose the action again."; return; }
      const acknowledged = consent?.checked === true;
      fields.disabled = true; this.clearForm();
      const work = operation === "send" ? this.client.send(token, acknowledged) : this.client.check(token);
      this.refresh(); void work.then(() => { if (!this.retired) this.refresh(); }, () => {
        if (!this.retired) { this.refresh(); if (this.client.snapshot().expiresAfterMs > 0) this.status.textContent = "The receipt action could not start. Check delivery before retrying; do not repeat a money transfer."; }
      });
    });
    focusContent(legend);
  }
  /** Local one-shot cooldown/expiry repaint only. Never polls or retries HTTP. */
  public refresh(): void {
    clearTimeout(this.timer); this.timer = undefined;
    if (this.retired) return;
    if (!this.section.isConnected || this.document.location.href !== this.location) { this.retire(); return; }
    if (this.paused || this.document.hidden) return;
    const state: ReceiptClientSnapshot = this.client.snapshot();
    this.section.dataset.rfState = state.phase;
    const busy = state.phase === "sending" || state.phase === "checking";
    this.section.setAttribute("aria-busy", String(busy)); this.picker.disabled = busy;
    this.status.textContent = messages[state.phase] + (state.actionAfterMs > 0 ? ` Wait at least ${Math.ceil(state.actionAfterMs / 1000)} seconds before the next action.` : "");
    if (state.sendLimitReached && state.expiresAfterMs > 0) this.status.textContent += " Receipt send limit reached. Check delivery or call the shop; do not transfer again.";
    this.selection.textContent = state.hasFile ? "Receipt file selected — held in memory only." : "No receipt file selected. Reselect the original file if it was cleared.";
    const terminal = state.expiresAfterMs === 0;
    if (state.hasFile && !terminal) this.picker.append(this.removeFile); else this.removeFile.remove();
    if (terminal) { this.picker.remove(); this.file.value = ""; this.clearForm(); }
    this.actions.replaceChildren();
    if (!terminal && !busy) {
      if (state.hasFile && !state.sendLimitReached) { const send = actionButton(this.document, "Prepare receipt send", () => this.prepare("send")); send.disabled = !state.canSend; this.actions.append(send); }
      const check = actionButton(this.document, "Prepare delivery check", () => this.prepare("status")); check.disabled = !state.canCheck; this.actions.append(check);
    }
    styleCheckoutButtons(this.picker); styleCheckoutButtons(this.actions);
    if (!terminal) {
      const delay = Math.min(state.expiresAfterMs, state.actionAfterMs > 0 ? state.actionAfterMs : Infinity);
      this.timer = setTimeout(() => this.refresh(), Math.max(1, Math.min(delay, 2147483647)));
    }
  }
  private retire(): void {
    if (this.retired) return;
    this.retired = true; this.observer.disconnect(); clearTimeout(this.timer); this.timer = undefined;
    this.client.close(); this.clearForm(); this.file.value = ""; this.selection.textContent = "No receipt file retained.";
    this.picker.remove(); this.picker.disabled = true; this.actions.replaceChildren(); this.section.dataset.rfState = "closed";
    this.section.setAttribute("aria-busy", "false"); this.status.textContent = messages.closed + " " + warning;
    const window = this.document.defaultView; window?.removeEventListener("pagehide", this.pagehide); window?.removeEventListener("hashchange", this.route); window?.removeEventListener("popstate", this.route);
    this.document.removeEventListener("visibilitychange", this.visibility);
  }
  public destroy(): void { this.retire(); this.root.replaceChildren(); }
}
