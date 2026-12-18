/** Hidden opt-in cleanup of expired auth-only rows. No route/cron/schema application or business-data access.
 * A started native batch may commit after cancellation; caller must not treat interruption as rollback. */
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import { staffAuthD1Changes, type StaffD1Database, type StaffD1Result } from "../parallel/agent-b-auth/d1-staff-auth-store.js";
import { STAFF_AUTH_DEADLINE_MS } from "../parallel/agent-b-auth/protocol.js";
import { staffAuthStep, StaffAuthStoreError } from "../parallel/agent-b-auth/store.js";

/** Work ceiling, not a storage cap, deployment policy, schedule or guaranteed retention period. */
export const STAFF_AUTH_CLEANUP_MAX_ROWS_PER_TABLE = 100;
export interface StaffAuthCleanupLimits { readonly loginAttempts: number; readonly sessions: number }
export interface StaffAuthCleanupReport { readonly loginAttemptsDeleted: number; readonly sessionsDeleted: number }
export type StaffAuthCleanup = (limits: StaffAuthCleanupLimits, parent: AbortSignal) => Promise<StaffAuthCleanupReport>;

/** Both call sites below are fixed source constants, never caller-controlled table/column identifiers. */
function expiredDeleteSql(table: "rf_staff_login_attempts" | "rf_staff_sessions", key: "state_hash" | "session_hash"): string {
  return `DELETE FROM ${table} WHERE ${key} IN (
    SELECT ${key} FROM ${table} WHERE expires_at <= unixepoch() AND unixepoch() > 0
    ORDER BY expires_at ASC, ${key} ASC LIMIT ?1
  )`;
}
const DELETE_ATTEMPTS_SQL = expiredDeleteSql("rf_staff_login_attempts", "state_hash");
const DELETE_SESSIONS_SQL = expiredDeleteSql("rf_staff_sessions", "session_hash");

function validatedLimits(input: StaffAuthCleanupLimits): StaffAuthCleanupLimits {
  if (input === null || typeof input !== "object" || Array.isArray(input) || Reflect.ownKeys(input).length !== 2
    || !Object.hasOwn(input, "loginAttempts") || !Object.hasOwn(input, "sessions")) throw new RangeError("Invalid staff cleanup limits.");
  const { loginAttempts, sessions } = input;
  if (![loginAttempts, sessions].every((value) => Number.isSafeInteger(value) && value >= 1 && value <= STAFF_AUTH_CLEANUP_MAX_ROWS_PER_TABLE)) {
    throw new RangeError("Invalid staff cleanup limits.");
  }
  return Object.freeze({ loginAttempts, sessions });
}

function deletedCount(result: StaffD1Result | undefined, maximum: number): number {
  const count = staffAuthD1Changes(result);
  if (count > maximum || !Array.isArray(result?.results) || result.results.length !== 0) throw new StaffAuthStoreError();
  return count;
}

export function createExpiredStaffAuthCleanup(database: StaffD1Database): StaffAuthCleanup {
  if (database === null || typeof database !== "object" || typeof database.prepare !== "function" || typeof database.batch !== "function") {
    throw new StaffAuthStoreError();
  }
  const prepare = database.prepare.bind(database);
  const batch = database.batch.bind(database);
  return async (input, parent) => {
    const limits = validatedLimits(input);
    try {
      return await withinReceiptLifetime(parent, async (signal) => {
        const results = await staffAuthStep(signal, () => batch([
          prepare(DELETE_ATTEMPTS_SQL).bind(limits.loginAttempts),
          prepare(DELETE_SESSIONS_SQL).bind(limits.sessions),
        ]));
        if (!Array.isArray(results) || results.length !== 2) throw new StaffAuthStoreError();
        return Object.freeze({ loginAttemptsDeleted: deletedCount(results[0], limits.loginAttempts), sessionsDeleted: deletedCount(results[1], limits.sessions) });
      }, STAFF_AUTH_DEADLINE_MS);
    } catch { throw new StaffAuthStoreError(); }
  };
}
