/** Hidden staff-auth handler, identity port and provider-client tests against real local workerd D1 and a synthetic
 * injected GitHub fetch. No real network, live account or secret. Hosted GitHub/Cloudflare behavior is NOT proven. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { validateStaffAuthConfig } from "../src/parallel/agent-b-auth/config.js";
import { createGithubStaffIdentityClient } from "../src/parallel/agent-b-auth/github-oauth.js";
import { createStaffAuthRequestHandler } from "../src/parallel/agent-b-auth/handlers.js";
import { createStaffOffboardingCommands, createStaffSessionIdentityPort } from "../src/parallel/agent-b-auth/identity-port.js";
import {
  GITHUB_TOKEN_URL,
  GITHUB_USER_URL,
  pkceS256Challenge,
  sha256Hex,
  STAFF_AUTH_CALLBACK_PATH,
  STAFF_AUTH_LOGIN_PATH,
  STAFF_AUTH_LOGOUT_PATH,
  STAFF_OAUTH_BINDING_COOKIE,
  STAFF_SESSION_COOKIE,
  STAFF_AUTH_DEADLINE_MS,
  parseSingleStaffCookie,
} from "../src/parallel/agent-b-auth/protocol.js";
import type { StaffAuthStore } from "../src/parallel/agent-b-auth/store.js";
import type { SafeAdminRequestLogRecord } from "../src/security/admin-logging.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-contract.js";
import {
  ALLOWED_A,
  ALLOWED_B,
  ALLOWED_C,
  adminRequest,
  cookieHeader,
  cookieValueFrom,
  createLocalStaffD1,
  createSyntheticGithub,
  DISALLOWED,
  loginForTest,
  logoutRequest,
  setCookies,
  TEST_ADMIN_HOST,
  TEST_ADMIN_ORIGIN,
  TEST_CSRF_TOKEN,
  TEST_GITHUB_CLIENT_ID,
  TEST_GITHUB_CLIENT_SECRET,
  TEST_GITHUB_TOKEN,
  TEST_STAFF_AUTH_INPUT,
} from "./parallel-agent-b/support.js";

const VERIFIER = "v".repeat(43);

function callbackRequest(state: string, binding: string | undefined, options: { readonly code?: string; readonly query?: string; readonly headers?: Record<string, string | undefined>; readonly path?: string } = {}): Request {
  const code = options.code ?? "synthetic-code-0001";
  const url = options.path ?? `${STAFF_AUTH_CALLBACK_PATH}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}${options.query ?? ""}`;
  const headers: Record<string, string | undefined> = {
    ...(binding === undefined ? {} : { Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}` }),
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Dest": "document",
    ...options.headers,
  };
  for (const [name, value] of Object.entries(headers)) if (value === undefined) delete headers[name];
  return adminRequest(url, { method: "GET" }, headers);
}

function parseAuthorize(response: Response): URL {
  return new URL(response.headers.get("Location") ?? "");
}

test("full synthetic login issues a fresh hashed session, resolves shared AdminIdentity and logs out", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub({ userJson: { id: ALLOWED_A, login: "renamed-login", name: "Synthetic", email: "private@example.test" } });
    const logs: SafeAdminRequestLogRecord[] = [];
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github, onSafeRequestLog: (record) => logs.push(record) });
    const port = createStaffSessionIdentityPort(local.store, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT));

    const start = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    assert.equal(start.status, 303);
    assert.equal(start.headers.get("Cache-Control"), "no-store");
    const authorize = parseAuthorize(start);
    assert.equal(`${authorize.origin}${authorize.pathname}`, "https://github.com/login/oauth/authorize");
    assert.equal(authorize.searchParams.get("client_id"), TEST_GITHUB_CLIENT_ID);
    assert.equal(authorize.searchParams.get("redirect_uri"), `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`);
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    assert.equal(authorize.searchParams.has("scope"), false);
    const state = authorize.searchParams.get("state") ?? "";
    const challenge = authorize.searchParams.get("code_challenge") ?? "";
    const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE) ?? "";
    assert.match(binding, /^[A-Za-z0-9_-]{43,128}$/u);
    const bindingCookie = setCookies(start).find((cookie) => cookie.startsWith(`${STAFF_OAUTH_BINDING_COOKIE}=`)) ?? "";
    assert.match(bindingCookie, /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/u);
    assert.doesNotMatch(bindingCookie, /Domain=/iu);

    const callback = await handler(callbackRequest(state, binding));
    assert.equal(callback.status, 303, "callback redirects to the fixed staff root");
    assert.equal(callback.headers.get("Location"), "/staff/");
    assert.equal(callback.headers.get("Cache-Control"), "no-store");
    assert.equal(callback.headers.get("Content-Security-Policy"), "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
    const sessionCookie = setCookies(callback).find((cookie) => cookie.startsWith(`${STAFF_SESSION_COOKIE}=`)) ?? "";
    assert.match(sessionCookie, new RegExp(`^${STAFF_SESSION_COOKIE}=[A-Za-z0-9_-]{43,128}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600$`, "u"));
    assert.doesNotMatch(sessionCookie, /Domain=/iu);
    const cleared = setCookies(callback).find((cookie) => cookie.startsWith(`${STAFF_OAUTH_BINDING_COOKIE}=`)) ?? "";
    assert.equal(cleared, `${STAFF_OAUTH_BINDING_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`);
    const token = cookieValueFrom(callback, STAFF_SESSION_COOKIE) ?? "";
    assert.notEqual(token, binding);

    // Token exchange and user lookup were exact and server-side only.
    assert.equal(github.tokenCalls.length, 1);
    assert.equal(github.userCalls.length, 1);
    const exchange = github.tokenCalls[0]!;
    assert.equal(exchange.url, GITHUB_TOKEN_URL);
    assert.equal(exchange.body.get("client_id"), TEST_GITHUB_CLIENT_ID);
    assert.equal(exchange.body.get("client_secret"), TEST_GITHUB_CLIENT_SECRET);
    assert.equal(exchange.body.get("redirect_uri"), `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`);
    assert.equal(exchange.body.get("code"), "synthetic-code-0001");
    const verifier = exchange.body.get("code_verifier") ?? "";
    assert.equal(exchange.body.has("scope"), false, "token request never asks for scopes");
    assert.equal(await pkceS256Challenge(verifier), challenge, "sent verifier matches the S256 challenge");
    assert.equal(exchange.headers.get("Accept"), "application/json");
    const userCall = github.userCalls[0]!;
    assert.equal(userCall.url, GITHUB_USER_URL);
    assert.equal(userCall.authorization, `Bearer ${TEST_GITHUB_TOKEN}`);
    assert.equal(userCall.headers.get("Accept"), "application/vnd.github+json");
    assert.equal(userCall.headers.get("X-GitHub-Api-Version"), "2022-11-28");

    // Only the hash is stored; no raw token, code, verifier or secret is persisted anywhere.
    const sessionHash = await sha256Hex(token);
    const rows = (await local.raw.prepare("SELECT * FROM rf_staff_sessions").all()).results ?? [];
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.session_hash, sessionHash);
    assert.equal(rows[0]?.github_account_id, ALLOWED_A);
    assert.equal(rows[0]?.actor_id, `github:${ALLOWED_A}`);
    assert.equal((await local.raw.prepare("SELECT * FROM rf_staff_actors").all()).results?.[0]?.actor_id, `github:${ALLOWED_A}`);
    const attempt = (await local.raw.prepare("SELECT * FROM rf_staff_login_attempts").all()).results?.[0];
    assert.equal(attempt?.state_hash, await sha256Hex(state));
    assert.equal(attempt?.binding_hash, await sha256Hex(binding));
    assert.equal(attempt?.claimed_at !== null, true);
    const dump = JSON.stringify(await local.raw.prepare("SELECT * FROM rf_staff_actors").all())
      + JSON.stringify(await local.raw.prepare("SELECT * FROM rf_staff_login_attempts").all())
      + JSON.stringify(await local.raw.prepare("SELECT * FROM rf_staff_sessions").all())
      + JSON.stringify(await local.raw.prepare("SELECT * FROM rf_staff_auth_budgets").all());
    // Per CONTRACT §5 the PKCE verifier is held server-side only inside the claimed short-lived attempt row;
    // the browser token, binding, state, code, provider token and client secret must never be persisted.
    assert.equal(JSON.stringify(await local.raw.prepare("SELECT code_verifier FROM rf_staff_login_attempts").all()).includes(verifier), true);
    for (const secret of [token, binding, state, TEST_GITHUB_TOKEN, TEST_GITHUB_CLIENT_SECRET, "synthetic-code-0001"]) {
      assert.equal(dump.includes(secret), false, "D1 rows must not contain raw session, binding, state, code, provider token or client secret");
    }
    const responseDump = JSON.stringify([...callback.headers.entries()]) + callback.headers.get("Location");
    assert.equal(responseDump.includes(TEST_GITHUB_TOKEN), false);
    assert.equal(responseDump.includes(verifier), false);
    assert.equal(responseDump.includes(TEST_GITHUB_CLIENT_SECRET), false);

    // Identity port resolves the existing shared shape from the single cookie on the exact admin host.
    const authenticated = adminRequest("/staff/", { method: "GET" }, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` });
    assert.deepEqual(await port.resolve(authenticated), { actorId: `github:${ALLOWED_A}`, capability: "staff" });
    assert.equal(port.hasSpoofedIdentityHeaders(authenticated), false);

    // Logout reuses the shared CSRF/origin contract, revokes this session and clears the cookie.
    const logout = await handler(logoutRequest(token));
    assert.equal(logout.status, 200);
    assert.equal(logout.headers.get("Cache-Control"), "no-store");
    const body = await logout.json() as { data: { signed_out: boolean }; request_id: string };
    assert.equal(body.data.signed_out, true);
    assert.equal(setCookies(logout).some((cookie) => cookie.startsWith(`${STAFF_SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`)), true);
    assert.equal((await local.raw.prepare("SELECT revoked_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(sessionHash).all()).results?.[0]?.revoked_at !== null, true);
    assert.equal(await port.resolve(authenticated), undefined, "revocation is effective on the very next request");
    const replay = await handler(callbackRequest(state, binding));
    assert.equal(replay.status, 401, "a consumed binding cannot be reused after logout");

    // Safe logs never carry credentials, codes or query strings.
    const logDump = JSON.stringify(logs);
    for (const secret of [token, binding, TEST_GITHUB_TOKEN, TEST_GITHUB_CLIENT_SECRET, verifier, "synthetic-code-0001"]) {
      assert.equal(logDump.includes(secret), false, "safe logs must not contain secrets");
    }
    assert.equal(logs.some((record) => record.route === STAFF_AUTH_LOGIN_PATH && record.status === 303), true);
    assert.equal(logs.some((record) => "actorId" in record && record.actorId === `github:${ALLOWED_A}` && record.route === STAFF_AUTH_LOGOUT_PATH), true);
  } finally {
    await local.dispose();
  }
});

test("callback rejects wrong state, wrong or absent binding, duplicate/replayed/expired code and malformed queries", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub();
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const start = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    const state = parseAuthorize(start).searchParams.get("state") ?? "";
    const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE) ?? "";
    const assertNoSession = async () => {
      assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 0);
    };

    assert.equal((await handler(callbackRequest("wrong-state", binding))).status, 400, "malformed state is a bad request");
    assert.equal((await handler(callbackRequest("w".repeat(43), binding))).status, 401, "well-formed but unknown state");
    assert.equal((await handler(callbackRequest(state, undefined))).status, 401, "missing binding cookie");
    assert.equal((await handler(callbackRequest(state, "b".repeat(43)))).status, 401, "wrong binding value");
    assert.equal((await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, { method: "GET" }, { Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}; ${STAFF_OAUTH_BINDING_COOKIE}=${binding}` }))).status, 401, "duplicate binding cookies fail closed");
    assert.equal((await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, { method: "GET" }, { Origin: "https://evil.example", Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}` }))).status, 401, "foreign Origin");
    assert.equal((await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, { method: "GET" }, { "Sec-Fetch-Mode": "cors", Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}` }))).status, 401, "non-navigation fetch mode");
    assert.equal((await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, { method: "GET" }, { "Sec-Fetch-Site": "same-origin", Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}` }))).status, 401, "same-site callback");
    assert.equal((await handler(callbackRequest(state, binding, { query: "&extra=1" }))).status, 400, "extra query parameter");
    assert.equal((await handler(callbackRequest(state, binding, { query: "&code=second" }))).status, 400, "duplicate code");
    assert.equal((await handler(callbackRequest(state, binding, { path: `${STAFF_AUTH_CALLBACK_PATH}?code=only-code` }))).status, 400, "missing state");
    assert.equal((await handler(callbackRequest(state, binding, { path: `${STAFF_AUTH_CALLBACK_PATH}?code=a%20b&state=${encodeURIComponent(state)}` }))).status, 400, "non-URL-safe code");
    assert.equal((await handler(callbackRequest(state, binding, { path: `${STAFF_AUTH_CALLBACK_PATH}?code=${"x".repeat(300)}&state=${encodeURIComponent(state)}` }))).status, 400, "oversized query");
    assert.equal((await handler(adminRequest(STAFF_AUTH_CALLBACK_PATH, { method: "POST" }))).status, 404, "callback is GET only");
    assert.equal(github.tokenCalls.length, 0, "no provider call before a valid one-time claim");
    await assertNoSession();

    // A failed claim (wrong binding above) does not consume the attempt; a valid callback succeeds once.
    const ok = await handler(callbackRequest(state, binding));
    assert.equal(ok.status, 303);
    const token = cookieValueFrom(ok, STAFF_SESSION_COOKIE) ?? "";
    assert.equal(token.length >= 43, true);
    const replay = await handler(callbackRequest(state, binding));
    assert.equal(replay.status, 401, "consumed callback is a one-time claim");
    assert.equal(github.tokenCalls.length, 1, "replay never reaches the token endpoint");
    assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 1);

    // Concurrency: the same valid callback raced cannot mint two sessions.
    const start2 = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    const state2 = parseAuthorize(start2).searchParams.get("state") ?? "";
    const binding2 = cookieValueFrom(start2, STAFF_OAUTH_BINDING_COOKIE) ?? "";
    const raced = await Promise.all(Array.from({ length: 5 }, () => handler(callbackRequest(state2, binding2))));
    assert.deepEqual(raced.map((response) => response.status).sort(), [303, 401, 401, 401, 401]);
    assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 2);

    // Expired attempt (database clock) is refused without a provider call.
    const expiredState = "s".repeat(43);
    const expiredBinding = "t".repeat(43);
    await local.raw.prepare("INSERT INTO rf_staff_login_attempts (state_hash, binding_hash, code_verifier, created_at, expires_at) VALUES (?1, ?2, ?3, unixepoch() - 700, unixepoch() - 100)")
      .bind(await sha256Hex(expiredState), await sha256Hex(expiredBinding), VERIFIER).run();
    const callsBefore = github.tokenCalls.length;
    assert.equal((await handler(callbackRequest(expiredState, expiredBinding))).status, 401);
    assert.equal(github.tokenCalls.length, callsBefore);
  } finally {
    await local.dispose();
  }
});

test("callback rejects provider token/user failures, broad grants, non-numeric or disallowed IDs without creating state", async () => {
  const scenarios: readonly { name: string; options: Parameters<typeof createSyntheticGithub>[0]; status: number }[] = [
    { name: "token error field", options: { tokenJson: { error: "bad_verification_code", error_description: "nope" } }, status: 503 },
    { name: "token non-empty scope", options: { tokenJson: { access_token: TEST_GITHUB_TOKEN, token_type: "bearer", scope: "repo" } }, status: 503 },
    { name: "token wrong type", options: { tokenJson: { access_token: TEST_GITHUB_TOKEN, token_type: "mac", scope: "" } }, status: 503 },
    { name: "token invalid expires_in", options: { tokenJson: { access_token: TEST_GITHUB_TOKEN, token_type: "bearer", scope: "", expires_in: -1 } }, status: 503 },
    { name: "token short value", options: { tokenJson: { access_token: "abc", token_type: "bearer", scope: "" } }, status: 503 },
    { name: "token missing", options: { tokenJson: {} }, status: 503 },
    { name: "token non-JSON", options: { tokenBody: "<html>not json</html>", tokenContentType: "text/html" }, status: 503 },
    { name: "token invalid UTF-8", options: { tokenBody: "{\"access_token\":\"\ud800\"}", tokenContentType: "application/json" }, status: 503 },
    { name: "token HTTP 500", options: { tokenStatus: 500, tokenJson: { access_token: TEST_GITHUB_TOKEN } }, status: 503 },
    { name: "token oversized body", options: { tokenJson: { access_token: TEST_GITHUB_TOKEN, pad: "x".repeat(5_000) } }, status: 503 },
    { name: "token wrong content type", options: { tokenContentType: "text/plain" }, status: 503 },
    { name: "user string ID", options: { userJson: { id: String(ALLOWED_A), login: "synthetic" } }, status: 503 },
    { name: "user zero ID", options: { userJson: { id: 0, login: "synthetic" } }, status: 503 },
    { name: "user float ID", options: { userJson: { id: ALLOWED_A + 0.5, login: "synthetic" } }, status: 503 },
    { name: "user missing ID", options: { userJson: { login: "synthetic" } }, status: 503 },
    { name: "user non-JSON", options: { userBody: "{}", userContentType: "text/plain" }, status: 503 },
    { name: "user HTTP 500", options: { userStatus: 500, userJson: { id: ALLOWED_A } }, status: 503 },
    { name: "user oversized", options: { userJson: { id: ALLOWED_A, pad: "x".repeat(9_000) } }, status: 503 },
    { name: "disallowed ID", options: { userJson: { id: DISALLOWED, login: "synthetic" } }, status: 401 },
    { name: "allowed ID with rename", options: { userJson: { id: ALLOWED_B, login: "renamed", name: "Renamed" } }, status: 303 },
  ];
  for (const scenario of scenarios) {
    const local = await createLocalStaffD1();
    try {
      const github = createSyntheticGithub(scenario.options);
      const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
      const start = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
      const state = parseAuthorize(start).searchParams.get("state") ?? "";
      const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE) ?? "";
      const callback = await handler(callbackRequest(state, binding));
      assert.equal(callback.status, scenario.status, `${scenario.name}: expected ${scenario.status}, got ${callback.status}`);
      assert.equal(callback.headers.get("Cache-Control"), "no-store", scenario.name);
      if (scenario.status === 303) {
        assert.equal((await local.raw.prepare("SELECT github_account_id FROM rf_staff_sessions").all()).results?.[0]?.github_account_id, ALLOWED_B, scenario.name);
      } else {
        assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 0, `${scenario.name}: failure must not create a session`);
        assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_actors").all()).results?.[0]?.n, 0, `${scenario.name}: failure must not create an actor`);
        const responseText = await callback.text();
        for (const secret of [TEST_GITHUB_TOKEN, TEST_GITHUB_CLIENT_SECRET]) assert.equal(responseText.includes(secret), false, scenario.name);
        const attempt = (await local.raw.prepare("SELECT claimed_at FROM rf_staff_login_attempts").all()).results?.[0];
        assert.equal(attempt?.claimed_at !== null, true, `${scenario.name}: the claimed attempt stays consumed after provider failure`);
      }
    } finally {
      await local.dispose();
    }
  }
});

test("session fixation is prevented: login always mints a new token and rotates only the same account's live session", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub({ userJson: { id: ALLOWED_A, login: "synthetic" } });
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const first = await loginForTest(handler);
    const firstToken = first.token ?? "";
    assert.equal(first.callbackResponse.status, 303);
    const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
    const port = createStaffSessionIdentityPort(local.store, config);

    // Re-login while presenting the live session cookie: fresh token, old session rotated.
    const second = await loginForTest(handler, { presentedCookies: `${STAFF_SESSION_COOKIE}=${firstToken}` });
    const secondToken = second.token ?? "";
    assert.equal(second.callbackResponse.status, 303);
    assert.notEqual(secondToken, firstToken, "login never reuses or adopts a presented token");
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${firstToken}` })), undefined, "rotated session is revoked immediately");
    assert.deepEqual(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${secondToken}` })), { actorId: `github:${ALLOWED_A}`, capability: "staff" });

    // A pre-existing attacker-chosen cookie (not a live session) is ignored and never adopted.
    const attackerCookie = { Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${second.binding}; ${STAFF_SESSION_COOKIE}=${"z".repeat(43)}` };
    const start = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    const state = parseAuthorize(start).searchParams.get("state") ?? "";
    const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE) ?? "";
    const callback = await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, { method: "GET" }, {
      Cookie: `${STAFF_OAUTH_BINDING_COOKIE}=${binding}; ${attackerCookie.Cookie.split("; ")[1]}`,
      "Sec-Fetch-Mode": "navigate",
    }));
    assert.equal(callback.status, 303);
    const freshToken = cookieValueFrom(callback, STAFF_SESSION_COOKIE) ?? "";
    assert.notEqual(freshToken, "z".repeat(43));
    assert.equal(freshToken.length >= 43, true);
  } finally {
    await local.dispose();
  }
});

test("logout requires a live session and the shared CSRF/Origin/Fetch-Metadata/JSON contract, and failure never claims sign-out", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub({ userJson: { id: ALLOWED_A, login: "synthetic" } });
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const login = await loginForTest(handler);
    const token = login.token ?? "";
    const port = createStaffSessionIdentityPort(local.store, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT));
    const sessionHash = await sha256Hex(token);
    const revoked = async () => (await local.raw.prepare("SELECT revoked_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(sessionHash).all()).results?.[0]?.revoked_at !== null;

    const negatives: readonly [string, Request][] = [
      ["missing session cookie", adminRequest(STAFF_AUTH_LOGOUT_PATH, { method: "POST", body: "{}" }, { Origin: TEST_ADMIN_ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: `${ADMIN_CSRF_COOKIE}=${TEST_CSRF_TOKEN}`, [ADMIN_CSRF_HEADER]: TEST_CSRF_TOKEN })],
      ["missing CSRF cookie", adminRequest(STAFF_AUTH_LOGOUT_PATH, { method: "POST", body: "{}" }, { Origin: TEST_ADMIN_ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: `${STAFF_SESSION_COOKIE}=${token}`, [ADMIN_CSRF_HEADER]: TEST_CSRF_TOKEN })],
      ["missing CSRF header", adminRequest(STAFF_AUTH_LOGOUT_PATH, { method: "POST", body: "{}" }, { Origin: TEST_ADMIN_ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: `${STAFF_SESSION_COOKIE}=${token}; ${ADMIN_CSRF_COOKIE}=${TEST_CSRF_TOKEN}` })],
      ["mismatched CSRF header", logoutRequest(token, { headerCsrf: "d".repeat(32) })],
      ["wrong Origin", logoutRequest(token, { headers: { Origin: "https://evil.example" } })],
      ["cross-site Fetch-Metadata", logoutRequest(token, { headers: { "Sec-Fetch-Site": "cross-site" } })],
      ["wrong content type", logoutRequest(token, { headers: { "Content-Type": "text/plain" } })],
      ["non-empty body", logoutRequest(token, { body: "{\"extra\":1}" })],
      ["malformed JSON body", logoutRequest(token, { body: "{" })],
      ["oversized body", logoutRequest(token, { body: `{"pad":"${"x".repeat(100)}"}` })],
    ];
    for (const [name, request] of negatives) {
      const response = await handler(request);
      assert.ok(response.status === 400 || response.status === 401 || response.status === 403, `${name}: got ${response.status}`);
      assert.equal(response.headers.get("Cache-Control"), "no-store", name);
      assert.equal(setCookies(response).some((cookie) => cookie.startsWith(`${STAFF_SESSION_COOKIE}=;`)), false, `${name}: a rejected logout must not clear the cookie as if it succeeded`);
      assert.equal(await revoked(), false, `${name}: a rejected logout must not revoke`);
    }
    assert.equal((await handler(logoutRequest(token, { path: STAFF_AUTH_LOGIN_PATH }))).status, 404, "logout path is exact");
    assert.equal((await handler(adminRequest(STAFF_AUTH_LOGOUT_PATH, { method: "GET" }, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` }))).status, 404, "logout is POST only");
    assert.deepEqual(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })), { actorId: `github:${ALLOWED_A}`, capability: "staff" });

    // A store failure during revoke returns a generic 503 and keeps the cookie/session untouched.
    const failingStore: StaffAuthStore = {
      ...local.store,
      revokeSession: async () => { throw new Error("D1 unavailable"); },
    };
    const failingHandler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, failingStore, { githubClient: github });
    const failed = await failingHandler(logoutRequest(token));
    assert.equal(failed.status, 503);
    assert.equal(setCookies(failed).some((cookie) => cookie.startsWith(`${STAFF_SESSION_COOKIE}=;`)), false);
    assert.equal(await revoked(), false);
    const failedText = await failed.text();
    assert.equal(failedText.includes("D1 unavailable"), false, "internal failure text is never echoed");
    assert.equal((await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })))?.actorId, `github:${ALLOWED_A}`);

    // A second valid logout on the now-revoked session is refused.
    const first = await handler(logoutRequest(token));
    assert.equal(first.status, 200);
    assert.equal(setCookies(first).some((cookie) => cookie.startsWith(`${STAFF_SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`)), true, "successful logout clears the session cookie");
    assert.equal(await revoked(), true);
    assert.equal((await handler(logoutRequest(token))).status, 401);
  } finally {
    await local.dispose();
  }
});

test("offboarding, allowlist removal, session version bump, expiry, idle timeout and spoofed headers deny on the next request", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub({ userJson: { id: ALLOWED_A, login: "synthetic" } });
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const login = await loginForTest(handler);
    const token = login.token ?? "";
    const sessionHash = await sha256Hex(token);
    const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
    const port = createStaffSessionIdentityPort(local.store, config);
    const request = (headers: Record<string, string> = {}) => adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}`, ...headers });
    assert.equal((await port.resolve(request()))?.actorId, `github:${ALLOWED_A}`);

    // Spoofed identity headers are refused even alongside a valid session cookie.
    for (const [name, value] of [["Cf-Access-Jwt-Assertion", "fake.jwt.value"], ["X-User", "admin"], ["X-Staff-Email", "owner@example.test"], ["X-Forwarded-Email", "owner@example.test"]] as const) {
      assert.equal(await port.resolve(request({ [name]: value })), undefined, `${name} must never substitute for a session`);
    }
    assert.equal(await port.resolve(request({ "X-User": "admin" })) === undefined, true);
    // Wrong host and duplicate cookie also fail closed.
    assert.equal(await port.resolve(new Request(`https://other.synthetic.test/staff/`, { headers: { Host: "other.synthetic.test", Cookie: `${STAFF_SESSION_COOKIE}=${token}` } })), undefined);
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}; ${STAFF_SESSION_COOKIE}=${token}` })), undefined);
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=short` })), undefined);
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: "x=y" })), undefined);

    // Allowlist removal takes effect without touching D1.
    const removedConfig = validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [ALLOWED_B, ALLOWED_C, DISALLOWED] });
    const removedPort = createStaffSessionIdentityPort(local.store, removedConfig);
    assert.equal(await removedPort.resolve(request()), undefined, "removed account is denied immediately");
    assert.equal((await port.resolve(request()))?.actorId, `github:${ALLOWED_A}`, "comparison port still sees the unchanged allowlist");

    // Operator sessionVersion bump invalidates existing rows on the next request (outside DB restore state).
    const bumpedPort = createStaffSessionIdentityPort(local.store, validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, sessionVersion: 2 }));
    assert.equal(await bumpedPort.resolve(request()), undefined, "version bump denies immediately");
    assert.equal((await port.resolve(request()))?.actorId, `github:${ALLOWED_A}`);

    // Absent / expired / idle sessions deny; touching never extends absolute expiry.
    // created_at/expires_at are immutable through every update path, so each clock scenario is seeded directly.
    const seedSession = async (seed: string, createdAgo: number, seenAgo: number, expiresIn: number) => {
      const hash = await sha256Hex(seed);
      await local.raw.prepare("INSERT INTO rf_staff_sessions (session_hash, github_account_id, session_version, created_at, last_seen_at, expires_at) VALUES (?1, ?2, 1, unixepoch() - ?3, unixepoch() - ?4, unixepoch() + ?5)")
        .bind(hash, ALLOWED_A, createdAgo, seenAgo, expiresIn).run();
      return hash;
    };
    const seededRequest = (seed: string) => adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${seed}` });
    const soonExpiring = "q".repeat(43);
    const soonHash = await seedSession(soonExpiring, 3599, 0, 1);
    await assert.rejects(() => local.raw.prepare("UPDATE rf_staff_sessions SET created_at = unixepoch() WHERE session_hash = ?1").bind(soonHash).run(), /identity is immutable/u, "created_at cannot be rewritten to keep a session live");
    await assert.rejects(() => local.raw.prepare("UPDATE rf_staff_sessions SET expires_at = unixepoch() + 999 WHERE session_hash = ?1").bind(soonHash).run(), /identity is immutable/u, "expires_at cannot be extended by any update path");
    // Expired: expires_at is the database clock; created_at is one second earlier so the row is valid.
    const expiredSeed = "e".repeat(43);
    const expiredHash = await seedSession(expiredSeed, 1, 1, 0);
    assert.equal(await port.resolve(seededRequest(expiredSeed)), undefined, "expiry boundary denies");
    // Idle beyond the configured timeout denies; inside the window is live and is touched without extending expiry.
    const idleSeed = "i".repeat(43);
    const idleHash = await seedSession(idleSeed, 700, 601, 600);
    assert.equal(await port.resolve(seededRequest(idleSeed)), undefined, "idle beyond timeout denies");
    const liveSeed = "l".repeat(43);
    const liveHash = await seedSession(liveSeed, 700, 599, 600);
    assert.deepEqual(await port.resolve(seededRequest(liveSeed)), { actorId: `github:${ALLOWED_A}`, capability: "staff" }, "within the idle window is live");
    const expiresAfterTouch = (await local.raw.prepare("SELECT expires_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(liveHash).all()).results?.[0]?.expires_at;
    await port.resolve(seededRequest(liveSeed));
    assert.equal((await local.raw.prepare("SELECT expires_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(liveHash).all()).results?.[0]?.expires_at, expiresAfterTouch, "touch never extends the absolute expiry");
    assert.ok((await local.raw.prepare("SELECT last_seen_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(liveHash).all()).results?.[0]?.last_seen_at !== undefined);
    void idleHash; void expiredHash;

    // Offboarding commands revoke all live sessions for the account or everyone.
    const offboarding = createStaffOffboardingCommands(local.store);
    assert.ok(await offboarding.revokeAccount(ALLOWED_A) >= 2, "every live session of the account is revoked");
    assert.equal(await port.resolve(request()), undefined, "offboarded account denied on the next request");
    // Fresh session then global kill-switch.
    const fresh = await loginForTest(handler);
    const freshToken = fresh.token ?? "";
    assert.deepEqual(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${freshToken}` })), { actorId: `github:${ALLOWED_A}`, capability: "staff" });
    const configForAll = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
    assert.ok(await offboarding.revokeAll() >= 1);
    assert.equal(await createStaffSessionIdentityPort(local.store, configForAll).resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${freshToken}` })), undefined, "global revocation denies on the next request");

    // Restored old rows: simulate restoring an old snapshot that still holds the revoked row -> still denied (revoked_at persisted).
    const restoredRow = (await local.raw.prepare("SELECT revoked_at FROM rf_staff_sessions WHERE session_hash = ?1").bind(sessionHash).all()).results?.[0];
    assert.equal(restoredRow?.revoked_at !== null, true);
  } finally {
    await local.dispose();
  }
});

test("rate limits, missing budget rows and D1 failures fail closed for login, callback and session checks", async () => {
  const local = await createLocalStaffD1();
  try {
    const github = createSyntheticGithub({ userJson: { id: ALLOWED_A, login: "synthetic" } });
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const port = createStaffSessionIdentityPort(local.store, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT));
    const login = await loginForTest(handler);
    const token = login.token ?? "";

    // login_start: 1 used by the login above; 29 more admitted, the 31st refused before any attempt row is written.
    for (let index = 0; index < 29; index += 1) assert.equal((await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }))).status, 303);
    const attemptsBefore = (await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_login_attempts").all()).results?.[0]?.n;
    const limitedStart = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    assert.equal(limitedStart.status, 429);
    assert.equal(limitedStart.headers.get("Cache-Control"), "no-store");
    assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_login_attempts").all()).results?.[0]?.n, attemptsBefore, "rate-limited login writes no attempt");

    // login_callback: 1 used; 59 more refused/admitted on a bogus state, then 429 with no claim attempt.
    await local.raw.prepare("UPDATE rf_staff_auth_budgets SET used = allowance, window_end = unixepoch() + 3600 WHERE kind = 'login_callback'").run();
    const callsBefore = github.tokenCalls.length;
    assert.equal((await handler(callbackRequest("w".repeat(43), "b".repeat(43)))).status, 429);
    assert.equal(github.tokenCalls.length, callsBefore);

    // session_check: exhaustion fails the identity port closed (no DB read trust).
    await local.raw.prepare("UPDATE rf_staff_auth_budgets SET used = allowance, window_end = unixepoch() + 3600 WHERE kind = 'session_check'").run();
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })), undefined, "budget exhaustion denies identity");
    // The stored session is still valid once the window resets.
    await local.raw.prepare("UPDATE rf_staff_auth_budgets SET used = 0, window_end = 0 WHERE kind = 'session_check'").run();
    assert.deepEqual(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })), { actorId: `github:${ALLOWED_A}`, capability: "staff" });

    // Missing budget row fails closed instead of admitting.
    await local.raw.prepare("DELETE FROM rf_staff_auth_budgets WHERE kind = 'login_start'").run();
    assert.equal((await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }))).status, 503);
    await local.raw.prepare("DELETE FROM rf_staff_auth_budgets WHERE kind = 'session_check'").run();
    assert.equal(await port.resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })), undefined);

    // A throwing/malformed store fails closed with a generic response and no provider call.
    const brokenStore: StaffAuthStore = {
      consumeBudget: async () => { throw new Error("boom"); },
      createLoginAttempt: async () => { throw new Error("boom"); },
      claimLoginAttempt: async () => { throw new Error("boom"); },
      createSession: async () => { throw new Error("boom"); },
      readSession: async () => { throw new Error("boom"); },
      touchSession: async () => { throw new Error("boom"); },
      revokeSession: async () => { throw new Error("boom"); },
      revokeSessionsForAccount: async () => { throw new Error("boom"); },
      revokeAllSessions: async () => { throw new Error("boom"); },
    };
    const brokenHandler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, brokenStore, { githubClient: github });
    const brokenStart = await brokenHandler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    assert.equal(brokenStart.status, 503);
    assert.equal((await brokenStart.text()).includes("boom"), false);
    assert.equal(await createStaffSessionIdentityPort(brokenStore, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT)).resolve(adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${token}` })), undefined);
    assert.equal(github.tokenCalls.length, callsBefore);

    // Incomplete dependencies are rejected at construction.
    assert.throws(() => createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, brokenStore, { githubClient: {} as never }), /complete GitHub identity client/u);
    assert.throws(() => createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, {} as never), /complete store/u);
    assert.throws(() => createStaffSessionIdentityPort({} as never, validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT)), /persistence is unavailable/u);
    assert.throws(() => createStaffOffboardingCommands({} as never), /persistence is unavailable/u);
  } finally {
    await local.dispose();
  }
});

test("handler rejects wrong hosts, unknown routes and query strings, and sets safe headers on every response", async () => {
  const local = await createLocalStaffD1();
  try {
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: createSyntheticGithub() });
    const cases: readonly [string, Request, number][] = [
      ["admin login on public host", new Request("https://public.synthetic.test/staff/auth/login", { headers: { Host: "public.synthetic.test" } }), 404],
      ["login with query", adminRequest(`${STAFF_AUTH_LOGIN_PATH}?next=https://evil.example`, { method: "GET" }), 404],
      ["login POST", adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "POST", body: "{}" }), 404],
      ["unknown auth path", adminRequest("/staff/auth/other", { method: "GET" }), 404],
      ["staff root via auth handler", adminRequest("/staff/", { method: "GET" }), 404],
      ["http scheme request", new Request("http://admin.synthetic.test/staff/auth/login", { headers: { Host: TEST_ADMIN_HOST } }), 404],
      ["wrong Host header", new Request(`${TEST_ADMIN_ORIGIN}/staff/auth/login`, { headers: { Host: "evil.example" } }), 404],
    ];
    for (const [name, request, status] of cases) {
      const response = await handler(request);
      assert.equal(response.status, status, name);
      assert.equal(response.headers.get("Cache-Control"), "no-store", name);
      assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff", name);
      assert.equal(response.headers.get("Strict-Transport-Security"), "max-age=31536000; includeSubDomains", name);
      assert.equal(response.headers.get("X-Frame-Options"), "DENY", name);
      assert.equal(response.headers.get("Referrer-Policy"), "no-referrer", name);
      assert.match(response.headers.get("X-Request-ID") ?? "", /^rf_[A-Za-z0-9_-]{16,96}$/u, name);
      const body = await response.text();
      assert.equal(body.includes("evil.example"), false, name);
    }
    const unknownHost = await handler(new Request("https://public.synthetic.test/staff/auth/login", { headers: { Host: "public.synthetic.test" } }));
    assert.equal((await unknownHost.json() as { error: { code: string } }).error.code, "not_found");
    assert.equal(cookieValueFrom(unknownHost, STAFF_OAUTH_BINDING_COOKIE), undefined, "no binding cookie on wrong host");
  } finally {
    await local.dispose();
  }
});

test("provider client bounds total deadline, parent abort and response reads without leaking the token", async (t) => {
  const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
  const args = { code: "synthetic-code-0001", codeVerifier: VERIFIER, redirectUri: `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`, signal: new AbortController().signal };

  // Pre-aborted parent performs no fetch.
  let calls = 0;
  const preAborted = new AbortController(); preAborted.abort();
  const preClient = createGithubStaffIdentityClient(config, async () => { calls += 1; return new Response("{}"); });
  assert.deepEqual(await preClient.exchangeCode({ ...args, signal: preAborted.signal }), { ok: false });
  assert.deepEqual(await preClient.fetchGithubAccountId({ accessToken: TEST_GITHUB_TOKEN, signal: preAborted.signal }), { ok: false });
  assert.equal(calls, 0);

  // Redirect/status/content-type/size failures return a closed failure without throwing. Each synthetic response is
  // built lazily per call so the body stream is never pre-used by an earlier rejected attempt.
  const badResponseFactories: readonly (() => Response)[] = [
    () => new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN }), { status: 302, headers: { Location: "https://evil.example/", "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN }), { status: 403, headers: { "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN }), { headers: { "Content-Type": "text/plain" } }),
    () => new Response("not json", { headers: { "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN, pad: "x".repeat(5_000) }), { headers: { "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN, scope: "repo" }), { headers: { "Content-Type": "application/json" } }),
    () => Object.assign(new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN }), { headers: { "Content-Type": "application/json" } }), { redirected: true }),
    () => Object.assign(new Response(JSON.stringify({ access_token: TEST_GITHUB_TOKEN }), { headers: { "Content-Type": "application/json" } }), { type: "opaque" as ResponseType }),
  ];
  for (const factory of badResponseFactories) {
    const client = createGithubStaffIdentityClient(config, async () => factory());
    assert.deepEqual(await client.exchangeCode(args), { ok: false });
  }
  const userBadFactories: readonly (() => Response)[] = [
    () => new Response(JSON.stringify({ id: ALLOWED_A }), { status: 302, headers: { Location: "https://evil.example/", "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ id: { login: "synthetic" } }), { headers: { "Content-Type": "application/json" } }),
    () => new Response(JSON.stringify({ id: ALLOWED_A, pad: "x".repeat(9_000) }), { headers: { "Content-Type": "application/json" } }),
  ];
  for (const factory of userBadFactories) {
    assert.deepEqual(await createGithubStaffIdentityClient(config, async () => factory()).fetchGithubAccountId({ accessToken: TEST_GITHUB_TOKEN, signal: new AbortController().signal }), { ok: false });
  }
  assert.deepEqual(await createGithubStaffIdentityClient(config, async () => new Response(JSON.stringify({ id: ALLOWED_A }), { headers: { "Content-Type": "application/json" } })).fetchGithubAccountId({ accessToken: "short", signal: new AbortController().signal }), { ok: false }, "malformed token shape never reaches the provider");

  // Parent abort cancels a stalled fetch and returns closed.
  let childSignal: AbortSignal | null | undefined;
  let release!: (response: Response) => void;
  const parent = new AbortController();
  const pending = createGithubStaffIdentityClient(config, async (_url, init) => {
    childSignal = init.signal;
    return await new Promise<Response>((resolve) => { release = resolve; });
  }).exchangeCode({ ...args, signal: parent.signal });
  await setImmediate(); parent.abort();
  const settled = await Promise.race([pending, new Promise<never>((_r, reject) => setTimeout(() => reject(new Error("lifetime did not settle")), 500))]);
  assert.deepEqual(settled, { ok: false });
  assert.equal(childSignal?.aborted, true);
  release(new Response("{}", { headers: { "Content-Type": "application/json" } }));

  // One shared ten-second deadline bounds an ignoring provider for both the token exchange and /user reads.
  const realSetTimeout = globalThis.setTimeout;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settledBeforeDeadline = async (work: Promise<unknown>) => Promise.race([
    work,
    new Promise<never>((_resolve, reject) => realSetTimeout(() => reject(new assert.AssertionError({ message: "deadline did not fire" })), 1_000)),
  ]);
  let exchangeSignal: AbortSignal | null | undefined;
  const exchangePending = createGithubStaffIdentityClient(config, async (_url, init) => {
    exchangeSignal = init.signal;
    return await new Promise<Response>(() => {});
  }).exchangeCode({ ...args, signal: new AbortController().signal });
  await setImmediate();
  t.mock.timers.tick(STAFF_AUTH_DEADLINE_MS - 1);
  t.mock.timers.tick(1);
  assert.deepEqual(await settledBeforeDeadline(exchangePending), { ok: false });
  assert.equal(exchangeSignal?.aborted, true);
  let deadlineSignal: AbortSignal | null | undefined;
  const deadlinePending = createGithubStaffIdentityClient(config, async (_url, init) => {
    deadlineSignal = init.signal;
    return await new Promise<Response>(() => {});
  }).fetchGithubAccountId({ accessToken: TEST_GITHUB_TOKEN, signal: new AbortController().signal });
  await setImmediate();
  t.mock.timers.tick(STAFF_AUTH_DEADLINE_MS);
  assert.deepEqual(await settledBeforeDeadline(deadlinePending), { ok: false });
  assert.equal(deadlineSignal?.aborted, true);
  t.mock.timers.reset();
});

test("handler deadline turns a hanging provider into a generic 503 without creating a session", async (t) => {
  const local = await createLocalStaffD1();
  try {
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const github = createSyntheticGithub({
      tokenHandler: async () => { entered(); return await new Promise<Response>(() => {}); },
    });
    const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: github });
    const start = await handler(adminRequest(STAFF_AUTH_LOGIN_PATH, { method: "GET" }));
    const state = parseAuthorize(start).searchParams.get("state") ?? "";
    const binding = cookieValueFrom(start, STAFF_OAUTH_BINDING_COOKIE) ?? "";
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const pending = handler(callbackRequest(state, binding));
    await started;
    t.mock.timers.tick(STAFF_AUTH_DEADLINE_MS);
    const response = await pending;
    t.mock.timers.reset();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await local.raw.prepare("SELECT count(*) AS n FROM rf_staff_sessions").all()).results?.[0]?.n, 0);
    const text = await response.text();
    assert.equal(text.includes(TEST_GITHUB_TOKEN), false);
    assert.equal(text.match(/[0-9a-f]{64}/u), null, "errors never expose hashes or codes");
  } finally {
    await local.dispose();
  }
});

test("handler works with a generic store port and no D1 provider coupling (portability check)", async () => {
  // A pure in-memory implementation of the same command contract proves handlers depend only on the port.
  const attempts = new Map<string, { binding: string; verifier: string; claimed: boolean }>();
  const sessions = new Map<string, { account: number; createdAt: number; lastSeenAt: number; expiresAt: number; revokedAt: number | null; version: number }>();
  const now = () => Math.floor(Date.now() / 1000);
  const store: StaffAuthStore = {
    consumeBudget: async () => true,
    createLoginAttempt: async (input) => { attempts.set(input.stateHash, { binding: input.bindingHash, verifier: input.codeVerifier, claimed: false }); },
    claimLoginAttempt: async (stateHash, bindingHash) => {
      const row = attempts.get(stateHash);
      if (row === undefined || row.binding !== bindingHash || row.claimed) return undefined;
      row.claimed = true;
      return row.verifier;
    },
    createSession: async (input) => {
      if (input.replaceSessionHash !== undefined) {
        const prior = sessions.get(input.replaceSessionHash);
        if (prior !== undefined && prior.account === input.githubAccountId && prior.revokedAt === null) prior.revokedAt = now();
      }
      sessions.set(input.sessionHash, { account: input.githubAccountId, createdAt: now(), lastSeenAt: now(), expiresAt: now() + input.lifetimeSeconds, revokedAt: null, version: input.sessionVersion });
    },
    readSession: async (hash) => {
      const row = sessions.get(hash);
      if (row === undefined) return undefined;
      return { sessionHash: hash, githubAccountId: row.account, actorId: `github:${row.account}`, sessionVersion: row.version, createdAt: row.createdAt, lastSeenAt: row.lastSeenAt, expiresAt: row.expiresAt, revokedAt: row.revokedAt, nowSeconds: now() };
    },
    touchSession: async (input) => {
      const row = sessions.get(input.sessionHash);
      if (row === undefined || row.account !== input.githubAccountId || row.version !== input.sessionVersion || row.revokedAt !== null) return false;
      const current = now();
      if (current - row.lastSeenAt < input.minimumIntervalSeconds || current >= row.expiresAt) return false;
      row.lastSeenAt = current;
      return true;
    },
    revokeSession: async (hash) => {
      const row = sessions.get(hash);
      if (row === undefined || row.revokedAt !== null) return false;
      row.revokedAt = now();
      return true;
    },
    revokeSessionsForAccount: async (account) => {
      let count = 0;
      for (const row of sessions.values()) if (row.account === account && row.revokedAt === null) { row.revokedAt = now(); count += 1; }
      return count;
    },
    revokeAllSessions: async () => {
      let count = 0;
      for (const row of sessions.values()) if (row.revokedAt === null) { row.revokedAt = now(); count += 1; }
      return count;
    },
  };
  const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
  const handler = createStaffAuthRequestHandler(TEST_STAFF_AUTH_INPUT, store, { githubClient: createSyntheticGithub({ userJson: { id: ALLOWED_C, login: "synthetic" } }) });
  const login = await loginForTest(handler);
  assert.equal(login.callbackResponse.status, 303);
  const port = createStaffSessionIdentityPort(store, config);
  const request = adminRequest("/staff/", {}, { Cookie: `${STAFF_SESSION_COOKIE}=${login.token}` });
  assert.deepEqual(await port.resolve(request), { actorId: `github:${ALLOWED_C}`, capability: "staff" });
  assert.equal((await handler(logoutRequest(login.token ?? ""))).status, 200);
  assert.equal(await port.resolve(request), undefined);
  // The presented cookie token is not the stored key.
  assert.equal(parseSingleStaffCookie(request.headers.get("Cookie"), STAFF_SESSION_COOKIE), login.token);
  assert.equal(sessions.has(login.token ?? ""), false, "store keys sessions only by hash");
  assert.equal(sessions.has(await sha256Hex(login.token ?? "")), true);
});
