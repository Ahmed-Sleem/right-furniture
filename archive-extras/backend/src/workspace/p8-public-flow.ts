/** Shared public receipt/request model; server state alone determines what the customer is told. */
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import { p8InstapayContinuation, p8ProofUploadRequest, type P8AwaitingProofReceipt, type P8TransferSupportReceipt } from "./p8-instapay.js";
import { assertP8RelativeApiPath, type P8HttpRequest, type P8HttpResponse, type P8SameOriginTransport } from "./p8-contract.js";

export const P8_CHECKOUT_PAYMENT_METHODS = ["cod", "instapay"] as const;
export function isP8CheckoutPaymentMethod(value: unknown): value is typeof P8_CHECKOUT_PAYMENT_METHODS[number] {
  return P8_CHECKOUT_PAYMENT_METHODS.some((method) => method === value);
}

export type P8PublicSubmission =
  | { readonly kind: "quote"; readonly body: Readonly<Record<string, unknown>> }
  | { readonly kind: "order"; readonly body: Readonly<Record<string, unknown>> & { readonly payment_method: "cod" | "instapay" }; readonly idempotencyKey: string }
  | { readonly kind: "consultation"; readonly body: Readonly<Record<string, unknown>>; readonly idempotencyKey: string }
  | { readonly kind: "subscriber"; readonly body: Readonly<Record<string, unknown>>; readonly idempotencyKey: string };

export type P8PublicReceipt =
  | { readonly kind: "quote_ready"; readonly catalogVersion: string; readonly quoteToken: string; readonly quoteExpiresAt: string; readonly totalPiastres: number; readonly currency: "EGP" }
  | { readonly kind: "order_submitted"; readonly reference: string; readonly paymentState: "pay_on_delivery" }
  | P8AwaitingProofReceipt
  | P8TransferSupportReceipt
  | { readonly kind: "manual_transfer_pending_review"; readonly reference: string; readonly paymentState: "awaiting_manual_check" }
  | { readonly kind: "consultation_requested"; readonly reference: string }
  | { readonly kind: "subscriber_submitted" }
  | { readonly kind: "unavailable" | "conflict" | "quote_stale" | "payment_method_unavailable" | "rejected" | "rate_limited" | "file_too_large" | "error" };

const PUBLIC_ENDPOINTS: Readonly<Record<P8PublicSubmission["kind"], string>> = {
  quote: "/api/v1/public/checkout/quote",
  order: "/api/v1/public/orders",
  consultation: "/api/v1/public/consultations",
  subscriber: "/api/v1/public/newsletter-subscribers",
};

/**
 * Creates only an established same-origin P4/P5 request. The Turnstile token
 * remains in the one in-flight body only; this module has no storage, automatic retry,
 * provider URL, or browser payment authority. Proof uses the separate native multipart builder.
 */
export function p8PublicRequest(submission: P8PublicSubmission): P8HttpRequest {
  if (submission.kind === "order" && !isP8CheckoutPaymentMethod(submission.body.payment_method)) throw new Error("P8 payment method is unavailable.");
  const path = PUBLIC_ENDPOINTS[submission.kind];
  assertP8RelativeApiPath(path);
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (submission.kind !== "quote") {
    requireIdempotencyKey(submission.idempotencyKey);
    headers["Idempotency-Key"] = submission.idempotencyKey;
  }
  return { method: "POST", path, headers, body: submission.body };
}

function safeString(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function safeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** Converts only safe, server-derived P4/P5 receipt payloads to truthful user-visible states. */
export function p8PublicReceipt(response: P8HttpResponse, now = Date.now(), proofReference?: string): P8PublicReceipt {
  if (response.status === 503 || response.problem?.code === "service_unavailable") return { kind: "unavailable" };
  if (response.status === 429) return { kind: "rate_limited" };
  if (response.status === 413) return { kind: "file_too_large" };
  if (response.status === 409 && response.problem?.code === "quote_stale") return { kind: "quote_stale" };
  if (response.status === 409) return { kind: "conflict" };
  if (response.status === 422 && response.problem?.code === "payment_method_unavailable") return { kind: "payment_method_unavailable" };
  // P4/P5 deliberately use one non-enumerating 422 response for malformed input or failed/expired Turnstile verification.
  if (response.status === 422 || response.problem?.code === "unprocessable_entity") return { kind: "rejected" };

  const raw = response.data as {
    readonly reference?: unknown;
    readonly instapay?: unknown;
    readonly status?: unknown;
    readonly payment_state?: unknown;
    readonly catalog_version?: unknown;
    readonly quote_token?: unknown;
    readonly quote_expires_at?: unknown;
    readonly total_piastres?: unknown;
    readonly currency?: unknown;
  } | undefined;
  const reference = safeString(raw?.reference, /^[A-Za-z0-9_-]{3,256}$/u);
  if (proofReference !== undefined) {
    return response.status >= 200 && response.status < 300 && reference === proofReference && raw?.payment_state === "awaiting_manual_check"
      ? { kind: "manual_transfer_pending_review", reference, paymentState: "awaiting_manual_check" } : { kind: "error" };
  }
  if (
    response.status >= 200 && response.status < 300
    && safeString(raw?.catalog_version, /^[a-z0-9][a-z0-9._-]{0,63}$/u) !== undefined
    && safeString(raw?.quote_token, /^[A-Za-z0-9_-]{32,2048}$/u) !== undefined
    && safeString(raw?.quote_expires_at, /^.{20,64}$/u) !== undefined
    && safeInteger(raw?.total_piastres) !== undefined
    && raw?.currency === "EGP"
  ) {
    return {
      kind: "quote_ready",
      catalogVersion: raw.catalog_version as string,
      quoteToken: raw.quote_token as string,
      quoteExpiresAt: raw.quote_expires_at as string,
      totalPiastres: raw.total_piastres as number,
      currency: "EGP",
    };
  }
  if (response.status >= 200 && response.status < 300 && raw?.status === "new" && raw.payment_state === "pay_on_delivery" && reference !== undefined) {
    return { kind: "order_submitted", reference, paymentState: "pay_on_delivery" };
  }
  if (response.status >= 200 && response.status < 300 && raw?.status === "new" && reference !== undefined && raw.payment_state === "awaiting_proof") {
    return p8InstapayContinuation(reference, raw.instapay, now) ?? { kind: "error" };
  }
  if (response.status >= 200 && response.status < 300 && raw?.status === "new" && reference !== undefined && raw.payment_state === "awaiting_manual_check") {
    return { kind: "manual_transfer_pending_review", reference, paymentState: "awaiting_manual_check" };
  }
  if (response.status >= 200 && response.status < 300 && raw?.status === "requested" && reference !== undefined) {
    return { kind: "consultation_requested", reference };
  }
  if (response.status >= 200 && response.status < 300 && (raw?.status === "submitted" || raw?.status === "updated")) return { kind: "subscriber_submitted" };
  return { kind: "error" };
}

/** Safe, non-enumerating UI copy. It never says that a payment, booking, or card return succeeded. */
export function p8PublicReceiptMessage(receipt: P8PublicReceipt): string {
  switch (receipt.kind) {
    case "quote_ready": return "Your current quote is ready. Review it before submitting an order.";
    case "order_submitted": return `Order received. Reference: ${receipt.reference}. Payment is due on delivery.`;
    case "manual_transfer_awaiting_proof": return "Pay the exact amount using the recipient details shown. Include the exact transfer code in the payment notes, then upload your proof. Staff will verify the payment.";
    case "manual_transfer_support_required": return `Contact phone support about reference ${receipt.reference}. Do not start another transfer or upload; payment is not confirmed here.`;
    case "rate_limited": return "Too many attempts. Wait before trying again and complete fresh verification; do not start another transfer.";
    case "file_too_large": return "The proof file is too large. Choose one file within the stated limit before completing fresh verification.";
    case "manual_transfer_pending_review": return `Proof received—payment awaiting staff verification. Reference: ${receipt.reference}. This is not payment confirmation.`;
    case "consultation_requested": return `Call request ${receipt.reference} was received. A call is not booked until staff agrees a time.`;
    case "subscriber_submitted": return "Your mobile number was submitted to the list.";
    case "unavailable": return "This service is not available right now. Please try again later.";
    case "conflict": return "This submission conflicts with an earlier request. Do not submit it again until you review it.";
    case "quote_stale": return "This quote is no longer current. Request a new quote before ordering.";
    case "payment_method_unavailable": return "That payment method is not available. No order was created.";
    case "rejected": return "The request could not be accepted. Check the details and complete verification again.";
    case "error": return "The request could not be completed. Please try again later.";
  }
}

/** Injected transient client only. No card return, automatic retry, retained receipt or browser persistence. */
export class P8PublicFlowClient {
  public constructor(private readonly transport: P8SameOriginTransport, private readonly now: () => number = Date.now) {}
  public async submit(submission: P8PublicSubmission): Promise<P8PublicReceipt> {
    try { return p8PublicReceipt(await this.transport.send(p8PublicRequest(submission)), this.now()); }
    catch { return { kind: "error" }; }
  }

  public async uploadProof(input: { readonly receipt: P8AwaitingProofReceipt; readonly proof: Blob; readonly turnstileToken: string; readonly idempotencyKey: string }): Promise<P8PublicReceipt> {
    if (new Date(input.receipt.proofUpload.expiresAt).getTime() <= this.now()) return { kind: "manual_transfer_support_required", reference: input.receipt.reference };
    try {
      const request = p8ProofUploadRequest(input.receipt, input.proof, input.turnstileToken, input.idempotencyKey, this.now());
      return p8PublicReceipt(await this.transport.send(request), this.now(), input.receipt.reference);
    } catch { return { kind: "error" }; }
  }
}
