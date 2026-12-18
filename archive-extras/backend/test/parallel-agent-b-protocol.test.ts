/** Static and pure-contract guards for the hidden GitHub staff-auth package. No network, D1 or mounting. */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateStaffAuthConfig, isApprovedGithubAccountId } from "../src/parallel/agent-b-auth/config.js";
import {
  base64UrlEncode,
  buildGithubAuthorizeUrl,
  GITHUB_AUTHORIZE_URL,
  GITHUB_TOKEN_URL,
  GITHUB_USER_URL,
  isStaffOpaqueSecret,
  parseSingleStaffCookie,
  pkceS256Challenge,
  randomStaffSecret,
  sha256Hex,
  STAFF_AUTH_CALLBACK_PATH,
  STAFF_AUTH_LOGIN_PATH,
  STAFF_AUTH_LOGOUT_PATH,
  STAFF_OAUTH_BINDING_COOKIE,
  STAFF_SESSION_COOKIE,
  staffBindingSetCookie,
  staffCookieClear,
  staffSessionSetCookie,
} from "../src/parallel/agent-b-auth/protocol.js";
import { readStaffAuthSchemaStatements, splitStaffAuthSchemaStatements } from "../src/parallel/agent-b-auth/schema.js";
import { staffActorIdForGithubAccount, staffSessionIsLive, type StaffSessionRow } from "../src/parallel/agent-b-auth/policy.js";
import {
  ALLOWED_A,
  TEST_ADMIN_ORIGIN,
  TEST_STAFF_AUTH_INPUT,
} from "./parallel-agent-b/support.js";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageRoot = path.join(backendRoot, "src/parallel/agent-b-auth");

async function packageSources(): Promise<Map<string, string>> {
  const names = (await readdir(packageRoot)).filter((name) => name.endsWith(".ts")).sort();
  const entries = await Promise.all(names.map(async (name) => [name, await readFile(path.join(packageRoot, name), "utf8")] as const));
  return new Map(entries);
}

test("staff auth config validates exactly three distinct positive numeric GitHub account IDs and bounded session policy", () => {
  assert.doesNotThrow(() => validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT), "the approved three-ID shape is valid");
  const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
  assert.equal(config.expectedAdminOrigin, TEST_ADMIN_ORIGIN);
  assert.equal(config.callbackUrl, `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`);
  assert.deepEqual([...config.approvedGithubAccountIds].sort((a, b) => a - b), [1234567, 3456789, 7654321]);

  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [1, 2] }), /exactly three distinct positive numeric GitHub account IDs/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [1, 2, 2] }), /exactly three distinct/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [0, 2, 3] }), /exactly three distinct/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [1.5, 2, 3] }), /exactly three distinct/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: ["octocat" as unknown as number, 2, 3] }), /exactly three distinct/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, approvedGithubAccountIds: [Number.MAX_SAFE_INTEGER + 1, 2, 3] }), /exactly three distinct/u);
  assert.equal(isApprovedGithubAccountId(ALLOWED_A), true);
  assert.equal(isApprovedGithubAccountId(0), false);
  assert.equal(isApprovedGithubAccountId("123"), false);

  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, sessionLifetimeSeconds: 2_592_001 }), /sessionLifetimeSeconds/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, sessionLifetimeSeconds: 59 }), /sessionLifetimeSeconds/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, idleTimeoutSeconds: 3_601 }), /must not exceed/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, sessionVersion: 0 }), /sessionVersion/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, sessionVersion: 1.5 }), /sessionVersion/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, expectedAdminHost: "admin.synthetic.test:8443" }), /lower-case DNS hostname/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, githubClientId: "" }), /githubClientId/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, githubClientSecret: "short" }), /githubClientSecret/u);
  assert.throws(() => validateStaffAuthConfig({ ...TEST_STAFF_AUTH_INPUT, githubClientSecret: "line\nbreak-secret-value" }), /githubClientSecret/u);
});

test("fixed protocol endpoints, paths and PKCE/entropy primitives are exact and unguessable", async () => {
  assert.equal(GITHUB_AUTHORIZE_URL, "https://github.com/login/oauth/authorize");
  assert.equal(GITHUB_TOKEN_URL, "https://github.com/login/oauth/access_token");
  assert.equal(GITHUB_USER_URL, "https://api.github.com/user");
  assert.equal(STAFF_AUTH_LOGIN_PATH, "/staff/auth/login");
  assert.equal(STAFF_AUTH_CALLBACK_PATH, "/staff/auth/callback");
  assert.equal(STAFF_AUTH_LOGOUT_PATH, "/staff/auth/logout");
  assert.equal(STAFF_SESSION_COOKIE, "__Host-rf-staff-session");
  assert.equal(STAFF_OAUTH_BINDING_COOKIE, "__Host-rf-staff-oauth");

  const values = new Set<string>();
  for (let index = 0; index < 64; index += 1) {
    const secret = randomStaffSecret(32);
    assert.equal(isStaffOpaqueSecret(secret), true);
    assert.equal(secret.length >= 43, true);
    values.add(secret);
  }
  assert.equal(values.size, 64, "random staff secrets must not repeat");
  assert.throws(() => randomStaffSecret(31), /32 through 64/u);
  assert.throws(() => randomStaffSecret(65), /32 through 64/u);
  assert.throws(() => randomStaffSecret(32.5), /32 through 64/u);

  assert.equal(base64UrlEncode(new Uint8Array([])), "");
  assert.equal(base64UrlEncode(new Uint8Array([0])), "AA");
  assert.equal(base64UrlEncode(new Uint8Array([0, 0])), "AAA");
  assert.equal(base64UrlEncode(new Uint8Array([255, 255, 255])), "____");
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  // RFC 7636 Appendix B vector.
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  assert.equal(await pkceS256Challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  await assert.rejects(() => pkceS256Challenge("too-short"), /Invalid PKCE code verifier/u);

  const challenge = await pkceS256Challenge(randomStaffSecret(48));
  const state = randomStaffSecret(32);
  const authorize = new URL(buildGithubAuthorizeUrl({
    clientId: TEST_STAFF_AUTH_INPUT.githubClientId,
    callbackUrl: `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`,
    state,
    codeChallenge: challenge,
  }));
  assert.equal(authorize.origin + authorize.pathname, GITHUB_AUTHORIZE_URL);
  assert.equal(authorize.searchParams.get("client_id"), TEST_STAFF_AUTH_INPUT.githubClientId);
  assert.equal(authorize.searchParams.get("redirect_uri"), `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}`);
  assert.equal(authorize.searchParams.get("state"), state);
  assert.equal(authorize.searchParams.get("code_challenge"), challenge);
  assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorize.searchParams.has("scope"), false, "no OAuth scope may be requested");
  assert.equal(authorize.searchParams.has("return_to"), false);
  assert.equal(authorize.searchParams.has("redirect"), false);
  assert.equal(authorize.searchParams.has("client_secret"), false);
  assert.deepEqual([...authorize.searchParams.keys()].sort(), ["client_id", "code_challenge", "code_challenge_method", "redirect_uri", "state"]);
  for (const callbackUrl of ["https://evil.example/callback", "https://admin.synthetic.test/staff/auth/callback?next=/x", "http://admin.synthetic.test/staff/auth/callback"]) {
    assert.throws(() => buildGithubAuthorizeUrl({
      clientId: TEST_STAFF_AUTH_INPUT.githubClientId,
      callbackUrl,
      state,
      codeChallenge: challenge,
    }), /Invalid staff authorization request/u);
  }
});

test("cookie builders enforce __Host- Secure HttpOnly Path=/ without Domain and reject malformed tokens", () => {
  const token = randomStaffSecret(32);
  const session = staffSessionSetCookie(token, 3600);
  assert.equal(session, `${STAFF_SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=3600`);
  assert.doesNotMatch(session, /Domain=/iu);
  const binding = staffBindingSetCookie(token);
  assert.equal(binding, `${STAFF_OAUTH_BINDING_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`);
  assert.equal(staffCookieClear(STAFF_OAUTH_BINDING_COOKIE), `${STAFF_OAUTH_BINDING_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`);
  assert.throws(() => staffSessionSetCookie("short", 3600), /Invalid staff session token shape/u);
  assert.throws(() => staffSessionSetCookie(token, 2_592_001), /Invalid staff session cookie lifetime/u);
  assert.throws(() => staffSessionSetCookie(token, -1), /Invalid staff session cookie lifetime/u);
  assert.throws(() => staffBindingSetCookie("bad token"), /Invalid staff binding token shape/u);

  assert.equal(parseSingleStaffCookie(`${STAFF_SESSION_COOKIE}=${token}`, STAFF_SESSION_COOKIE), token);
  assert.equal(parseSingleStaffCookie(`a=1; ${STAFF_SESSION_COOKIE}=${token}; b=2`, STAFF_SESSION_COOKIE), token);
  assert.equal(parseSingleStaffCookie(`${STAFF_SESSION_COOKIE}=${token}; ${STAFF_SESSION_COOKIE}=${token}`, STAFF_SESSION_COOKIE), undefined, "duplicate cookies fail closed");
  assert.equal(parseSingleStaffCookie(`other=${token}`, STAFF_SESSION_COOKIE), undefined);
  assert.equal(parseSingleStaffCookie(null, STAFF_SESSION_COOKIE), undefined);
  assert.equal(parseSingleStaffCookie("rf-staff-session=prefix-trick", STAFF_SESSION_COOKIE), undefined);
});

test("staff session liveness policy is one rule over allowlist, expiry, idle, revocation and version", () => {
  const config = validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT);
  const base: StaffSessionRow = {
    sessionHash: "a".repeat(64),
    githubAccountId: ALLOWED_A,
    actorId: staffActorIdForGithubAccount(ALLOWED_A),
    sessionVersion: 1,
    createdAt: 1_000,
    lastSeenAt: 1_000,
    expiresAt: 4_600,
    revokedAt: null,
    nowSeconds: 1_100,
  };
  assert.equal(staffSessionIsLive(base, config), true);
  assert.equal(staffActorIdForGithubAccount(ALLOWED_A), `github:${ALLOWED_A}`);
  assert.throws(() => staffActorIdForGithubAccount(0), /Invalid GitHub account ID/u);

  assert.equal(staffSessionIsLive({ ...base, githubAccountId: 9999999, actorId: "github:9999999" }, config), false, "allowlist removal denies");
  assert.equal(staffSessionIsLive({ ...base, actorId: "github:1" }, config), false, "actor must derive from account ID");
  assert.equal(staffSessionIsLive({ ...base, nowSeconds: 4_600, lastSeenAt: 4_599 }, config), false, "expiry boundary denies at expires_at");
  assert.equal(staffSessionIsLive({ ...base, nowSeconds: 4_599, lastSeenAt: 4_599 }, config), true);
  assert.equal(staffSessionIsLive({ ...base, lastSeenAt: 1_000, nowSeconds: 1_600 }, config), true, "idle exactly at the cap is still live");
  assert.equal(staffSessionIsLive({ ...base, lastSeenAt: 1_000, nowSeconds: 1_601 }, config), false, "idle one second past the cap denies");
  assert.equal(staffSessionIsLive({ ...base, lastSeenAt: 1_001, nowSeconds: 1_601 }, config), true);
  assert.equal(staffSessionIsLive({ ...base, revokedAt: 1_050 }, config), false);
  assert.equal(staffSessionIsLive({ ...base, sessionVersion: 2 }, config), false, "operator version bump denies");
  assert.equal(staffSessionIsLive({ ...base, expiresAt: 1_000 + 3_601 }, config), false, "lifetime above configured cap denies");
  assert.equal(staffSessionIsLive({ ...base, expiresAt: 1_000 + 3_600 }, config), true, "exact configured cap is allowed");
  assert.equal(staffSessionIsLive({ ...base, sessionHash: "A".repeat(64) }, config), false);
  assert.equal(staffSessionIsLive({ ...base, nowSeconds: 0 }, config), false);
  assert.equal(staffSessionIsLive({ ...base, nowSeconds: 999 }, config), false);
  assert.equal(staffSessionIsLive({ ...base, lastSeenAt: 1_101, nowSeconds: 1_100 }, config), false, "future-dated last_seen is refused");
});

test("staff auth source is hidden, secret-safe, fixed-endpoint and free of browser persistence or ambient config", async () => {
  const sources = await packageSources();
  const joined = [...sources.values()].join("\n");
  assert.equal(sources.size >= 6, true);
  for (const name of ["protocol.ts", "config.ts", "policy.ts", "store.ts", "schema.ts", "d1-staff-auth-store.ts", "github-oauth.ts", "identity-port.ts", "handlers.ts"]) {
    assert.equal(sources.has(name), true, `missing package module ${name}`);
  }
  // Fixed GitHub hosts only and no other external URL literal.
  const urls = (joined.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]+/gu) ?? []).filter((url) => !url.includes("$"));
  for (const url of urls) {
    assert.ok([
      "https://github.com/login/oauth/authorize",
      "https://github.com/login/oauth/access_token",
      "https://api.github.com/user",
      "https://placeholder.invalid/",
    ].includes(url), `unexpected URL literal in staff auth source: ${url}`);
  }
  assert.equal(joined.includes("localhost"), false);
  assert.equal(joined.includes("127.0.0.1"), false);

  // No ambient configuration, logging, browser storage, Access fake or network defaults in pure modules.
  assert.doesNotMatch(joined, /process\.env|Deno\.env|console\./u);
  assert.doesNotMatch(joined, /localStorage|sessionStorage|indexedDB|document\.cookie/u);
  assert.doesNotMatch(sources.get("protocol.ts") ?? "", /Cf-Access-Jwt-Assertion|X-User/u, "protocol module has no identity header names");
  assert.doesNotMatch(joined, /jwtVerify|SignJWT|createRemoteJWKSet|createAccessAssertionVerifier/u, "no Access JWT fabrication or verification");
  assert.doesNotMatch(joined, /\b(?:BEGIN\s+(?:TRANSACTION|DEFERRED|IMMEDIATE|EXCLUSIVE)|COMMIT|ROLLBACK|SAVEPOINT)\b/u, "no SQL transaction control statements in D1 commands");
  assert.doesNotMatch(joined.replace(/\/\*[\s\S]*?\*\//gu, ""), /Math\.random/u, "no non-cryptographic randomness");
  assert.doesNotMatch(sources.get("protocol.ts") ?? "", /fetch\(|prepare\(|D1Database/u, "protocol module stays I/O-free");
  assert.doesNotMatch(sources.get("config.ts") ?? "", /fetch\(|prepare\(|D1Database|security\/admin-shell|admin-site\/handler/u);
  assert.doesNotMatch(sources.get("protocol.ts") ?? "", /prepare\(|D1Database/u);

  // No token/code/verifier/secret leak into logs, URLs, D1 columns or error text.
  assert.doesNotMatch(joined, /console\.|JSON\.stringify\([^)]*(?:access_token|code_verifier|githubClientSecret)/u, "no token/verifier/secret serialization or console logging");
  assert.doesNotMatch(joined, /document\.location|window\.location|history\.pushState/u, "no browser token URL writes");
  assert.doesNotMatch(sources.get("schema.ts") ?? "", /access_token|code_verifier\s+TEXT[^\n]*verifier value|client_secret|github_token/u);
  assert.doesNotMatch(joined, /password|shared.?secret/iu);

  // Package is not imported by active wiring and only reads/writes rf_staff_* tables.
  const activeFiles = [
    "src/composition.ts", "src/routes.ts", "src/app.ts", "src/adapters/worker.ts", "src/adapters/worker-package.ts",
    "src/adapters/worker-application.ts", "src/adapters/worker-production.ts", "src/security/admin-shell.ts",
    "src/security/admin-security.ts", "src/worker-configuration.ts",
  ];
  for (const file of activeFiles) {
    const content = await readFile(path.join(backendRoot, file), "utf8");
    assert.doesNotMatch(content, /parallel\/agent-b-auth|createStaffAuthRequestHandler|createStaffSessionIdentityPort/u, `active file must not import Agent B auth: ${file}`);
  }
  for (const [name, source] of sources) {
    if (name === "schema.ts") continue; // Node-only schema reader, named for its own error text.
    if (name === "d1-staff-auth-store.ts" || name === "policy.ts") continue; // Named constants in comments/messages only; SQL is asserted below.
    assert.doesNotMatch(source, /CREATE TABLE|INSERT INTO|UPDATE rf_|SELECT .* FROM rf_|DELETE FROM/u, `SQL statements stay in the store module: ${name}`);
  }
  const storeSource = sources.get("d1-staff-auth-store.ts") ?? "";
  const tableNames = [...storeSource.matchAll(/\brf_staff_[a-z_]+/gu)].map((match) => match[0]);
  assert.equal(tableNames.length > 0, true);
  for (const table of new Set(tableNames)) {
    assert.ok(["rf_staff_actors", "rf_staff_login_attempts", "rf_staff_sessions", "rf_staff_auth_budgets"].includes(table), `unexpected table in store: ${table}`);
  }
  assert.doesNotMatch(storeSource, /\b(?:BEGIN\s+(?:TRANSACTION|DEFERRED|IMMEDIATE|EXCLUSIVE)|COMMIT|ROLLBACK|SAVEPOINT)\b/u);
});

test("isolated D1 schema is ordered, forward-only, STRICT and limited to rf_staff_* objects", async () => {
  const statements = await readStaffAuthSchemaStatements();
  const sql = statements.join(";\n");
  const created = [...sql.matchAll(/CREATE (TABLE|TRIGGER|INDEX) ([a-z_]+)/gu)].map((match) => `${match[1]}:${match[2]}`);
  assert.deepEqual(created, [
    "TABLE:rf_staff_actors",
    "TRIGGER:rf_staff_actors_append_only_update",
    "TRIGGER:rf_staff_actors_append_only_delete",
    "TABLE:rf_staff_login_attempts",
    "INDEX:rf_staff_login_attempts_expiry",
    "TRIGGER:rf_staff_login_attempts_identity_immutable",
    "TRIGGER:rf_staff_login_attempts_claim_permanent",
    "TABLE:rf_staff_sessions",
    "INDEX:rf_staff_sessions_expiry",
    "INDEX:rf_staff_sessions_account",
    "TRIGGER:rf_staff_sessions_identity_immutable",
    "TRIGGER:rf_staff_sessions_revocation_permanent",
    "TABLE:rf_staff_auth_budgets",
  ]);
  for (const name of ["rf_staff_actors", "rf_staff_login_attempts", "rf_staff_sessions", "rf_staff_auth_budgets"]) {
    assert.match(sql, new RegExp(`CREATE TABLE ${name} \\([\\s\\S]*?\\) STRICT`, "u"));
  }
  assert.equal((sql.match(/\) STRICT, WITHOUT ROWID/gu) ?? []).length, 4);
  assert.doesNotMatch(sql, /\b(?:BEGIN\s+(?:TRANSACTION|DEFERRED|IMMEDIATE|EXCLUSIVE)|COMMIT|ROLLBACK|SAVEPOINT)\b|PRAGMA|jsonb|timestamptz|uuid|REFERENCES (?!rf_staff_actors)/iu);
  assert.match(sql, /REFERENCES rf_staff_actors\(github_account_id\)/u);
  assert.match(sql, /expires_at - created_at <= 2592000/u);
  assert.match(sql, /expires_at - created_at <= 600/u);
  assert.match(sql, /allowance = 6000/u);
  // The SQL file and the TS statement list must not fork.
  const fileSql = await readFile(path.join(backendRoot, "parallel/agent-b-auth/0001_staff_auth.sql"), "utf8");
  assert.deepEqual(splitStaffAuthSchemaStatements(fileSql), [...statements]);

  // Trigger bodies split as single statements, not fragments.
  assert.equal(splitStaffAuthSchemaStatements("CREATE TABLE a (x INTEGER); CREATE TRIGGER t BEFORE UPDATE ON a BEGIN SELECT RAISE(ABORT, 'no'); END; INSERT INTO a VALUES (1);").length, 3);
  assert.throws(() => splitStaffAuthSchemaStatements("CREATE TABLE a (x INTEGER)"), /unterminated statement/u);
  assert.throws(() => splitStaffAuthSchemaStatements("CREATE TABLE a (x TEXT DEFAULT 'oops);"), /unterminated quote/u);
});
