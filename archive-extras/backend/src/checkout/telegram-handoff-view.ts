/** Hidden, explicitly constructed phone-handoff subview. No active route/profile or phone-identity authority. */
import { actionButton, buttonElement, focusContent, textElement } from "../browser/dom.js";
import { styleCheckoutButtons } from "./presentation.js";
import { TelegramHandoffClient, type HandoffClientPhase, type HandoffContinuation } from "./telegram-handoff.js";
import type { TurnstileCheckoutVerification } from "./verification.js";

export interface TelegramHandoffViewOptions {
  readonly reference: string;
  /** Trusted shop configuration; never a number supplied as proof of customer identity. */
  readonly supportPhone: string;
  readonly verification: Pick<TurnstileCheckoutVerification, "mountHandoff">;
  /** Trusted in-memory receipt-flow owner; called at most once, never a URL/storage bridge. */
  readonly onContinue: (continuation: HandoffContinuation) => void;
  readonly connection?: ConstructorParameters<typeof TelegramHandoffClient>[1];
}
const owners = new WeakSet<HTMLElement>();
type Operation = "create" | "redeem";
const warning = "Keep this page open. Reloading or leaving loses the memory-only recovery authority. You may need to reselect the original receipt after recovery. Do not place another order or transfer money again.";
const messages: Record<HandoffClientPhase, string> = {
  idle: "Create a support code only when you need phone help recovering receipt access. This does not verify your identity.",
  creating: "Creating a support code. Keep this page open; do not repeat this request.",
  waiting: "Call the shop with your saved order code and this support code. Staff must independently verify the established customer phone before approving recovery. Check here only when ready.",
  checking: "Checking recovery approval. No receipt is being sent and no payment is being confirmed.",
  uncertain: "The recovery result is uncertain. Check again after the delay if a support code is shown. If no code is shown, call the shop; do not recreate the request on this page.",
  ready: "Recovery access is ready. Continue to receipt selection; no receipt has been sent and payment still needs staff review.",
  consumed: "Recovery access was transferred once. Reselect the original receipt in the receipt screen if needed. No payment is confirmed.",
  expired: "This recovery session has expired. Call the shop; you may need to reselect the original receipt. Do not transfer money again.",
  support_required: "This recovery session needs staff help. Call the shop using your saved order code; do not repeat an order or money transfer.",
  closed: "Recovery authority cleared from this page. An earlier request may still have reached the shop. Call before trying again.",
};

export class TelegramHandoffView {
  private readonly document: Document;
  private readonly client: TelegramHandoffClient;
  private readonly section: HTMLElement;
  private readonly status: HTMLElement;
  private readonly code: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly formHost: HTMLElement;
  private readonly location: string;
  private readonly observer: MutationObserver;
  private widget: ReturnType<TurnstileCheckoutVerification["mountHandoff"]> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retired = false;
  private paused = false;
  private readonly pagehide = () => this.retire();
  private readonly route = () => { if (this.document.location.href !== this.location) this.retire(); };
  private readonly visibility = () => {
    if (this.document.hidden) {
      const phase = this.client.snapshot().phase;
      if (phase === "creating" || phase === "checking") { this.retire(); return; }
      this.paused = true; this.clearForm(); clearTimeout(this.timer); this.timer = undefined;
    } else { this.paused = false; this.refresh(); }
  };
  public constructor(private readonly root: HTMLElement, private readonly options: TelegramHandoffViewOptions) {
    this.document = root.ownerDocument;
    if (!root.isConnected || !this.document.defaultView || this.document.hidden || owners.has(root)
      || !/^\+[1-9]\d{7,14}$/u.test(options.supportPhone) || typeof options.verification?.mountHandoff !== "function"
      || typeof options.onContinue !== "function") throw new Error("Recovery screen is unavailable.");
    this.client = new TelegramHandoffClient(options.reference, options.connection); owners.add(root);
    this.location = this.document.location.href;
    const d = this.document;
    this.section = d.createElement("section"); this.section.dataset.rfCheckout = "telegram-handoff"; this.section.setAttribute("aria-label", "Recover receipt access by phone");
    this.status = textElement(d, "p", ""); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite"); this.status.setAttribute("aria-atomic", "true");
    this.code = textElement(d, "p", ""); this.actions = d.createElement("p"); this.actions.className = "co-fields"; this.formHost = d.createElement("div");
    const help = textElement(d, "a", `Call ${options.supportPhone} for help`); help.href = `tel:${options.supportPhone}`;
    this.section.append(textElement(d, "h2", "Recover receipt access by phone"), textElement(d, "p", `Saved order code: ${options.reference}`),
      textElement(d, "p", warning), this.status, this.code, this.actions, this.formHost, help);
    root.replaceChildren(this.section);
    const window = d.defaultView!; window.addEventListener("pagehide", this.pagehide); window.addEventListener("hashchange", this.route); window.addEventListener("popstate", this.route);
    d.addEventListener("visibilitychange", this.visibility);
    this.observer = new window.MutationObserver(() => { if (!this.section.isConnected) this.retire(); });
    this.observer.observe(d.documentElement, { childList: true, subtree: true }); this.refresh();
  }
  private active(): boolean {
    const phase = this.client.snapshot().phase;
    return phase !== "creating" && phase !== "checking" && !this.retired && !this.paused && !this.document.hidden && this.section.isConnected && this.document.location.href === this.location;
  }
  private clearForm(): void {
    const widget = this.widget; this.widget = undefined;
    try { widget?.destroy(); } catch { /* Shared owner poisons failed teardown; local cleanup must still run. */ }
    for (const input of this.formHost.querySelectorAll("input")) { input.value = ""; input.defaultValue = ""; }
    this.formHost.replaceChildren();
  }
  private prepare(operation: Operation): void {
    if (!this.active()) return;
    const state = this.client.snapshot();
    if (!(operation === "create" ? state.phase === "idle" : state.canCheck)) { this.refresh(); return; }
    this.clearForm();
    const d = this.document, form = d.createElement("form"), fields = d.createElement("fieldset"); fields.className = "co-inactive co-fields";
    const title = operation === "create" ? "Create support code" : "Check recovery approval";
    form.setAttribute("aria-label", title); const legend = textElement(d, "legend", title); fields.append(legend);
    const host = d.createElement("div"); host.dataset.checkoutVerification = ""; host.setAttribute("aria-label", "Fresh security verification");
    fields.append(host, buttonElement(d, title, "submit")); form.append(fields); this.formHost.append(form); styleCheckoutButtons(fields);
    try { this.widget = this.options.verification.mountHandoff(host, operation); }
    catch { this.clearForm(); this.status.textContent = "Security verification is unavailable. No recovery request was sent. Choose the action for fresh verification or call the shop."; return; }
    const widget = this.widget;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.active() || !form.isConnected || fields.disabled || this.widget !== widget || !form.reportValidity()) return;
      const latest = this.client.snapshot();
      if (!(operation === "create" ? latest.phase === "idle" : latest.canCheck)) { this.clearForm(); this.refresh(); return; }
      let token: string | undefined;
      try { token = widget.takeToken(); } catch { /* No raw provider diagnostics in UI. */ }
      // Provider reads may synchronously trigger page/route lifecycle events; recheck ownership before HTTP.
      if (!this.active() || !form.isConnected || this.widget !== widget) { this.clearForm(); this.refresh(); return; }
      if (token === undefined) { this.clearForm(); this.refresh(); this.status.textContent = "Complete fresh security verification. No recovery request was sent. Choose the action again."; return; }
      fields.disabled = true; this.clearForm();
      const work = operation === "create" ? this.client.create(token) : this.client.check(token);
      this.refresh(); void work.then(() => { if (!this.retired) this.refresh(); }, () => {
        if (!this.retired) { this.refresh(); const current = this.client.snapshot(); if (current.phase === "idle" || current.expiresAfterMs > 0) this.status.textContent = "The recovery action could not start. Choose fresh verification or call the shop; do not repeat a money transfer."; }
      });
    });
    focusContent(legend);
  }
  private continue(): void {
    if (!this.active()) return;
    const continuation = this.client.takeContinuation(); this.refresh();
    if (!continuation) return;
    this.retire(); this.section.dataset.rfState = "consumed"; this.status.textContent = messages.consumed;
    try { this.options.onContinue(continuation); }
    catch { this.status.textContent = "Recovery access could not be opened. It cannot be transferred again. Call the shop; do not repeat an order or money transfer."; }
  }
  /** One-shot local repaint for cooldown/expiry only; no network polling, retries or renewal. */
  public refresh(): void {
    clearTimeout(this.timer); this.timer = undefined;
    if (this.retired) return;
    if (!this.section.isConnected || this.document.location.href !== this.location) { this.retire(); return; }
    if (this.paused || this.document.hidden) return;
    const state = this.client.snapshot(); this.section.dataset.rfState = state.phase;
    const busy = state.phase === "creating" || state.phase === "checking";
    this.section.setAttribute("aria-busy", String(busy));
    this.status.textContent = messages[state.phase] + (state.checkAfterMs > 0 ? ` Wait at least ${Math.ceil(state.checkAfterMs / 1000)} seconds before checking.` : "");
    this.code.replaceChildren();
    if (state.supportCode) { const value = textElement(this.document, "bdi", state.supportCode); value.setAttribute("dir", "ltr"); this.code.append("Support code (not proof of identity): ", value); }
    if (state.phase !== "idle" && !state.canCheck && !busy) this.clearForm();
    this.actions.replaceChildren();
    if (state.phase === "idle") this.actions.append(actionButton(this.document, "Prepare support code", () => this.prepare("create")));
    if (state.supportCode && !busy) { const check = actionButton(this.document, "Prepare recovery check", () => this.prepare("redeem")); check.disabled = !state.canCheck; this.actions.append(check); }
    if (state.phase === "ready") this.actions.append(actionButton(this.document, "Continue to receipt selection", () => this.continue()));
    styleCheckoutButtons(this.actions);
    if (state.expiresAfterMs > 0) {
      const delay = Math.min(state.expiresAfterMs, state.checkAfterMs > 0 ? state.checkAfterMs : Infinity);
      this.timer = setTimeout(() => this.refresh(), Math.max(1, Math.min(delay, 2147483647)));
    }
  }
  private retire(): void {
    if (this.retired) return;
    this.retired = true; this.observer.disconnect(); clearTimeout(this.timer); this.timer = undefined;
    this.client.close(); this.clearForm(); this.code.replaceChildren(); this.actions.replaceChildren();
    this.section.dataset.rfState = "closed"; this.section.setAttribute("aria-busy", "false"); this.status.textContent = messages.closed + " " + warning;
    const window = this.document.defaultView; window?.removeEventListener("pagehide", this.pagehide); window?.removeEventListener("hashchange", this.route); window?.removeEventListener("popstate", this.route);
    this.document.removeEventListener("visibilitychange", this.visibility);
  }
  public destroy(): void { this.retire(); this.root.replaceChildren(); }
}
