import { P8_STATE_MESSAGES, P8_VIEW_LABELS, p8PaymentStatusLabel } from "../workspace/p8-presentation.js";
import { actionButton, buttonElement, focusContent, tableElement, textElement } from "./dom.js";
import { adminEgp, type AdminOrdersPage } from "./orders-model.js";

export type AdminOrdersViewState = "idle" | "loading" | "ready" | "empty" | "error" | "denied" | "paused" | "invalid_search";
export interface AdminOrdersViewActions {
  readonly connect: () => void;
  readonly refresh: () => void;
  readonly search: (query: string) => void;
  readonly next: () => void;
  readonly close: () => void;
}

/** One native screen implementation; no links/buttons for unfinished detail/actions/views. */
export class AdminOrdersView {
  private readonly document: Document;
  private readonly main: HTMLElement;
  private readonly status: HTMLParagraphElement;
  private readonly content: HTMLElement;
  private readonly controls: HTMLElement;
  public constructor(private readonly root: HTMLElement, private readonly actions: AdminOrdersViewActions) {
    this.document = root.ownerDocument;
    const document = this.document;
    this.main = document.createElement("main");
    this.main.dataset.rfWorkspace = "protected";
    const heading = textElement(document, "h1", P8_VIEW_LABELS.orders);
    this.status = document.createElement("p"); this.status.setAttribute("role", "status"); this.status.setAttribute("aria-live", "polite");
    this.controls = document.createElement("div");
    this.content = document.createElement("section"); this.content.setAttribute("aria-label", "Order results");
    this.main.append(heading, this.status, this.controls, this.content);
    root.replaceChildren(this.main);
  }
  public render(state: AdminOrdersViewState, page?: AdminOrdersPage, query = "", focus = true): void {
    const document = this.document;
    this.controls.replaceChildren(); this.content.replaceChildren();
    this.main.dataset.rfState = state;
    this.main.setAttribute("aria-busy", String(state === "loading"));
    this.status.textContent = state === "idle" ? "Connect to the protected workspace to load orders."
      : state === "paused" ? "Workspace cleared. Reconnect to load orders."
      : state === "invalid_search" ? "Search must be empty or contain 2–80 plain-text characters."
      : P8_STATE_MESSAGES[state];
    if (state === "idle" || state === "paused" || state === "denied") {
      this.controls.append(actionButton(document, state === "idle" ? "Connect" : "Reconnect", this.actions.connect));
    } else if (state === "error") {
      this.controls.append(actionButton(document, "Retry connection", this.actions.connect));
    } else if (state === "ready" || state === "empty" || state === "invalid_search") {
      const form = document.createElement("form");
      const label = textElement(document, "label", "Search reference or primary mobile");
      const input = document.createElement("input"); input.type = "search"; input.maxLength = 80;
      input.autocomplete = "off"; input.name = "query"; input.value = query;
      label.append(input);
      const submit = buttonElement(document, "Search", "submit");
      form.append(label, submit);
      form.addEventListener("submit", (event) => { event.preventDefault(); this.actions.search(input.value); });
      this.controls.append(form, actionButton(document, "Refresh first page", this.actions.refresh));
      if (page?.nextCursor !== undefined) this.controls.append(actionButton(document, "Next page", this.actions.next));
    }
    if (state !== "idle" && state !== "paused") this.controls.append(actionButton(document, "Clear workspace", this.actions.close));
    if (state === "ready" && page !== undefined) {
      this.content.append(tableElement(document, "Orders — payment status is read-only",
        ["Reference", "Order status", "Payment status", "Total"],
        page.orders.map((order) => [order.reference, order.status, p8PaymentStatusLabel(order.paymentState), adminEgp(order.totalPiastres)])));
    }
    if (focus) focusContent(this.content);
  }
  public destroy(): void { this.root.replaceChildren(); }
}
