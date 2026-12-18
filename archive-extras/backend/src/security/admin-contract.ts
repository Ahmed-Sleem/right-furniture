/** Browser-safe staff/CSRF wire primitives shared with P3; no authentication client or secret. */
/** One identity-resolution ceiling for request-aware admin shells and staff sessions. */
export const ADMIN_IDENTITY_RESOLVE_DEADLINE_MS = 2_000;
export const ADMIN_CSRF_COOKIE = "__Host-rf-csrf";
export const ADMIN_CSRF_HEADER = "X-RF-CSRF";

export function isAdminCsrfToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{32,128}$/u.test(value);
}

export function isAdminActorId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9:_-]{1,128}$/u.test(value);
}

/** Exact single cookie only; no decoding/normalization of signed or caller-selected material. */
export function readAdminCsrfCookie(cookies: string): string | undefined {
  const matches = cookies.split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(`${ADMIN_CSRF_COOKIE}=`))
    .map((part) => part.slice(ADMIN_CSRF_COOKIE.length + 1));
  return matches.length === 1 && isAdminCsrfToken(matches[0]) ? matches[0] : undefined;
}
