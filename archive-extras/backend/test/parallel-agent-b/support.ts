/** Test-only local fixtures for Agent B staff auth: real local workerd D1 via Miniflare and a synthetic GitHub
 * fetch. No real network, no live account/secret, no production import. */
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { validateStaffAuthConfig, type StaffAuthConfigInput } from "../../src/parallel/agent-b-auth/config.js";
import { createD1StaffAuthStore, type StaffD1Database } from "../../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { createGithubStaffIdentityClient, type GithubOAuthFetch, type GithubStaffIdentityClient } from "../../src/parallel/agent-b-auth/github-oauth.js";
import type { StaffAuthStore } from "../../src/parallel/agent-b-auth/store.js";
import { readStaffAuthMigrationStatements } from "../../src/parallel/agent-b-auth/schema.js";
import {
  GITHUB_TOKEN_URL,
  GITHUB_USER_URL,
  STAFF_AUTH_CALLBACK_PATH,
  STAFF_OAUTH_BINDING_COOKIE,
  STAFF_SESSION_COOKIE,
} from "../../src/parallel/agent-b-auth/protocol.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../../src/security/admin-contract.js";

export const TEST_ADMIN_HOST = "admin.synthetic.test";
export const TEST_ADMIN_ORIGIN = `https://${TEST_ADMIN_HOST}`;
export const TEST_GITHUB_CLIENT_ID = "synthetic-client-id-0001";
export const TEST_GITHUB_CLIENT_SECRET = "synthetic-client-secret-value-0001";
export const TEST_GITHUB_TOKEN = "gho_syntheticTokenValueNeverLeaked0001";
export const TEST_CSRF_TOKEN = "c".repeat(32);
export const ALLOWED_A = 1234567;
export const ALLOWED_B = 7654321;
export const ALLOWED_C = 3456789;
export const DISALLOWED = 9999999;

export const TEST_STAFF_AUTH_INPUT: StaffAuthConfigInput = {
  expectedAdminHost: TEST_ADMIN_HOST,
  githubClientId: TEST_GITHUB_CLIENT_ID,
  githubClientSecret: TEST_GITHUB_CLIENT_SECRET,
  approvedGithubAccountIds: [ALLOWED_A, ALLOWED_B, ALLOWED_C],
  sessionLifetimeSeconds: 3600,
  idleTimeoutSeconds: 600,
  sessionVersion: 1,
};

export interface LocalStaffD1 {
  readonly miniflare: Miniflare;
  readonly db: StaffD1Database;
  readonly raw: { prepare(statement: string): { bind(...values: readonly unknown[]): { all(): Promise<{ results?: readonly Record<string, unknown>[] }>; run(): Promise<unknown> }; all(): Promise<{ results?: readonly Record<string, unknown>[] }>; run(): Promise<unknown> } };
  readonly store: StaffAuthStore;
  dispose(): Promise<void>;
}

/** Applies the ordered owned schema/extension statement list to a fresh local D1 database. */
export async function createLocalStaffD1(options: { readonly persistencePath?: string; readonly initialize?: boolean } = {}): Promise<LocalStaffD1> {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default { fetch() { return new Response('synthetic'); } }",
    compatibilityDate: "2026-11-29",
    d1Databases: ["STAFF_AUTH"],
    ...(options.persistencePath === undefined ? {} : { resourcePersistencePath: options.persistencePath }),
  }));
  try {
    const raw = await miniflare.getD1Database("STAFF_AUTH");
    const db = raw as unknown as StaffD1Database;
    if (options.initialize !== false) {
      for (const statement of await readStaffAuthMigrationStatements()) {
        await db.prepare(statement).run();
      }
    }
    return {
      miniflare,
      db,
      raw: raw as unknown as LocalStaffD1["raw"],
      store: createD1StaffAuthStore(db),
      dispose: async () => { await miniflare.dispose(); },
    };
  } catch (error) {
    await miniflare.dispose();
    throw error;
  }
}

export function adminRequest(path: string, init: RequestInit = {}, headers: Record<string, string | undefined> = {}): Request {
  const finalHeaders = new Headers(init.headers);
  finalHeaders.set("Host", TEST_ADMIN_HOST);
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) finalHeaders.delete(name);
    else finalHeaders.set(name, value);
  }
  return new Request(`${TEST_ADMIN_ORIGIN}${path}`, { ...init, headers: finalHeaders });
}

export function cookieHeader(cookies: Readonly<Record<string, string>>): string {
  return Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");
}

export function setCookies(response: Response): readonly string[] {
  return response.headers.getSetCookie();
}

export function cookieValueFrom(response: Response, name: string): string | undefined {
  const match = setCookies(response).map((cookie) => cookie.split(";", 1)[0] ?? "").find((pair) => pair.startsWith(`${name}=`));
  return match?.slice(name.length + 1);
}

export interface SyntheticGithubOptions {
  readonly tokenStatus?: number;
  readonly tokenContentType?: string;
  readonly tokenBody?: string;
  readonly tokenJson?: unknown;
  readonly userStatus?: number;
  readonly userContentType?: string;
  readonly userBody?: string;
  readonly userJson?: unknown;
  readonly tokenHandler?: (input: { readonly url: string; readonly body: string; readonly headers: Headers; readonly signal: AbortSignal | null | undefined }) => Promise<Response>;
  readonly userHandler?: (input: { readonly url: string; readonly authorization: string | null; readonly headers: Headers; readonly signal: AbortSignal | null | undefined }) => Promise<Response>;
}

export interface SyntheticGithub extends GithubStaffIdentityClient {
  readonly fetch: GithubOAuthFetch;
  readonly tokenCalls: { url: string; body: URLSearchParams; headers: Headers }[];
  readonly userCalls: { url: string; authorization: string | null; headers: Headers }[];
  readonly blockers: AbortSignal[];
}

/** Records requests and returns deterministic synthetic provider responses; never performs I/O. */
export function createSyntheticGithub(options: SyntheticGithubOptions = {}): SyntheticGithub {
  const tokenCalls: SyntheticGithub["tokenCalls"] = [];
  const userCalls: SyntheticGithub["userCalls"] = [];
  const blockers: AbortSignal[] = [];
  const fetchImpl: GithubOAuthFetch = async (url, init) => {
    const headers = new Headers(init.headers);
    if (url === GITHUB_TOKEN_URL) {
      const body = typeof init.body === "string" ? init.body : "";
      tokenCalls.push({ url, body: new URLSearchParams(body), headers });
      if (options.tokenHandler !== undefined) {
        return await options.tokenHandler({ url, body, headers, signal: init.signal ?? undefined });
      }
      const json = options.tokenJson ?? { access_token: TEST_GITHUB_TOKEN, token_type: "bearer", scope: "" };
      const response = new Response(options.tokenBody ?? JSON.stringify(json), {
        status: options.tokenStatus ?? 200,
        headers: { "Content-Type": options.tokenContentType ?? "application/json; charset=utf-8" },
      });
      return response;
    }
    if (url === GITHUB_USER_URL) {
      userCalls.push({ url, authorization: headers.get("Authorization"), headers });
      if (options.userHandler !== undefined) {
        return await options.userHandler({ url, authorization: headers.get("Authorization"), headers, signal: init.signal ?? undefined });
      }
      const json = options.userJson ?? { id: ALLOWED_A, login: "synthetic-login", email: "synthetic@example.test" };
      return new Response(options.userBody ?? JSON.stringify(json), {
        status: options.userStatus ?? 200,
        headers: { "Content-Type": options.userContentType ?? "application/json; charset=utf-8" },
      });
    }
    throw new Error(`Unexpected synthetic provider URL: ${url}`);
  };
  const client = createGithubStaffIdentityClient(validateStaffAuthConfig(TEST_STAFF_AUTH_INPUT), fetchImpl);
  return {
    fetch: fetchImpl,
    exchangeCode: client.exchangeCode,
    fetchGithubAccountId: client.fetchGithubAccountId,
    tokenCalls,
    userCalls,
    blockers,
  };
}

export interface LoggedInSession {
  readonly token: string;
  readonly sessionHash: string;
  readonly state: string;
  readonly binding: string;
  readonly code: string;
}

/** Runs a full synthetic login start + callback against the handler and returns the issued session cookie token. */
export async function loginForTest(handler: (request: Request) => Promise<Response>, options: { readonly presentedCookies?: string } = {}): Promise<{ readonly startResponse: Response; readonly callbackResponse: Response; readonly token: string | undefined; readonly state: string; readonly binding: string }> {
  const startResponse = await handler(adminRequest("/staff/auth/login", { method: "GET" }));
  if (startResponse.status !== 303) throw new Error(`Synthetic login start failed with status ${startResponse.status}.`);
  const authorize = new URL(startResponse.headers.get("Location") ?? "");
  const state = authorize.searchParams.get("state") ?? "";
  const binding = cookieValueFrom(startResponse, STAFF_OAUTH_BINDING_COOKIE) ?? "";
  const cookies = { [STAFF_OAUTH_BINDING_COOKIE]: binding };
  const callbackResponse = await handler(adminRequest(`${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-code-0001&state=${encodeURIComponent(state)}`, {
    method: "GET",
  }, {
    Cookie: options.presentedCookies === undefined ? cookieHeader(cookies) : `${cookieHeader(cookies)}; ${options.presentedCookies}`,
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Dest": "document",
  }));
  return { startResponse, callbackResponse, token: cookieValueFrom(callbackResponse, STAFF_SESSION_COOKIE), state, binding };
}

export function logoutRequest(sessionToken: string, options: { readonly csrf?: string; readonly headerCsrf?: string | undefined; readonly body?: string; readonly headers?: Record<string, string | undefined>; readonly path?: string } = {}): Request {
  const csrf = options.csrf ?? TEST_CSRF_TOKEN;
  const headers: Record<string, string | undefined> = {
    Cookie: cookieHeader({ [STAFF_SESSION_COOKIE]: sessionToken, [ADMIN_CSRF_COOKIE]: csrf }),
    Origin: TEST_ADMIN_ORIGIN,
    "Sec-Fetch-Site": "same-origin",
    "Content-Type": "application/json",
    [ADMIN_CSRF_HEADER]: options.headerCsrf === undefined ? csrf : options.headerCsrf,
    ...options.headers,
  };
  for (const [name, value] of Object.entries(headers)) if (value === undefined) delete headers[name];
  return adminRequest(options.path ?? "/staff/auth/logout", { method: "POST", body: options.body ?? "{}" }, headers);
}
