/** Hidden GitHub staff-auth wire protocol: fixed endpoints, bounded shapes, random/PKCE encoders and cookie builders.
 * No network, storage, logging, ambient configuration or secret values belong here. Not mounted by active composition. */
import { ADMIN_SITE_ROOT } from "../../admin-site/contract.js";

export const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_USER_URL = "https://api.github.com/user";

export const STAFF_AUTH_LOGIN_PATH = "/staff/auth/login";
export const STAFF_AUTH_CALLBACK_PATH = "/staff/auth/callback";
export const STAFF_AUTH_LOGOUT_PATH = "/staff/auth/logout";
export const STAFF_AUTH_POST_LOGIN_PATH = ADMIN_SITE_ROOT;

export const STAFF_SESSION_COOKIE = "__Host-rf-staff-session";
export const STAFF_OAUTH_BINDING_COOKIE = "__Host-rf-staff-oauth";
export type StaffCookieName = typeof STAFF_SESSION_COOKIE | typeof STAFF_OAUTH_BINDING_COOKIE;

export const STAFF_COOKIE_SAMESITE = "Lax";
export const GITHUB_API_ACCEPT = "application/vnd.github+json";
export const GITHUB_API_VERSION = "2022-11-28";
export const GITHUB_USER_AGENT = "right-furniture-staff-auth";

export const LOGIN_ATTEMPT_TTL_SECONDS = 600;
export const STAFF_AUTH_DEADLINE_MS = 10_000;
export const STAFF_SESSION_RESOLVE_DEADLINE_MS = 2_000;
export const STAFF_SESSION_TOUCH_INTERVAL_SECONDS = 60;
export const MIN_SESSION_LIFETIME_SECONDS = 60;
export const MAX_SESSION_LIFETIME_SECONDS = 2_592_000;
export const TOKEN_RESPONSE_LIMIT_BYTES = 4_096;
export const USER_RESPONSE_LIMIT_BYTES = 8_192;
export const LOGOUT_BODY_LIMIT_BYTES = 64;
export const OAUTH_TOKEN_MIN_LENGTH = 8;
export const OAUTH_TOKEN_MAX_LENGTH = 512;

const OPAQUE_SECRET_PATTERN = /^[A-Za-z0-9_-]{43,128}$/u;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const OAUTH_VALUE_PATTERN = /^[A-Za-z0-9._~-]{1,128}$/u;
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/u;
const VISIBLE_TOKEN_PATTERN = /^[!-~]{8,512}$/u;
const B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const encoder = new TextEncoder();

/** Types allow 43 (base64url of 32 bytes) up to 128 characters of URL-safe random material. */
export function isStaffOpaqueSecret(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_SECRET_PATTERN.test(value);
}

export function isStaffSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX_PATTERN.test(value);
}

/** GitHub authorization codes and callback state values are forwarded only inside these bounded URL-safe characters. */
export function isStaffOAuthQueryValue(value: unknown): value is string {
  return typeof value === "string" && OAUTH_VALUE_PATTERN.test(value);
}

export function isStaffCodeVerifier(value: unknown): value is string {
  return typeof value === "string" && CODE_VERIFIER_PATTERN.test(value);
}

export function isGithubAccessTokenShape(value: unknown): value is string {
  return typeof value === "string" && VISIBLE_TOKEN_PATTERN.test(value);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let output = "";
  let index = 0;
  while (index + 2 < bytes.length) {
    const first = bytes[index++]!;
    const second = bytes[index++]!;
    const third = bytes[index++]!;
    output += B64URL_ALPHABET[first >> 2]!;
    output += B64URL_ALPHABET[((first & 3) << 4) | (second >> 4)]!;
    output += B64URL_ALPHABET[((second & 15) << 2) | (third >> 6)]!;
    output += B64URL_ALPHABET[third & 63]!;
  }
  const remaining = bytes.length - index;
  if (remaining === 1) {
    const first = bytes[index]!;
    output += B64URL_ALPHABET[first >> 2]!;
    output += B64URL_ALPHABET[(first & 3) << 4]!;
  } else if (remaining === 2) {
    const first = bytes[index]!;
    const second = bytes[index + 1]!;
    output += B64URL_ALPHABET[first >> 2]!;
    output += B64URL_ALPHABET[((first & 3) << 4) | (second >> 4)]!;
    output += B64URL_ALPHABET[(second & 15) << 2]!;
  }
  return output;
}

/** Minimum 256 bits from the runtime CSPRNG; no Math.random, time seed or caller input. */
export function randomStaffSecret(byteLength = 32): string {
  if (!Number.isSafeInteger(byteLength) || byteLength < 32 || byteLength > 64) {
    throw new Error("Staff secret byte length must be 32 through 64.");
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  const value = base64UrlEncode(bytes);
  if (!isStaffOpaqueSecret(value)) throw new Error("Staff secret generation failed.");
  return value;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  let output = "";
  for (const byte of digest) output += byte.toString(16).padStart(2, "0");
  if (!isStaffSha256Hex(output)) throw new Error("Staff digest generation failed.");
  return output;
}

/** RFC 7636 S256 challenge; GitHub accepts only S256, never plain. */
export async function pkceS256Challenge(codeVerifier: string): Promise<string> {
  if (!isStaffCodeVerifier(codeVerifier)) throw new Error("Invalid PKCE code verifier.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(codeVerifier)));
  return base64UrlEncode(digest);
}

const FIXED_CALLBACK_URL_PATTERN = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+\.?[a-z]{2,63}\/staff\/auth\/callback$/u;

/** Fixed GitHub authorization URL. No scope, return_to, prompt or caller-controlled redirect parameter exists. */
export function buildGithubAuthorizeUrl(input: {
  readonly clientId: string;
  readonly callbackUrl: string;
  readonly state: string;
  readonly codeChallenge: string;
}): string {
  if (!isStaffOAuthQueryValue(input.state) || !isStaffOpaqueSecret(input.codeChallenge)
    || typeof input.callbackUrl !== "string" || !FIXED_CALLBACK_URL_PATTERN.test(input.callbackUrl)) {
    throw new Error("Invalid staff authorization request.");
  }
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.callbackUrl);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** Exact single cookie value; duplicate or malformed entries fail closed at the caller. */
export function parseSingleStaffCookie(cookieHeader: string | null, name: StaffCookieName): string | undefined {
  if (cookieHeader === null) return undefined;
  const matches = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
    .map((part) => part.slice(name.length + 1));
  return matches.length === 1 ? matches[0] : undefined;
}

/** `__Host-` requires Secure, Path=/ and no Domain; HttpOnly keeps session material away from scripts. */
export function staffSessionSetCookie(token: string, maxAgeSeconds: number): string {
  if (!isStaffOpaqueSecret(token)) throw new Error("Invalid staff session token shape.");
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 0 || maxAgeSeconds > MAX_SESSION_LIFETIME_SECONDS) {
    throw new Error("Invalid staff session cookie lifetime.");
  }
  return `${STAFF_SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=${STAFF_COOKIE_SAMESITE}; Max-Age=${maxAgeSeconds}`;
}

export function staffBindingSetCookie(token: string): string {
  if (!isStaffOpaqueSecret(token)) throw new Error("Invalid staff binding token shape.");
  return `${STAFF_OAUTH_BINDING_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=${STAFF_COOKIE_SAMESITE}; Max-Age=${LOGIN_ATTEMPT_TTL_SECONDS}`;
}

export function staffCookieClear(name: StaffCookieName): string {
  return `${name}=; Path=/; Secure; HttpOnly; SameSite=${STAFF_COOKIE_SAMESITE}; Max-Age=0`;
}
