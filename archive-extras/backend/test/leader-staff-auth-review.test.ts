/** Leader acceptance regressions: real exported hidden B code, controlled pending stores, no network or cloud writes. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { validateStaffAuthConfig } from "../src/parallel/agent-b-auth/config.js";
import { createStaffAuthRequestHandler } from "../src/parallel/agent-b-auth/handlers.js";
import { createStaffSessionIdentityPort } from "../src/parallel/agent-b-auth/identity-port.js";
import { staffSessionIsLive, type StaffSessionRow } from "../src/parallel/agent-b-auth/policy.js";
import { sha256Hex, STAFF_SESSION_COOKIE, STAFF_OAUTH_BINDING_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";
import { staffAuthStep, type StaffAuthStore } from "../src/parallel/agent-b-auth/store.js";
import { ALLOWED_A, TEST_STAFF_AUTH_INPUT, adminRequest, createSyntheticGithub, createLocalStaffD1 } from "./parallel-agent-b/support.js";

const token = "s".repeat(43);
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
async function bounded<T>(work: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<never>((_r, reject) => { timer = setTimeout(() => reject(new assert.AssertionError({ message: "auth wait exceeded independent test guard" })), ms); })]); }
  finally { clearTimeout(timer); }
}
async function fixture() {
  const row: StaffSessionRow = { sessionHash: await sha256Hex(token), githubAccountId: ALLOWED_A, actorId: `github:${ALLOWED_A}`, sessionVersion: 1, createdAt: 1000, lastSeenAt: 1000, expiresAt: 4600, revokedAt: null, nowSeconds: 1100 };
  const events: string[] = [];
  const store: StaffAuthStore = {
    consumeBudget: async () => { events.push("budget"); return true; },
    createLoginAttempt: async () => { events.push("attempt"); },
    claimLoginAttempt: async () => { events.push("claim"); return "v".repeat(43); },
    createSession: async () => { events.push("session"); },
    readSession: async () => { events.push("read"); return row; },
    touchSession: async () => { events.push("touch"); return false; },
    revokeSession: async () => { events.push("revoke"); return true; },
    revokeSessionsForAccount: async () => 0, revokeAllSessions: async () => 0,
  };
  return { row, events, store, config: validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT) };
}
function privateRequest(signal?: AbortSignal): Request { return adminRequest("/staff/", { ...(signal === undefined ? {} : { signal }) }, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` }); }
function callbackRequest(signal: AbortSignal): Request { return adminRequest(`/staff/auth/callback?state=${token}&code=synthetic-code`, { signal }, { Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${token}; ${STAFF_SESSION_COOKIE}=${token}`, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" }); }

test("leader auth config and pure liveness reject sparse allowlists and non-integer session clocks", async () => {
  const sparse = [1, 2, 3]; delete sparse[1];
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: sparse }), /exactly three/u);
  const { row, config } = await fixture();
  assert.equal(staffSessionIsLive(row, config), true);
  for (const key of ["createdAt", "lastSeenAt", "expiresAt"] as const) {
    for (const value of [NaN, Infinity, 1000.5, "1000", undefined]) {
      assert.equal(staffSessionIsLive({ ...row, [key]: value } as unknown as StaffSessionRow, config), false, `${key}:${String(value)}`);
    }
  }
});

test("leader identity binds a live stored row to the presented hash", async () => {
  const f = await fixture(); f.store.readSession = async () => ({ ...f.row, lastSeenAt: f.row.nowSeconds, sessionHash: "a".repeat(64) });
  assert.equal(await createStaffSessionIdentityPort(f.store, f.config).resolve(privateRequest()), undefined);
});

test("leader identity resolution is bounded to two seconds even if a store promise never settles", async () => {
  for (const stage of ["budget", "read"] as const) {
    const f = await fixture(); const pending = deferred<never>();
    if (stage === "budget") f.store.consumeBudget = async () => await pending.promise;
    else f.store.readSession = async () => await pending.promise;
    assert.equal(await bounded(createStaffSessionIdentityPort(f.store, f.config).resolve(privateRequest())), undefined, stage);
  }
});

test("leader identity preabort and late budget read touch results cannot authorize or continue store work", async () => {
  const pre = await fixture(); const ended = new AbortController(); ended.abort();
  assert.equal(await createStaffSessionIdentityPort(pre.store, pre.config).resolve(privateRequest(ended.signal)), undefined);
  assert.deepEqual(pre.events, []);
  for (const stage of ["budget", "read", "touch"] as const) {
    const f = await fixture(); const entered = deferred<void>(); const wait = deferred<void>();
    if (stage === "budget") f.store.consumeBudget = async () => { f.events.push("budget"); entered.resolve(); await wait.promise; return true; };
    if (stage === "read") f.store.readSession = async () => { f.events.push("read"); entered.resolve(); await wait.promise; return f.row; };
    if (stage === "touch") f.store.touchSession = async () => { f.events.push("touch"); entered.resolve(); await wait.promise; return false; };
    const parent = new AbortController(); const result = createStaffSessionIdentityPort(f.store, f.config).resolve(privateRequest(parent.signal));
    await bounded(entered.promise); parent.abort();
    assert.equal(await bounded(result), undefined, stage);
    const before = [...f.events]; wait.resolve(); await setImmediate(); await setImmediate();
    assert.deepEqual(f.events, before, `late ${stage} must not start another read/touch`);
  }
});

test("leader login start cannot create an attempt after a late admitted budget or expired request", async () => {
  const f = await fixture(); const entered = deferred<void>(); const wait = deferred<void>();
  f.store.consumeBudget = async () => { f.events.push("budget"); entered.resolve(); await wait.promise; return true; };
  const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, f.store, { githubClient: createSyntheticGithub() });
  const parent = new AbortController(); const result = handler(adminRequest("/staff/auth/login", { signal: parent.signal }));
  await bounded(entered.promise); parent.abort(); assert.equal((await bounded(result)).status, 503);
  wait.resolve(); await delay(100);
  assert.deepEqual(f.events, ["budget"], "no late attempt insert after abort");
});

for (const stage of ["budget", "previous-read"] as const) {
  test(`leader callback cannot continue after aborted ${stage}`, async () => {
    const f = await fixture(); const entered = deferred<void>(); const wait = deferred<void>();
    if (stage === "budget") f.store.consumeBudget = async () => { f.events.push("budget"); entered.resolve(); await wait.promise; return true; };
    else f.store.readSession = async () => { f.events.push("read"); entered.resolve(); await wait.promise; return f.row; };
    const github = createSyntheticGithub(); const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, f.store, { githubClient: github });
    const parent = new AbortController(); const result = handler(callbackRequest(parent.signal));
    await bounded(entered.promise); parent.abort(); const response = await bounded(result);
    assert.equal(response.status, 503); assert.equal(response.headers.getSetCookie().some((c) => c.startsWith(`${STAFF_SESSION_COOKIE}=`)), false);
    const before = [...f.events]; wait.resolve(); await delay(100);
    assert.deepEqual(f.events, before, `late ${stage} must not claim/create`);
    if (stage === "budget") assert.equal(github.tokenCalls.length, 0);
  });
}

test("leader provider refuses absent or null grant metadata rather than assuming least privilege", async () => {
  for (const tokenJson of [
    { access_token: "synthetic-provider-token", token_type: "bearer" },
    { access_token: "synthetic-provider-token", token_type: "bearer", scope: null },
    { access_token: "synthetic-provider-token", scope: "" },
  ]) {
    const client = createSyntheticGithub({ tokenJson });
    const result = await client.exchangeCode({ code: "synthetic-code", codeVerifier: "v".repeat(43), redirectUri: `https://${TEST_STAFF_AUTH_INPUT.expectedAdminHost}/staff/auth/callback`, signal: new AbortController().signal });
    assert.deepEqual(result, { ok: false });
  }
});

test("leader callback rejects oversized cookie header before budget claim or provider calls", async () => {
  const f = await fixture(); const github = createSyntheticGithub();
  const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, f.store, { githubClient: github });
  const request = callbackRequest(new AbortController().signal);
  request.headers.append("Cookie", `; padding=${"x".repeat(8192)}`);
  const response = await handler(request);
  assert.equal(response.status, 401); assert.deepEqual(f.events, []); assert.equal(github.tokenCalls.length, 0);
});


test("leader shared auth step fences entry and late completion independently", async () => {
  const before = new AbortController(); before.abort(); let calls = 0;
  await assert.rejects(() => staffAuthStep(before.signal, async () => { calls++; return true; }));
  assert.equal(calls, 0);
  const parent = new AbortController(); const entered = deferred<void>(); const wait = deferred<boolean>();
  const result = staffAuthStep(parent.signal, async () => { entered.resolve(); return await wait.promise; });
  await entered.promise; parent.abort(); wait.resolve(true);
  await assert.rejects(() => result);
});

test("leader touch-race reread remains bound to the same presented session hash", async () => {
  const f = await fixture(); let reads = 0;
  f.store.readSession = async () => (++reads === 1 ? f.row : { ...f.row, sessionHash: "a".repeat(64) });
  assert.equal(await createStaffSessionIdentityPort(f.store, f.config).resolve(privateRequest()), undefined);
  assert.equal(reads, 2);
});


test("leader real local D1 persists sessions one-time claims budgets and revocation across workerd restarts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rf-auth-restart-"));
  let local: Awaited<ReturnType<typeof createLocalStaffD1>> | undefined;
  try {
    const hash = await sha256Hex(token); const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
    local = await createLocalStaffD1({ persistencePath: directory });
    await local.store.createLoginAttempt({ stateHash: "b".repeat(64), bindingHash: "c".repeat(64), codeVerifier: "v".repeat(43), ttlSeconds: 600 });
    assert.equal(await local.store.claimLoginAttempt("b".repeat(64), "c".repeat(64)), "v".repeat(43));
    await local.store.createSession({ sessionHash: hash, githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 3600 });
    assert.equal(await local.store.consumeBudget("login_start"), true);
    await local.dispose(); local = undefined;
    // No migration/reseeding/replacement: this is a newly started workerd reading the same native D1 disk state.
    local = await createLocalStaffD1({ persistencePath: directory, initialize: false });
    assert.deepEqual(await createStaffSessionIdentityPort(local.store, config).resolve(privateRequest()), { actorId: `github:${ALLOWED_A}`, capability: "staff" });
    assert.equal(await local.store.claimLoginAttempt("b".repeat(64), "c".repeat(64)).catch((error: unknown) => error), undefined);
    const budget = await local.raw.prepare("SELECT used FROM rf_staff_auth_budgets WHERE kind = 'login_start'").all();
    assert.equal(budget.results?.[0]?.used, 1, "restart must not reset the budget");
    assert.equal(await local.store.revokeSessionsForAccount(ALLOWED_A), 1);
    await local.dispose(); local = undefined;
    local = await createLocalStaffD1({ persistencePath: directory, initialize: false });
    const restored = await local.store.readSession(hash);
    assert.ok(restored !== undefined && restored.revokedAt !== null, "revocation persists on disk");
    assert.equal(await createStaffSessionIdentityPort(local.store, config).resolve(privateRequest()), undefined);
    const otherToken = "t".repeat(43); const otherHash = await sha256Hex(otherToken);
    await local.store.createSession({ sessionHash: otherHash, githubAccountId: ALLOWED_A, sessionVersion: 1, lifetimeSeconds: 3600 });
    const otherRequest = adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${otherToken}` });
    assert.equal(await createStaffSessionIdentityPort(local.store, { ...config, sessionVersion: 2 }).resolve(otherRequest), undefined, "external version denies older persisted sessions");
    assert.equal(await local.store.revokeAllSessions(), 1);
    await local.dispose(); local = undefined;
    local = await createLocalStaffD1({ persistencePath: directory, initialize: false });
    assert.equal(await createStaffSessionIdentityPort(local.store, config).resolve(otherRequest), undefined);
    const remaining = await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions WHERE revoked_at IS NULL").all();
    assert.equal(remaining.results?.[0]?.n, 0, "global revocation survives another process restart");
  } finally {
    await local?.dispose(); await rm(directory, { recursive: true, force: true });
  }
});
