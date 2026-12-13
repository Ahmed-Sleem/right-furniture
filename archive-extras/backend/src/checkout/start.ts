/** Real document startup: no injectable provider, clock, transport or testing configuration. */
import "../browser/validation.js";
import { readPublicCheckoutConfig } from "./configuration.js";
import { mountStorefrontCheckout, type StorefrontWindow } from "./storefront.js";
import { textElement } from "../browser/dom.js";
const started = new WeakSet<Document>();
export function startPublicCheckout(window: StorefrontWindow): ReturnType<typeof mountStorefrontCheckout> | undefined {
  const document = window.document;
  if (started.has(document)) return;
  started.add(document);
  try {
    const config = readPublicCheckoutConfig(document);
    return mountStorefrontCheckout(window, { paymentMethods: config.paymentMethods, publicConfig: config.verification });
  } catch {
    const root = document.querySelector("#coView .co-main");
    if (root) { const notice = textElement(document, "p", "Ordering is unavailable. Call +20 1222290290 for help. If an order or transfer may have been sent, do not start another."); notice.setAttribute("role", "status"); root.replaceChildren(notice); }
    return undefined;
  }
}
