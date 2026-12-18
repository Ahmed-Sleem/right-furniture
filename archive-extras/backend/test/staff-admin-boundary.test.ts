/** Leader-owned hidden auth integration. Synthetic providers/probe routes only; real local D1, no A business state. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { createStaffSessionIdentityPort } from "../src/parallel/agent-b-auth/identity-port.js";
import { validateStaffAuthConfig } from "../src/parallel/agent-b-auth/config.js";
import { createGithubStaffAdminBoundary } from "../src/adapters/github-staff-admin.js";
import { createRequestAuthenticatedAdminRequestHandler, createRequestAuthenticatedAdminShellRequestHandler, type AdminRequestIdentityPort } from "../src/security/admin-shell.js";
import { validateAdminHostSecurityConfig, validateAdminMutationRequest, type AdminIdentity } from "../src/security/admin-security.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-contract.js";
import type { StaffAuthStore } from "../src/parallel/agent-b-auth/store.js";
import type { SafeAdminRequestLogRecord } from "../src/security/admin-logging.js";
import { STAFF_AUTH_LOGIN_PATH, STAFF_AUTH_LOGOUT_PATH, STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";
import { ALLOWED_A, adminRequest, cookieHeader, cookieValueFrom, createLocalStaffD1, createSyntheticGithub, loginForTest, logoutRequest, TEST_ADMIN_HOST, TEST_ADMIN_ORIGIN, TEST_CSRF_TOKEN, TEST_GITHUB_CLIENT_SECRET, TEST_GITHUB_TOKEN, TEST_STAFF_AUTH_INPUT } from "./parallel-agent-b/support.js";

const host = { expectedAdminHost: TEST_ADMIN_HOST };
const actor = { actorId: "staff:synthetic", capability: "staff" } as const;
const options = (identityPort: AdminRequestIdentityPort) => ({ identityPort, csrfTokenFactory: () => TEST_CSRF_TOKEN });
const bootstrap = "/api/v1/admin/bootstrap";
async function checkedLogin(handler: (request: Request) => Promise<Response>) {
  return loginForTest(async (request) => { const response = await handler(request); if (new URL(request.url).pathname === STAFF_AUTH_LOGIN_PATH) assert.equal(response.status, 303, "login dispatch must reach B"); return response; });
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

test("staff boundary selection requires explicit complete request identity and forbids Access mixing", () => {
  for (const invalid of [undefined, null, {}, { identityPort: {} }, { identityPort: { resolve: 1 } }, { ...options({ resolve: async () => actor }), assertionVerifier: { verify: async () => actor } }]) {
    assert.throws(() => createRequestAuthenticatedAdminShellRequestHandler(host, invalid as never));
  }
  for (const invalidHost of [null, {}, { expectedAdminHost: TEST_ADMIN_HOST, [Symbol("unselected-policy")]: true }, Object.assign(Object.create({ expectedAdminHost: TEST_ADMIN_HOST }), { unknown: true }), { expectedAdminHost: "bad:443" }, { expectedAdminHost: TEST_ADMIN_HOST, accessIssuer: "https://access.synthetic.test" }, { expectedAdminHost: TEST_ADMIN_HOST, expectedAdminOrigin: "https://evil.test" }]) {
    assert.throws(() => createRequestAuthenticatedAdminShellRequestHandler(invalidHost as never, options({ resolve: async () => actor })));
  }
  assert.deepEqual(validateAdminHostSecurityConfig(host), { ...host, expectedAdminOrigin: TEST_ADMIN_ORIGIN });
});

test("staff boundary awaits identity before bootstrap and projects a safe immutable actor", async () => {
  const gate = deferred<AdminIdentity | undefined>(); const logs: SafeAdminRequestLogRecord[] = [];
  const mutable = { ...actor, secret: "must-not-leak" }; let entered = 0;
  const handler = createRequestAuthenticatedAdminRequestHandler(host, { ...options({ resolve: async () => gate.promise }), onSafeRequestLog: (record) => logs.push(record) }, (app) => {
    app.get("/probe", (context) => { entered++; const resolved = context.get("actor")!; assert.equal(Object.isFrozen(resolved), true); return context.json({ actor: resolved }); });
  });
  const pending = handler(adminRequest("/probe?secret=must-not-leak")); await setImmediate(); assert.equal(entered, 0); gate.resolve(mutable);
  const response = await pending; assert.equal(response.status, 200); assert.equal(entered, 1);
  assert.deepEqual(await response.json(), { actor }); assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.match(response.headers.get("Content-Security-Policy")!, /^sandbox/u);
  assert.equal(logs[0]!.actorId, actor.actorId); assert.equal(JSON.stringify(logs).includes("must-not-leak"), false);
});

test("staff boundary denies absent malformed or rejected identities without a bootstrap cookie", async () => {
  for (const value of [undefined, null, {}, { actorId: "", capability: "staff" }, { actorId: "<script>", capability: "staff" }, { actorId: "ok", capability: "owner" }]) {
    const handler = createRequestAuthenticatedAdminShellRequestHandler(host, options({ resolve: async () => value as never }));
    const response = await handler(adminRequest(bootstrap));
    assert.equal(response.status, 401); assert.equal(response.headers.has("Set-Cookie"), false); assert.doesNotMatch(await response.text(), /staff:synthetic/u);
  }
  const handler = createRequestAuthenticatedAdminShellRequestHandler(host, options({ resolve: async () => { throw new Error("private identity failure"); } }));
  const response = await handler(adminRequest(bootstrap)); assert.equal(response.status, 401); assert.doesNotMatch(await response.text(), /private identity/u);
});

test("staff boundary exact host guard precedes identity and does not honor Access assertions", async () => {
  let calls = 0;
  const handler = createRequestAuthenticatedAdminShellRequestHandler(host, options({ resolve: async () => { calls++; return undefined; } }));
  for (const req of [new Request(`http://${TEST_ADMIN_HOST}${bootstrap}`, { headers: { Host: TEST_ADMIN_HOST } }), new Request(`https://public.synthetic.test${bootstrap}`, { headers: { Host: "public.synthetic.test" } }), adminRequest(bootstrap, {}, { Host: "evil.test" })]) {
    const response = await handler(req); assert.equal(response.status, 404); assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.equal(calls, 0);
  const response = await handler(adminRequest(bootstrap, {}, { "Cf-Access-Jwt-Assertion": "synthetic-assertion-not-a-session" })); assert.equal(response.status, 401); assert.equal(calls, 1);
});

test("staff boundary abort forwards lifetime and late identity cannot enter a protected route", async () => {
  const gate = deferred<AdminIdentity>(); const controller = new AbortController(); let child: AbortSignal | undefined; let entered = 0;
  const handler = createRequestAuthenticatedAdminRequestHandler(host, options({ resolve: async (_request, signal) => { child = signal; return gate.promise; } }), (app) => { app.get("/probe", (context) => { entered++; return context.json({ unsafe: true }); }); });
  const pending = handler(adminRequest("/probe", { signal: controller.signal })); let settled = false; void pending.then(() => { settled = true; }); await setImmediate(); assert.equal(child?.aborted, false); controller.abort(); await setImmediate(); assert.equal(settled, true, "abort must not wait for the identity deadline");
  assert.equal((await pending).status, 401); assert.equal(child?.aborted, true); gate.resolve(actor); await setImmediate(); assert.equal(entered, 0);
  const pre = new AbortController(); pre.abort(); child = undefined; assert.equal((await handler(adminRequest("/probe", { signal: pre.signal }))).status, 401); assert.equal(child, undefined);
});

test("staff boundary a hung resolver expires at the shared two second identity limit", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] }); let child: AbortSignal | undefined; let entered = 0;
  const handler = createRequestAuthenticatedAdminRequestHandler(host, options({ resolve: async (_request, signal) => { child = signal; return new Promise(() => {}); } }), (app) => { app.get("/probe", (c) => { entered++; return c.json({ unsafe: true }); }); });
  const pending = handler(adminRequest("/probe")); await setImmediate(); assert.equal(child?.aborted, false);
  let settled = false; void pending.then(() => { settled = true; });
  context.mock.timers.tick(2001); await setImmediate(); assert.equal(settled, true, "identity resolution must end within two seconds"); assert.equal((await pending).status, 401); assert.equal(child?.aborted, true); assert.equal(entered, 0);
});

test("staff boundary preserves mutation request bodies and reuses the host-only CSRF rule", async () => {
  const config = validateAdminHostSecurityConfig(host); let child: AbortSignal | undefined;
  const handler = createRequestAuthenticatedAdminRequestHandler(host, options({ resolve: async (request, signal) => { assert.equal(request.bodyUsed, false); child = signal; return actor; } }), (app) => {
    app.post("/probe", async (c) => { if (!validateAdminMutationRequest(c.req.raw, config).ok) return c.json({ denied: true }, 403); return c.json({ actor: c.get("actor"), body: await c.req.json() }); });
  });
  const req = (headers: Record<string, string> = {}) => adminRequest("/probe", { method: "POST", body: '{"revision":7}' }, { Origin: TEST_ADMIN_ORIGIN, "Content-Type": "application/json", Cookie: `${ADMIN_CSRF_COOKIE}=${TEST_CSRF_TOKEN}`, [ADMIN_CSRF_HEADER]: TEST_CSRF_TOKEN, ...headers });
  const response = await handler(req()); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { actor, body: { revision: 7 } }); assert.equal(child?.aborted, true);
  for (const headers of [{ Origin: "https://public.synthetic.test" }, { [ADMIN_CSRF_HEADER]: "x".repeat(32) }, { "Sec-Fetch-Site": "cross-site" }, { "Content-Type": "text/plain" }]) assert.equal((await handler(req(headers))).status, 403);
});

test("staff boundary real D1 login bootstrap actor CSRF protected command logout then denial", async () => {
  const local = await createLocalStaffD1();
  try {
    const logs: SafeAdminRequestLogRecord[] = []; let commands = 0; const mutation = validateAdminHostSecurityConfig(host);
    const handler = createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: createSyntheticGithub(), csrfTokenFactory: () => TEST_CSRF_TOKEN, onSafeRequestLog: (record) => logs.push(record), registerRoutes(app) {
      app.post("/probe", async (c) => { if (!validateAdminMutationRequest(c.req.raw, mutation).ok) return c.json({ denied: true }, 403); commands++; return c.json({ actor: c.get("actor"), body: await c.req.json() }); });
    } });
    assert.equal((await handler(adminRequest(bootstrap))).status, 401);
    const login = await checkedLogin(handler); assert.equal(login.callbackResponse.status, 303); assert.ok(login.token);
    const boot = await handler(adminRequest(bootstrap, {}, { Cookie: cookieHeader({ [STAFF_SESSION_COOKIE]: login.token! }) })); assert.equal(boot.status, 200); assert.equal(cookieValueFrom(boot, ADMIN_CSRF_COOKIE), TEST_CSRF_TOKEN);
    const payload = await boot.json() as { data: { actor: { id: string; capability: string } } }; assert.match(payload.data.actor.id, /^github:/u); assert.equal(payload.data.actor.capability, "staff");
    const command = await handler(logoutRequest(login.token!, { path: "/probe", body: '{"revision":1}' })); assert.equal(command.status, 200); assert.equal(commands, 1);
    assert.equal((await handler(logoutRequest(login.token!, { path: "/probe", headerCsrf: "x".repeat(32) }))).status, 403); assert.equal(commands, 1);
    assert.equal((await handler(logoutRequest(login.token!))).status, 200);
    assert.equal((await handler(adminRequest(bootstrap, {}, { Cookie: `${STAFF_SESSION_COOKIE}=${login.token}` }))).status, 401);
    const serialized = JSON.stringify(logs); for (const secret of [login.token!, login.state, login.binding!, TEST_GITHUB_CLIENT_SECRET, TEST_GITHUB_TOKEN]) assert.equal(serialized.includes(secret), false);
  } finally { await local.dispose(); }
});

test("staff boundary real D1 rejects offboarded sessions external versions spoofing and exhausted budget", async () => {
  const local = await createLocalStaffD1();
  try {
    const handler = createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: createSyntheticGithub() });
    const login = await checkedLogin(handler); assert.equal(login.callbackResponse.status, 303); assert.ok(login.token);
    const req = () => adminRequest(bootstrap, {}, { Cookie: `${STAFF_SESSION_COOKIE}=${login.token}` });
    assert.equal((await handler(req())).status, 200);
    const versioned = createGithubStaffAdminBoundary({ ...TEST_STAFF_AUTH_INPUT, sessionVersion: 2 }, local.store); assert.equal((await versioned(req())).status, 401);
    assert.equal((await handler(adminRequest(bootstrap, {}, { Cookie: `${STAFF_SESSION_COOKIE}=${login.token}`, "Cf-Access-Jwt-Assertion": "spoofed" }))).status, 401);
    await local.store.revokeSessionsForAccount(ALLOWED_A); assert.equal((await handler(req())).status, 401);
    const next = await checkedLogin(handler); assert.equal(next.callbackResponse.status, 303);
    await local.raw.prepare("UPDATE rf_staff_auth_budgets SET used = allowance WHERE kind = 'session_check'").run();
    assert.equal((await handler(adminRequest(bootstrap, {}, { Cookie: `${STAFF_SESSION_COOKIE}=${next.token}` }))).status, 401);
  } finally { await local.dispose(); }
});

test("staff boundary incomplete selected configuration never falls back to legacy or static content", async () => {
  assert.throws(() => createGithubStaffAdminBoundary(undefined as never, {} as never));
  assert.throws(() => createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, {} as never));
  const local = await createLocalStaffD1();
  try {
    const handler = createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: createSyntheticGithub() });
    for (const path of ["/staff/", "/unknown", `${STAFF_AUTH_LOGIN_PATH}/extra`, "/api/v1/admin/orders"]) assert.equal((await handler(adminRequest(path))).status, 401);
    assert.equal((await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "POST" }))).status, 404);
    assert.equal((await handler(adminRequest(STAFF_AUTH_LOGOUT_PATH))).status, 404);
    assert.equal((await handler(new Request(`https://public.synthetic.test${STAFF_AUTH_LOGIN_PATH}`, { headers: { Host: "public.synthetic.test" } }))).status, 404);
  } finally { await local.dispose(); }
});


test("staff boundary captures the selected identity method instead of rereading a mutable port", async () => {
  const port: AdminRequestIdentityPort = { resolve: async () => undefined };
  const handler = createRequestAuthenticatedAdminShellRequestHandler(host, options(port));
  port.resolve = async () => actor;
  assert.equal((await handler(adminRequest(bootstrap))).status, 401);
});

test("staff boundary passes its child lifetime through B so late budget cannot start a session read", async () => {
  const gate = deferred<boolean>(); let budgetEntered = false; let reads = 0;
  const unexpected = async (): Promise<never> => { throw new Error("unexpected test command"); };
  const store: StaffAuthStore = { consumeBudget: async () => { budgetEntered = true; return gate.promise; },
    createLoginAttempt: unexpected, claimLoginAttempt: unexpected, createSession: unexpected,
    readSession: async () => { reads++; return undefined; }, touchSession: unexpected, revokeSession: unexpected,
    revokeSessionsForAccount: unexpected, revokeAllSessions: unexpected };
  const port = createStaffSessionIdentityPort(store, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT));
  const controller = new AbortController();
  // Original request stays live: test the new optional child lifetime independently from request cancellation.
  const pending = port.resolve(adminRequest(bootstrap, {}, { Cookie: `${STAFF_SESSION_COOKIE}=${"v".repeat(43)}` }), controller.signal);
  await setImmediate(); assert.equal(budgetEntered, true); controller.abort(); gate.resolve(true);
  await new Promise((resolve) => setTimeout(resolve, 100)); assert.equal(reads, 0); assert.equal(await pending, undefined);
});


test("staff boundary has one shell pipeline and remains absent from active composition", () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  assert.equal(source("security/admin-shell.ts").match(/new Hono</gu)?.length, 1, "one shared middleware owner");
  for (const path of ["adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-package.ts", "composition.ts", "worker-configuration.ts"]) {
    assert.doesNotMatch(source(path), /github-staff-admin|createRequestAuthenticatedAdmin/gu, `new identity path is not active: ${path}`);
  }
});
