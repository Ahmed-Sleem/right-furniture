/** Hidden staff-auth HTTP handler: fixed-path login start, OAuth callback and authenticated POST logout.
 * Not imported by active composition, routes, Worker adapters or config. No provisioning, no ambient secret read,
 * no raw token/code/state/verifier logging and no open redirect. Every failure is fail-closed and generic. */
import { safeErrorEnvelope, type SafeErrorCode } from "../../errors.js";
import { isExactHttpsHostRequest } from "../../http-host.js";
import { withinReceiptLifetime } from "../../notifications/telegram-receipt-session.js";
import { requestIdFromHeader } from "../../request-id.js";
import { applyAdminResponseHeaders, type AdminResponseKind } from "../../security/admin-headers.js";
import { createSafeAdminRequestLogRecord, type AdminLogErrorCategory, type SafeAdminRequestLogRecord } from "../../security/admin-logging.js";
import { validateAdminMutationRequest, type AdminIdentity } from "../../security/admin-security.js";
import { P4ValidationError, readBoundedJsonBody } from "../../workflows/p4-validation.js";
import { adminMutationConfigFor, validateStaffAuthConfig, type StaffAuthConfig, type StaffAuthConfigInput } from "./config.js";
import { createGithubStaffIdentityClient, type GithubStaffIdentityClient } from "./github-oauth.js";
import { presentedStaffSessionToken, resolveStaffSession } from "./identity-port.js";
import { staffSessionIsLive } from "./policy.js";
import {
  buildGithubAuthorizeUrl,
  GITHUB_AUTHORIZE_URL,
  isStaffOAuthQueryValue,
  isStaffOpaqueSecret,
  LOGIN_ATTEMPT_TTL_SECONDS,
  LOGOUT_BODY_LIMIT_BYTES,
  parseSingleStaffCookie,
  pkceS256Challenge,
  randomStaffSecret,
  sha256Hex,
  STAFF_AUTH_CALLBACK_PATH,
  STAFF_AUTH_DEADLINE_MS,
  STAFF_AUTH_LOGIN_PATH,
  STAFF_AUTH_LOGOUT_PATH,
  STAFF_AUTH_POST_LOGIN_PATH,
  STAFF_OAUTH_BINDING_COOKIE,
  STAFF_SESSION_COOKIE,
  staffBindingSetCookie,
  staffCookieClear,
  staffSessionSetCookie,
} from "./protocol.js";
import { staffAuthStep, type StaffAuthStore } from "./store.js";

export interface StaffAuthHandlerOptions {
  readonly githubClient?: GithubStaffIdentityClient;
  /** Duration logging only; every auth decision uses the database clock, never this hook. */
  readonly now?: () => number;
  readonly onSafeRequestLog?: (record: SafeAdminRequestLogRecord) => void;
}

export type StaffAuthRequestHandler = (request: Request) => Promise<Response>;

const CALLBACK_QUERY_LIMIT = 512;
const ALLOWED_CALLBACK_KEYS = "code,state";

class StaffAuthHttpError extends Error {
  public constructor(public readonly status: number, public readonly code: SafeErrorCode, public readonly category: AdminLogErrorCategory) {
    super("Staff authentication could not be completed.");
    this.name = "StaffAuthHttpError";
  }
}

function genericError(status: number, code: SafeErrorCode, requestId: string, kind: AdminResponseKind): Response {
  const headers = new Headers();
  applyAdminResponseHeaders(headers, kind);
  headers.set("Content-Type", "application/json");
  headers.set("X-Request-ID", requestId);
  return new Response(JSON.stringify(safeErrorEnvelope(code, "The request could not be completed.", requestId)), { status, headers });
}

function jsonResponse(body: unknown, status: number, requestId: string, cookies: readonly string[] = []): Response {
  const headers = new Headers();
  applyAdminResponseHeaders(headers, "api");
  headers.set("Content-Type", "application/json");
  headers.set("X-Request-ID", requestId);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function redirectResponse(location: string, cookies: readonly string[]): Response {
  const headers = new Headers();
  applyAdminResponseHeaders(headers, "workspace");
  headers.set("Location", location);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

/** Every callback query parameter must be exactly one code and one state with bounded URL-safe values. */
function parseCallbackQuery(url: URL): { readonly code: string; readonly state: string } {
  if (url.search.length > CALLBACK_QUERY_LIMIT) throw new StaffAuthHttpError(400, "bad_request", "access_denied");
  const keys = [...new Set(url.searchParams.keys())].sort().join(",");
  if (keys !== ALLOWED_CALLBACK_KEYS) throw new StaffAuthHttpError(400, "bad_request", "access_denied");
  if (url.searchParams.getAll("code").length !== 1 || url.searchParams.getAll("state").length !== 1) {
    throw new StaffAuthHttpError(400, "bad_request", "access_denied");
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!isStaffOAuthQueryValue(code) || !isStaffOpaqueSecret(state)) throw new StaffAuthHttpError(400, "bad_request", "access_denied");
  return { code, state };
}

/** GitHub returns a cross-site top-level GET navigation; script/fetch modes and same-site requests are refused. */
function assertTopLevelNavigation(request: Request, config: StaffAuthConfig): void {
  const mode = request.headers.get("Sec-Fetch-Mode");
  const dest = request.headers.get("Sec-Fetch-Dest");
  const site = request.headers.get("Sec-Fetch-Site");
  if (mode !== null && mode !== "navigate") throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
  if (dest !== null && dest !== "document") throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
  if (site !== null && site !== "cross-site" && site !== "none") throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== config.expectedAdminOrigin) throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
}

async function readEmptyJsonObject(request: Request, signal: AbortSignal): Promise<void> {
  let body: unknown;
  try {
    body = await readBoundedJsonBody(request, LOGOUT_BODY_LIMIT_BYTES, { strict: true, signal });
  } catch (error) {
    if (error instanceof P4ValidationError) throw new StaffAuthHttpError(400, "bad_request", "access_denied");
    throw error;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body) || Object.keys(body as Record<string, unknown>).length !== 0) {
    throw new StaffAuthHttpError(400, "bad_request", "access_denied");
  }
}

/**
 * Creates the fixed hidden staff-auth handler. Dependencies must be explicit: no ambient env/secrets, no global
 * D1, no real network unless a future Worker adapter supplies its own fetch. Caller mounts it (not this package).
 */
export function createStaffAuthRequestHandler(configInput: StaffAuthConfigInput, store: StaffAuthStore, options: StaffAuthHandlerOptions = {}): StaffAuthRequestHandler {
  const config = validateStaffAuthConfig(configInput);
  if (store === null || typeof store !== "object" || typeof store.consumeBudget !== "function" || typeof store.createLoginAttempt !== "function"
    || typeof store.claimLoginAttempt !== "function" || typeof store.createSession !== "function" || typeof store.readSession !== "function"
    || typeof store.revokeSession !== "function") {
    throw new Error("Staff auth requires a complete store.");
  }
  const githubClient = options.githubClient ?? createGithubStaffIdentityClient(config);
  if (typeof githubClient.exchangeCode !== "function" || typeof githubClient.fetchGithubAccountId !== "function") {
    throw new Error("Staff auth requires a complete GitHub identity client.");
  }
  const now = options.now ?? Date.now;
  const mutationConfig = adminMutationConfigFor(config);

  type Outcome = { readonly response: Response; readonly identity?: AdminIdentity; readonly category?: AdminLogErrorCategory };

  async function loginStart(request: Request, requestId: string, signal: AbortSignal): Promise<Outcome> {
    if (!isExactHttpsHostRequest(request, config.expectedAdminHost)) {
      return { response: genericError(404, "not_found", requestId, "api"), category: "unexpected_host" };
    }
    if (!await staffAuthStep(signal, () => store.consumeBudget("login_start"))) throw new StaffAuthHttpError(429, "too_many_requests", "access_denied");
    const state = randomStaffSecret(32);
    const codeVerifier = randomStaffSecret(48);
    const bindingToken = randomStaffSecret(32);
    const codeChallenge = await pkceS256Challenge(codeVerifier);
    const [stateHash, bindingHash] = await Promise.all([sha256Hex(state), sha256Hex(bindingToken)]);
    await staffAuthStep(signal, () => store.createLoginAttempt({ stateHash, bindingHash, codeVerifier, ttlSeconds: LOGIN_ATTEMPT_TTL_SECONDS }));
    const authorizeUrl = buildGithubAuthorizeUrl({ clientId: config.githubClientId, callbackUrl: config.callbackUrl, state, codeChallenge });
    if (!authorizeUrl.startsWith(`${GITHUB_AUTHORIZE_URL}?`)) throw new StaffAuthHttpError(503, "service_unavailable", "internal_error");
    return { response: redirectResponse(authorizeUrl, [staffBindingSetCookie(bindingToken)]) };
  }

  async function callback(request: Request, url: URL, requestId: string, signal: AbortSignal): Promise<Outcome> {
    if (!isExactHttpsHostRequest(request, config.expectedAdminHost)) {
      return { response: genericError(404, "not_found", requestId, "api"), category: "unexpected_host" };
    }
    assertTopLevelNavigation(request, config);
    const { code, state } = parseCallbackQuery(url);
    const bindingToken = parseSingleStaffCookie(request.headers.get("Cookie"), STAFF_OAUTH_BINDING_COOKIE);
    if (!isStaffOpaqueSecret(bindingToken)) throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
    if (!await staffAuthStep(signal, () => store.consumeBudget("login_callback"))) throw new StaffAuthHttpError(429, "too_many_requests", "access_denied");
    const [stateHash, bindingHash] = await Promise.all([sha256Hex(state), sha256Hex(bindingToken)]);
    const codeVerifier = await staffAuthStep(signal, () => store.claimLoginAttempt(stateHash, bindingHash));
    if (codeVerifier === undefined) throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
    signal.throwIfAborted();
    const exchanged = await githubClient.exchangeCode({ code, codeVerifier, redirectUri: config.callbackUrl, signal });
    if (!exchanged.ok) throw new StaffAuthHttpError(503, "service_unavailable", "access_denied");
    signal.throwIfAborted();
    const identity = await githubClient.fetchGithubAccountId({ accessToken: exchanged.accessToken, signal });
    if (!identity.ok) throw new StaffAuthHttpError(503, "service_unavailable", "access_denied");
    signal.throwIfAborted();
    if (!config.approvedGithubAccountIds.has(identity.githubAccountId)) throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
    // Session fixation prevention: always mint a new random token; an attacker-chosen cookie is never adopted.
    const sessionToken = randomStaffSecret(32);
    const sessionHash = await sha256Hex(sessionToken);
    const previousToken = presentedStaffSessionToken(request);
    let replaceSessionHash: string | undefined;
    if (previousToken !== undefined) {
      const previousHash = await sha256Hex(previousToken);
      const previousRow = await staffAuthStep(signal, () => store.readSession(previousHash));
      if (previousRow !== undefined && previousRow.githubAccountId === identity.githubAccountId && staffSessionIsLive(previousRow, config)) {
        replaceSessionHash = previousHash;
      }
    }
    await staffAuthStep(signal, () => store.createSession({
      sessionHash,
      githubAccountId: identity.githubAccountId,
      sessionVersion: config.sessionVersion,
      lifetimeSeconds: config.sessionLifetimeSeconds,
      ...(replaceSessionHash === undefined ? {} : { replaceSessionHash }),
    }));
    signal.throwIfAborted();
    return {
      response: redirectResponse(STAFF_AUTH_POST_LOGIN_PATH, [
        staffSessionSetCookie(sessionToken, config.sessionLifetimeSeconds),
        staffCookieClear(STAFF_OAUTH_BINDING_COOKIE),
      ]),
    };
  }

  async function logout(request: Request, requestId: string, signal: AbortSignal): Promise<Outcome> {
    if (!isExactHttpsHostRequest(request, config.expectedAdminHost)) {
      return { response: genericError(404, "not_found", requestId, "api"), category: "unexpected_host" };
    }
    const resolved = await resolveStaffSession(store, config, request, signal);
    if (resolved === undefined) throw new StaffAuthHttpError(401, "unauthorized", "access_denied");
    const actor: AdminIdentity = { actorId: resolved.actorId, capability: "staff" };
    if (!validateAdminMutationRequest(request, mutationConfig).ok) throw new StaffAuthHttpError(403, "unauthorized", "access_denied");
    try {
      await readEmptyJsonObject(request, signal);
      signal.throwIfAborted();
      await staffAuthStep(signal, () => store.revokeSession(resolved.sessionHash));
      signal.throwIfAborted();
    } catch (error) {
      if (error instanceof StaffAuthHttpError) throw error;
      // A failed/uncertain revoke must never claim sign-out or clear the cookie as if it succeeded.
      throw new StaffAuthHttpError(503, "service_unavailable", "internal_error");
    }
    return {
      response: jsonResponse({ data: { signed_out: true }, request_id: requestId }, 200, requestId, [
        staffCookieClear(STAFF_SESSION_COOKIE),
      ]),
      identity: actor,
    };
  }

  return async (request) => {
    const startedAt = now();
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    let outcome: Outcome;
    try {
      outcome = await withinReceiptLifetime(request.signal, async (signal) => {
        const url = new URL(request.url);
        if (request.method === "GET" && url.pathname === STAFF_AUTH_LOGIN_PATH && url.search === "") {
          return await loginStart(request, requestId, signal);
        }
        if (request.method === "GET" && url.pathname === STAFF_AUTH_CALLBACK_PATH) {
          return await callback(request, url, requestId, signal);
        }
        if (request.method === "POST" && url.pathname === STAFF_AUTH_LOGOUT_PATH && url.search === "") {
          return await logout(request, requestId, signal);
        }
        return { response: genericError(404, "not_found", requestId, "api"), category: "access_denied" } satisfies Outcome;
      }, STAFF_AUTH_DEADLINE_MS);
    } catch (error) {
      const mapping = error instanceof StaffAuthHttpError
        ? error
        : new StaffAuthHttpError(503, "service_unavailable", "internal_error");
      const response = genericError(mapping.status, mapping.code, requestId, "api");
      if (request.method === "GET" && new URL(request.url).pathname === STAFF_AUTH_CALLBACK_PATH) {
        response.headers.append("Set-Cookie", staffCookieClear(STAFF_OAUTH_BINDING_COOKIE));
      }
      outcome = { response, category: mapping.category };
    }
    try {
      const succeeded = outcome.response.status === 303 || (outcome.response.status === 200 && outcome.identity !== undefined);
      const category = outcome.category;
      options.onSafeRequestLog?.(createSafeAdminRequestLogRecord({
        request,
        requestId,
        status: outcome.response.status,
        durationMs: now() - startedAt,
        ...(outcome.identity === undefined ? {} : { actor: outcome.identity }),
        ...(category === undefined || succeeded ? {} : { errorCategory: category }),
      }));
    } catch {
      // A logging sink must never change an auth response.
    }
    return outcome.response;
  };
}
