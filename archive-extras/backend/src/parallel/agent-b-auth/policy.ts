/** Pure staff-session policy shared by the identity port and offboarding commands. No I/O, provider or clock read. */
import type { StaffAuthConfig } from "./config.js";
import { isApprovedGithubAccountId } from "./config.js";
import { isStaffSha256Hex, STAFF_SESSION_TOUCH_INTERVAL_SECONDS } from "./protocol.js";

export const STAFF_SESSION_ACTOR_PREFIX = "github:";

/** The only actor ID format for GitHub staff; derived from the immutable numeric account ID. */
export function staffActorIdForGithubAccount(githubAccountId: number): string {
  if (!isApprovedGithubAccountId(githubAccountId)) throw new Error("Invalid GitHub account ID.");
  return `${STAFF_SESSION_ACTOR_PREFIX}${githubAccountId}`;
}

export interface StaffSessionRow {
  readonly sessionHash: string;
  readonly githubAccountId: number;
  readonly actorId: string;
  readonly sessionVersion: number;
  readonly createdAt: number;
  readonly lastSeenAt: number;
  readonly expiresAt: number;
  readonly revokedAt: number | null;
  /** Database clock captured by the same read; never a worker-local or caller-supplied time. */
  readonly nowSeconds: number;
}

export interface StaffLoginAttemptRow {
  readonly stateHash: string;
  readonly bindingHash: string;
  readonly codeVerifier: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly claimedAt: number | null;
}

/**
 * One decision for "is this stored session currently a live staff identity?". Every private request, logout and
 * offboarding path calls this rather than re-deriving expiry, idle, revocation, version or allowlist rules.
 */
export function staffSessionIsLive(row: StaffSessionRow, config: StaffAuthConfig): boolean {
  if (!row || typeof row !== "object" || !isStaffSha256Hex(row.sessionHash)) return false;
  if (![row.createdAt, row.lastSeenAt, row.expiresAt].every((value) => Number.isSafeInteger(value) && value > 0)) return false;
  if (!isApprovedGithubAccountId(row.githubAccountId) || row.actorId !== staffActorIdForGithubAccount(row.githubAccountId)) return false;
  if (!config.approvedGithubAccountIds.has(row.githubAccountId)) return false;
  if (row.sessionVersion !== config.sessionVersion) return false;
  if (row.revokedAt !== null) return false;
  if (!Number.isSafeInteger(row.nowSeconds) || row.nowSeconds <= 0) return false;
  if (row.expiresAt <= row.createdAt || row.expiresAt - row.createdAt > config.sessionLifetimeSeconds) return false;
  if (row.nowSeconds >= row.expiresAt) return false;
  if (row.nowSeconds < row.createdAt) return false;
  if (row.lastSeenAt < row.createdAt || row.lastSeenAt > row.expiresAt) return false;
  if (row.lastSeenAt > row.nowSeconds) return false;
  if (row.nowSeconds - row.lastSeenAt > config.idleTimeoutSeconds) return false;
  return true;
}

/** True when a live session's idle timestamp is stale enough to justify one guarded touch write. */
export function staffSessionNeedsTouch(row: StaffSessionRow): boolean {
  return row.nowSeconds - row.lastSeenAt >= STAFF_SESSION_TOUCH_INTERVAL_SECONDS;
}
