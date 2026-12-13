/** Checkout input/display projection only; P5 owns prices/contact rules and P8/P6 own receipt/payment/proof authority. */
import * as z from "zod";
import { parseP5QuoteRequest, parseP5OrderSubmission, P5_CART_LINE_LIMIT, type P5QuoteRequest } from "../workflows/p5-validation.js";
import { sameP5CartLines } from "../workflows/p5-quote-token.js";
import { normalizeBoundedPlainText } from "../workflows/p4-validation.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import { boundedJsonBody, isHttpRecord } from "../browser/http.js";
import { isP8CheckoutPaymentMethod, p8PublicReceipt } from "../workspace/p8-public-flow.js";
import type { P8HttpResponse } from "../workspace/p8-contract.js";

export function checkoutQuoteBody(input: P5QuoteRequest): Readonly<Record<string, unknown>> {
  return { items: input.items.map((line) => ({ product_id: line.productId, variant_id: line.variantId, quantity: line.quantity })),
    governorate_city: input.delivery.governorateCity, district: input.delivery.district, address: input.delivery.address };
}
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const label = z.string().transform((value) => normalizeBoundedPlainText(value, 1, 160, "quote label"));
const quoteDisplaySchema = z.object({
  lines: z.array(z.object({ product_id: z.string(), variant_id: z.string(), product_label: label, variant_label: label,
    quantity: z.number(), unit_price_piastres: integer, line_total_piastres: integer })).min(1).max(P5_CART_LINE_LIMIT),
  subtotal_piastres: integer, delivery_fee_piastres: integer, tax_included: z.literal(true),
});
export type CheckoutQuoteDisplay = z.infer<typeof quoteDisplaySchema> & { readonly total_piastres: number; readonly currency: "EGP"; readonly expires_at: string };
export interface CheckoutQuote {
  readonly display: CheckoutQuoteDisplay; readonly token: string; readonly catalogVersion: string; readonly expiresAt: number;
}

/** Validate shape and requested identities, not a second local price calculation. Ignore unrelated server fields. */
export function checkoutQuote(response: P8HttpResponse, requested: P5QuoteRequest, now: number): CheckoutQuote {
  const receipt = p8PublicReceipt(response, now);
  if (response.status !== 200 || receipt.kind !== "quote_ready" || !Number.isFinite(now)) throw new Error("Invalid checkout quote.");
  const expires = parseStrictExplicitOffsetTimestamp(receipt.quoteExpiresAt);
  if (expires === undefined || expires.getTime() <= now) throw new Error("Expired checkout quote.");
  const display = quoteDisplaySchema.parse(response.data);
  const actual = parseP5QuoteRequest({ ...checkoutQuoteBody(requested), items: display.lines.map((line) => ({
    product_id: line.product_id, variant_id: line.variant_id, quantity: line.quantity,
  })) }).items;
  if (!sameP5CartLines(actual, requested.items)) throw new Error("Checkout quote does not match requested items.");
  return { display: { ...display, total_piastres: receipt.totalPiastres, currency: receipt.currency, expires_at: receipt.quoteExpiresAt },
    token: receipt.quoteToken, catalogVersion: receipt.catalogVersion, expiresAt: expires.getTime() };
}

export type CheckoutBusiness = Readonly<Record<string, unknown>> & { readonly payment_method: "cod" | "instapay" };
export const CHECKOUT_DETAIL_FIELDS = ["name", "primary_mobile", "email", "spare_mobiles", "delivery_notes", "payment_method"] as const;

/** Only customer details are editable here: quoted lines/address/version/token cannot be replaced via a form. */
export function checkoutOrderBusiness(details: unknown, quote: CheckoutQuote, requested: P5QuoteRequest, verification: string): CheckoutBusiness {
  if (!isHttpRecord(details) || Object.keys(details).some((name) => !(CHECKOUT_DETAIL_FIELDS as readonly string[]).includes(name))) throw new Error("Invalid checkout details.");
  const order = parseP5OrderSubmission({ ...details, ...checkoutQuoteBody(requested), quote_token: quote.token, catalog_version: quote.catalogVersion, turnstile_token: verification });
  if (!isP8CheckoutPaymentMethod(order.paymentMethod)) throw new Error("Unsupported checkout method.");
  const business = { ...checkoutQuoteBody(order), quote_token: order.quoteToken, catalog_version: order.catalogVersion,
    name: order.contact.name, primary_mobile: order.contact.primaryMobile, email: order.contact.email, spare_mobiles: [...order.contact.spareMobiles],
    ...(order.delivery.notes === undefined ? {} : { delivery_notes: order.delivery.notes }), payment_method: order.paymentMethod };
  boundedJsonBody({ ...business, turnstile_token: verification });
  return business;
}
