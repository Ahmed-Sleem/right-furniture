/** Bridge from the storefront's already-resolved cart, not a second migration/catalogue/storage owner. */
import { parseP5QuoteRequest, parseP5CartLines, P5_CART_LINE_LIMIT, type P5QuoteRequest, type P5CartLineInput } from "../workflows/p5-validation.js";
import { checkoutQuoteBody } from "./model.js";
import { isHttpRecord } from "../browser/http.js";

export type CheckoutCartUpdate = "updated" | "retained";
export interface CheckoutCartSource {
  read(): unknown;
  capture?(): unknown;
  unchanged?(): boolean;
  accepted?(items: readonly P5CartLineInput[]): CheckoutCartUpdate | Promise<CheckoutCartUpdate>;
}
export interface CheckoutDelivery { readonly governorate_city: string; readonly district: string; readonly address: string }

/** Local price/label/index metadata never crosses the API boundary. Invalid/unresolved lines are not silently repaired. */
function cartWireItems(cart: unknown) {
  if (!Array.isArray(cart) || cart.length < 1 || cart.length > P5_CART_LINE_LIMIT) throw new Error("Review the cart before checkout.");
  const items = cart.map((line: unknown) => {
    if (!isHttpRecord(line)) throw new Error("Invalid cart line.");
    return { product_id: line.productId, variant_id: line.variantId, quantity: line.q };
  });
  return items;
}

export function checkoutCartRequest(cart: unknown, delivery: CheckoutDelivery): Readonly<Record<string, unknown>> {
  return checkoutQuoteBody(parseP5QuoteRequest({ items: cartWireItems(cart), governorate_city: delivery.governorate_city, district: delivery.district, address: delivery.address }));
}

/** Shared P5 owner supplies bounds/distinctness/sorting without inventing delivery information. */
export function checkoutCartItems(cart: unknown): P5QuoteRequest["items"] {
  return parseP5CartLines(cartWireItems(cart));
}
