/** One opaque manual-proof order-reference shape for issuer, upload admission and transient client UX. */
export function isP6OrderReference(value: unknown): value is string {
  return typeof value === "string" && /^RF-[A-Z0-9-]{8,128}$/u.test(value);
}
