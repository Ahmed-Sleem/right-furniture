/** Bounded GitHub OAuth code exchange and immutable account-ID lookup over an injected fetch. Fixed endpoints only;
 * strict framing/UTF-8/JSON/size/time/redirect checks; the token lives only inside these two calls and is never
 * persisted, logged, returned to a browser or placed in a cookie. Not imported by active composition. */
import { boundedBytes, cancelHttpResponse } from "../../browser/http.js";
import { withinReceiptLifetime } from "../../notifications/telegram-receipt-session.js";
import type { StaffAuthConfig } from "./config.js";
import { isApprovedGithubAccountId } from "./config.js";
import {
  GITHUB_API_ACCEPT,
  GITHUB_API_VERSION,
  GITHUB_TOKEN_URL,
  GITHUB_USER_AGENT,
  GITHUB_USER_URL,
  isGithubAccessTokenShape,
  isStaffCodeVerifier,
  isStaffOAuthQueryValue,
  OAUTH_TOKEN_MAX_LENGTH,
  OAUTH_TOKEN_MIN_LENGTH,
  STAFF_AUTH_DEADLINE_MS,
  TOKEN_RESPONSE_LIMIT_BYTES,
  USER_RESPONSE_LIMIT_BYTES,
} from "./protocol.js";

export type GithubOAuthFetch = (input: string, init: RequestInit) => Promise<Response>;

export type GithubCodeExchangeResult = { readonly ok: true; readonly accessToken: string } | { readonly ok: false };
export type GithubUserResult = { readonly ok: true; readonly githubAccountId: number } | { readonly ok: false };

export interface GithubStaffIdentityClient {
  exchangeCode(input: { readonly code: string; readonly codeVerifier: string; readonly redirectUri: string; readonly signal: AbortSignal }): Promise<GithubCodeExchangeResult>;
  fetchGithubAccountId(input: { readonly accessToken: string; readonly signal: AbortSignal }): Promise<GithubUserResult>;
}

const FAILED_EXCHANGE: GithubCodeExchangeResult = Object.freeze({ ok: false });
const FAILED_USER: GithubUserResult = Object.freeze({ ok: false });
const TOKEN_ERROR_FIELDS = ["error", "error_description", "error_uri", "errors"] as const;

function defaultFetch(): GithubOAuthFetch {
  return (input, init) => globalThis.fetch(input, init);
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isJsonContentType(response: Response): boolean {
  return response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() === "application/json";
}

function safeResponse(response: Response, limit: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (signal.aborted || response.redirected || response.type === "opaque" || response.type === "opaqueredirect"
    || response.status !== 200 || !isJsonContentType(response)) {
    return cancelHttpResponse(response).then(() => { throw new Error("Staff identity provider response rejected."); });
  }
  return boundedBytes(response, signal, limit);
}

function decodeStrictJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new Error("Staff identity provider response was not JSON.");
  }
}

/** GitHub token endpoint semantics: JSON with access_token; any error field, non-empty scope or odd token type is rejected. */
function parseTokenResponse(value: unknown): string | undefined {
  if (!isJsonRecord(value)) return undefined;
  for (const field of TOKEN_ERROR_FIELDS) if (field in value && value[field] !== null && value[field] !== undefined && value[field] !== "") return undefined;
  const token = value.access_token;
  if (!isGithubAccessTokenShape(token) || token.length < OAUTH_TOKEN_MIN_LENGTH || token.length > OAUTH_TOKEN_MAX_LENGTH) return undefined;
  const tokenType = value.token_type;
  if (tokenType !== undefined && (typeof tokenType !== "string" || tokenType.toLowerCase() !== "bearer")) return undefined;
  // No scope was requested; any non-empty granted scope means a broader/reused grant and is refused.
  const scope = value.scope;
  if (scope !== undefined && scope !== null && (typeof scope !== "string" || scope.trim().length !== 0)) return undefined;
  const expiresIn = value.expires_in;
  if (expiresIn !== undefined && expiresIn !== null && (typeof expiresIn !== "number" || !Number.isSafeInteger(expiresIn) || expiresIn <= 0)) return undefined;
  return token;
}

/** Only the immutable numeric GitHub account ID is read; login, name, email and other profile data are ignored. */
function parseAccountId(value: unknown): number | undefined {
  if (!isJsonRecord(value)) return undefined;
  const id = value.id;
  if (typeof id !== "number" || !isApprovedGithubAccountId(id)) return undefined;
  return id;
}

/** Creates the bounded provider client over an injected fetch; the default is only used by a future Worker adapter. */
export function createGithubStaffIdentityClient(config: StaffAuthConfig, fetchImpl: GithubOAuthFetch = defaultFetch()): GithubStaffIdentityClient {
  if (typeof fetchImpl !== "function") throw new Error("A GitHub identity fetch implementation is required.");

  async function exchangeCode(input: { readonly code: string; readonly codeVerifier: string; readonly redirectUri: string; readonly signal: AbortSignal }): Promise<GithubCodeExchangeResult> {
    if (!isStaffOAuthQueryValue(input?.code) || !isStaffCodeVerifier(input.codeVerifier)
      || input.redirectUri !== config.callbackUrl || input.signal.aborted) return FAILED_EXCHANGE;
    try {
      return await withinReceiptLifetime(input.signal, async (signal) => {
        const body = new URLSearchParams();
        body.set("client_id", config.githubClientId);
        body.set("client_secret", config.githubClientSecret);
        body.set("code", input.code);
        body.set("redirect_uri", input.redirectUri);
        body.set("code_verifier", input.codeVerifier);
        const response = await fetchImpl(GITHUB_TOKEN_URL, {
          method: "POST",
          redirect: "error",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": GITHUB_USER_AGENT,
          },
          body: body.toString(),
          signal,
        });
        const bytes = await safeResponse(response, TOKEN_RESPONSE_LIMIT_BYTES, signal);
        const accessToken = parseTokenResponse(decodeStrictJson(bytes));
        if (signal.aborted || accessToken === undefined) return FAILED_EXCHANGE;
        return { ok: true, accessToken } as const;
      }, STAFF_AUTH_DEADLINE_MS);
    } catch {
      return FAILED_EXCHANGE;
    }
  }

  async function fetchGithubAccountId(input: { readonly accessToken: string; readonly signal: AbortSignal }): Promise<GithubUserResult> {
    if (!isGithubAccessTokenShape(input?.accessToken) || input.signal.aborted) return FAILED_USER;
    try {
      return await withinReceiptLifetime(input.signal, async (signal) => {
        const response = await fetchImpl(GITHUB_USER_URL, {
          method: "GET",
          redirect: "error",
          headers: {
            "Accept": GITHUB_API_ACCEPT,
            "X-GitHub-Api-Version": GITHUB_API_VERSION,
            "User-Agent": GITHUB_USER_AGENT,
            "Authorization": `Bearer ${input.accessToken}`,
          },
          signal,
        });
        const bytes = await safeResponse(response, USER_RESPONSE_LIMIT_BYTES, signal);
        const githubAccountId = parseAccountId(decodeStrictJson(bytes));
        if (signal.aborted || githubAccountId === undefined) return FAILED_USER;
        return { ok: true, githubAccountId } as const;
      }, STAFF_AUTH_DEADLINE_MS);
    } catch {
      return FAILED_USER;
    }
  }

  return { exchangeCode, fetchGithubAccountId };
}
