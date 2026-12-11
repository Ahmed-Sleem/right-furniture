/** Real same-origin staff JSON transport. One bounded engine for JSON and explicit private image reads; no persistence or retries. */
import { p8AdminPrivateProofRequest } from "../workspace/p8-admin-client.js";
import { P6_MAX_PROOF_BYTES, isP6ProofMediaType, validateSingleP6ProofImage } from "../workflows/p6-image.js";
import { SAFE_ERROR_CODES, type SafeErrorCode } from "../errors.js";
import { isRequestId, requestIdFromHeader } from "../request-id.js";
import { ADMIN_CSRF_HEADER, isAdminCsrfToken } from "../security/admin-contract.js";
import { assertP8RelativeApiPath, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport } from "../workspace/p8-contract.js";

const PRIVATE_REQUEST_OPTIONS = { mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" } as const;
export const ADMIN_JSON_RESPONSE_LIMIT = 1024 * 1024;
export const ADMIN_JSON_REQUEST_LIMIT = 16 * 1024;
export const ADMIN_MAX_ACTIVE_REQUESTS = 4;
export type AdminFetch = (path: string, init: RequestInit) => Promise<Response>;
export type AdminConnectionFailure = "invalid_request" | "invalid_response" | "too_large" | "network" | "timeout" | "closed" | "busy";
export class AdminConnectionError extends Error {
  public constructor(public readonly kind: AdminConnectionFailure) {
    super("The staff connection could not complete this request.");
    this.name = "AdminConnectionError";
  }
}

function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
async function cancel(response: Response): Promise<void> { try { await response.body?.cancel(); } catch { /* Cleanup must not disclose an upstream exception. */ } }
function abortError(signal: AbortSignal): AdminConnectionError { return new AdminConnectionError(signal.reason === "timeout" ? "timeout" : "closed"); }

function jsonRequest(input: P8HttpRequest): RequestInit {
  try {
    assertP8RelativeApiPath(input.path);
    if (!input.path.startsWith("/api/v1/admin/") || !["GET", "POST"].includes(input.method)) throw new Error();
    const headers = new Headers(input.headers);
    for (const name of headers.keys()) {
      if (!["accept", "content-type", "cache-control", ADMIN_CSRF_HEADER.toLowerCase()].includes(name)) throw new Error();
    }
    // Binary proof/CSV paths need their own bounded transient-resource lifecycle, not this JSON codec.
    if (input.path.split("?", 1)[0]?.endsWith("/proof") || input.path.split("?", 1)[0]?.endsWith(".csv")) throw new Error();
    if (headers.has("Accept") && headers.get("Accept") !== "application/json") throw new Error();
    let body: string | undefined;
    if (input.method === "POST") {
      if (!record(input.body) || input.body instanceof FormData || headers.get("Content-Type") !== "application/json" || !isAdminCsrfToken(headers.get(ADMIN_CSRF_HEADER))) throw new Error();
      body = JSON.stringify(input.body);
      if (new TextEncoder().encode(body).byteLength > ADMIN_JSON_REQUEST_LIMIT) throw new Error();
    } else if (input.body !== undefined || headers.has("Content-Type") || headers.has(ADMIN_CSRF_HEADER)) throw new Error();
    headers.set("Accept", "application/json"); headers.set("Cache-Control", "no-store");
    return { method: input.method, headers, ...(body === undefined ? {} : { body }),
      ...PRIVATE_REQUEST_OPTIONS };
  } catch { throw new AdminConnectionError("invalid_request"); }
}

/** Decoded response bytes are bounded even when a wire Content-Length describes a compressed body. */
async function boundedBytes(response: Response, signal: AbortSignal, maximum: number): Promise<Uint8Array<ArrayBuffer>> {
  const length = response.headers.get("Content-Length");
  if (length !== null && (!/^\d{1,10}$/u.test(length) || Number(length) > maximum)) {
    await cancel(response); throw new AdminConnectionError("too_large");
  }
  if (response.body === null) throw new AdminConnectionError("invalid_response");
  const reader = response.body.getReader();
  let finished = false;
  let buffer = new Uint8Array(16 * 1024);
  let used = 0;
  const onAbort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw abortError(signal);
      const next = await reader.read();
      if (signal.aborted) throw abortError(signal);
      if (next.done) { finished = true; break; }
      const size = used + next.value.byteLength;
      if (size > maximum) throw new AdminConnectionError("too_large");
      if (size > buffer.length) {
        const grown = new Uint8Array(Math.min(maximum, Math.max(size, buffer.length * 2)));
        grown.set(buffer.subarray(0, used)); buffer = grown;
      }
      buffer.set(next.value, used); used = size;
    }
    return buffer.slice(0, used);
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (!finished) { try { await reader.cancel(); } catch { /* Best-effort cleanup, no raw diagnostic. */ } }
    reader.releaseLock();
  }
}

async function responseValue(response: Response, signal: AbortSignal): Promise<P8HttpResponse> {
  if (signal.aborted) { await cancel(response); throw abortError(signal); }
  if (response.redirected || response.status >= 300 && response.status < 400 || response.type === "opaque" || response.type === "opaqueredirect") {
    await cancel(response); throw new AdminConnectionError("invalid_response");
  }
  // Edge Access can deny with HTML rather than an API envelope. Never parse or display that body.
  if (response.status === 401 || response.status === 403) {
    await cancel(response);
    return { status: response.status, problem: { code: "unauthorized", requestId: requestIdFromHeader(response.headers.get("X-Request-ID") ?? undefined) } };
  }
  if (response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json"
    || !response.headers.get("Cache-Control")?.split(",").some((part) => part.trim().toLowerCase() === "no-store")) {
    await cancel(response); throw new AdminConnectionError("invalid_response");
  }
  const bytes = await boundedBytes(response, signal, ADMIN_JSON_RESPONSE_LIMIT);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown; }
  catch { throw new AdminConnectionError("invalid_response"); }
  if (signal.aborted) throw abortError(signal);
  if (!record(value)) throw new AdminConnectionError("invalid_response");
  if (response.ok) {
    if (!("data" in value) || !isRequestId(value.request_id)
      || "error" in value || (value.next_cursor !== undefined && (typeof value.next_cursor !== "string" || !/^[A-Za-z0-9_-]{1,768}$/u.test(value.next_cursor)))) throw new AdminConnectionError("invalid_response");
    return { status: response.status, data: value.data, ...(value.next_cursor === undefined ? {} : { nextCursor: value.next_cursor as string }) };
  }
  const error = value.error;
  if (!record(error) || typeof error.code !== "string" || !(SAFE_ERROR_CODES as readonly string[]).includes(error.code)
    || !isRequestId(error.request_id)) throw new AdminConnectionError("invalid_response");
  return { status: response.status, problem: { code: error.code as SafeErrorCode, requestId: error.request_id } };
}

export interface AdminProofResponse { readonly status: number; readonly image?: Blob }

async function proofValue(response: Response, signal: AbortSignal): Promise<AdminProofResponse> {
  if (response.status !== 200) return { status: (await responseValue(response, signal)).status };
  const mediaType = response.headers.get("Content-Type");
  if (response.redirected || response.type === "opaque" || response.type === "opaqueredirect"
    || !isP6ProofMediaType(mediaType)
    || !response.headers.get("Cache-Control")?.split(",").some((value) => value.trim().toLowerCase() === "no-store")
    || response.headers.get("X-Content-Type-Options") !== "nosniff"
    || response.headers.get("Content-Disposition") !== "attachment; filename=private-payment-proof") {
    await cancel(response); throw new AdminConnectionError("invalid_response");
  }
  const bytes = await boundedBytes(response, signal, P6_MAX_PROOF_BYTES);
  const image = await validateSingleP6ProofImage([bytes]);
  if (signal.aborted) throw abortError(signal);
  if (image.mediaType !== mediaType) throw new AdminConnectionError("invalid_response");
  return { status: 200, image: new Blob([bytes], { type: image.mediaType }) };
}

export interface AdminJsonTransportOptions { readonly fetcher?: AdminFetch; readonly timeoutMs?: number }

/** Bounded active work only. Close aborts fetch/body and permanently retires this instance. */
export class AdminJsonTransport implements P8SameOriginTransport {
  private readonly fetcher: AdminFetch;
  private readonly timeoutMs: number;
  private readonly active = new Set<AbortController>();
  private closed = false;
  public constructor(options: AdminJsonTransportOptions = {}) {
    this.fetcher = options.fetcher ?? ((path, init) => globalThis.fetch(path, init));
    this.timeoutMs = options.timeoutMs ?? 15000;
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 60000) throw new AdminConnectionError("invalid_request");
  }

  public async send(input: P8HttpRequest): Promise<P8HttpResponse> {
    if (this.closed) throw new AdminConnectionError("closed");
    return await this.perform(input.path, jsonRequest(input), responseValue);
  }
  /** No arbitrary binary URL/headers: callers supply only the selected attempt UUID. */
  public async readProof(attemptId: string): Promise<AdminProofResponse> {
    if (this.closed) throw new AdminConnectionError("closed");
    let request: P8HttpRequest;
    try { request = p8AdminPrivateProofRequest(attemptId); } catch { throw new AdminConnectionError("invalid_request"); }
    return await this.perform(request.path, { method: "GET", headers: request.headers, ...PRIVATE_REQUEST_OPTIONS }, proofValue);
  }
  private async perform<T>(path: string, init: RequestInit, parse: (response: Response, signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.active.size >= ADMIN_MAX_ACTIVE_REQUESTS) throw new AdminConnectionError("busy");
    const controller = new AbortController(); this.active.add(controller);
    const timer = setTimeout(() => controller.abort("timeout"), this.timeoutMs);
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_resolve, reject) => { onAbort = () => reject(abortError(controller.signal)); controller.signal.addEventListener("abort", onAbort, { once: true }); });
    try {
      const work = this.fetcher(path, { ...init, signal: controller.signal }).then(async (response) => {
        if (controller.signal.aborted) { await cancel(response); throw abortError(controller.signal); }
        return await parse(response, controller.signal);
      });
      return await Promise.race([work, aborted]);
    } catch (error) {
      if (controller.signal.aborted) throw abortError(controller.signal);
      throw error instanceof AdminConnectionError ? error : new AdminConnectionError("network");
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener("abort", onAbort); this.active.delete(controller);
    }
  }
  public close(): void { this.closed = true; for (const controller of this.active) controller.abort("closed"); }
}
