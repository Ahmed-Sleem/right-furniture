/** Explicit, closed staff-auth configuration. No ambient environment, secret file or GitHub account is discovered here.
 * Not imported by the active Worker/composition; the future Worker adapter supplies explicit bindings. */
import { normalizeExpectedDnsHost } from "../../http-host.js";
import type { AdminSecurityConfig } from "../../security/admin-security.js";
import {
  MAX_SESSION_LIFETIME_SECONDS,
  MIN_SESSION_LIFETIME_SECONDS,
  STAFF_AUTH_CALLBACK_PATH,
  STAFF_AUTH_LOGIN_PATH,
  STAFF_AUTH_LOGOUT_PATH,
} from "./protocol.js";

const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/u;
const CLIENT_SECRET_PATTERN = /^[!-~]{16,256}$/u;
export const STAFF_ALLOWLIST_SIZE = 3;

export interface StaffAuthConfigInput {
  readonly expectedAdminHost: string;
  readonly githubClientId: string;
  /** Injected runtime secret only; never logged, serialized into cookies/URLs or written to D1. */
  readonly githubClientSecret: string;
  /** Exactly three distinct immutable numeric GitHub account IDs approved by the owner. */
  readonly approvedGithubAccountIds: readonly number[];
  /** Absolute session lifetime cap; never extended after creation. */
  readonly sessionLifetimeSeconds: number;
  readonly idleTimeoutSeconds: number;
  /** Operator-managed recovery switch stored outside D1 restore state; must be a positive safe integer. */
  readonly sessionVersion: number;
}

export interface StaffAuthConfig {
  readonly expectedAdminHost: string;
  readonly expectedAdminOrigin: string;
  readonly githubClientId: string;
  readonly githubClientSecret: string;
  readonly approvedGithubAccountIds: ReadonlySet<number>;
  readonly sessionLifetimeSeconds: number;
  readonly idleTimeoutSeconds: number;
  readonly sessionVersion: number;
  readonly callbackUrl: string;
  readonly loginPath: typeof STAFF_AUTH_LOGIN_PATH;
  readonly callbackPath: typeof STAFF_AUTH_CALLBACK_PATH;
  readonly logoutPath: typeof STAFF_AUTH_LOGOUT_PATH;
}

export function isApprovedGithubAccountId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function requireBoundedInteger(value: unknown, minimum: number, maximum: number, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new Error(`Staff auth ${label} must be an integer from ${minimum} through ${maximum}.`);
  }
  return value as number;
}

/** Validates the complete closed configuration before any handler, port or adapter exists. */
export function validateStaffAuthConfig(input: StaffAuthConfigInput): StaffAuthConfig {
  if (input === null || typeof input !== "object") throw new Error("Staff auth configuration is required.");
  const expectedAdminHost = normalizeExpectedDnsHost(input.expectedAdminHost, "Staff auth expectedAdminHost");
  if (typeof input.githubClientId !== "string" || !CLIENT_ID_PATTERN.test(input.githubClientId)) {
    throw new Error("Staff auth githubClientId must be a bounded OAuth client identifier.");
  }
  if (typeof input.githubClientSecret !== "string" || !CLIENT_SECRET_PATTERN.test(input.githubClientSecret)) {
    throw new Error("Staff auth githubClientSecret must be a non-empty bounded injected secret.");
  }
  if (!Array.isArray(input.approvedGithubAccountIds) || input.approvedGithubAccountIds.length !== STAFF_ALLOWLIST_SIZE
    || [...input.approvedGithubAccountIds].some((id) => !isApprovedGithubAccountId(id))
    || new Set(input.approvedGithubAccountIds).size !== STAFF_ALLOWLIST_SIZE) {
    throw new Error("Staff auth approvedGithubAccountIds must contain exactly three distinct positive numeric GitHub account IDs.");
  }
  const sessionLifetimeSeconds = requireBoundedInteger(input.sessionLifetimeSeconds, MIN_SESSION_LIFETIME_SECONDS, MAX_SESSION_LIFETIME_SECONDS, "sessionLifetimeSeconds");
  const idleTimeoutSeconds = requireBoundedInteger(input.idleTimeoutSeconds, MIN_SESSION_LIFETIME_SECONDS, MAX_SESSION_LIFETIME_SECONDS, "idleTimeoutSeconds");
  if (idleTimeoutSeconds > sessionLifetimeSeconds) {
    throw new Error("Staff auth idleTimeoutSeconds must not exceed sessionLifetimeSeconds.");
  }
  const sessionVersion = requireBoundedInteger(input.sessionVersion, 1, Number.MAX_SAFE_INTEGER, "sessionVersion");
  const expectedAdminOrigin = `https://${expectedAdminHost}`;
  return {
    expectedAdminHost,
    expectedAdminOrigin,
    githubClientId: input.githubClientId,
    githubClientSecret: input.githubClientSecret,
    approvedGithubAccountIds: new Set(input.approvedGithubAccountIds),
    sessionLifetimeSeconds,
    idleTimeoutSeconds,
    sessionVersion,
    callbackUrl: `${expectedAdminOrigin}${STAFF_AUTH_CALLBACK_PATH}`,
    loginPath: STAFF_AUTH_LOGIN_PATH,
    callbackPath: STAFF_AUTH_CALLBACK_PATH,
    logoutPath: STAFF_AUTH_LOGOUT_PATH,
  };
}

/**
 * The shared mutation validator reads only expectedAdminHost/expectedAdminOrigin. This adapter reuses that single
 * host/Origin/Fetch-Metadata/CSRF/content-type authority for logout instead of forking a second CSRF rule; the
 * remaining AdminSecurityConfig members are inert placeholders never consulted by the shared function.
 */
export function adminMutationConfigFor(config: StaffAuthConfig): AdminSecurityConfig {
  return {
    expectedAdminHost: config.expectedAdminHost,
    expectedAdminOrigin: config.expectedAdminOrigin,
    accessIssuer: "",
    accessAudience: "",
    accessJwksUrl: new URL("https://placeholder.invalid/"),
    approvedEmails: new Set<string>(),
    maxAccessSessionSeconds: MIN_SESSION_LIFETIME_SECONDS,
  };
}
