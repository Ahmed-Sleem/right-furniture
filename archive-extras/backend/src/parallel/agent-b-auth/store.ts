/** D1 command contract for rf_staff_* tables only. No SQL transaction control, general query endpoint or fake PG adapter. */
import type { StaffSessionRow } from "./policy.js";

export type StaffAuthBudgetKind = "login_start" | "login_callback" | "session_check";

export interface CreateLoginAttemptInput {
  readonly stateHash: string;
  readonly bindingHash: string;
  readonly codeVerifier: string;
  readonly ttlSeconds: number;
}

export interface CreateSessionInput {
  readonly sessionHash: string;
  readonly githubAccountId: number;
  readonly sessionVersion: number;
  readonly lifetimeSeconds: number;
  /** Hash of a previously presented live session cookie to rotate out on re-login; never a raw token. */
  readonly replaceSessionHash?: string;
}

export interface TouchSessionInput {
  readonly sessionHash: string;
  readonly githubAccountId: number;
  readonly sessionVersion: number;
  readonly idleTimeoutSeconds: number;
  readonly minimumIntervalSeconds: number;
}

export interface StaffAuthStore {
  /** Atomic fixed-row hourly budget; false on exhausted allowance. Any malformed/missing state throws. */
  consumeBudget(kind: StaffAuthBudgetKind): Promise<boolean>;
  createLoginAttempt(input: CreateLoginAttemptInput): Promise<void>;
  /** Single guarded claim; returns the PKCE verifier only to the one caller that atomically consumed the attempt. */
  claimLoginAttempt(stateHash: string, bindingHash: string): Promise<string | undefined>;
  /** Atomic actor upsert + session insert (+ optional rotation revoke of a prior session hash). */
  createSession(input: CreateSessionInput): Promise<void>;
  /** One primary-authority read by hash; includes the database clock used for every policy decision. */
  readSession(sessionHash: string): Promise<StaffSessionRow | undefined>;
  /** Guarded CAS touch that never extends expires_at; false means the session stopped being live. */
  touchSession(input: TouchSessionInput): Promise<boolean>;
  /** Permanently revokes one session; false when it was already revoked or absent. */
  revokeSession(sessionHash: string): Promise<boolean>;
  revokeSessionsForAccount(githubAccountId: number): Promise<number>;
  revokeAllSessions(): Promise<number>;
}

export class StaffAuthStoreError extends Error {
  public constructor() {
    super("Staff auth persistence is unavailable.");
    this.name = "StaffAuthStoreError";
  }
}

/** Fence every async auth step before entry and after completion. Native D1 cannot be cancelled here;
 * an already-entered write may still commit, but its late result must never start another step. */
export async function staffAuthStep<Result>(signal: AbortSignal, work: () => Promise<Result>): Promise<Result> {
  signal.throwIfAborted();
  const result = await work();
  signal.throwIfAborted();
  return result;
}
