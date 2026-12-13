/** Explicit opt-in route owner. Importing this module cannot activate public checkout or provider IO. */
import { CheckoutView, type CheckoutVerification, type CheckoutViewOptions } from "./view.js";
import { prepareCheckoutVerification } from "./bootstrap.js";
import { ReconciledCheckoutCart } from "./cart-reconciliation.js";
import { focusContent, textElement } from "../browser/dom.js";

export interface CheckoutSessionOptions {
  readonly cart: ReconciledCheckoutCart;
  readonly publicConfig?: unknown;
  readonly paymentMethods?: CheckoutViewOptions["paymentMethods"];
  readonly connection?: CheckoutViewOptions["connection"];
  /** Test/application composition port. Default is the exact official-script bootstrap, never a bypass control. */
  readonly prepareVerification?: (signal: AbortSignal) => Promise<CheckoutVerification>;
}
const documents = new WeakSet<Document>();
const SUPPORT = "Checkout has been cleared. If an order or transfer may have been sent, do not start another. Call +20 1222290290 for help.";

/** A document has only one checkout intention. Leaving/reloading cannot silently construct a replacement. */
export class CheckoutRouteSession {
  private readonly document: Document;
  private view: CheckoutView | undefined;
  private pending: AbortController | undefined;
  private entered = false;
  private disposed = false;
  private retired = false;
  private generation = 0;
  private opener: HTMLElement | undefined;
  private readonly route = () => this.update();
  private readonly hidden = () => { if (this.document.hidden && this.pending !== undefined) this.retire(); };
  private readonly pagehide = () => { this.retire(); this.unlisten(); };

  public constructor(private readonly root: HTMLElement, private readonly options: CheckoutSessionOptions) {
    this.document = root.ownerDocument;
    if (!root.isConnected || !this.document.defaultView || documents.has(this.document) || !(options.cart instanceof ReconciledCheckoutCart)) throw new Error("Checkout is unavailable.");
    documents.add(this.document);
    const navigation = this.document.defaultView.performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    this.retired = navigation?.type === "reload" || navigation?.type === "back_forward";
    const window = this.document.defaultView;
    window.addEventListener("hashchange", this.route); window.addEventListener("popstate", this.route); window.addEventListener("pagehide", this.pagehide);
    this.document.addEventListener("visibilitychange", this.hidden); this.update();
  }
  private onRoute(): boolean { return this.document.location.hash === "#checkout"; }
  private notice(message: string): void {
    const status = textElement(this.document, "p", message); status.setAttribute("role", "status");
    this.root.replaceChildren(status);
  }
  private retire(): void {
    this.retired = true; this.generation++; this.pending?.abort(); this.pending = undefined;
    this.view?.destroy(); this.view = undefined; this.notice(SUPPORT);
  }
  private update(): void {
    this.root.hidden = !this.onRoute();
    if (!this.onRoute()) {
      if (this.entered) { this.retire(); this.root.replaceChildren(); if (this.opener?.isConnected) this.opener.focus(); }
      return;
    }
    if (this.retired) { this.notice(SUPPORT); return; }
    if (this.entered) return;
    this.entered = true; this.opener = this.document.activeElement as HTMLElement | undefined;
    if (!this.root.isConnected || this.document.hidden) { this.retire(); return; }
    const pending = new AbortController(); this.pending = pending; const generation = ++this.generation;
    this.notice("Preparing security verification. No order has been sent.");
    const prepare = this.options.prepareVerification ?? ((signal: AbortSignal) => prepareCheckoutVerification(this.document, this.options.publicConfig, signal));
    void Promise.resolve().then(() => {
      if (pending.signal.aborted) throw new Error("Checkout is unavailable.");
      return prepare(pending.signal);
    }).then((verification) => {
      if (pending.signal.aborted || generation !== this.generation || this.retired) return;
      if (!this.onRoute() || !this.root.isConnected || this.document.hidden) { this.retire(); this.root.hidden = !this.onRoute(); return; }
      this.pending = undefined;
      this.view = new CheckoutView(this.root, { cart: this.options.cart, verification, ...(this.options.paymentMethods === undefined ? {} : { paymentMethods: this.options.paymentMethods }), ...(this.options.connection === undefined ? {} : { connection: this.options.connection }) });
      const heading = this.root.querySelector<HTMLElement>("h2"); if (heading !== null) focusContent(heading);
    }).catch(() => {
      if (generation !== this.generation || pending.signal.aborted) return;
      this.retire(); this.notice("Security verification is unavailable. No new submission can start here. Call +20 1222290290 for help.");
    });
  }
  private unlisten(): void {
    const window = this.document.defaultView;
    window?.removeEventListener("hashchange", this.route); window?.removeEventListener("popstate", this.route); window?.removeEventListener("pagehide", this.pagehide);
    this.document.removeEventListener("visibilitychange", this.hidden);
  }
  public refreshRoute(): void { if (!this.disposed) this.update(); }
  public destroy(): void { this.disposed = true; this.retire(); this.unlisten(); this.root.replaceChildren(); this.root.hidden = true; }
}
