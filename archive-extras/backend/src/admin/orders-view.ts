import { adminInstapayEvidenceLabel, adminInstapayCanViewProof, adminInstapayFilter, type AdminInstapayFilter, type AdminInstapayDetail, type AdminInstapayAction, type AdminInstapayPage } from "./instapay-model.js";
import { P6_REJECTION_REASON_MAX } from "../workflows/p6-validation.js";
import { parseP6ReceiptProfile, P6_REVIEW_CODE_MAX, P6_REVIEW_STATES, type P6ReceiptProfile } from "../workflows/p6-review.js";
import { P8_CURRENT_DATE_RANGE_MAX_DAYS } from "../workspace/p8-admin-client.js";
import type { AdminAnalyticsRange, AdminOrderAnalytics } from "./analytics-model.js";
import type { AdminCustomersPage, AdminCustomerDetail } from "./customers-model.js";
import { P5_SEARCH_MIN, P5_SEARCH_MAX, P5_CUSTOMER_HISTORY_LIMIT, P5_STAFF_NOTE_MAX, P5_CANCELLATION_REASON_MAX } from "../workflows/p5-validation.js";
import { P8_STATE_MESSAGES, P8_VIEW_LABELS, p8PaymentStatusLabel, P8_ORDER_ACTION_LABELS, P8_INSTAPAY_ACTION_LABELS } from "../workspace/p8-presentation.js";
import { actionButton, privateProofImage, dateRangeForm, recordSearchForm, sectionNavigation, confirmedActionForm, focusContent, tableElement, textElement } from "./dom.js";
import type { AdminOrderDetail } from "./order-detail-model.js";
import type { P5OrderAction } from "../workflows/p5-order-policy.js";
import { adminEgp, type AdminOrdersPage } from "./orders-model.js";

export type AdminSection = "orders" | "customers" | "analytics" | "instapay";
export type AdminOrdersViewState = "idle" | "loading" | "ready" | "empty" | "error" | "denied" | "paused" | "invalid_search" | "conflict" | "uncertain" | "rejected" | "range" | "invalid_range" | "invalid_filter";
export interface AdminOrdersViewActions {
  readonly receiptSupport?: (id: string) => void;
  readonly showProof: () => void;
  readonly hideProof: () => void;
  readonly proofError: () => void;
  readonly filterInstapay: (state: string, code: string) => void;
  readonly openAttempt: (id: string) => void;
  readonly analytics: (from: string, to: string) => void;
  readonly selectSection: (section: AdminSection) => void;
  readonly openCustomer: (id: string) => void;
  readonly connect: () => void;
  readonly refresh: () => void;
  readonly search: (query: string) => void;
  readonly next: () => void;
  readonly close: () => void;
  readonly open: (id: string) => void;
  readonly review: (kind: P5OrderAction | AdminInstapayAction) => void;
  readonly submit: (value: string, confirmed: boolean) => void;
  readonly cancelReview: () => void;
  readonly reload: () => void;
}

/** One native screen implementation; no links/buttons for unfinished views/resources. */
export class AdminOrdersView {
  private readonly document: Document;
  private readonly main: HTMLElement;
  private readonly status: HTMLParagraphElement;
  private readonly content: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly heading: HTMLHeadingElement;
  public section: AdminSection = "orders";
  public constructor(private readonly root: HTMLElement, private readonly actions: AdminOrdersViewActions, private readonly receiptProfile:P6ReceiptProfile = "private") {
    parseP6ReceiptProfile(receiptProfile);
    this.document = root.ownerDocument;
    const document = this.document;
    this.main = document.createElement("main");
    this.main.dataset.rfWorkspace = "protected";
    this.heading = textElement(document, "h1", P8_VIEW_LABELS.orders);
    this.status = document.createElement("p"); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite");
    this.controls = document.createElement("div");
    this.content = document.createElement("section"); this.content.setAttribute("aria-label", "Order results");
    this.main.append(this.heading, this.status, this.controls, this.content);
    root.replaceChildren(this.main);
  }
  public render(state: AdminOrdersViewState, page?: AdminOrdersPage | AdminCustomersPage | AdminInstapayPage, query = "", focus = true, range?: AdminAnalyticsRange, filter: AdminInstapayFilter = adminInstapayFilter()): void {
    const document = this.document;
    this.heading.textContent = P8_VIEW_LABELS[this.section];
    this.content.setAttribute("aria-label", `${P8_VIEW_LABELS[this.section]} results`);
    this.controls.replaceChildren(); this.content.replaceChildren();
    this.main.dataset.rfState = state;
    this.main.setAttribute("aria-busy", String(state === "loading"));
    this.status.textContent = state === "idle" ? `Connect to the protected workspace to load ${this.section}.`
      : state === "paused" ? `Workspace cleared. Reconnect to load ${this.section}.`
      : state === "range" ? `Select 1–${P8_CURRENT_DATE_RANGE_MAX_DAYS} inclusive UTC calendar days to load order analytics.`
      : state === "invalid_range" ? `Enter valid dates spanning 1–${P8_CURRENT_DATE_RANGE_MAX_DAYS} inclusive UTC calendar days. Nothing was sent.`
      : state === "invalid_filter" ? `Choose a review state and an empty or exact 1–${P6_REVIEW_CODE_MAX} printable ASCII transfer code. Nothing was sent.`
      : state === "invalid_search" ? `Search must be empty or contain ${P5_SEARCH_MIN}–${P5_SEARCH_MAX} plain-text characters.`
      : state === "uncertain" ? `The action outcome could not be confirmed. Reconnect and check the latest ${this.section === "instapay" ? "attempt" : "order"} before trying another action.`
      : state === "rejected" ? `The action was not accepted. Reload the ${this.section === "instapay" ? "attempt" : "order"} before another action.`
      : P8_STATE_MESSAGES[state];
    if (state === "idle" || state === "paused" || state === "denied") {
      this.controls.append(actionButton(document, state === "idle" ? "Connect" : "Reconnect", this.actions.connect));
    } else if (state === "error" || state === "uncertain") {
      this.controls.append(actionButton(document, "Retry connection", this.actions.connect));
    } else if (state === "conflict" || state === "rejected") {
      this.controls.append(actionButton(document, this.section === "instapay" ? "Reload attempt" : "Reload order", this.actions.reload), actionButton(document, this.section === "instapay" ? "Back to InstaPay queue" : "Back to orders", this.actions.refresh));
    } else if (state === "ready" || state === "empty" || state === "invalid_search" || state === "invalid_filter") {
      if (this.section === "instapay") this.controls.append(recordSearchForm(document, "Exact transfer code (optional)", filter.code ?? "", P6_REVIEW_CODE_MAX,
        (code, state) => this.actions.filterInstapay(state ?? "", code), { label: "Payment review state", value: filter.state,
          options: [...P6_REVIEW_STATES.map((value) => ({ value, label: p8PaymentStatusLabel(value) })), { value: "all", label: "All review states" }] }), actionButton(document, "Refresh first page", this.actions.refresh));
      else this.controls.append(recordSearchForm(document, this.section === "orders" ? "Search reference or primary mobile" : "Search name or primary mobile", query, P5_SEARCH_MAX, this.actions.search), actionButton(document, "Refresh first page", this.actions.refresh));
      if (page?.nextCursor !== undefined) this.controls.append(actionButton(document, "Next page", this.actions.next));
    }
    if (state === "range" || state === "invalid_range") this.controls.append(dateRangeForm(document, range?.from ?? "", range?.to ?? "", this.actions.analytics));
    if (state !== "idle" && state !== "paused") this.controls.append(actionButton(document, "Clear workspace", this.actions.close));
    this.controls.append(sectionNavigation(document, [
      { id: "orders", label: P8_VIEW_LABELS.orders }, { id: "customers", label: P8_VIEW_LABELS.customers }, { id: "analytics", label: P8_VIEW_LABELS.analytics }, { id: "instapay", label: P8_VIEW_LABELS.instapay },
    ], this.section, state === "loading", this.actions.selectSection));
    if (state === "ready" && page !== undefined && "orders" in page) {
      this.content.append(tableElement(document, "Orders — payment status is read-only",
        ["Reference", "Order status", "Payment status", "Total", "Details"],
        page.orders.map((order) => [order.reference, order.status, p8PaymentStatusLabel(order.paymentState), adminEgp(order.totalPiastres), actionButton(document, `View ${order.reference}`, () => this.actions.open(order.id))])));
    }
    if (state === "ready" && page !== undefined && "customers" in page) {
      this.content.append(tableElement(document, "Customers — identity is primary mobile", ["Primary mobile", "Latest name", "Latest email", "Last activity", "Details"],
        page.customers.map((customer) => [customer.primaryMobile, customer.latestName, customer.latestEmail ?? "", customer.lastActivityAt, actionButton(document, `View customer ${customer.primaryMobile}`, () => this.actions.openCustomer(customer.id))])));
    }
    if ((state === "ready" || state === "empty") && page !== undefined && "attempts" in page) {
      this.content.append(textElement(document, "p", `Applied review state: ${filter.state}; exact transfer code: ${filter.code ?? "not filtered"}. Payment status is read-only; proof does not establish payment.`));
      this.content.append(tableElement(document, "InstaPay attempts — payment status is read-only", ["Order reference", "Order status", "Payment status", "Expected amount", "Transfer code", this.receiptProfile === "telegram" ? "Receipt evidence" : "Proof recorded", "Created at", "Details"],
        page.attempts.map((attempt) => [attempt.reference, attempt.order_status, p8PaymentStatusLabel(attempt.payment_state), adminEgp(attempt.expected_amount_piastres), attempt.transfer_code ?? "Not recorded", adminInstapayEvidenceLabel(attempt), attempt.created_at,
          actionButton(document, `View attempt ${attempt.attempt_id}`, () => this.actions.openAttempt(attempt.attempt_id))])));
    }
    if (focus) focusContent(this.content);
  }
  public analytics(data: AdminOrderAnalytics, range: AdminAnalyticsRange): void {
    this.render("range", undefined, "", false, range);
    this.main.dataset.rfState = "analytics_ready";
    this.status.textContent = `Order analytics for ${range.from} through ${range.to}, inclusive UTC calendar days.`;
    const document = this.document;
    this.content.append(textElement(document, "p", "Current states of orders created in these UTC days. Requested totals include unpaid and cancelled orders and delivery charges; they are not revenue or collected money. These metrics are not an atomic accounting snapshot."),
      tableElement(document, "Order counts by current status", ["Order status", "Count"], Object.entries(data.orderCounts).map(([status, count]) => [status, String(count)])),
      tableElement(document, "Order request and COD metrics", ["Metric", "Server aggregate"], [
        ["Requested order total (not revenue)", adminEgp(data.requestedTotalPiastres)],
        ["Orders with COD recorded collected", String(data.codCollectedCount)],
      ]), textElement(document, "p", "The COD count is for orders created in the selected days that are currently recorded as COD paid. It is not a COD amount or collections occurring during that period."));
    focusContent(this.content);
  }
  private finishDetail(state: "customer_detail" | "detail" | "review" | "attempt_detail"): void {
    this.main.dataset.rfState = state; this.main.setAttribute("aria-busy", "false");
    for (const button of this.controls.querySelectorAll<HTMLButtonElement>("nav button")) button.disabled = false;
  }
  public removeProof(): void { for (const image of this.content.querySelectorAll("img")) { image.removeAttribute("src"); image.remove(); } }
  public attemptDetail(attempt: AdminInstapayDetail, proofUrl?: string, failed = false, review?: AdminInstapayAction, invalid = false): void {
    if ((attempt.receipt_profile === "telegram") !== (this.receiptProfile === "telegram")) throw new Error("Receipt profile mismatch.");
    this.render("loading", undefined, "", false); this.finishDetail(review === undefined ? "attempt_detail" : "review");
    this.status.textContent = failed && this.receiptProfile === "private" ? "The private image could not be displayed. It was cleared; reload the attempt or explicitly retry viewing." : `InstaPay attempt for ${attempt.reference}. Payment status is read-only; a recorded proof does not establish payment.`;
    const document = this.document;
    this.controls.prepend(actionButton(document, "Back to InstaPay queue", this.actions.refresh), actionButton(document, "Reload attempt", this.actions.reload));
    this.content.append(tableElement(document, "InstaPay attempt record", ["Field", "Server record"], [
      ["Attempt ID", attempt.attempt_id], ["Order reference", attempt.reference], ["Order status", attempt.order_status], ["Revision", String(attempt.revision)],
      ["Transfer code", attempt.transfer_code ?? "Not recorded"], ["Expected amount", adminEgp(attempt.expected_amount_piastres)],
      ["Payment status", p8PaymentStatusLabel(attempt.payment_state)], [this.receiptProfile === "telegram" ? "Receipt evidence" : "Proof recorded", adminInstapayEvidenceLabel(attempt)], ["Created at", attempt.created_at],
    ]), actionButton(document, `View ${attempt.reference}`, () => this.actions.open(attempt.order_id)));
    if (this.receiptProfile === "private" && review === undefined && adminInstapayCanViewProof(attempt)) this.controls.append(actionButton(document, proofUrl === undefined ? "View private proof" : "Hide private proof", proofUrl === undefined ? this.actions.showProof : this.actions.hideProof));
    if (this.receiptProfile === "private" && proofUrl !== undefined) this.content.append(privateProofImage(document, proofUrl, `Private receipt image for ${attempt.reference}; not confirmation of payment.`, this.actions.proofError));
    if (this.receiptProfile === "telegram") this.content.append(textElement(document, "p", "This workspace never displays or downloads receipt files. Inspect a forwarded receipt in the staff Telegram group and verify actual received funds by exact transfer code and amount. Delivery is not payment confirmation. Historical private files are not available here. If delivery is unconfirmed, use the established phone-support procedure; do not request another transfer or assume it failed."));
    if (review === undefined) {
      if (this.receiptProfile === "telegram" && this.actions.receiptSupport) this.controls.append(actionButton(document, "Receipt history and phone support", () => this.actions.receiptSupport!(attempt.attempt_id)));
      for (const kind of attempt.allowedActions) this.controls.append(actionButton(document, P8_INSTAPAY_ACTION_LABELS[kind], () => this.actions.review(kind)));
      focusContent(this.content);
    } else {
      const match = `transfer code ${attempt.transfer_code ?? "not recorded"} and exact expected amount ${adminEgp(attempt.expected_amount_piastres)}`;
      this.status.textContent = invalid ? "Check the required acknowledgment and bounded plain-text rejection reason. Nothing was sent."
        : `Review ${P8_INSTAPAY_ACTION_LABELS[review]} for ${attempt.reference}, revision ${attempt.revision}. Check external collected-payment records for ${match}. A screenshot is not a payment match. This decision does not change the order status.`;
      const form = confirmedActionForm(document, { label: P8_INSTAPAY_ACTION_LABELS[review],
        ...(review === "instapay_reject" ? { textLabel: "Rejection reason (required, no bank-account or private transfer details)" } : {}),
        confirmationLabel: review === "instapay_confirm" ? `I checked the external collected-payment records and confirmed ${match} match this order.` : "I reviewed this attempt and confirm rejection with the stated reason.",
        cancelLabel: "Back to attempt", requiredText: review === "instapay_reject", maxLength: P6_REJECTION_REASON_MAX,
        submit: this.actions.submit, cancel: this.actions.cancelReview });
      this.content.prepend(form); form.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    }
  }
  public customerDetail(customer: AdminCustomerDetail): void {
    this.render("loading", undefined, "", false);
    this.finishDetail("customer_detail");
    this.status.textContent = `Customer ${customer.primaryMobile}. Latest fields are convenience values; order snapshots remain historical truth.`;
    this.controls.prepend(actionButton(this.document, "Back to customers", this.actions.refresh), actionButton(this.document, "Reload customer", this.actions.reload));
    const document = this.document;
    this.content.append(tableElement(document, "Current customer convenience values", ["Field", "Server record"], [
      ["Primary mobile", customer.primaryMobile], ["Latest name", customer.latestName], ["Latest email", customer.latestEmail ?? ""], ["Last activity", customer.lastActivityAt],
    ]), tableElement(document, `Recent orders — up to ${P5_CUSTOMER_HISTORY_LIMIT}`, ["Reference", "Status", "Payment", "Total", "Historical snapshot"],
      customer.orders.map((order) => [order.reference, order.status, p8PaymentStatusLabel(order.paymentState), adminEgp(order.totalPiastres), actionButton(document, `View ${order.reference}`, () => this.actions.open(order.id))])),
    tableElement(document, `Recent consultations — up to ${P5_CUSTOMER_HISTORY_LIMIT}`, ["Reference", "Lifecycle", "Time"], customer.consultations.map((item) => [item.reference, item.lifecycle, item.createdAt])));
    focusContent(this.content);
  }
  public detail(order: AdminOrderDetail, review?: P5OrderAction, invalid = false): void {
    this.render("loading", undefined, "", false);
    this.finishDetail(review === undefined ? "detail" : "review");
    this.status.textContent = invalid ? "Check the required confirmation and bounded note or reason. Nothing was sent."
      : review === undefined ? `Order ${order.reference}. Revision ${order.revision}. Payment status is read-only.`
      : `Review ${P8_ORDER_ACTION_LABELS[review]} for ${order.reference}, revision ${order.revision}, total ${adminEgp(order.totalPiastres)}. COD collection must reflect money actually collected.`;
    this.controls.prepend(actionButton(this.document, "Back to orders", this.actions.refresh), actionButton(this.document, "Reload order", this.actions.reload));
    const document = this.document;
    this.content.append(tableElement(document, `Order ${order.reference}`, ["Field", "Server record"], [
      ["Order status", order.status], ["Payment status", p8PaymentStatusLabel(order.paymentState)],
      ["Subtotal", adminEgp(order.subtotalPiastres)], ["Delivery fee", adminEgp(order.deliveryFeePiastres)], ["Total", adminEgp(order.totalPiastres)],
      ["Name", order.contact.name], ["Primary mobile", order.contact.primaryMobile], ["Email", order.contact.email], ["Spare mobiles", order.contact.spareMobiles.join(", ")],
      ["City/governorate", order.delivery.governorateCity], ["District", order.delivery.district], ["Address", order.delivery.address], ["Delivery notes", order.delivery.notes ?? ""],
    ]), tableElement(document, "Order items", ["Product", "Variant", "Unit price", "Quantity"], order.lines.map((line) => [line.productLabel, line.variantLabel, adminEgp(line.unitPricePiastres), String(line.quantity)])),
    tableElement(document, "Order history", ["Event", "Note", "Time"], order.events.map((event) => [event.type, event.note ?? "", event.createdAt])));
    if (order.eventHistoryTruncated) this.content.append(textElement(document, "p", "Only the latest order history events are shown. Older events remain in the protected audit records."));
    if (review === undefined) {
      for (const kind of order.allowedActions) this.controls.append(actionButton(document, P8_ORDER_ACTION_LABELS[kind], () => this.actions.review(kind)));
      focusContent(this.content);
    } else {
      const form = confirmedActionForm(document, { label: P8_ORDER_ACTION_LABELS[review], textLabel: review === "order_cancel" ? "Cancellation reason (required)" : "Staff note (optional)",
        requiredText: review === "order_cancel", maxLength: review === "order_cancel" ? P5_CANCELLATION_REASON_MAX : P5_STAFF_NOTE_MAX, submit: this.actions.submit, cancel: this.actions.cancelReview });
      this.content.prepend(form); form.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    }
  }
  public destroy(): void { this.root.replaceChildren(); }
}
