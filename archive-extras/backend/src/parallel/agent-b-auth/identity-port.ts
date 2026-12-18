/** Request-aware staff identity boundary. Resolves the HttpOnly session cookie to the existing shared AdminIdentity
 * using the one shared liveness rule; never trusts Access/X-User/email headers and never fails open. Not mounted
 * by active composition; the shared admin shell refactor is a leader-owned integration step. */
import { withinReceiptLifetime } from "../../notifications/telegram-receipt-session.js";
import { isExactHttpsHostRequest } from "../../http-host.js";
import type { AdminIdentity } from "../../security/admin-security.js";
import type { StaffAuthConfig } from "./config.js";
import { staffSessionIsLive, staffSessionNeedsTouch } from "./policy.js";
import { STAFF_SESSION_RESOLVE_DEADLINE_MS, STAFF_SESSION_TOUCH_INTERVAL_SECONDS, isStaffOpaqueSecret, parseSingleStaffCookie, sha256Hex, STAFF_SESSION_COOKIE } from "./protocol.js";
import type { StaffAuthStore } from "./store.js";
import { staffAuthStep, StaffAuthStoreError } from "./store.js";

export interface StaffRequestIdentityPort {
  resolve(request: Request, parent?: AbortSignal): Promise<AdminIdentity | undefined>;
  /** True when the request carried identity-like headers this port must never honor. */
  hasSpoofedIdentityHeaders(request: Request): boolean;
}

export interface ResolvedStaffSession {
  readonly sessionHash: string;
  readonly actorId: string;
  readonly githubAccountId: number;
}

const SPOOFED_IDENTITY_HEADERS = ["Cf-Access-Jwt-Assertion", "X-User", "X-Staff-Email", "X-Forwarded-Email", "X-Auth-Request-Email"] as const;

export function hasSpoofedIdentityHeaders(request: Request): boolean {
  return SPOOFED_IDENTITY_HEADERS.some((header) => request.headers.has(header));
}

/** Reads one well-formed presented session token from the request's cookies; never throws. */
export function presentedStaffSessionToken(request: Request): string | undefined {
  const cookieHeader = request.headers.get("Cookie");
  const token = parseSingleStaffCookie(cookieHeader, STAFF_SESSION_COOKIE);
  return isStaffOpaqueSecret(token) ? token : undefined;
}

/**
 * Single live-session resolver shared by the identity port and logout. Accepts only the exact admin host, no
 * spoofed identity headers, one well-formed session cookie, and a stored session that is live under
 * staffSessionIsLive (allowlist, expiry, idle, revocation, session version) under the database clock.
 */
export async function resolveStaffSession(store: StaffAuthStore, config: StaffAuthConfig, request: Request, parent: AbortSignal = request.signal): Promise<ResolvedStaffSession | undefined> {
  return await withinReceiptLifetime(parent, async (signal) => {
    if (!isExactHttpsHostRequest(request, config.expectedAdminHost)) return undefined;
    if (hasSpoofedIdentityHeaders(request)) return undefined;
    const token = presentedStaffSessionToken(request);
    if (token === undefined) return undefined;
    if (!await staffAuthStep(signal, () => store.consumeBudget("session_check"))) return undefined;
    const sessionHash = await staffAuthStep(signal, () => sha256Hex(token));
    const row = await staffAuthStep(signal, () => store.readSession(sessionHash));
    if (row === undefined || row.sessionHash !== sessionHash || !staffSessionIsLive(row, config)) return undefined;
    if (staffSessionNeedsTouch(row)) {
      // A lost touch race may be a concurrent revoke; re-read the same hash under the same deadline/policy.
      const touched = await staffAuthStep(signal, () => store.touchSession({
        sessionHash,
        githubAccountId: row.githubAccountId,
        sessionVersion: row.sessionVersion,
        idleTimeoutSeconds: config.idleTimeoutSeconds,
        minimumIntervalSeconds: STAFF_SESSION_TOUCH_INTERVAL_SECONDS,
      }));
      if (!touched) {
        const reread = await staffAuthStep(signal, () => store.readSession(sessionHash));
        if (reread === undefined || reread.sessionHash !== sessionHash || !staffSessionIsLive(reread, config)) return undefined;
      }
    }
    return { sessionHash, actorId: row.actorId, githubAccountId: row.githubAccountId };
  }, STAFF_SESSION_RESOLVE_DEADLINE_MS);
}

export function createStaffSessionIdentityPort(store: StaffAuthStore, config: StaffAuthConfig): StaffRequestIdentityPort {
  if (store === null || typeof store !== "object" || typeof store.readSession !== "function"
    || typeof store.consumeBudget !== "function" || typeof store.touchSession !== "function") throw new StaffAuthStoreError();
  return {
    hasSpoofedIdentityHeaders,
    resolve: async (request, parent = request.signal) => {
      try {
        const resolved = await resolveStaffSession(store, config, request, parent);
        return resolved === undefined ? undefined : { actorId: resolved.actorId, capability: "staff" };
      } catch {
        return undefined;
      }
    },
  };
}

/** Offboarding/recovery library commands over the store; no HTTP, account UI or automatic scheduling. */
export interface StaffOffboardingCommands {
  revokeAccount(githubAccountId: number): Promise<number>;
  revokeAll(): Promise<number>;
}

export function createStaffOffboardingCommands(store: StaffAuthStore): StaffOffboardingCommands {
  if (store === null || typeof store !== "object" || typeof store.revokeSessionsForAccount !== "function" || typeof store.revokeAllSessions !== "function") {
    throw new StaffAuthStoreError();
  }
  return {
    revokeAccount: async (githubAccountId) => await store.revokeSessionsForAccount(githubAccountId),
    revokeAll: async () => await store.revokeAllSessions(),
  };
}
