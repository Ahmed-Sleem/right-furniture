/** Checkout-only native request codec; server owns quotes/orders/proof/payment, controller must own uncertain outcomes. */
import { NativeHttpTransport, HttpConnectionError, boundedJsonBody, jsonResponseValue, type HttpTransportOptions } from "../browser/http.js";
import { assertP8RelativeApiPath, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport } from "../workspace/p8-contract.js";
import { copyP8ProofUploadBody } from "../workspace/p8-instapay.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";

function checkoutRequest(input: P8HttpRequest): RequestInit {
  try {
    assertP8RelativeApiPath(input.path);
    if (input.method !== "POST") throw new Error();
    const quote = input.path === "/api/v1/public/checkout/quote";
    const order = input.path === "/api/v1/public/orders";
    const reference = /^\/api\/v1\/public\/orders\/([^/]+)\/instapay-proof$/u.exec(input.path)?.[1];
    const proof = isP6OrderReference(reference);
    if (!quote && !order && !proof) throw new Error();
    const headers = new Headers(input.headers);
    for (const name of headers.keys()) {
      if (!["accept", "content-type", "cache-control", "idempotency-key"].includes(name)) throw new Error();
    }
    if (headers.has("Accept") && headers.get("Accept") !== "application/json") throw new Error();
    if (quote) { if (headers.has("Idempotency-Key")) throw new Error(); }
    else requireIdempotencyKey(headers.get("Idempotency-Key"));
    let body: string | FormData;
    if (proof) {
      // Native FormData generates its own boundary. The canonical clone bounds framing and strips original metadata.
      if (!(input.body instanceof FormData) || headers.has("Content-Type")) throw new Error();
      body = copyP8ProofUploadBody(input.body);
    } else {
      if (headers.get("Content-Type") !== "application/json") throw new Error();
      body = boundedJsonBody(input.body);
    }
    headers.set("Accept", "application/json"); headers.set("Cache-Control", "no-store");
    return { method: "POST", headers, body };
  } catch { throw new HttpConnectionError("invalid_request"); }
}

/** One in-flight request, no replay/cache/receipt mapping; abort/loss is never proof that an order failed to commit. */
export class CheckoutTransport implements P8SameOriginTransport {
  private readonly http: NativeHttpTransport;
  public constructor(options: HttpTransportOptions = {}) { this.http = new NativeHttpTransport(options, 1); }
  public async send(input: P8HttpRequest): Promise<P8HttpResponse> {
    this.http.assertOpen();
    return await this.http.perform(input.path, checkoutRequest(input), jsonResponseValue);
  }
  public close(): void { this.http.close(); }
}
