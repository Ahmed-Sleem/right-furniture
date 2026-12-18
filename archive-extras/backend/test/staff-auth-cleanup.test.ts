/** Native D1 auth-only cleanup acceptance. Synthetic timestamps/hashes, no A/business database or remote writes. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { createExpiredStaffAuthCleanup, type StaffAuthCleanup, type StaffAuthCleanupLimits, type StaffAuthCleanupReport } from "../src/adapters/staff-auth-cleanup.js";
import { type StaffD1Database, type StaffD1PreparedStatement, type StaffD1Result } from "../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { StaffAuthStoreError } from "../src/parallel/agent-b-auth/store.js";
import { validateStaffAuthConfig } from "../src/parallel/agent-b-auth/config.js";
import { createStaffSessionIdentityPort } from "../src/parallel/agent-b-auth/identity-port.js";
import { sha256Hex, STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";
import { ALLOWED_A, adminRequest, createLocalStaffD1, TEST_STAFF_AUTH_INPUT, type LocalStaffD1 } from "./parallel-agent-b/support.js";

const signal = () => new AbortController().signal;
const limits = { loginAttempts: 2, sessions: 2 };
const hash = (id: number) => id.toString(16).padStart(64, "0");
const VERIFIER = "v".repeat(43);
const emptyResult = (changes = 0): StaffD1Result => ({ success: true, results: [], meta: { changes } });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { resolve, promise }; }
async function checked(cleanup: StaffAuthCleanup, value: StaffAuthCleanupLimits = limits): Promise<StaffAuthCleanupReport> { let report!: StaffAuthCleanupReport; await assert.doesNotReject(async () => { report = await cleanup(value, signal()); }); return report; }
async function now(local: LocalStaffD1): Promise<number> { return (await local.raw.prepare("SELECT unixepoch() AS now").all()).results![0]!.now as number; }
async function attempt(local: LocalStaffD1, id: number, expiry: number, claimed = false) {
  await local.raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash,binding_hash,code_verifier,created_at,expires_at,claimed_at) VALUES (?1,?2,?3,?4,?5,?6)")
    .bind(hash(id), hash(999), VERIFIER, expiry - 600, expiry, claimed ? expiry - 300 : null).run();
}
async function session(local: LocalStaffD1, id: number | string, expiry: number, clock: number, revoked = false) {
  await local.raw.prepare("INSERT INTO rf_staff_actors (github_account_id) VALUES (?1) ON CONFLICT DO NOTHING").bind(ALLOWED_A).run();
  await local.raw.prepare("INSERT INTO rf_staff_sessions (session_hash,github_account_id,session_version,created_at,last_seen_at,expires_at,revoked_at) VALUES (?1,?2,1,?3,?4,?5,?6)")
    .bind(typeof id === "string" ? id : hash(id), ALLOWED_A, clock - 1000, Math.min(clock - 10, expiry - 1), expiry, revoked ? clock - 20 : null).run();
}
async function hashes(local: LocalStaffD1, table: "rf_staff_login_attempts" | "rf_staff_sessions", key: "state_hash" | "session_hash") {
  return (await local.raw.prepare(`SELECT ${key} AS id FROM ${table} ORDER BY ${key}`).all()).results!.map((row) => row.id);
}
async function controls(local: LocalStaffD1) { return { actors: (await local.raw.prepare("SELECT * FROM rf_staff_actors ORDER BY github_account_id").all()).results, budgets: (await local.raw.prepare("SELECT * FROM rf_staff_auth_budgets ORDER BY kind").all()).results }; }

function fakeDatabase(batch: StaffD1Database["batch"] = async () => [emptyResult(), emptyResult()]) {
  let preparations = 0; let batches = 0; const sql: string[] = []; const bound: unknown[] = [];
  const statement: StaffD1PreparedStatement = { bind(...values) { bound.push(...values); return statement; }, all: async () => emptyResult(), run: async () => emptyResult() };
  const database: StaffD1Database = { prepare(text) { preparations++; sql.push(text); return statement; }, async batch(statements) { batches++; return batch(statements); } };
  return { database, sql, bound, preparations: () => preparations, batches: () => batches };
}

test("auth cleanup native deletes only absolutely expired rows and preserves live claimed revoked and control state", async () => {
  const local = await createLocalStaffD1();
  try {
    const clock = await now(local); const token = "s".repeat(43); const liveHash = await sha256Hex(token);
    await attempt(local, 1, clock - 120); await attempt(local, 2, clock - 100, true); await attempt(local, 3, clock + 120); await attempt(local, 4, clock + 140, true);
    await session(local, 1, clock - 120, clock); await session(local, 2, clock - 100, clock, true); await session(local, liveHash, clock + 600, clock); await session(local, 4, clock + 600, clock, true);
    await local.store.consumeBudget("login_start"); const before = await controls(local);
    const cleanup = createExpiredStaffAuthCleanup(local.db); const report = await checked(cleanup);
    assert.deepEqual(report, { loginAttemptsDeleted: 2, sessionsDeleted: 2 }); assert.equal(Object.isFrozen(report), true);
    assert.deepEqual(await hashes(local, "rf_staff_login_attempts", "state_hash"), [hash(3), hash(4)]);
    assert.deepEqual(await hashes(local, "rf_staff_sessions", "session_hash"), [hash(4), liveHash].sort()); assert.deepEqual(await controls(local), before);
    assert.deepEqual(await checked(cleanup), { loginAttemptsDeleted: 0, sessionsDeleted: 0 });
    const port = createStaffSessionIdentityPort(local.store, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT));
    assert.equal((await port.resolve(adminRequest("/api/v1/admin/bootstrap", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })))?.actorId, `github:${ALLOWED_A}`);
    assert.deepEqual(Object.keys(report).sort(), ["loginAttemptsDeleted", "sessionsDeleted"]); assert.equal(JSON.stringify(report).includes(VERIFIER), false);
  } finally { await local.dispose(); }
});

test("auth cleanup native orders expired candidates deterministically and enforces each independent bound", async () => {
  const local = await createLocalStaffD1();
  try {
    const clock = await now(local);
    for (const id of [4, 3, 2, 1]) { await attempt(local, id, clock - 100); await session(local, id, clock - 100, clock); }
    await attempt(local, 5, clock - 200); await session(local, 5, clock - 200, clock);
    const cleanup = createExpiredStaffAuthCleanup(local.db);
    assert.deepEqual(await checked(cleanup, { loginAttempts: 1, sessions: 2 }), { loginAttemptsDeleted: 1, sessionsDeleted: 2 });
    assert.deepEqual(await hashes(local, "rf_staff_login_attempts", "state_hash"), [hash(1), hash(2), hash(3), hash(4)]);
    assert.deepEqual(await hashes(local, "rf_staff_sessions", "session_hash"), [hash(2), hash(3), hash(4)]);
    assert.deepEqual(await checked(cleanup, { loginAttempts: 2, sessions: 1 }), { loginAttemptsDeleted: 2, sessionsDeleted: 1 });
    assert.deepEqual(await hashes(local, "rf_staff_login_attempts", "state_hash"), [hash(3), hash(4)]); assert.deepEqual(await hashes(local, "rf_staff_sessions", "session_hash"), [hash(3), hash(4)]);
  } finally { await local.dispose(); }
});

test("auth cleanup native concurrent batches never double-count expired rows", async () => {
  const local = await createLocalStaffD1();
  try {
    const clock = await now(local); for (let id = 1; id <= 5; id++) { await attempt(local, id, clock - 100); await session(local, id, clock - 100, clock); }
    const cleanup = createExpiredStaffAuthCleanup(local.db); let reports!: StaffAuthCleanupReport[];
    await assert.doesNotReject(async () => { reports = await Promise.all(Array.from({ length: 4 }, () => cleanup(limits, signal()))); });
    assert.equal(reports.reduce((sum, report) => sum + report.loginAttemptsDeleted, 0), 5); assert.equal(reports.reduce((sum, report) => sum + report.sessionsDeleted, 0), 5);
    assert.ok(reports.every((report) => report.loginAttemptsDeleted <= 2 && report.sessionsDeleted <= 2));
    assert.deepEqual(await hashes(local, "rf_staff_login_attempts", "state_hash"), []); assert.deepEqual(await hashes(local, "rf_staff_sessions", "session_hash"), []);
  } finally { await local.dispose(); }
});

test("auth cleanup native second statement failure rolls back the first deletion", async () => {
  const local = await createLocalStaffD1();
  try {
    const clock = await now(local); await attempt(local, 1, clock - 100); await session(local, 1, clock - 100, clock);
    await local.raw.prepare("CREATE TRIGGER synthetic_stop_cleanup BEFORE DELETE ON rf_staff_sessions BEGIN SELECT RAISE(ABORT, 'synthetic stop'); END").run();
    const cleanup = createExpiredStaffAuthCleanup(local.db); await assert.rejects(() => cleanup(limits, signal()), StaffAuthStoreError);
    assert.deepEqual(await hashes(local, "rf_staff_login_attempts", "state_hash"), [hash(1)]); assert.deepEqual(await hashes(local, "rf_staff_sessions", "session_hash"), [hash(1)]);
    await local.raw.prepare("DROP TRIGGER synthetic_stop_cleanup").run(); assert.deepEqual(await checked(cleanup), { loginAttemptsDeleted: 1, sessionsDeleted: 1 });
  } finally { await local.dispose(); }
});

test("auth cleanup validates binding and explicit closed limits before any database work", async () => {
  for (const database of [undefined, null, {}, { prepare() {} }, { batch() {} }]) assert.throws(() => createExpiredStaffAuthCleanup(database as never), StaffAuthStoreError);
  const f = fakeDatabase(); const cleanup = createExpiredStaffAuthCleanup(f.database);
  for (const value of [undefined, null, {}, [], { ...limits, unknown: true }, { ...limits, [Symbol("unknown")]: 1 }, Object.assign(Object.create({ sessions: 1 }), { loginAttempts: 1, unknown: true }), ...[0, -1, 101, 1.5, NaN, Infinity, "1"].flatMap((number) => [{ loginAttempts: number, sessions: 1 }, { loginAttempts: 1, sessions: number }])]) {
    await assert.rejects(() => cleanup(value as never, signal()), RangeError);
  }
  assert.equal(f.preparations(), 0); assert.equal(f.batches(), 0);
  assert.deepEqual(await checked(cleanup, { loginAttempts: 100, sessions: 100 }), { loginAttemptsDeleted: 0, sessionsDeleted: 0 }); assert.deepEqual(f.bound, [100, 100]);
});

test("auth cleanup rejects malformed cardinality success rows and bounded metadata without leaking native details", async () => {
  const good = emptyResult();
  for (const results of [undefined, [], [good], [good, good, good], new Array(2), [good, undefined], [null, good], ...[{}, { success: false, results: [], meta: { changes: 0 } }, { ...good, results: [{ code_verifier: VERIFIER }] }, { ...good, results: null }, { ...good, meta: undefined }, ...[-1, 0.5, NaN, Infinity, "0", 3].map((changes) => ({ ...good, meta: { changes } }))].flatMap((bad) => [[bad, good], [good, bad]])]) {
    const f = fakeDatabase(async () => results as never); const cleanup = createExpiredStaffAuthCleanup(f.database);
    await assert.rejects(() => cleanup(limits, signal()), { name: "StaffAuthStoreError", message: "Staff auth persistence is unavailable." });
  }
  const f = fakeDatabase(async () => { throw new Error(`private native value ${VERIFIER}`); });
  await assert.rejects(() => createExpiredStaffAuthCleanup(f.database)(limits, signal()), { name: "StaffAuthStoreError", message: "Staff auth persistence is unavailable." });
});

test("auth cleanup preabort and interrupted batch return promptly and never publish a late count", async () => {
  const gate = deferred<readonly StaffD1Result[]>(); const f = fakeDatabase(async () => gate.promise); const cleanup = createExpiredStaffAuthCleanup(f.database);
  const pre = new AbortController(); pre.abort(); await assert.rejects(() => cleanup(limits, pre.signal), StaffAuthStoreError); assert.equal(f.preparations(), 0);
  const controller = new AbortController(); let outcome = "waiting";
  const pending = cleanup(limits, controller.signal).then(() => { outcome = "accepted"; }, () => { outcome = "rejected"; });
  try {
    await setImmediate(); assert.equal(f.batches(), 1); controller.abort(); await setImmediate(); assert.equal(outcome, "rejected", "abort must not wait for the ten second deadline");
  } finally { gate.resolve([emptyResult(1), emptyResult(1)]); await pending; }
  await setImmediate(); assert.equal(outcome, "rejected");
});

test("auth cleanup hung batch expires within the existing ten second auth budget", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] }); const gate = deferred<readonly StaffD1Result[]>(); const f = fakeDatabase(async () => gate.promise);
  let outcome = "waiting"; const pending = createExpiredStaffAuthCleanup(f.database)(limits, signal()).then(() => { outcome = "accepted"; }, () => { outcome = "rejected"; });
  try { await setImmediate(); context.mock.timers.tick(10001); await setImmediate(); assert.equal(outcome, "rejected"); }
  finally { gate.resolve([emptyResult(), emptyResult()]); await pending; }
});

test("auth cleanup captures methods and scalar limits before an asynchronous result", async () => {
  const gate = deferred<readonly StaffD1Result[]>(); const f = fakeDatabase(async () => gate.promise); const cleanup = createExpiredStaffAuthCleanup(f.database);
  f.database.batch = async () => { throw new Error("mutated authority"); }; f.database.prepare = () => { throw new Error("mutated authority"); };
  const mutable = { loginAttempts: 1, sessions: 2 }; const pending = cleanup(mutable, signal()).then((report) => ({ report, error: undefined }), (error: unknown) => ({ report: undefined, error })); mutable.loginAttempts = 100; mutable.sessions = 100;
  try { await setImmediate(); assert.deepEqual(f.bound, [1, 2]); assert.equal(f.batches(), 1); }
  finally { gate.resolve([emptyResult(2), emptyResult()]); }
  const outcome = await pending; assert.equal(outcome.report, undefined); assert.ok(outcome.error instanceof StaffAuthStoreError);
});

test("auth cleanup source stays opt-in and owns one fixed expiry query without schema or business authority", () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const source = read("adapters/staff-auth-cleanup.ts");
  assert.equal(source.match(/expires_at <= unixepoch\(\)/gu)?.length, 1); assert.doesNotMatch(source, /(?:rf_staff_actors|rf_staff_auth_budgets|agent-a-d1|setInterval|process\.env|console\.|RETURNING|CREATE TABLE)/u);
  for (const path of ["adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-package.ts", "composition.ts", "adapters/github-staff-admin.ts"]) assert.doesNotMatch(read(path), /staff-auth-cleanup|createExpiredStaffAuthCleanup/u);
});
