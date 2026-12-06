import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";

export const ACCESS_ASSERTION_HEADER = "Cf-Access-Jwt-Assertion";
export const ADMIN_CSRF_COOKIE = "__Host-rf-csrf";
export const ADMIN_CSRF_HEADER = "X-RF-CSRF";
export const MAX_ACCESS_SESSION_SECONDS = 2_592_000;

const EXPECTED_HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const SAFE_ACTOR_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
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

function normalizeHost(value: string): string {
  const host = value.trim().toLowerCase();
  if (!EXPECTED_HOST_PATTERN.test(host)) {
    throw new Error("P3 expectedAdminHost must be one lower-case DNS hostname without a port.");
  }
  return host;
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
  const expectedAdminHost = normalizeHost(input.expectedAdminHost);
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
    expectedAdminOrigin: `https://${expectedAdminHost}`,
    accessIssuer,
    accessAudience,
    accessJwksUrl,
    approvedEmails: new Set(approvedEmails),
    maxAccessSessionSeconds: input.maxAccessSessionSeconds,
  };
}

/** Returns true only for the configured HTTPS host and an exact Host header. */
export function isExpectedAdminRequest(request: Request, config: AdminSecurityConfig): boolean {
  const url = new URL(request.url);
  return (
    url.protocol === "https:"
    && url.hostname.toLowerCase() === config.expectedAdminHost
    && request.headers.get("Host")?.trim().toLowerCase() === config.expectedAdminHost
  );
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
          || !SAFE_ACTOR_ID_PATTERN.test(subject)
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

function cookieValue(request: Request, name: string): string | undefined {
  const matches = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
    .map((part) => part.slice(name.length + 1));
  return matches.length === 1 ? matches[0] : undefined;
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
  config: AdminSecurityConfig,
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

  const cookieToken = cookieValue(request, ADMIN_CSRF_COOKIE);
  const headerToken = request.headers.get(ADMIN_CSRF_HEADER);
  if (
    cookieToken === undefined
    || headerToken === null
    || !TOKEN_PATTERN.test(cookieToken)
    || !TOKEN_PATTERN.test(headerToken)
    || !equalCsrfTokens(cookieToken, headerToken)
  ) {
    return { ok: false, reason: "invalid_csrf" };
  }
  return { ok: true };
}

/** Issues the one host-only CSRF cookie allowed to be read by protected admin JavaScript. */
export function adminCsrfSetCookie(token: string): string {
  if (!TOKEN_PATTERN.test(token)) {
    throw new Error("P3 CSRF token factory returned an unsafe token shape.");
  }
  return `${ADMIN_CSRF_COOKIE}=${token}; Path=/; Secure; SameSite=Strict`;
}
