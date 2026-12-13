/** Explicit application composition over the real catalogue hook; importing never enables public checkout. */
import "../browser/validation.js";
import { PersistentCheckoutCart, CHECKOUT_CART_KEY } from "./persistent-cart.js";
import { CheckoutRouteSession, type CheckoutSessionOptions } from "./session.js";
import { checkoutPaymentMethods } from "./view.js";
import { textElement } from "../browser/dom.js";
import type { RevisionedCartLine } from "./cart-reconciliation.js";

export interface StorefrontCartConnection {
  readonly container: HTMLElement;
  seed(): unknown;
  render(lines: readonly RevisionedCartLine[]): void;
  notice(message: string): void;
}
export interface StorefrontWindow extends Window {
  connectStorefrontCart(actions: { change(productId: string, variantId: string, delta: number): void; route(): void }): StorefrontCartConnection;
}
export interface StorefrontCheckoutOptions {
  readonly paymentMethods: unknown;
  readonly publicConfig?: unknown;
  readonly prepareVerification?: CheckoutSessionOptions["prepareVerification"];
  readonly connection?: CheckoutSessionOptions["connection"];
}
const documents = new WeakSet<Document>();
const UNAVAILABLE = "Cart unavailable. Call +20 1222290290 for help. If an order or transfer may have been sent, do not start another.";

/** One handoff for this document. Failure/teardown never re-enables the legacy storage writer. */
export function mountStorefrontCheckout(window: StorefrontWindow, options: StorefrontCheckoutOptions) {
  const methods = checkoutPaymentMethods(options.paymentMethods ?? null); const document = window.document;
  if (!window.isSecureContext || documents.has(document) || typeof window.connectStorefrontCart !== "function") throw new Error("Checkout is unavailable.");
  let closed = false; let available = false; let visited = window.location.hash === "#checkout";
  let cart: PersistentCheckoutCart | undefined; let session: CheckoutRouteSession | undefined;
  const status = textElement(document, "p", "Preparing your cart. No order has been sent."); status.setAttribute("role", "status");
  const root = textElement(document, "section", ""); root.className = "co-sec rf-checkout-app"; root.hidden = true;
  const notice = () => { if (!closed) { status.textContent = UNAVAILABLE; host.notice(UNAVAILABLE); } };
  const refresh = () => {
    if (closed || cart === undefined) return;
    try { host.render(cart.snapshot().lines); } catch { available = false; notice(); }
  };
  const pendingRoute = () => { if (session === undefined) route(); };
  const unlistenPending = () => { window.removeEventListener("hashchange", pendingRoute); window.removeEventListener("popstate", pendingRoute); };
  const destroy = () => {
    if (closed) return;
    closed = true; available = false; unlistenPending(); window.removeEventListener("storage", storage); window.removeEventListener("pagehide", destroy);
    const previous = session; session = undefined; previous?.destroy(); root.replaceChildren(); root.hidden = true;
    status.textContent = "Checkout cleared. Do not repeat an order or transfer that may have been sent. Call +20 1222290290 for help.";
  };
  const route = () => {
    if (closed) return;
    if (session !== undefined) { session.refreshRoute(); return; }
    if (window.location.hash === "#checkout") visited = true; else if (visited) destroy();
  };
  const storage = (event: StorageEvent) => {
    if (closed) return;
    try { if (event.storageArea === window.localStorage && (event.key === null || event.key === CHECKOUT_CART_KEY)) refresh(); }
    catch { available = false; notice(); }
  };
  // Claim synchronously before the first await; no cart click can race the old storage writer.
  const host = window.connectStorefrontCart({ route, change(productId, variantId, delta) {
    if (closed || !available || cart === undefined) { if (!closed) host.notice("Your cart is not ready. Call +20 1222290290 if you need help."); return; }
    void cart.change(productId, variantId, delta).then(refresh, () => { notice(); });
  } });
  documents.add(document); host.container.classList.add("rf-checkout-host"); host.container.replaceChildren(status, root);
  const summary = document.querySelector(".co-summary"); summary?.setAttribute("aria-label", "Cart estimate");
  const title = summary?.querySelector("h2"); if (title) title.textContent = "Cart estimate";
  window.addEventListener("pagehide", destroy); window.addEventListener("storage", storage);
  window.addEventListener("hashchange", pendingRoute); window.addEventListener("popstate", pendingRoute);
  const ready = PersistentCheckoutCart.open(window, () => host.seed()).then((persistent) => {
    if (closed) return;
    cart = persistent; available = true; refresh(); if (!available) return;
    const accepted = persistent.checkout.accepted.bind(persistent.checkout);
    persistent.checkout.accepted = (items) => Promise.resolve(accepted(items)).then((result) => { refresh(); return result; });
    status.textContent = ""; unlistenPending();
    session = new CheckoutRouteSession(root, { cart: persistent.checkout, paymentMethods: methods,
      ...(options.publicConfig === undefined ? {} : { publicConfig: options.publicConfig }),
      ...(options.prepareVerification === undefined ? {} : { prepareVerification: options.prepareVerification }),
      ...(options.connection === undefined ? {} : { connection: options.connection }),
    });
  }).catch(() => { available = false; notice(); });
  return Object.freeze({ ready, destroy });
}
