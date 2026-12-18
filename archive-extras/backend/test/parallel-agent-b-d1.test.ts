/** Real local workerd D1 tests for rf_staff_* persistence: schema constraints, atomic one-time claim, append-only
 * actors, immutable session identity, permanent revocation, budgets and the shared liveness rule. Hosted D1 account
 * behavior, CPU and Free-tier quota are NOT proven here. */
import assert from "node:assert/strict";
import test from "node:test";

import { validateStaffAuthConfig } from "../src/parallel/agent-b-auth/config.js";
import { createD1StaffAuthStore } from "../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { staffSessionIsLive } from "../src/parallel/agent-b-auth/policy.js";
import { LOGIN_ATTEMPT_TTL_SECONDS } from "../src/parallel/agent-b-auth/protocol.js";
import { StaffAuthStoreError } from "../src/parallel/agent-b-auth/store.js";
import {
  ALLOWED_A,
  ALLOWED_B,
  createLocalStaffD1,
  TEST_STAFF_AUTH_INPUT,
} from "./parallel-agent-b/support.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const VERIFIER = "v".repeat(43);
const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);

test("local D1 schema enforces CHECK bounds, foreign keys, generated actor IDs and triggers", async () => {
  const local = await createLocalStaffD1();
  try {
    const { raw } = local;
    // Actor: generated actor_id, numeric bound.
    await raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1)").bind(ALLOWED_A).run();
    const actor = (await raw.prepare("SELECT github_account_id, actor_id, first_seen_at FROM rf_staff_actors WHERE github_account_id = ?1").bind(ALLOWED_A).all()).results?.[0];
    assert.deepEqual(actor, { github_account_id: ALLOWED_A, actor_id: `github:${ALLOWED_A}`, first_seen_at: actor?.first_seen_at });
    assert.equal(typeof actor?.first_seen_at, "number");
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (0)").run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (9007199254740992)").run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES ('not-a-number')").run(), /TEXT value in INTEGER|CHECK constraint|datatype mismatch/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (1.5)").run(), /CHECK constraint|datatype mismatch|REAL/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_actors SET first_seen_at = first_seen_at + 1 WHERE github_account_id = ?1").bind(ALLOWED_A).run(), /append-only/u);
    await assert.rejects(() => raw.prepare("DELETE FROM rf_staff_actors WHERE github_account_id = ?1").bind(ALLOWED_A).run(), /append-only/u);

    // Login attempts: hash/verifier shapes, TTL bound, identity + claim immutability.
    await raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, expires_at) VALUES (?1, ?2, ?3, unixepoch() + 600)").bind(HASH_A, HASH_B, VERIFIER).run();
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, expires_at) VALUES (?1, ?2, ?3, unixepoch() + 601)").bind(HASH_C, HASH_B, VERIFIER).run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, expires_at) VALUES (?1, ?2, ?3, unixepoch() + 600)").bind("A".repeat(64), HASH_B, VERIFIER).run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, expires_at) VALUES (?1, ?2, ?3, unixepoch() + 600)").bind("d".repeat(64), HASH_B, "short").run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_login_attempts SET code_verifier = ?2 WHERE state_hash = ?1").bind(HASH_A, VERIFIER).run(), /immutable/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_login_attempts SET expires_at = expires_at + 1 WHERE state_hash = ?1").bind(HASH_A).run(), /immutable/u);
    await raw.prepare("UPDATE rf_staff_login_attempts SET claimed_at = unixepoch() WHERE state_hash = ?1").bind(HASH_A).run();
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_login_attempts SET claimed_at = NULL WHERE state_hash = ?1").bind(HASH_A).run(), /claim is permanent/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_login_attempts SET claimed_at = claimed_at + 1 WHERE state_hash = ?1").bind(HASH_A).run(), /claim is permanent/u);

    // Sessions: FK to actor, lifetime cap, idle bounds, identity + revocation immutability.
    await raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch(), unixepoch() + 3600)").bind(HASH_B, ALLOWED_A).run();
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch(), unixepoch() + 3600)").bind(HASH_C, ALLOWED_B).run(), /FOREIGN KEY/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch(), unixepoch() + 2592001)").bind(HASH_C, ALLOWED_A).run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, last_seen_at, expires_at) VALUES (?1, ?2, 0, unixepoch(), unixepoch() + 60)").bind(HASH_C, ALLOWED_A).run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch() + 61, unixepoch() + 60)").bind(HASH_C, ALLOWED_A).run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET expires_at = expires_at + 1 WHERE session_hash = ?1").bind(HASH_B).run(), /immutable/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET session_version = 2 WHERE session_hash = ?1").bind(HASH_B).run(), /immutable/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET github_account_id = ?2 WHERE session_hash = ?1").bind(HASH_B, ALLOWED_B).run(), /immutable/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET actor_id = 'github:1' WHERE session_hash = ?1").bind(HASH_B).run(), /immutable|generated|no such column/u);
    await raw.prepare("UPDATE rf_staff_sessions SET revoked_at = unixepoch() WHERE session_hash = ?1").bind(HASH_B).run();
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET revoked_at = NULL WHERE session_hash = ?1").bind(HASH_B).run(), /revocation is permanent/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET revoked_at = revoked_at + 1 WHERE session_hash = ?1").bind(HASH_B).run(), /revocation is permanent/u);

    // Budget singleton rows: exactly three fixed kinds and allowances.
    const budgets = (await raw.prepare("SELECT kind, allowance, period_seconds FROM rf_staff_auth_budgets ORDER BY kind").all()).results;
    assert.deepEqual(budgets, [
      { kind: "login_callback", allowance: 60, period_seconds: 3600 },
      { kind: "login_start", allowance: 30, period_seconds: 3600 },
      { kind: "session_check", allowance: 6000, period_seconds: 3600 },
    ]);
    await assert.rejects(() => raw.prepare("INSERT INTO rf_staff_auth_budgets (kind, allowance, period_seconds) VALUES ('other', 1, 3600)").run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_auth_budgets SET allowance = 31 WHERE kind = 'login_start'").run(), /CHECK constraint/u);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_auth_budgets SET period_seconds = 60 WHERE kind = 'login_start'").run(), /CHECK constraint/u);
  } finally {
    await local.dispose();
  }
});

test("login attempt claim is atomic, one-time, binding-bound and expiry-bounded under real D1", async () => {
  const local = await createLocalStaffD1();
  try {
    const { store, raw } = local;
    await store.createLoginAttempt({ stateHash: HASH_A, bindingHash: HASH_B, codeVerifier: VERIFIER, ttlSeconds: LOGIN_ATTEMPT_TTL_SECONDS });
    await assert.rejects(() => store.createLoginAttempt({ stateHash: HASH_C, bindingHash: HASH_B, codeVerifier: VERIFIER, ttlSeconds: 601 }), StaffAuthStoreError);
    await assert.rejects(() => store.createLoginAttempt({ stateHash: HASH_C, bindingHash: HASH_B, codeVerifier: "short", ttlSeconds: 600 }), StaffAuthStoreError);

    assert.equal(await store.claimLoginAttempt(HASH_A, HASH_C), undefined, "wrong browser binding must not claim");
    assert.equal(await store.claimLoginAttempt(HASH_C, HASH_B), undefined, "unknown state must not claim");
    // Independent concurrent claims: exactly one winner receives the verifier.
    const results = await Promise.all(Array.from({ length: 8 }, () => store.claimLoginAttempt(HASH_A, HASH_B)));
    assert.deepEqual(results.filter((value) => value !== undefined), [VERIFIER]);
    assert.equal(await store.claimLoginAttempt(HASH_A, HASH_B), undefined, "replay after claim is refused");

    // Expired attempt is refused even when unclaimed.
    await raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, created_at, expires_at) VALUES (?1, ?2, ?3, unixepoch() - 700, unixepoch() - 100)").bind(HASH_C, HASH_B, VERIFIER).run();
    assert.equal(await store.claimLoginAttempt(HASH_C, HASH_B).catch((error: unknown) => error), undefined, "expired attempt must deny without attempting a constraint-violating claim");
    await assert.rejects(() => store.createLoginAttempt({ stateHash: HASH_A, bindingHash: HASH_B, codeVerifier: VERIFIER, ttlSeconds: 600 }), StaffAuthStoreError, "duplicate state hash fails closed");
  } finally {
    await local.dispose();
  }
});

test("session creation batch upserts one append-only actor, inserts hashed session and rotates only the same account", async () => {
  const local = await createLocalStaffD1();
  try {
    const { store, raw } = local;
    await store.createSession({ sessionHash: HASH_A, githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 3600 });
    const row = await store.readSession(HASH_A);
    assert.ok(row !== undefined);
    assert.equal(row.actorId, `github:${ALLOWED_A}`);
    assert.equal(row.githubAccountId, ALLOWED_A);
    assert.equal(row.sessionVersion, 1);
    assert.equal(row.expiresAt - row.createdAt, 3600);
    assert.equal(row.revokedAt, null);
    assert.equal(staffSessionIsLive(row, config), true);

    // Same account logs in again: a new session is inserted and the presented one rotated; actor row is reused.
    await store.createSession({ sessionHash: HASH_B, githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 3600, replaceSessionHash: HASH_A });
    const rotated = await store.readSession(HASH_A);
    assert.ok(rotated !== undefined && rotated.revokedAt !== null, "presented session is revoked on rotation");
    assert.equal((await store.readSession(HASH_B))?.revokedAt, null);
    assert.equal((await raw.prepare("SELECT count(*) AS n FROM rf_staff_actors").all()).results?.[0]?.n, 1);
    assert.equal((await raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 2);

    // Rotation never revokes another account's presented session hash.
    await store.createSession({ sessionHash: HASH_C, githubAccountId: ALLOWED_B, sessionVersion: 1, lifetimeSeconds: 3600, replaceSessionHash: HASH_B });
    assert.equal((await store.readSession(HASH_B))?.revokedAt, null, "other account's session must not be revoked");
    assert.equal((await store.readSession(HASH_C))?.githubAccountId, ALLOWED_B);

    await assert.rejects(() => store.createSession({ sessionHash: HASH_A, githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 2_592_001 }), StaffAuthStoreError);
    await assert.rejects(() => store.createSession({ sessionHash: "short", githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 3600 }), StaffAuthStoreError);
    await assert.rejects(() => store.createSession({ sessionHash: HASH_A, githubAccountId: 0, sessionVersion: 1, lifetimeSeconds: 3600 }), StaffAuthStoreError);
    await assert.rejects(() => store.createSession({ sessionHash: HASH_A, githubAccountId: ALLOWED_A, sessionVersion: 0, lifetimeSeconds: 3600 }), StaffAuthStoreError);
    // Duplicate session hash rolls back the whole batch and never records an orphan actor.
    await assert.rejects(() => store.createSession({ sessionHash: HASH_A, githubAccountId: 424242, sessionVersion: 1, lifetimeSeconds: 3600 }), StaffAuthStoreError);
    assert.equal((await raw.prepare("SELECT count(*) AS n FROM rf_staff_actors WHERE github_account_id = 424242").all()).results?.[0]?.n, 0, "failed batch leaves no actor");
  } finally {
    await local.dispose();
  }
});

test("session read, guarded touch, revoke and offboarding use database time and fail closed on malformed input", async () => {
  const local = await createLocalStaffD1();
  try {
    const { store, raw } = local;
    // Seed hashed sessions directly with an older created_at so the guarded idle touch can be exercised;
    // created_at itself is immutable through any store/API path (asserted below).
    const seed = async (hash: string, account: number, createdAgo: number, seenAgo: number) => {
      await raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1) ON CONFLICT(github_account_id) DO NOTHING").bind(account).run();
      await raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, created_at, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch() - ?3, unixepoch() - ?4, unixepoch() + 3600)")
        .bind(hash, account, createdAgo, seenAgo).run();
    };
    await seed(HASH_A, ALLOWED_A, 300, 120);
    await seed(HASH_B, ALLOWED_B, 10, 0);
    assert.equal(await store.readSession("not-a-hash"), undefined);
    assert.equal(await store.readSession(HASH_C), undefined);

    // Touch: guarded by idle interval, live state and database clock; never extends expires_at.
    const before = await store.readSession(HASH_A);
    assert.ok(before !== undefined);
    const baseArgs = { sessionHash: HASH_A, githubAccountId: ALLOWED_A, sessionVersion: 1, idleTimeoutSeconds: 600, minimumIntervalSeconds: 60 };
    assert.equal(await store.touchSession({ ...baseArgs, sessionHash: HASH_B, githubAccountId: ALLOWED_B }), false, "fresh session is not touched before the interval");
    assert.equal(await store.touchSession(baseArgs), true, "stale live session is touched");
    const after = await store.readSession(HASH_A);
    assert.equal(after?.expiresAt, before.expiresAt, "touch must never extend expiry");
    assert.equal((after?.lastSeenAt ?? 0) > (before.lastSeenAt), true);
    assert.equal(await store.touchSession({ ...baseArgs, githubAccountId: ALLOWED_B }), false, "touch is bound to the stored account");
    assert.equal(await store.touchSession({ ...baseArgs, sessionVersion: 2 }), false, "touch is bound to the configured version");
    await assert.rejects(() => store.touchSession({ ...baseArgs, minimumIntervalSeconds: 301 }), StaffAuthStoreError);
    // A revoked row is never touched, even when its idle timestamp is stale.
    await raw.prepare("UPDATE rf_staff_sessions SET revoked_at = unixepoch() WHERE session_hash = ?1").bind(HASH_A).run();
    await raw.prepare("UPDATE rf_staff_sessions SET last_seen_at = created_at WHERE session_hash = ?1").bind(HASH_A).run();
    assert.equal(await store.touchSession(baseArgs), false, "revoked session is never touched");

    // Revoke: permanent and single-session.
    assert.equal(await store.revokeSession(HASH_B), true);
    assert.equal(await store.revokeSession(HASH_B), false, "second revoke is a no-op");
    assert.equal(await store.revokeSession(HASH_C), false, "absent session hash is a no-op");
    await assert.rejects(() => store.revokeSession("not-a-hash"), StaffAuthStoreError);
    await assert.rejects(() => raw.prepare("UPDATE rf_staff_sessions SET revoked_at = NULL WHERE session_hash = ?1").bind(HASH_B).run(), /revocation is permanent/u, "no store/raw path can un-revoke");

    // Account and kill-switch revocation only revoke live rows.
    await seed(HASH_C, ALLOWED_A, 10, 0);
    await seed("2".repeat(64), ALLOWED_A, 10, 0);
    await store.createSession({ sessionHash: "1".repeat(64), githubAccountId: ALLOWED_B, sessionVersion: 1, lifetimeSeconds: 3600 });
    assert.equal(await store.revokeSessionsForAccount(ALLOWED_A), 2);
    assert.ok((await store.readSession(HASH_C))?.revokedAt !== null);
    assert.ok((await store.readSession("2".repeat(64)))?.revokedAt !== null);
    assert.equal((await store.readSession("1".repeat(64)))?.revokedAt, null, "other account is unaffected");
    const all = await store.revokeAllSessions();
    assert.equal(all, 1);
    assert.ok((await store.readSession("1".repeat(64)))?.revokedAt !== null);
    assert.equal(await store.revokeAllSessions(), 0, "nothing live remains to revoke");
    await assert.rejects(() => store.revokeSessionsForAccount(0), StaffAuthStoreError);
  } finally {
    await local.dispose();
  }
});

test("fixed-row budgets admit atomically from database time and fail closed on malformed store responses", async () => {
  const local = await createLocalStaffD1();
  try {
    const { store, raw } = local;
    await raw.prepare("UPDATE rf_staff_auth_budgets SET used = allowance WHERE kind = 'login_start'").run();
    await raw.prepare("UPDATE rf_staff_auth_budgets SET used = allowance, window_end = unixepoch() + 3600 WHERE kind = 'login_callback'").run();
    assert.equal(await store.consumeBudget("login_start"), true, "an expired window resets before admitting");
    assert.equal(await store.consumeBudget("login_callback"), false, "a live exhausted window refuses");
    assert.equal((await raw.prepare("SELECT used, admitted FROM rf_staff_auth_budgets WHERE kind = 'login_callback'").all()).results?.[0]?.admitted, 0);
    assert.equal(await store.consumeBudget("session_check"), true);
    await assert.rejects(() => store.consumeBudget("other" as never), StaffAuthStoreError);
    await raw.prepare("DELETE FROM rf_staff_auth_budgets WHERE kind = 'session_check'").run();
    await assert.rejects(() => store.consumeBudget("session_check"), StaffAuthStoreError, "missing budget row fails closed");

    const forgeries = [
      { success: false, results: [{ admitted: 1 }] },
      { success: true, results: [] },
      { success: true, results: [{ admitted: true }] },
      { success: true, results: [{ admitted: 1 }, { admitted: 1 }] },
      { success: true },
    ];
    for (const forged of forgeries) {
      const forgedStatement = { bind: () => forgedStatement, all: async () => forged, run: async () => forged };
      const forgedStore = createD1StaffAuthStore({
        prepare: () => forgedStatement,
        batch: async () => [forged],
      });
      await assert.rejects(() => forgedStore.consumeBudget("login_start"), StaffAuthStoreError);
    }
    // Malformed session row shape is rejected, not trusted.
    const forgedReadStatement = { bind: () => forgedReadStatement, all: async () => ({ success: true, results: [{ session_hash: HASH_A }] }), run: async () => ({ success: true }) };
    const forgedRead = createD1StaffAuthStore({
      prepare: () => forgedReadStatement,
      batch: async () => [],
    });
    await assert.rejects(() => forgedRead.readSession(HASH_A), StaffAuthStoreError);
    // Store rejects an incomplete binding before any work.
    assert.throws(() => createD1StaffAuthStore({ prepare: () => { throw new Error("unused"); } } as never), StaffAuthStoreError);
    assert.throws(() => createD1StaffAuthStore(null as never), StaffAuthStoreError);
  } finally {
    await local.dispose();
  }
});
