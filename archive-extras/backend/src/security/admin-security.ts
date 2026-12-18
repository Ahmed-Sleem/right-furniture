import { isExactHttpsHostRequest, normalizeExpectedDnsHost } from "../http-host.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER, isAdminActorId, isAdminCsrfToken, readAdminCsrfCookie } from "./admin-contract.js";
export { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "./admin-contract.js";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";

export const ACCESS_ASSERTION_HEADER = "Cf-Access-Jwt-Assertion";
export const MAX_ACCESS_SESSION_SECONDS = 2_592_000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface AdminSecurityConfigInput {
  readonly expectedAdminHost: string;
  readonly accessIssuer: string;
  readonly accessAudience: string;
  readonly accessJwksUrl: string;
  readonly approvedEmails: readonly string[];
  readonly maxAccessSessionSeconds: number;
}

export interface AdminSecurityConfig {
  readonly expectedAdminHost: string;
  readonly expectedAdminOrigin: string;
  readonly accessIssuer: string;
  readonly accessAudience: string;
  readonly accessJwksUrl: URL;
  readonly approvedEmails: ReadonlySet<string>;
  readonly maxAccessSessionSeconds: number;
}

export interface AdminIdentity {
  readonly actorId: string;
  readonly capability: "staff";
}

export interface AccessAssertionVerifier {
  verify(assertion: string): Promise<AdminIdentity | undefined>;
}

export type AdminMutationFailure =
  | "unexpected_host"
  | "invalid_method"
  | "invalid_content_type"
  | "invalid_origin"
  | "invalid_fetch_metadata"
  | "invalid_csrf";

export type AdminMutationValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: AdminMutationFailure };

/** Host-only policy shared by request identity and mutation checks; no synthetic Access fields. */
export interface AdminHostSecurityConfigInput { readonly expectedAdminHost: string }
export interface AdminHostSecurityConfig extends AdminHostSecurityConfigInput { readonly expectedAdminOrigin: string }

export function validateAdminHostSecurityConfig(input: AdminHostSecurityConfigInput): AdminHostSecurityConfig {
  if (input === null || typeof input !== "object" || Array.isArray(input)
    || Reflect.ownKeys(input).length !== 1 || !Object.hasOwn(input, "expectedAdminHost") || typeof input.expectedAdminHost !== "string") {
    throw new Error("Explicit admin host configuration is required.");
  }
  const expectedAdminHost = normalizeExpectedDnsHost(input.expectedAdminHost, "P3 expectedAdminHost");
  return Object.freeze({ expectedAdminHost, expectedAdminOrigin: `https://${expectedAdminHost}` });
}

function normalizeApprovedEmail(value: string): string | undefined {
  const email = value.normalize("NFC").trim().toLowerCase();
  return EMAIL_PATTERN.test(email) ? email : undefined;
}

function requireHttpsUrl(value: string, label: string, allowPath: boolean): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`P3 ${label} must be a valid HTTPS URL.`);
  }

  if (
    url.protocol !== "https:"
    || url.username.length > 0
    || url.password.length > 0
    || url.search.length > 0
    || url.hash.length > 0
    || (!allowPath && url.pathname !== "/")
  ) {
    throw new Error(`P3 ${label} must be a credential-free HTTPS URL with no query or fragment.`);
  }
  return url;
}

/** Validates an explicit, non-secret Access configuration before an admin handler exists. */
export function validateAdminSecurityConfig(input: AdminSecurityConfigInput): AdminSecurityConfig {
  const { expectedAdminHost, expectedAdminOrigin } = validateAdminHostSecurityConfig({ expectedAdminHost: input.expectedAdminHost });
  const accessIssuer = requireHttpsUrl(input.accessIssuer, "accessIssuer", false).toString().replace(/\/$/u, "");
  const accessJwksUrl = requireHttpsUrl(input.accessJwksUrl, "accessJwksUrl", true);
  const accessAudience = input.accessAudience.trim();
  if (accessAudience.length < 1 || accessAudience.length > 256) {
    throw new Error("P3 accessAudience must be a non-empty bounded value.");
  }
  if (
    !Number.isInteger(input.maxAccessSessionSeconds)
    || input.maxAccessSessionSeconds < 60
    || input.maxAccessSessionSeconds > MAX_ACCESS_SESSION_SECONDS
  ) {
    throw new Error("P3 maxAccessSessionSeconds must be 60 seconds through 30 days.");
  }

  const approvedEmails: string[] = [];
  for (const value of input.approvedEmails) {
    const email = normalizeApprovedEmail(value);
    if (email === undefined) {
      throw new Error("P3 approvedEmails must contain only normalized email-shaped values.");
    }
    approvedEmails.push(email);
  }
  if (approvedEmails.length !== 3 || new Set(approvedEmails).size !== approvedEmails.length) {
    throw new Error("P3 approvedEmails must contain exactly three distinct approved staff addresses.");
  }

  return {
    expectedAdminHost,
    expectedAdminOrigin,
    accessIssuer,
    accessAudience,
    accessJwksUrl,
    approvedEmails: new Set(approvedEmails),
    maxAccessSessionSeconds: input.maxAccessSessionSeconds,
  };
}

/** Returns true only for the configured HTTPS host and an exact Host header. */
export function isExpectedAdminRequest(request: Request, config: AdminHostSecurityConfig): boolean {
  return isExactHttpsHostRequest(request, config.expectedAdminHost);
}

/**
 * Creates the production verifier from remote rotating JWKS. Tests inject a
 * local resolver, so P3 makes no provider request while running locally.
 */
export function createAccessAssertionVerifier(
  config: AdminSecurityConfig,
  keyResolver: JWTVerifyGetKey = createRemoteJWKSet(config.accessJwksUrl),
): AccessAssertionVerifier {
  return {
    async verify(assertion: string): Promise<AdminIdentity | undefined> {
      if (assertion.length < 20 || assertion.length > 8192) {
        return undefined;
      }

      try {
        const { payload } = await jwtVerify(assertion, keyResolver, {
          algorithms: ["RS256"],
          audience: config.accessAudience,
          issuer: config.accessIssuer,
          maxTokenAge: config.maxAccessSessionSeconds,
          requiredClaims: ["exp", "iat", "nbf", "sub"],
        });
        const email = typeof payload.email === "string" ? normalizeApprovedEmail(payload.email) : undefined;
        const subject = typeof payload.sub === "string" ? payload.sub.trim() : "";
        const issuedAt = payload.iat;
        const expiresAt = payload.exp;

        if (
          email === undefined
          || !config.approvedEmails.has(email)
          || !isAdminActorId(subject)
          || typeof issuedAt !== "number"
          || typeof expiresAt !== "number"
          || expiresAt <= issuedAt
          || expiresAt - issuedAt > config.maxAccessSessionSeconds
        ) {
          return undefined;
        }

        return { actorId: subject, capability: "staff" };
      } catch {
        return undefined;
      }
    },
  };
}

function equalCsrfTokens(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

/** Validates the reusable CSRF/origin boundary for future protected mutations. */
export function validateAdminMutationRequest(
  request: Request,
  config: AdminHostSecurityConfig,
): AdminMutationValidation {
  if (!isExpectedAdminRequest(request, config)) {
    return { ok: false, reason: "unexpected_host" };
  }
  if (!MUTATING_METHODS.has(request.method)) {
    return { ok: false, reason: "invalid_method" };
  }
  if (request.headers.get("Origin") !== config.expectedAdminOrigin) {
    return { ok: false, reason: "invalid_origin" };
  }
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return { ok: false, reason: "invalid_fetch_metadata" };
  }
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return { ok: false, reason: "invalid_content_type" };
  }

  const cookieToken = readAdminCsrfCookie(request.headers.get("Cookie") ?? "");
  const headerToken = request.headers.get(ADMIN_CSRF_HEADER);
  if (
    cookieToken === undefined
    || headerToken === null
    || !isAdminCsrfToken(cookieToken)
    || !isAdminCsrfToken(headerToken)
    || !equalCsrfTokens(cookieToken, headerToken)
  ) {
    return { ok: false, reason: "invalid_csrf" };
  }
  return { ok: true };
}

/** Issues the one host-only CSRF cookie allowed to be read by protected admin JavaScript. */
export function adminCsrfSetCookie(token: string): string {
  if (!isAdminCsrfToken(token)) {
    throw new Error("P3 CSRF token factory returned an unsafe token shape.");
  }
  return `${ADMIN_CSRF_COOKIE}=${token}; Path=/; Secure; SameSite=Strict`;
}
