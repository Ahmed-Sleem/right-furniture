/** Shared non-cacheable/non-referring response boundary for public checkout/proof seams. */
export function applyPublicResponseHeaders(headers: Headers): void {
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
}
