/** Public, non-secret checkout projection. Shared by document generation and the real browser entry. */
import { validateCheckoutVerificationConfig, type CheckoutVerificationConfig } from "./verification.js";

export type CheckoutPaymentMethod = "cod" | "instapay";
export function checkoutPaymentMethods(input: unknown = ["cod", "instapay"]): readonly CheckoutPaymentMethod[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 2 || new Set(input).size !== input.length || [...input].some((method) => method !== "cod" && method !== "instapay")) throw new Error("Checkout is unavailable.");
  return Object.freeze([...input] as CheckoutPaymentMethod[]);
}
export interface CheckoutBootstrapConfig extends CheckoutVerificationConfig { readonly enabled: true; readonly publicOrigin: string }
const unavailable = () => new Error("Checkout is unavailable.");
export function checkoutBootstrapConfig(input: unknown, expectedOrigin: string): CheckoutBootstrapConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw unavailable();
  const config = input as CheckoutBootstrapConfig;
  if (Object.keys(config).sort().join(",") !== "enabled,orderAction,publicOrigin,sitekey" || config.enabled !== true || typeof config.publicOrigin !== "string" || config.publicOrigin.length > 512) throw unavailable();
  let origin: URL;
  try { origin = new URL(config.publicOrigin); } catch { throw unavailable(); }
  if (origin.protocol !== "https:" || origin.origin !== config.publicOrigin || expectedOrigin !== config.publicOrigin) throw unavailable();
  return Object.freeze({ ...validateCheckoutVerificationConfig(config), enabled: true, publicOrigin: config.publicOrigin });
}
export interface PublicCheckoutConfig {
  readonly version: 1;
  readonly paymentMethods: readonly CheckoutPaymentMethod[];
  readonly verification: CheckoutBootstrapConfig;
}
export const CHECKOUT_CONFIG_META = "rf-checkout-config";
const MAX_CONFIG_CHARACTERS = 2048;
export function publicCheckoutConfig(input: unknown, expectedOrigin: string): PublicCheckoutConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw unavailable();
  const config = input as PublicCheckoutConfig;
  if (Object.keys(config).sort().join(",") !== "paymentMethods,verification,version" || config.version !== 1) throw unavailable();
  return Object.freeze({ version: 1, paymentMethods: checkoutPaymentMethods(config.paymentMethods ?? null), verification: checkoutBootstrapConfig(config.verification, expectedOrigin) });
}
/** Attribute escaping, not script interpolation. Only the validated public projection is serialized. */
export function publicCheckoutMetadata(input: unknown, expectedOrigin: string): string {
  const content = JSON.stringify(publicCheckoutConfig(input, expectedOrigin)).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("'", "&#39;");
  return `<meta name="${CHECKOUT_CONFIG_META}" content="${content}">`;
}
export function readPublicCheckoutConfig(document: Document): PublicCheckoutConfig {
  const entries = document.querySelectorAll(`meta[name="${CHECKOUT_CONFIG_META}"]`);
  if (entries.length !== 1 || entries[0]!.parentElement !== document.head) throw unavailable();
  const value = entries[0]!.getAttribute("content");
  if (value === null || value.length > MAX_CONFIG_CHARACTERS) throw unavailable();
  try { return publicCheckoutConfig(JSON.parse(value), document.location.origin); } catch { throw unavailable(); }
}
