/** Leader-only native row-ceiling acceptance. Synthetic local D1, no remote schema or A/business access. */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createExpiredStaffAuthCleanup } from "../src/adapters/staff-auth-cleanup.js";
import { readStaffAuthSchemaStatements, readStaffAuthMigrationStatements, defaultStaffAuthSchemaPath, STAFF_AUTH_SCHEMA_FILES } from "../src/parallel/agent-b-auth/schema.js";
import { StaffAuthStoreError } from "../src/parallel/agent-b-auth/store.js";
import { createStaffAuthRequestHandler } from "../src/parallel/agent-b-auth/handlers.js";
import { STAFF_OAUTH_BINDING_COOKIE, STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";
import { ALLOWED_A, ALLOWED_B, adminRequest, cookieValueFrom, createLocalStaffD1, createSyntheticGithub, type LocalStaffD1, TEST_STAFF_AUTH_INPUT } from "./parallel-agent-b/support.js";

const signal = () => new AbortController().signal;
const hash = (id: number) => id.toString(16).padStart(64, "0");
const attemptInput = (id: number) => ({ stateHash: hash(id), bindingHash: hash(99999), codeVerifier: "v".repeat(43), ttlSeconds: 600 });
const sessionInput = (id: number, account = ALLOWED_A) => ({ sessionHash: hash(id), githubAccountId: account, sessionVersion: 1, lifetimeSeconds: 3600 });
async function count(local: LocalStaffD1, table: string): Promise<number> { return (await local.raw.prepare(`SELECT count(*) AS n FROM ${table}`).all()).results![0]!.n as number; }
async function fillAttempts(local: LocalStaffD1, n: number, expired = false) {
  await local.raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ?1)
    INSERT INTO rf_staff_login_attempts (state_hash,binding_hash,code_verifier,created_at,expires_at)
    SELECT printf('%064x',i), ?2, ?3, unixepoch()-300, unixepoch()+?4 FROM n`)
    .bind(n, hash(99999), "v".repeat(43), expired ? -1 : 300).run();
}
async function fillSessions(local: LocalStaffD1, n: number, expired = false) {
  await local.raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1) ON CONFLICT DO NOTHING").bind(ALLOWED_A).run();
  await local.raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ?1)
    INSERT INTO rf_staff_sessions (session_hash,github_account_id,session_version,created_at,last_seen_at,expires_at)
    SELECT printf('%064x',i), ?2, 1, unixepoch()-600, unixepoch()-600, unixepoch()+?3 FROM n`).bind(n, ALLOWED_A, expired ? -1 : 3600).run();
}
async function fillActors(local: LocalStaffD1, n: number) {
  await local.raw.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ?1) INSERT INTO rf_staff_actors (github_account_id) SELECT i FROM n").bind(n).run();
}
async function apply(local: LocalStaffD1, statements: readonly string[]) { await local.db.batch(statements.map((sql) => local.db.prepare(sql))); }
async function state(local: LocalStaffD1) {
  const tables = ["rf_staff_actors", "rf_staff_login_attempts", "rf_staff_sessions", "rf_staff_auth_budgets"];
  return await Promise.all(tables.map(async (table) => (await local.raw.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()).results));
}
async function unavailable(work: () => Promise<unknown>) { await assert.rejects(work, { name: "StaffAuthStoreError", message: "Staff auth persistence is unavailable." }); }

// Expected ceilings are intentionally independent contract values, not imports of the implementation offsets.
test("auth caps registry preserves immutable base and registers exactly three forward-only local triggers", async () => {
  assert.deepEqual(STAFF_AUTH_SCHEMA_FILES, ["0001_staff_auth.sql", "0002_staff_auth_row_caps.sql"]); assert.equal(Object.isFrozen(STAFF_AUTH_SCHEMA_FILES), true);
  const base = await readStaffAuthSchemaStatements(); const all = await readStaffAuthMigrationStatements();
  assert.equal(createHash("sha256").update(await readFile(defaultStaffAuthSchemaPath())).digest("hex"), "ef748dfce6c227af63e929c8dae277593fa47965028b58230902477918623bcf");
  assert.deepEqual(all.slice(0, base.length), base); assert.equal(all.length, base.length + 3); assert.equal(Object.isFrozen(all), true);
  const extra = all.slice(base.length).join(";\n");
  assert.deepEqual([...extra.matchAll(/CREATE TRIGGER ([a-z_]+)/gu)].map((m) => m[1]), ["rf_staff_actors_row_cap", "rf_staff_login_attempts_row_cap", "rf_staff_sessions_row_cap"]);
  assert.doesNotMatch(extra, /\b(?:DELETE|UPDATE|DROP|ALTER|CREATE TABLE|BEGIN TRANSACTION|COMMIT|PRAGMA)\b/u);
  assert.equal((extra.match(/LIMIT 1 OFFSET/gu) ?? []).length, 3);
  for (const file of ["adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-package.ts", "composition.ts"]) {
    assert.doesNotMatch(await readFile(new URL(`../src/${file}`, import.meta.url), "utf8"), /staff-auth-row-caps|readStaffAuthMigrationStatements|parallel\/agent-b-auth\/schema/u);
  }
});

test("auth caps attempts admit exactly one concurrent last slot and preserve existing claim authority", async () => {
  const local = await createLocalStaffD1();
  try {
    // A live attempt is distinct from the expired bulk rows, all of which still count.
    await fillAttempts(local, 254, true); await local.store.createLoginAttempt(attemptInput(800));
    const results = await Promise.allSettled([801, 802, 803, 804].map((id) => local.store.createLoginAttempt(attemptInput(id))));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1); assert.equal(await count(local, "rf_staff_login_attempts"), 256);
    assert.ok(results.filter((r) => r.status === "rejected").every((r) => r.reason instanceof StaffAuthStoreError));
    assert.equal(await local.store.claimLoginAttempt(hash(800), hash(99999)), "v".repeat(43));
    await unavailable(() => local.store.createLoginAttempt(attemptInput(900))); assert.equal(await count(local, "rf_staff_login_attempts"), 256);
  } finally { await local.dispose(); }
});

test("auth caps sessions admit exactly one concurrent last slot without growing the actor registry", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillSessions(local, 1023);
    const results = await Promise.allSettled([2001, 2002, 2003, 2004].map((id) => local.store.createSession(sessionInput(id))));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1); assert.equal(await count(local, "rf_staff_sessions"), 1024); assert.equal(await count(local, "rf_staff_actors"), 1);
    assert.ok(results.filter((r) => r.status === "rejected").every((r) => r.reason instanceof StaffAuthStoreError));
    assert.ok(await local.store.readSession(hash(1))); assert.equal(await local.store.revokeSession(hash(1)), true);
    await unavailable(() => local.store.createSession(sessionInput(3000))); assert.equal(await count(local, "rf_staff_sessions"), 1024, "revoking does not release a retained row slot");
  } finally { await local.dispose(); }
});

test("auth caps failed native rotation rolls back revocation and a newly inserted actor", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillSessions(local, 1024); const before = await state(local);
    await unavailable(() => local.store.createSession({ ...sessionInput(3000), replaceSessionHash: hash(1) }));
    assert.deepEqual(await state(local), before); assert.equal((await local.store.readSession(hash(1)))?.revokedAt, null);
    await unavailable(() => local.store.createSession(sessionInput(3001, ALLOWED_B)));
    assert.deepEqual(await state(local), before); assert.equal(await count(local, "rf_staff_actors"), 1);
  } finally { await local.dispose(); }
});

test("auth caps append-only actors refuse the 65th identity but allow existing actor session upserts", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillActors(local, 63); await assert.doesNotReject(() => local.store.createSession(sessionInput(1000)));
    assert.equal(await count(local, "rf_staff_actors"), 64);
    await assert.doesNotReject(() => local.store.createSession(sessionInput(1001))); assert.equal(await count(local, "rf_staff_actors"), 64);
    await unavailable(() => local.store.createSession(sessionInput(1002, ALLOWED_B))); assert.equal(await count(local, "rf_staff_sessions"), 2);
    await assert.rejects(() => local.raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1)").bind(ALLOWED_B).run(), /actor capacity/u);
    assert.equal(await count(local, "rf_staff_actors"), 64);
  } finally { await local.dispose(); }
});

test("auth caps raw conflict modes cannot bypass saturated attempt or session ceilings or replace retained rows", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillAttempts(local, 256, true); await fillSessions(local, 1024); const before = await state(local);
    for (const mode of ["", "OR IGNORE", "OR REPLACE"]) {
      for (const id of [1, 9000]) {
        await assert.rejects(() => local.raw.prepare(`INSERT ${mode} INTO rf_staff_login_attempts (state_hash,binding_hash,code_verifier,created_at,expires_at) VALUES (?1,?2,?3,unixepoch(),unixepoch()+600)`).bind(hash(id), hash(777), "x".repeat(43)).run(), /attempt capacity/u);
        await assert.rejects(() => local.raw.prepare(`INSERT ${mode} INTO rf_staff_sessions (session_hash,github_account_id,session_version,created_at,last_seen_at,expires_at) VALUES (?1,?2,1,unixepoch(),unixepoch(),unixepoch()+3600)`).bind(hash(id), ALLOWED_A).run(), /session capacity/u);
      }
    }
    assert.deepEqual(await state(local), before);
  } finally { await local.dispose(); }
});

test("auth caps ABORT rolls back the entire overflowing multirow insert instead of retaining a partial fill", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillAttempts(local, 255, true); await fillSessions(local, 1023); const before = await state(local);
    await assert.rejects(() => local.raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash,binding_hash,code_verifier,created_at,expires_at) VALUES (?1,?3,?4,unixepoch(),unixepoch()+600),(?2,?3,?4,unixepoch(),unixepoch()+600)").bind(hash(9000), hash(9001), hash(777), "x".repeat(43)).run(), /attempt capacity/u);
    assert.deepEqual(await state(local), before);
    await assert.rejects(() => local.raw.prepare("INSERT INTO rf_staff_sessions (session_hash,github_account_id,session_version,created_at,last_seen_at,expires_at) VALUES (?1,?3,1,unixepoch(),unixepoch(),unixepoch()+3600),(?2,?3,1,unixepoch(),unixepoch(),unixepoch()+3600)").bind(hash(9000), hash(9001), ALLOWED_A).run(), /session capacity/u);
    assert.deepEqual(await state(local), before);
  } finally { await local.dispose(); }
});

test("auth caps populated base upgrade preserves oversized rows and refuses further growth without deleting history", async () => {
  const local = await createLocalStaffD1({ initialize: false });
  try {
    await apply(local, await readStaffAuthSchemaStatements());
    await fillActors(local, 65); await fillAttempts(local, 257, true); await fillSessions(local, 1025, true); const before = await state(local);
    const extension = await readStaffAuthSchemaStatements(join(dirname(defaultStaffAuthSchemaPath()), "0002_staff_auth_row_caps.sql"));
    await assert.doesNotReject(() => apply(local, extension)); assert.deepEqual(await state(local), before);
    await unavailable(() => local.store.createLoginAttempt(attemptInput(9000))); await unavailable(() => local.store.createSession(sessionInput(9000)));
    await assert.rejects(() => local.raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1)").bind(ALLOWED_B).run(), /actor capacity/u);
    assert.deepEqual(await state(local), before);
  } finally { await local.dispose(); }
});

test("auth caps explicit bounded expiry cleanup reclaims slots without resetting budgets or deleting actors", async () => {
  const local = await createLocalStaffD1();
  try {
    await fillAttempts(local, 255, true); await local.store.createLoginAttempt(attemptInput(800));
    await fillSessions(local, 1023, true); await local.store.createSession(sessionInput(2000));
    await local.store.consumeBudget("login_start"); const controls = (await state(local)).filter((_rows, index) => index === 0 || index === 3);
    await unavailable(() => local.store.createLoginAttempt(attemptInput(801))); await unavailable(() => local.store.createSession(sessionInput(2001)));
    const report = await createExpiredStaffAuthCleanup(local.db)({ loginAttempts: 2, sessions: 3 }, signal());
    assert.deepEqual(report, { loginAttemptsDeleted: 2, sessionsDeleted: 3 });
    await assert.doesNotReject(() => local.store.createLoginAttempt(attemptInput(801))); await assert.doesNotReject(() => local.store.createSession(sessionInput(2001)));
    assert.equal(await count(local, "rf_staff_login_attempts"), 255); assert.equal(await count(local, "rf_staff_sessions"), 1022);
    assert.equal(await local.store.claimLoginAttempt(hash(800), hash(99999)), "v".repeat(43)); assert.ok(await local.store.readSession(hash(2000)));
    assert.deepEqual((await state(local)).filter((_rows, index) => index === 0 || index === 3), controls);
  } finally { await local.dispose(); }
});

test("auth caps persisted native restart retains full-table rejection and original session state", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rf57-auth-")); let local: LocalStaffD1 | undefined;
  try {
    local = await createLocalStaffD1({ persistencePath: directory }); await fillAttempts(local, 256, true); await fillSessions(local, 1024); const before = await state(local); await local.dispose(); local = undefined;
    local = await createLocalStaffD1({ persistencePath: directory, initialize: false }); const reopened = local;
    await unavailable(() => reopened.store.createLoginAttempt(attemptInput(9000))); await unavailable(() => reopened.store.createSession(sessionInput(9000)));
    assert.deepEqual(await state(reopened), before); assert.equal((await reopened.store.readSession(hash(1)))?.revokedAt, null);
  } finally { await local?.dispose(); await rm(directory, { recursive: true, force: true }); }
});

test("auth caps hidden HTTP failure is generic and issues no binding redirect or new session cookie", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub(); const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const start = await handler(adminRequest("/staff/auth/login")); assert.equal(start.status, 303);
    const stateValue = new URL(start.headers.get("Location")!).searchParams.get("state")!; const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE)!;
    await fillSessions(local, 1024);
    const callback = await handler(adminRequest(`/staff/auth/callback?state=${stateValue}&code=synthetic-code`, {}, { Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}`, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" }));
    assert.equal(callback.status, 503); assert.equal(callback.headers.get("Location"), null); assert.equal(cookieValueFrom(callback, STAFF_SESSION_COOKIE), undefined); assert.doesNotMatch(await callback.text(), /capacity|rf_staff|code_verifier|session_hash/u);
    assert.equal(await count(local, "rf_staff_sessions"), 1024);
    await fillAttempts(local, 255, true);
    const denied = await handler(adminRequest("/staff/auth/login")); assert.equal(denied.status, 503); assert.equal(denied.headers.get("Location"), null); assert.equal(denied.headers.getSetCookie().length, 0); assert.doesNotMatch(await denied.text(), /capacity|rf_staff|code_verifier/u);
  } finally { await local.dispose(); }
});
