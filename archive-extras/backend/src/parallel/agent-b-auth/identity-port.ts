/** Request-aware staff identity boundary. Resolves the HttpOnly session cookie to the existing shared AdminIdentity
 * using the one shared liveness rule; never trusts Access/X-User/email headers and never fails open. Not mounted
 * by active composition; the shared admin shell refactor is a leader-owned integration step. */
import { isExactHttpsHostRequest } from "../../http-host.js";
import type { AdminIdentity } from "../../security/admin-security.js";
import type { StaffAuthConfig } from "./config.js";
import { staffSessionIsLive, staffSessionNeedsTouch } from "./policy.js";
import { isStaffOpaqueSecret, parseSingleStaffCookie, sha256Hex, STAFF_SESSION_COOKIE } from "./protocol.js";
import type { StaffAuthStore } from "./store.js";
import { StaffAuthStoreError } from "./store.js";

export interface StaffRequestIdentityPort {
  resolve(request: Request): Promise<AdminIdentity | undefined>;
  /** True when the request carried identity-like headers this port must never honor. */
  hasSpoofedIdentityHeaders(request: Request): boolean;
}

export interface ResolvedStaffSession {
  readonly sessionHash: string;
  readonly actorId: string;
  readonly githubAccountId: number;
}

const SPOOFED_IDENTITY_HEADERS = ["Cf-Access-Jwt-Assertion", "X-User", "X-Staff-Email", "X-Forwarded-Email", "X-Auth-Request-Email"] as const;
const COOKIE_LIMIT = 8_192;

export function hasSpoofedIdentityHeaders(request: Request): boolean {
  return SPOOFED_IDENTITY_HEADERS.some((header) => request.headers.has(header));
}

/** Reads one well-formed presented session token from the request's cookies; never throws. */
export function presentedStaffSessionToken(request: Request): string | undefined {
  const cookieHeader = request.headers.get("Cookie");
  if (cookieHeader === null || cookieHeader.length > COOKIE_LIMIT) return undefined;
  const token = parseSingleStaffCookie(cookieHeader, STAFF_SESSION_COOKIE);
  return isStaffOpaqueSecret(token) ? token : undefined;
}

/**
 * Single live-session resolver shared by the identity port and logout. Accepts only the exact admin host, no
 * spoofed identity headers, one well-formed session cookie, and a stored session that is live under
 * staffSessionIsLive (allowlist, expiry, idle, revocation, session version) under the database clock.
 */
export async function resolveStaffSession(store: StaffAuthStore, config: StaffAuthConfig, request: Request): Promise<ResolvedStaffSession | undefined> {
  if (!isExactHttpsHostRequest(request, config.expectedAdminHost)) return undefined;
  if (hasSpoofedIdentityHeaders(request)) return undefined;
  const token = presentedStaffSessionToken(request);
  if (token === undefined) return undefined;
  if (!await store.consumeBudget("session_check")) return undefined;
  const sessionHash = await sha256Hex(token);
  const row = await store.readSession(sessionHash);
  if (row === undefined || !staffSessionIsLive(row, config)) return undefined;
  if (staffSessionNeedsTouch(row)) {
    // Guarded CAS touch never extends expires_at. A lost race (another request touched or revoked it) is resolved
    // by one re-read under the same shared rule rather than denying a concurrently live session.
    const touched = await store.touchSession({
      sessionHash,
      githubAccountId: row.githubAccountId,
      sessionVersion: row.sessionVersion,
      idleTimeoutSeconds: config.idleTimeoutSeconds,
      minimumIntervalSeconds: 60,
    });
    if (!touched) {
      const reread = await store.readSession(sessionHash);
      if (reread === undefined || !staffSessionIsLive(reread, config)) return undefined;
    }
  }
  return { sessionHash, actorId: row.actorId, githubAccountId: row.githubAccountId };
}

export function createStaffSessionIdentityPort(store: StaffAuthStore, config: StaffAuthConfig): StaffRequestIdentityPort {
  if (store === null || typeof store !== "object" || typeof store.readSession !== "function"
    || typeof store.consumeBudget !== "function" || typeof store.touchSession !== "function") throw new StaffAuthStoreError();
  return {
    hasSpoofedIdentityHeaders,
    resolve: async (request) => {
      try {
        const resolved = await resolveStaffSession(store, config, request);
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
