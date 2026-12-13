/** Unmounted native checkout: one controller, resolved-cart input and injected verification widget, no provider/storage owner. */
import "../browser/validation.js";
import { actionButton, buttonElement, focusContent, tableElement, textElement } from "../browser/dom.js";
import { formatEgp } from "../browser/money.js";
import { P5_PUBLIC_TEXT_LIMITS, type P5CartLineInput } from "../workflows/p5-validation.js";
import { sameP5CartLines } from "../workflows/p5-quote-token.js";
import { p8PublicReceiptMessage } from "../workspace/p8-public-flow.js";
import { P6_MAX_PROOF_BYTES } from "../workflows/p6-image.js";
import { CheckoutController, type CheckoutControllerOptions, type CheckoutState } from "./controller.js";
import { checkoutCartItems, checkoutCartRequest, type CheckoutCartSource } from "./cart.js";

/** Explicit adapter disables response fields; no token input/storage in application DOM. Server verifies freshness. */
export interface CheckoutVerification {
  mount(container: HTMLElement, operation: "order" | "proof"): { takeToken(): string | undefined; reset(): void; destroy(): void };
}
export type CheckoutPaymentMethod = "cod" | "instapay";
export function checkoutPaymentMethods(input: unknown = ["cod", "instapay"]): readonly CheckoutPaymentMethod[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 2 || new Set(input).size !== input.length || [...input].some((method) => method !== "cod" && method !== "instapay")) throw new Error("Checkout is unavailable.");
  return Object.freeze([...input] as CheckoutPaymentMethod[]);
}
export interface CheckoutViewOptions {
  readonly cart: CheckoutCartSource;
  readonly paymentMethods?: readonly CheckoutPaymentMethod[];
  readonly verification: CheckoutVerification;
  readonly connection?: Omit<CheckoutControllerOptions, "document" | "onOrderAccepted">;
}
const RELOAD_WARNING = "Keep this checkout open. Refreshing or leaving loses recovery details; if an order or transfer may have been sent, call us before starting another. Switching to your payment app is supported after the original transfer instructions appear.";
const SUPPORT = "Call +20 1222290290. Do not place another order, transfer again or upload a replacement proof for an uncertain payment.";

export class CheckoutView {
  private readonly controller: CheckoutController;
  private readonly document: Document;
  private readonly main: HTMLElement;
  private readonly status: HTMLParagraphElement;
  private readonly content: HTMLElement;
  private readonly heading: HTMLHeadingElement;
  private verificationOperation: "order" | "proof" | undefined;
  private widget: ReturnType<CheckoutVerification["mount"]> | undefined;
  private form: HTMLFormElement | undefined;
  private mode: "delivery" | "order" | "proof" | "recovery" | undefined;
  private quotedItems: readonly P5CartLineInput[] | undefined;
  private destroyed = false;
  private cartRetained = false;
  private readonly paymentMethods: readonly CheckoutPaymentMethod[];
  private statusText = "";
  private readonly onChange = () => this.render();

  public constructor(private readonly root: HTMLElement, private readonly options: CheckoutViewOptions) {
    this.document = root.ownerDocument; this.paymentMethods = checkoutPaymentMethods(options.paymentMethods);
    this.controller = new CheckoutController({ ...options.connection, document: this.document, onOrderAccepted: (items) => {
      try {
        const update = this.options.cart.accepted?.(items);
        if (update !== undefined && typeof update !== "string") void Promise.resolve(update).then((result) => this.cartUpdated(result), () => this.cartUpdated("retained"));
        else this.cartRetained = update === "retained";
      }
      catch { this.cartRetained = true; }
    } });
    const d = this.document;
    this.main = d.createElement("section"); this.main.dataset.rfCheckout = "native";
    this.main.setAttribute("aria-label", "Checkout");
    this.heading = textElement(d, "h2", "Checkout");
    this.status = textElement(d, "p", ""); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite"); this.status.setAttribute("aria-atomic", "true");
    this.content = d.createElement("div");
    const help = textElement(d, "a", "Call +20 1222290290 for help"); help.href = "tel:+201222290290";
    this.main.append(this.heading, textElement(d, "p", RELOAD_WARNING), this.status, this.content, help);
    root.replaceChildren(this.main); this.controller.addEventListener("change", this.onChange); this.render(false);
  }
  private cartUpdated(result: "updated" | "retained"): void {
    if (this.destroyed) return;
    this.cartRetained = result === "retained"; this.message(this.statusText);
  }
  private message(value: string): void { this.statusText = value; this.status.textContent = value + (this.cartRetained ? " Your order was received, but the cart could not be updated automatically. Review it; do not submit another order for these items." : ""); }
  private disposeWidget(): void {
    const widget = this.widget; this.widget = undefined;
    try { widget?.destroy(); } catch { /* A failed provider teardown must not prevent local privacy cleanup. */ }
    for (const host of this.content.querySelectorAll("[data-checkout-verification]")) host.replaceChildren();
  }
  private clear(): void {
    this.disposeWidget();
    // Explicitly scrub detached controls too: old event closures must not retain customer/file/default values.
    for (const input of this.content.querySelectorAll("input,textarea")) {
      if (input.tagName === "INPUT") { const field = input as HTMLInputElement; field.value = ""; field.defaultValue = ""; field.checked = false; field.defaultChecked = false; }
      else { const field = input as HTMLTextAreaElement; field.value = ""; field.defaultValue = ""; }
    }
    this.form = undefined; this.mode = undefined; this.verificationOperation = undefined; this.content.replaceChildren();
  }
  private field(form: HTMLElement, name: string, label: string, type = "text", purpose = "off", limit?: number, required = true): HTMLInputElement {
    const field = this.document.createElement("input"); field.name = name; field.type = type; field.required = required; field.setAttribute("autocomplete", purpose);
    if (limit !== undefined) field.maxLength = limit;
    const wrapper = textElement(this.document, "label", label); wrapper.className = type === "checkbox" ? "rf-checkout-confirm" : "co-field"; wrapper.append(field); form.append(wrapper); return field;
  }
  private textArea(form: HTMLElement, name: string, label: string, limit: number, required: boolean, purpose = "off"): HTMLTextAreaElement {
    const field = this.document.createElement("textarea"); field.name = name; field.maxLength = limit; field.required = required; field.setAttribute("autocomplete", purpose);
    const wrapper = textElement(this.document, "label", label); wrapper.className = "co-field full"; wrapper.append(field); form.append(wrapper); return field;
  }
  private newForm(mode: NonNullable<CheckoutView["mode"]>, label: string): { form: HTMLFormElement; fields: HTMLFieldSetElement } {
    const form = this.document.createElement("form"); form.setAttribute("aria-label", label);
    const fields = this.document.createElement("fieldset"); fields.className = "co-inactive co-fields"; fields.append(textElement(this.document, "legend", label)); form.append(fields);
    this.content.append(form); this.form = form; this.mode = mode; return { form, fields };
  }
  private active(form: HTMLFormElement): boolean { return !this.destroyed && this.form === form && form.isConnected && !form.querySelector("fieldset")?.disabled; }
  private submit(form: HTMLFormElement, action: () => void): void {
    form.addEventListener("submit", (event) => { event.preventDefault(); if (this.active(form) && form.reportValidity()) action(); });
  }
  private run(action: Promise<void>): void { void action.catch(() => { if (!this.destroyed) this.controller.close(); }); }
  private busy(value: boolean): void {
    const fieldset = this.form?.querySelector("fieldset"); if (fieldset !== null && fieldset !== undefined) fieldset.disabled = value;
    if (value) this.disposeWidget();
  }
  private verification(form: HTMLFormElement, fields: HTMLFieldSetElement, label: string, operation: "order" | "proof", action: (token: string) => void): void {
    this.field(fields, "confirmed", label, "checkbox").setAttribute("autocomplete", "off");
    const host = this.document.createElement("div"); host.dataset.checkoutVerification = ""; host.setAttribute("aria-label", "Security verification"); fields.append(host);
    fields.append(buttonElement(this.document, label, "submit"));
    this.verificationOperation = operation; this.mountWidget(host, operation);
    this.submit(form, () => {
      const widget = this.widget; let token: string | undefined;
      try { token = widget?.takeToken(); widget?.reset(); } catch { token = undefined; }
      if (token === undefined || token.length === 0) { this.message("Complete fresh security verification before submitting. Nothing was sent."); return; }
      action(token);
    });
  }
  private mountWidget(host: HTMLElement, operation: "order" | "proof"): void {
    if (this.widget !== undefined) return;
    host.replaceChildren();
    try { this.widget = this.options.verification.mount(host, operation); }
    catch { this.widget = undefined; host.replaceChildren(actionButton(this.document, "Retry security verification", () => this.mountWidget(host, operation))); this.message("Security verification is unavailable. Nothing was sent. Call us for help."); }
  }
  private remountWidget(): void {
    const host = this.content.querySelector<HTMLElement>("[data-checkout-verification]");
    if (this.widget === undefined && host !== null && this.verificationOperation !== undefined) this.mountWidget(host, this.verificationOperation);
  }
  private delivery(): void {
    const { form, fields } = this.newForm("delivery", "Delivery address for your quote"); const limits = P5_PUBLIC_TEXT_LIMITS;
    const city = this.field(fields, "governorate_city", "Governorate / city", "text", "shipping address-level1", limits.area);
    const district = this.field(fields, "district", "District", "text", "shipping address-level2", limits.area);
    const address = this.textArea(fields, "address", "Street address", limits.address, true, "shipping street-address");
    fields.append(buttonElement(this.document, "Get current quote", "submit"));
    this.submit(form, () => {
      let request: Readonly<Record<string, unknown>>;
      try { const cart = this.options.cart.capture?.() ?? this.options.cart.read(); request = checkoutCartRequest(cart, { governorate_city: city.value, district: district.value, address: address.value }); this.quotedItems = checkoutCartItems(cart); }
      catch { this.quotedItems = undefined; this.message("Review your cart and delivery fields. Use valid product choices and quantities before requesting a quote. Nothing was sent."); return; }
      this.run(this.controller.quote(request));
    });
  }
  private cartUnchanged(): boolean {
    try { if (this.options.cart.unchanged?.() !== false && this.quotedItems !== undefined && sameP5CartLines(this.quotedItems, checkoutCartItems(this.options.cart.read()))) return true; } catch { /* Invalid current cart must not submit a stale quote. */ }
    this.quotedItems = undefined; this.controller.invalidateQuote(); this.message("Your cart changed. Review it and request a new quote before ordering. Nothing was sent."); return false;
  }
  private order(state: Extract<CheckoutState, { kind: "ready" }>): void {
    const d = this.document; const quote = state.quote;
    this.content.append(tableElement(d, "Current server quote", ["Item", "Choice", "Quantity", "Unit price", "Line total"], quote.lines.map((line) => [line.product_label, line.variant_label, String(line.quantity), formatEgp(line.unit_price_piastres), formatEgp(line.line_total_piastres)])),
      textElement(d, "p", `Subtotal: ${formatEgp(quote.subtotal_piastres)} · Delivery: ${formatEgp(quote.delivery_fee_piastres)} · Total: ${formatEgp(quote.total_piastres)} · Tax included`),
      textElement(d, "p", `Quote expires at ${quote.expires_at}.`));
    const { form, fields } = this.newForm("order", "Customer and payment details"); const limits = P5_PUBLIC_TEXT_LIMITS;
    const name = this.field(fields, "name", "Full name", "text", "shipping name", limits.name);
    const mobile = this.field(fields, "primary_mobile", "Egyptian mobile", "tel", "shipping tel");
    const email = this.field(fields, "email", "Email", "email", "shipping email", limits.email);
    const spare1 = this.field(fields, "spare_mobile_1", "Spare Egyptian mobile (optional)", "tel", "off", undefined, false);
    const spare2 = this.field(fields, "spare_mobile_2", "Second spare Egyptian mobile (optional)", "tel", "off", undefined, false);
    const notes = this.textArea(fields, "delivery_notes", "Delivery notes (optional)", limits.notes, false);
    const label = textElement(d, "label", "Payment method"); label.className = "co-field"; const method = d.createElement("select"); method.name = "payment_method"; method.required = true;
    for (const [value, text] of [["", "Choose a payment method"], ["cod", "Cash on delivery"], ["instapay", "InstaPay — staff-checked transfer"]] as const) { const option = textElement(d, "option", text); option.value = value; if (value === "" || this.paymentMethods.includes(value)) method.append(option); }
    label.append(method);
    fields.append(label, textElement(d, "p", this.paymentMethods.map((enabled) => enabled === "cod" ? "COD: order received, then staff calls." : "InstaPay: transfer with the exact code, upload proof, then staff verifies the external payment. Proof alone is not payment confirmation.").join(" ")));
    this.verification(form, fields, "Confirm and place this order", "order", (token) => {
      if (!this.paymentMethods.includes(method.value as CheckoutPaymentMethod)) { this.message("Choose an available payment method. Nothing was sent."); return; }
      if (!this.cartUnchanged()) return;
      this.run(this.controller.submit({ name: name.value, primary_mobile: mobile.value, email: email.value, spare_mobiles: [spare1.value, spare2.value].filter((value) => value.trim() !== ""), payment_method: method.value,
        ...(notes.value.trim() === "" ? {} : { delivery_notes: notes.value }) }, token));
    });
    fields.append(actionButton(d, "Edit delivery or refresh quote", () => this.controller.invalidateQuote()));
  }
  private proof(): void {
    const { form, fields } = this.newForm("proof", "Upload proof for this transfer");
    const file = this.field(fields, "proof", "Transfer proof (JPEG, PNG or WebP)", "file"); file.accept = "image/jpeg,image/png,image/webp";
    fields.append(textElement(this.document, "p", `Choose one image up to ${P6_MAX_PROOF_BYTES / (1024 * 1024)} MiB. The server checks the actual image; proof is not payment verification.`));
    this.verification(form, fields, "Confirm and upload this proof", "proof", (token) => {
      const selected = file.files;
      if (selected === null || selected.length !== 1) { this.message("Choose exactly one proof image. Nothing was sent."); return; }
      // File bounds/canonicalization are owned by the existing controller/P8 helper, image authority by P6.
      this.run(this.controller.upload(selected[0]!, token));
    });
  }
  private render(focus = true): void {
    if (this.destroyed) return;
    const state = this.controller.snapshot(); this.main.dataset.rfState = state.kind;
    const busy = ["quoting", "submitting", "uploading"].includes(state.kind); this.main.setAttribute("aria-busy", String(busy));
    if (busy) { this.busy(true); this.message(state.kind === "quoting" ? "Requesting your current quote…" : "Sending once. Please wait; do not refresh or start another submission."); return; }
    const same = state.kind === "ready" && this.mode === "order" || state.kind === "receipt" && state.receipt.kind === "manual_transfer_awaiting_proof" && this.mode === "proof"
      || state.kind === "uncertain" && this.mode === "recovery" || state.kind === "error" && this.mode === "delivery";
    if (!same) this.clear(); else this.busy(false);
    switch (state.kind) {
      case "idle": this.quotedItems = undefined; this.message("Review your cart and enter delivery details to request a current server quote."); if (this.mode !== "delivery") this.delivery(); break;
      case "error": this.quotedItems = undefined; this.message(state.reason === "quote_expired" ? "Your quote expired. Request a current quote before ordering." : "The quote could not be accepted. Check your cart and delivery details, then request a quote. Nothing has been ordered."); if (this.mode !== "delivery") this.delivery(); break;
      case "ready": this.message(state.issue === "method_unavailable" ? "That payment method is unavailable. No order was created. Choose another method and complete fresh verification." : state.issue !== undefined ? "Check customer details and complete fresh verification. This attempt was not accepted." : "Review the server quote, customer details and payment method before placing this order."); if (this.mode !== "order") this.order(state); else this.remountWidget(); break;
      case "receipt": {
        this.quotedItems = undefined;
        const receipt = state.receipt;
        if (receipt.kind === "manual_transfer_awaiting_proof") {
          this.message(state.issue === undefined ? "Order received. Transfer and proof are still required; payment is not confirmed." : "Check the proof file and complete fresh verification. Nothing was uploaded by this attempt.");
          if (this.mode !== "proof") {
            this.content.append(textElement(this.document, "p", `Reference: ${receipt.reference}`), textElement(this.document, "p", `Transfer exactly ${formatEgp(receipt.expectedTotalPiastres)} to ${receipt.instructions.recipientLabel}: ${receipt.instructions.recipientAddress}`),
              textElement(this.document, "p", `Include this exact transfer code in the payment notes: ${receipt.transferCode}`), textElement(this.document, "p", "Use this original transfer only. Uploading proof does not mark payment checked; staff must match the exact code and amount externally."));
            this.proof();
          } else this.remountWidget();
        } else { this.message(p8PublicReceiptMessage(receipt)); this.content.append(textElement(this.document, "p", receipt.kind === "order_submitted" ? "Staff will call you to arrange your order. Payment is due on delivery." : "Staff will verify the exact transfer code and amount. Order handling is separate.")); }
        break;
      }
      case "uncertain": {
        this.quotedItems = undefined; this.message("We cannot confirm the result. Do not start another order or transfer. You may recover only this original submission while it remains valid, using fresh verification.");
        if (this.mode !== "recovery") { const { form, fields } = this.newForm("recovery", state.operation === "order" ? "Recover original order" : "Recover original proof upload");
          this.verification(form, fields, "Recover this original submission only", state.operation, (token) => this.run(state.operation === "order" ? this.controller.retryOrder(token) : this.controller.retryProof(token)));
        } else this.remountWidget();
        break;
      }
      case "paused": this.quotedItems = undefined; this.message("Transfer details are hidden. Return here to continue this original transfer before it expires. Do not transfer again."); this.content.append(actionButton(this.document, "Continue original transfer", () => this.controller.resumeTransfer())); break;
      case "support": this.quotedItems = undefined; this.message(`${state.reference === undefined ? "" : `Reference: ${state.reference}. `}${SUPPORT}`); break;
      case "closed": this.quotedItems = undefined; this.message(state.needsSupport ? SUPPORT : "Checkout cleared. No automatic restart is available here. If you already sent an order or transfer, contact us before starting another."); break;
    }
    for (const button of this.content.querySelectorAll("button")) button.classList.add("btn", button.type === "submit" ? "acc" : "o");
    if (focus && !same) focusContent(this.heading);
  }
  public destroy(): void {
    if (this.destroyed) return;
    this.controller.close(); this.destroyed = true; this.controller.removeEventListener("change", this.onChange); this.clear(); this.quotedItems = undefined; this.root.replaceChildren();
  }
}
