import type { AdminCustomersPage, AdminCustomerDetail } from "./customers-model.js";
import { P5_SEARCH_MIN, P5_SEARCH_MAX, P5_CUSTOMER_HISTORY_LIMIT, P5_STAFF_NOTE_MAX, P5_CANCELLATION_REASON_MAX } from "../workflows/p5-validation.js";
import { P8_STATE_MESSAGES, P8_VIEW_LABELS, p8PaymentStatusLabel, P8_ORDER_ACTION_LABELS } from "../workspace/p8-presentation.js";
import { actionButton, recordSearchForm, sectionNavigation, confirmedActionForm, focusContent, tableElement, textElement } from "./dom.js";
import type { AdminOrderDetail } from "./order-detail-model.js";
import type { P5OrderAction } from "../workflows/p5-order-policy.js";
import { adminEgp, type AdminOrdersPage } from "./orders-model.js";

export type AdminSection = "orders" | "customers";
export type AdminOrdersViewState = "idle" | "loading" | "ready" | "empty" | "error" | "denied" | "paused" | "invalid_search" | "conflict" | "uncertain" | "rejected";
export interface AdminOrdersViewActions {
  readonly selectSection: (section: AdminSection) => void;
  readonly openCustomer: (id: string) => void;
  readonly connect: () => void;
  readonly refresh: () => void;
  readonly search: (query: string) => void;
  readonly next: () => void;
  readonly close: () => void;
  readonly open: (id: string) => void;
  readonly review: (kind: P5OrderAction) => void;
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
  public constructor(private readonly root: HTMLElement, private readonly actions: AdminOrdersViewActions) {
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
  public render(state: AdminOrdersViewState, page?: AdminOrdersPage | AdminCustomersPage, query = "", focus = true): void {
    const document = this.document;
    this.heading.textContent = P8_VIEW_LABELS[this.section];
    this.content.setAttribute("aria-label", `${P8_VIEW_LABELS[this.section]} results`);
    this.controls.replaceChildren(); this.content.replaceChildren();
    this.main.dataset.rfState = state;
    this.main.setAttribute("aria-busy", String(state === "loading"));
    this.status.textContent = state === "idle" ? `Connect to the protected workspace to load ${this.section}.`
      : state === "paused" ? `Workspace cleared. Reconnect to load ${this.section}.`
      : state === "invalid_search" ? `Search must be empty or contain ${P5_SEARCH_MIN}–${P5_SEARCH_MAX} plain-text characters.`
      : state === "uncertain" ? "The action outcome could not be confirmed. Reconnect and check the latest order before trying another action."
      : state === "rejected" ? "The action was not accepted. Reload the order before another action."
      : P8_STATE_MESSAGES[state];
    if (state === "idle" || state === "paused" || state === "denied") {
      this.controls.append(actionButton(document, state === "idle" ? "Connect" : "Reconnect", this.actions.connect));
    } else if (state === "error" || state === "uncertain") {
      this.controls.append(actionButton(document, "Retry connection", this.actions.connect));
    } else if (state === "conflict" || state === "rejected") {
      this.controls.append(actionButton(document, "Reload order", this.actions.reload), actionButton(document, "Back to orders", this.actions.refresh));
    } else if (state === "ready" || state === "empty" || state === "invalid_search") {
      this.controls.append(recordSearchForm(document, this.section === "orders" ? "Search reference or primary mobile" : "Search name or primary mobile", query, P5_SEARCH_MAX, this.actions.search), actionButton(document, "Refresh first page", this.actions.refresh));
      if (page?.nextCursor !== undefined) this.controls.append(actionButton(document, "Next page", this.actions.next));
    }
    if (state !== "idle" && state !== "paused") this.controls.append(actionButton(document, "Clear workspace", this.actions.close));
    this.controls.append(sectionNavigation(document, [
      { id: "orders", label: P8_VIEW_LABELS.orders }, { id: "customers", label: P8_VIEW_LABELS.customers },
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
    if (focus) focusContent(this.content);
  }
  private finishDetail(state: "customer_detail" | "detail" | "review"): void {
    this.main.dataset.rfState = state; this.main.setAttribute("aria-busy", "false");
    for (const button of this.controls.querySelectorAll<HTMLButtonElement>("nav button")) button.disabled = false;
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
