/** D1 implementation of the rf_staff_* command store. Every mutation is an explicit single statement or ordered
 * batch; every malformed/missing/error result fails closed. No transaction control, raw SQL endpoint, PG client or
 * access to any non-rf_staff_* table exists here. Not imported by active composition. */
import type { StaffSessionRow } from "./policy.js";
import { STAFF_SESSION_ACTOR_PREFIX } from "./policy.js";
import { isStaffCodeVerifier, LOGIN_ATTEMPT_TTL_SECONDS, MAX_SESSION_LIFETIME_SECONDS } from "./protocol.js";
import type { CreateLoginAttemptInput, CreateSessionInput, StaffAuthBudgetKind, StaffAuthStore, TouchSessionInput } from "./store.js";
import { StaffAuthStoreError } from "./store.js";

export interface StaffD1PreparedStatement {
  bind(...values: readonly unknown[]): StaffD1PreparedStatement;
  all(): Promise<StaffD1Result>;
  run(): Promise<StaffD1Result>;
}

export interface StaffD1Result {
  readonly success?: boolean;
  readonly results?: readonly Record<string, unknown>[];
  readonly meta?: { readonly changes?: number };
}

/** Structural subset of the Cloudflare D1 binding; tests use real Miniflare/workerd D1. */
export interface StaffD1Database {
  prepare(statement: string): StaffD1PreparedStatement;
  batch(statements: readonly StaffD1PreparedStatement[]): Promise<readonly StaffD1Result[]>;
}

const BUDGET_KINDS: ReadonlySet<string> = new Set(["login_start", "login_callback", "session_check"]);
const MAX_SQL_SAFE_INTEGER = 9007199254740991;
const TOUCH_INTERVAL_LIMIT_SECONDS = 300;

// SQLite evaluates all RHS expressions from the original row; RETURNING reports this statement's own result.
const CONSUME_BUDGET_SQL = `UPDATE rf_staff_auth_budgets SET
  admitted = CASE WHEN window_end <= unixepoch() OR used < allowance THEN 1 ELSE 0 END,
  used = CASE WHEN window_end <= unixepoch() THEN 1 WHEN used < allowance THEN used + 1 ELSE used END,
  window_end = CASE WHEN window_end <= unixepoch() THEN unixepoch() + period_seconds ELSE window_end END
  WHERE kind = ?1 RETURNING admitted`;

const INSERT_ATTEMPT_SQL = `WITH t AS MATERIALIZED (SELECT unixepoch() AS db_now)
  INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, created_at, expires_at)
  SELECT ?1, ?2, ?3, t.db_now, t.db_now + ?4 FROM t`;

const CLAIM_ATTEMPT_SQL = `UPDATE rf_staff_login_attempts SET claimed_at = unixepoch()
  WHERE state_hash = ?1 AND binding_hash = ?2 AND claimed_at IS NULL AND expires_at > unixepoch()
  RETURNING code_verifier`;

const INSERT_ACTOR_SQL = `INSERT INTO rf_staff_actors (github_account_id) VALUES (?1)
  ON CONFLICT(github_account_id) DO NOTHING`;

const INSERT_SESSION_SQL = `WITH t AS MATERIALIZED (SELECT unixepoch() AS db_now)
  INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, created_at, last_seen_at, expires_at)
  SELECT ?1, ?2, ?3, t.db_now, t.db_now, t.db_now + ?4 FROM t`;

const REVOKE_ROTATED_SQL = `UPDATE rf_staff_sessions SET revoked_at = unixepoch()
  WHERE session_hash = ?1 AND github_account_id = ?2 AND revoked_at IS NULL`;

const READ_SESSION_SQL = `WITH t AS MATERIALIZED (SELECT unixepoch() AS db_now)
  SELECT s.session_hash AS session_hash, s.github_account_id AS github_account_id, s.actor_id AS actor_id,
    s.session_version AS session_version, s.created_at AS created_at, s.last_seen_at AS last_seen_at,
    s.expires_at AS expires_at, s.revoked_at AS revoked_at, t.db_now AS now_seconds
  FROM rf_staff_sessions s
  JOIN rf_staff_actors a ON a.github_account_id = s.github_account_id
  CROSS JOIN t
  WHERE s.session_hash = ?1 AND t.db_now > 0`;

const TOUCH_SESSION_SQL = `UPDATE rf_staff_sessions SET last_seen_at = unixepoch()
  WHERE session_hash = ?1 AND github_account_id = ?2 AND session_version = ?3
    AND revoked_at IS NULL AND expires_at > unixepoch()
    AND unixepoch() - last_seen_at >= ?4
    AND unixepoch() - last_seen_at <= ?5
  RETURNING last_seen_at`;

const REVOKE_SESSION_SQL = `UPDATE rf_staff_sessions SET revoked_at = unixepoch()
  WHERE session_hash = ?1 AND revoked_at IS NULL RETURNING session_hash`;

const REVOKE_ACCOUNT_SQL = `UPDATE rf_staff_sessions SET revoked_at = unixepoch()
  WHERE github_account_id = ?1 AND revoked_at IS NULL`;

const REVOKE_ALL_SQL = `UPDATE rf_staff_sessions SET revoked_at = unixepoch()
  WHERE revoked_at IS NULL AND expires_at > unixepoch()`;

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function requireRowCount(result: StaffD1Result | undefined, minimum: number, maximum: number): number {
  if (result === undefined || result === null || result.success !== true || !Array.isArray(result.results)
    || result.results.length < minimum || result.results.length > maximum) throw new StaffAuthStoreError();
  return result.results.length;
}

function requireNoError(result: StaffD1Result | undefined): StaffD1Result {
  if (result === undefined || result === null || result.success !== true || (result.results !== undefined && !Array.isArray(result.results))) {
    throw new StaffAuthStoreError();
  }
  return result;
}

function parseSessionRow(raw: Record<string, unknown> | undefined): StaffSessionRow | undefined {
  if (raw === undefined) return undefined;
  const keys = Object.keys(raw).sort().join(",");
  const sessionHash = raw.session_hash;
  const githubAccountId = raw.github_account_id;
  const actorId = raw.actor_id;
  const sessionVersion = raw.session_version;
  const createdAt = raw.created_at;
  const lastSeenAt = raw.last_seen_at;
  const expiresAt = raw.expires_at;
  const revokedAt = raw.revoked_at;
  const nowSeconds = raw.now_seconds;
  if (keys !== "actor_id,created_at,expires_at,github_account_id,last_seen_at,now_seconds,revoked_at,session_hash,session_version") return undefined;
  if (typeof sessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(sessionHash)) return undefined;
  if (!isPositiveSafeInteger(githubAccountId) || githubAccountId > MAX_SQL_SAFE_INTEGER) return undefined;
  if (actorId !== `${STAFF_SESSION_ACTOR_PREFIX}${githubAccountId}`) return undefined;
  if (!isPositiveSafeInteger(sessionVersion) || sessionVersion > MAX_SQL_SAFE_INTEGER) return undefined;
  if (!isPositiveSafeInteger(createdAt) || !isPositiveSafeInteger(lastSeenAt) || !isPositiveSafeInteger(expiresAt)) return undefined;
  if (!isPositiveSafeInteger(nowSeconds) || nowSeconds > createdAt + MAX_SESSION_LIFETIME_SECONDS + 86400) return undefined;
  if (revokedAt !== null && !isPositiveSafeInteger(revokedAt)) return undefined;
  return { sessionHash, githubAccountId, actorId, sessionVersion, createdAt, lastSeenAt, expiresAt, revokedAt, nowSeconds };
}

/** Shared strict affected-row metadata parser for auth commands; never projects stored row values. */
export function staffAuthD1Changes(result: StaffD1Result | undefined): number {
  const checked = requireNoError(result);
  if (typeof checked.meta?.changes !== "number" || !Number.isSafeInteger(checked.meta.changes) || checked.meta.changes < 0) {
    throw new StaffAuthStoreError();
  }
  return checked.meta.changes;
}

/** Builds the D1-backed staff-auth store; validates the binding before any work and captures it once. */
export function createD1StaffAuthStore(database: StaffD1Database): StaffAuthStore {
  if (database === null || typeof database !== "object" || typeof database.prepare !== "function" || typeof database.batch !== "function") {
    throw new StaffAuthStoreError();
  }
  const prepare = database.prepare.bind(database);
  const batch = database.batch.bind(database);
  const statement = (sql: string, ...values: readonly unknown[]): StaffD1PreparedStatement => prepare(sql).bind(...values);

  async function consumeBudget(kind: StaffAuthBudgetKind): Promise<boolean> {
    if (typeof kind !== "string" || !BUDGET_KINDS.has(kind)) throw new StaffAuthStoreError();
    try {
      const result = await statement(CONSUME_BUDGET_SQL, kind).all();
      if (requireRowCount(result, 1, 1) !== 1) throw new StaffAuthStoreError();
      const admitted = result.results?.[0]?.admitted;
      if (admitted !== 0 && admitted !== 1) throw new StaffAuthStoreError();
      return admitted === 1;
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function createLoginAttempt(input: CreateLoginAttemptInput): Promise<void> {
    const ttl = input?.ttlSeconds;
    if (!isPositiveSafeInteger(ttl) || ttl > LOGIN_ATTEMPT_TTL_SECONDS
      || typeof input.stateHash !== "string" || typeof input.bindingHash !== "string" || !isStaffCodeVerifier(input.codeVerifier)) {
      throw new StaffAuthStoreError();
    }
    try {
      const result = await statement(INSERT_ATTEMPT_SQL, input.stateHash, input.bindingHash, input.codeVerifier, ttl).run();
      if (staffAuthD1Changes(result) !== 1) throw new StaffAuthStoreError();
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function claimLoginAttempt(stateHash: string, bindingHash: string): Promise<string | undefined> {
    if (typeof stateHash !== "string" || typeof bindingHash !== "string") throw new StaffAuthStoreError();
    try {
      const result = await statement(CLAIM_ATTEMPT_SQL, stateHash, bindingHash).all();
      if (requireRowCount(result, 0, 1) === 0) return undefined;
      const verifier = result.results?.[0]?.code_verifier;
      if (!isStaffCodeVerifier(verifier)) throw new StaffAuthStoreError();
      return verifier;
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function createSession(input: CreateSessionInput): Promise<void> {
    if (!isPositiveSafeInteger(input?.githubAccountId) || input.githubAccountId > MAX_SQL_SAFE_INTEGER
      || !isPositiveSafeInteger(input.sessionVersion) || input.sessionVersion > MAX_SQL_SAFE_INTEGER
      || !isPositiveSafeInteger(input.lifetimeSeconds) || input.lifetimeSeconds > MAX_SESSION_LIFETIME_SECONDS
      || typeof input.sessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(input.sessionHash)
      || (input.replaceSessionHash !== undefined && (typeof input.replaceSessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(input.replaceSessionHash)))) {
      throw new StaffAuthStoreError();
    }
    try {
      const statements: StaffD1PreparedStatement[] = [];
      if (input.replaceSessionHash !== undefined) {
        statements.push(statement(REVOKE_ROTATED_SQL, input.replaceSessionHash, input.githubAccountId));
      }
      statements.push(statement(INSERT_ACTOR_SQL, input.githubAccountId));
      statements.push(statement(INSERT_SESSION_SQL, input.sessionHash, input.githubAccountId, input.sessionVersion, input.lifetimeSeconds));
      const results = await batch(statements);
      if (!Array.isArray(results) || results.length !== statements.length) throw new StaffAuthStoreError();
      const inserted = requireNoError(results[results.length - 1]);
      if (staffAuthD1Changes(inserted) !== 1) throw new StaffAuthStoreError();
      if (input.replaceSessionHash !== undefined) requireNoError(results[0]);
      requireNoError(results[statements.length - 2]);
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function readSession(sessionHash: string): Promise<StaffSessionRow | undefined> {
    if (typeof sessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(sessionHash)) return undefined;
    try {
      const result = await statement(READ_SESSION_SQL, sessionHash).all();
      if (requireRowCount(result, 0, 1) === 0) return undefined;
      const parsed = parseSessionRow(result.results?.[0]);
      if (parsed === undefined || parsed.sessionHash !== sessionHash) throw new StaffAuthStoreError();
      return parsed;
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function touchSession(input: TouchSessionInput): Promise<boolean> {
    if (typeof input?.sessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(input.sessionHash)
      || !isPositiveSafeInteger(input.githubAccountId) || !isPositiveSafeInteger(input.sessionVersion)
      || !isPositiveSafeInteger(input.idleTimeoutSeconds) || input.idleTimeoutSeconds > MAX_SESSION_LIFETIME_SECONDS
      || !isPositiveSafeInteger(input.minimumIntervalSeconds) || input.minimumIntervalSeconds > TOUCH_INTERVAL_LIMIT_SECONDS) {
      throw new StaffAuthStoreError();
    }
    try {
      const result = await statement(TOUCH_SESSION_SQL, input.sessionHash, input.githubAccountId, input.sessionVersion,
        input.minimumIntervalSeconds, input.idleTimeoutSeconds).all();
      if (requireRowCount(result, 0, 1) === 0) return false;
      const touched = result.results?.[0]?.last_seen_at;
      if (!isPositiveSafeInteger(touched)) throw new StaffAuthStoreError();
      return true;
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function revokeSession(sessionHash: string): Promise<boolean> {
    if (typeof sessionHash !== "string" || !/^[0-9a-f]{64}$/u.test(sessionHash)) throw new StaffAuthStoreError();
    try {
      const result = await statement(REVOKE_SESSION_SQL, sessionHash).all();
      const rows = requireRowCount(result, 0, 1);
      if (rows === 1 && result.results?.[0]?.session_hash !== sessionHash) throw new StaffAuthStoreError();
      return rows === 1;
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function revokeSessionsForAccount(githubAccountId: number): Promise<number> {
    if (!isPositiveSafeInteger(githubAccountId) || githubAccountId > MAX_SQL_SAFE_INTEGER) throw new StaffAuthStoreError();
    try {
      return staffAuthD1Changes(await statement(REVOKE_ACCOUNT_SQL, githubAccountId).run());
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  async function revokeAllSessions(): Promise<number> {
    try {
      return staffAuthD1Changes(await statement(REVOKE_ALL_SQL).run());
    } catch (error) {
      if (error instanceof StaffAuthStoreError) throw error;
      throw new StaffAuthStoreError();
    }
  }

  return { consumeBudget, createLoginAttempt, claimLoginAttempt, createSession, readSession, touchSession, revokeSession, revokeSessionsForAccount, revokeAllSessions };
}
