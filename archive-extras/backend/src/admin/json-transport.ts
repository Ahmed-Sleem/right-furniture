/** Staff-only request/proof codecs over the shared bounded native HTTP engine; no persistence or retries. */
import { p8AdminPrivateProofRequest } from "../workspace/p8-admin-client.js";
import { P6_MAX_PROOF_BYTES, isP6ProofMediaType, validateSingleP6ProofImage } from "../workflows/p6-image.js";
import { ADMIN_CSRF_HEADER, isAdminCsrfToken } from "../security/admin-contract.js";
import { assertP8RelativeApiPath, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport } from "../workspace/p8-contract.js";
import { NativeHttpTransport, HttpConnectionError as AdminConnectionError, boundedBytes, boundedJsonBody, isHttpRecord,
  jsonResponseValue, cancelHttpResponse, httpAbortError, type HttpTransportOptions } from "../browser/http.js";
export { HttpConnectionError as AdminConnectionError, HTTP_JSON_REQUEST_LIMIT as ADMIN_JSON_REQUEST_LIMIT,
  HTTP_JSON_RESPONSE_LIMIT as ADMIN_JSON_RESPONSE_LIMIT, HTTP_MAX_ACTIVE_REQUESTS as ADMIN_MAX_ACTIVE_REQUESTS } from "../browser/http.js";
export type { HttpFetch as AdminFetch, HttpConnectionFailure as AdminConnectionFailure } from "../browser/http.js";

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
      if (!isHttpRecord(input.body) || input.body instanceof FormData || headers.get("Content-Type") !== "application/json" || !isAdminCsrfToken(headers.get(ADMIN_CSRF_HEADER))) throw new Error();
      body = boundedJsonBody(input.body);
    } else if (input.body !== undefined || headers.has("Content-Type") || headers.has(ADMIN_CSRF_HEADER)) throw new Error();
    headers.set("Accept", "application/json"); headers.set("Cache-Control", "no-store");
    return { method: input.method, headers, ...(body === undefined ? {} : { body }) };
  } catch { throw new AdminConnectionError("invalid_request"); }
}

export interface AdminProofResponse { readonly status: number; readonly image?: Blob }

async function proofValue(response: Response, signal: AbortSignal): Promise<AdminProofResponse> {
  if (response.status !== 200) return { status: (await jsonResponseValue(response, signal)).status };
  const mediaType = response.headers.get("Content-Type");
  if (response.redirected || response.type === "opaque" || response.type === "opaqueredirect"
    || !isP6ProofMediaType(mediaType)
    || !response.headers.get("Cache-Control")?.split(",").some((value) => value.trim().toLowerCase() === "no-store")
    || response.headers.get("X-Content-Type-Options") !== "nosniff"
    || response.headers.get("Content-Disposition") !== "attachment; filename=private-payment-proof") {
    await cancelHttpResponse(response); throw new AdminConnectionError("invalid_response");
  }
  const bytes = await boundedBytes(response, signal, P6_MAX_PROOF_BYTES);
  const image = await validateSingleP6ProofImage([bytes]);
  if (signal.aborted) throw httpAbortError(signal);
  if (image.mediaType !== mediaType) throw new AdminConnectionError("invalid_response");
  return { status: 200, image: new Blob([bytes], { type: image.mediaType }) };
}

export type AdminJsonTransportOptions = HttpTransportOptions;

/** Public API retained; staff authority stays in its codec/session, shared engine owns IO and retirement. */
export class AdminJsonTransport implements P8SameOriginTransport {
  private readonly http: NativeHttpTransport;
  public constructor(options: AdminJsonTransportOptions = {}) { this.http = new NativeHttpTransport(options); }
  public async send(input: P8HttpRequest): Promise<P8HttpResponse> {
    this.http.assertOpen();
    return await this.http.perform(input.path, jsonRequest(input), jsonResponseValue);
  }
  /** No arbitrary binary URL/headers: callers supply only the selected attempt UUID. */
  public async readProof(attemptId: string): Promise<AdminProofResponse> {
    this.http.assertOpen();
    let request: P8HttpRequest;
    try { request = p8AdminPrivateProofRequest(attemptId); } catch { throw new AdminConnectionError("invalid_request"); }
    return await this.http.perform(request.path, { method: "GET", headers: request.headers }, proofValue);
  }
  public close(): void { this.http.close(); }
}
