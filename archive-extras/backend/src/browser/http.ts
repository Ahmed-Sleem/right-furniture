/** One browser-safe native HTTP execution/byte/envelope owner; no auth, business state, cache or retries. */
import { SAFE_ERROR_CODES, type SafeErrorCode } from "../errors.js";
import { isRequestId, requestIdFromHeader } from "../request-id.js";
import type { P8HttpResponse } from "../workspace/p8-contract.js";

export const SAME_ORIGIN_REQUEST_OPTIONS = { mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" } as const;
export const HTTP_JSON_RESPONSE_LIMIT = 1024 * 1024;
export const HTTP_JSON_REQUEST_LIMIT = 16 * 1024;
export const HTTP_MAX_ACTIVE_REQUESTS = 4;
export type HttpFetch = (path: string, init: RequestInit) => Promise<Response>;
export type HttpConnectionFailure = "invalid_request" | "invalid_response" | "too_large" | "network" | "timeout" | "closed" | "busy";
export class HttpConnectionError extends Error {
  public constructor(public readonly kind: HttpConnectionFailure) {
    super("The connection could not complete this request.");
    this.name = "HttpConnectionError";
  }
}

export function isHttpRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
export async function cancelHttpResponse(response: Response): Promise<void> { try { await response.body?.cancel(); } catch { /* Cleanup must not disclose an upstream exception. */ } }
export function httpAbortError(signal: AbortSignal): HttpConnectionError { return new HttpConnectionError(signal.reason === "timeout" ? "timeout" : "closed"); }

/** Serialize once before dispatch, with one shared byte ceiling and no native multipart coercion. */
export function boundedJsonBody(value: unknown): string {
  try {
    if (!isHttpRecord(value) || value instanceof FormData) throw new Error();
    const body = JSON.stringify(value);
    if (typeof body !== "string" || !body.startsWith("{") || new TextEncoder().encode(body).byteLength > HTTP_JSON_REQUEST_LIMIT) throw new Error();
    return body;
  } catch { throw new HttpConnectionError("invalid_request"); }
}

/** Decoded response bytes are bounded even when a wire Content-Length describes a compressed body. */
export async function boundedBytes(response: Response, signal: AbortSignal, maximum: number): Promise<Uint8Array<ArrayBuffer>> {
  const length = response.headers.get("Content-Length");
  if (length !== null && (!/^\d{1,10}$/u.test(length) || Number(length) > maximum)) {
    await cancelHttpResponse(response); throw new HttpConnectionError("too_large");
  }
  if (response.body === null) throw new HttpConnectionError("invalid_response");
  const reader = response.body.getReader();
  let finished = false;
  let buffer = new Uint8Array(Math.min(maximum, 16 * 1024));
  let used = 0;
  const onAbort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw httpAbortError(signal);
      const next = await reader.read();
      if (signal.aborted) throw httpAbortError(signal);
      if (next.done) { finished = true; break; }
      const size = used + next.value.byteLength;
      if (size > maximum) throw new HttpConnectionError("too_large");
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

export async function jsonResponseValue(response: Response, signal: AbortSignal, maximum = HTTP_JSON_RESPONSE_LIMIT): Promise<P8HttpResponse> {
  if (signal.aborted) { await cancelHttpResponse(response); throw httpAbortError(signal); }
  if (response.redirected || response.status >= 300 && response.status < 400 || response.type === "opaque" || response.type === "opaqueredirect") {
    await cancelHttpResponse(response); throw new HttpConnectionError("invalid_response");
  }
  // Gateways may deny with HTML rather than an API envelope. Never read/display that body.
  if (response.status === 401 || response.status === 403) {
    await cancelHttpResponse(response);
    return { status: response.status, problem: { code: "unauthorized", requestId: requestIdFromHeader(response.headers.get("X-Request-ID") ?? undefined) } };
  }
  if (response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json"
    || !response.headers.get("Cache-Control")?.split(",").some((part) => part.trim().toLowerCase() === "no-store")) {
    await cancelHttpResponse(response); throw new HttpConnectionError("invalid_response");
  }
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > HTTP_JSON_RESPONSE_LIMIT) {
    await cancelHttpResponse(response); throw new HttpConnectionError("invalid_response");
  }
  const bytes = await boundedBytes(response, signal, maximum);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown; }
  catch { throw new HttpConnectionError("invalid_response"); }
  if (signal.aborted) throw httpAbortError(signal);
  if (!isHttpRecord(value)) throw new HttpConnectionError("invalid_response");
  if (response.ok) {
    if (!("data" in value) || !isRequestId(value.request_id)
      || "error" in value || (value.next_cursor !== undefined && (typeof value.next_cursor !== "string" || !/^[A-Za-z0-9_-]{1,768}$/u.test(value.next_cursor)))) throw new HttpConnectionError("invalid_response");
    return { status: response.status, data: value.data, ...(value.next_cursor === undefined ? {} : { nextCursor: value.next_cursor as string }) };
  }
  const error = value.error;
  if (!isHttpRecord(error) || typeof error.code !== "string" || !(SAFE_ERROR_CODES as readonly string[]).includes(error.code)
    || !isRequestId(error.request_id)) throw new HttpConnectionError("invalid_response");
  return { status: response.status, problem: { code: error.code as SafeErrorCode, requestId: error.request_id } };
}

export interface HttpTransportOptions { readonly fetcher?: HttpFetch; readonly timeoutMs?: number }

/** Active controllers only; abort cannot undo a server commit. Never infer mutation failure from a thrown error. */
export class NativeHttpTransport {
  private readonly fetcher: HttpFetch;
  private readonly timeoutMs: number;
  private readonly active = new Set<AbortController>();
  private closed = false;
  public constructor(options: HttpTransportOptions = {}, private readonly maximumActive = HTTP_MAX_ACTIVE_REQUESTS) {
    this.fetcher = options.fetcher ?? ((path, init) => globalThis.fetch(path, init));
    this.timeoutMs = options.timeoutMs ?? 15000;
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 60000 || !Number.isSafeInteger(maximumActive) || maximumActive < 1 || maximumActive > HTTP_MAX_ACTIVE_REQUESTS) throw new HttpConnectionError("invalid_request");
  }

  public async perform<T>(path: string, init: RequestInit, parse: (response: Response, signal: AbortSignal) => Promise<T>): Promise<T> {
    this.assertOpen();
    if (this.active.size >= this.maximumActive) throw new HttpConnectionError("busy");
    const controller = new AbortController(); this.active.add(controller);
    const timer = setTimeout(() => controller.abort("timeout"), this.timeoutMs);
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_resolve, reject) => { onAbort = () => reject(httpAbortError(controller.signal)); controller.signal.addEventListener("abort", onAbort, { once: true }); });
    try {
      const work = this.fetcher(path, { ...init, ...SAME_ORIGIN_REQUEST_OPTIONS, signal: controller.signal }).then(async (response) => {
        if (controller.signal.aborted) { await cancelHttpResponse(response); throw httpAbortError(controller.signal); }
        return await parse(response, controller.signal);
      });
      return await Promise.race([work, aborted]);
    } catch (error) {
      if (controller.signal.aborted) throw httpAbortError(controller.signal);
      throw error instanceof HttpConnectionError ? error : new HttpConnectionError("network");
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener("abort", onAbort); this.active.delete(controller);
    }
  }
  public assertOpen(): void { if (this.closed) throw new HttpConnectionError("closed"); }
  public close(): void { this.closed = true; for (const controller of this.active) controller.abort("closed"); }
}
