/** Explicit opt-in Telegram HTTP seam. Not mounted by P5/default composition until the selected profile is complete. */
import { Hono } from "hono";
import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import type { TelegramReceiptProgress, TelegramReceiptWorkflow } from "../notifications/telegram-receipt.js";
import { ReceiptOperationInterruptedError, relayTelegramReceipt, withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import type { P4TurnstileVerifier } from "./p4-repository.js";
import { requireIdempotencyKey } from "./p4-validation.js";
import type { P5WorkflowConfig } from "./p5-config.js";
import { P6_PROOF_ACTION } from "./p6-proof-contract.js";
import { isP6OrderReference } from "./p6-reference.js";
import { P6DomainError } from "./p6-repository.js";
import { ProofHttpError, multipartBoundary, readProofForm } from "./receipt-multipart.js";
import { applyPublicResponseHeaders } from "./public-http.js";

export const TELEGRAM_RECEIPT_STATUS_ACTION = "instapay_receipt_status" as const;
// Deliberately library-only, not entries in the active application route manifest.
export const TELEGRAM_RECEIPT_PATH = "/api/v1/public/orders/:publicReference/instapay-receipt";
export const TELEGRAM_RECEIPT_STATUS_PATH = `${TELEGRAM_RECEIPT_PATH}/status`;
type Action = typeof P6_PROOF_ACTION | typeof TELEGRAM_RECEIPT_STATUS_ACTION;
export interface TelegramReceiptHttpDependencies {
  /** Must construct request-local workflow/SQL and retire SQL on signal; never share an executor across requests. */
  readonly withWorkflow: <Result>(signal: AbortSignal, work: (workflow: Pick<TelegramReceiptWorkflow, "submit" | "check">) => Promise<Result>) => Promise<Result>;
  readonly rateLimiter: { consume(input: { readonly action: Action; readonly requestId: string }): Promise<boolean> };
  readonly turnstileVerifier: P4TurnstileVerifier;
}

/** Only delivery metadata belongs in this response, never a provider ID/file link or payment decision. */
export function projectTelegramReceiptProgress(progress: TelegramReceiptProgress) {
  return { state: progress.state, accepted_parts: progress.acceptedParts, total_parts: progress.totalParts,
    ...(progress.retryAfterSeconds === undefined ? {} : { retry_after_seconds: progress.retryAfterSeconds }) };
}

export function createTelegramReceiptRequestHandler(config: P5WorkflowConfig, dependencies: TelegramReceiptHttpDependencies): (request: Request) => Promise<Response> {
  if (typeof dependencies?.withWorkflow !== "function" || typeof dependencies.rateLimiter?.consume !== "function"
    || typeof dependencies.turnstileVerifier?.verify !== "function") throw new Error("The Telegram receipt bundle is incomplete.");
  const app = new Hono<{ Variables: { requestId: string } }>();
  app.use("*", async (context, next) => {
    context.set("requestId", requestIdFromHeader(context.req.header("X-Request-ID")));
    context.header("X-Request-ID", context.get("requestId"));
    await next(); applyPublicResponseHeaders(context.res.headers);
  });
  for (const statusOnly of [false, true]) app.post(statusOnly ? TELEGRAM_RECEIPT_STATUS_PATH : TELEGRAM_RECEIPT_PATH, async (context) => {
    const request = context.req.raw; const url = new URL(request.url);
    if (!isExactHttpsHostRequest(request, config.expectedPublicHost) || request.headers.get("Origin") !== config.expectedPublicOrigin) throw new ProofHttpError(404, "not_found");
    const reference = context.req.param("publicReference");
    if (url.search || !isP6OrderReference(reference) || (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")
      || (request.headers.has("Content-Encoding") && request.headers.get("Content-Encoding") !== "identity")) throw new ProofHttpError(400);
    let key = "";
    if (!statusOnly) { try { key = requireIdempotencyKey(context.req.header("Idempotency-Key")); } catch { throw new ProofHttpError(400); } }
    const boundary = multipartBoundary(request);
    const action = statusOnly ? TELEGRAM_RECEIPT_STATUS_ACTION : P6_PROOF_ACTION;
    const progress = await withinReceiptLifetime(request.signal, async (signal) => {
      const allowed = await dependencies.rateLimiter.consume({ action, requestId: context.get("requestId") });
      signal.throwIfAborted();
      if (allowed !== true) throw new ProofHttpError(429, "too_many_requests");
      const form = statusOnly ? await readProofForm(request, boundary, signal, false) : await readProofForm(request, boundary, signal);
      signal.throwIfAborted();
      const verified = await dependencies.turnstileVerifier.verify({ token: form.turnstileToken, expectedAction: action, expectedHostname: config.expectedTurnstileHostname, signal });
      signal.throwIfAborted();
      if (verified.success !== true || verified.action !== action || verified.hostname !== config.expectedTurnstileHostname) throw new ProofHttpError(422, "unprocessable_entity");
      return await dependencies.withWorkflow(signal, async (workflow) => {
        signal.throwIfAborted();
        if (statusOnly) return await workflow.check(form.capability, reference);
        if (!("bytes" in form) || !(form.bytes instanceof Uint8Array)) throw new ProofHttpError(400);
        return await relayTelegramReceipt(workflow, { capability: form.capability, reference, idempotencyKey: key, bytes: form.bytes }, signal);
      });
    });
    if (progress.retryAfterSeconds !== undefined) context.header("Retry-After", String(progress.retryAfterSeconds));
    return context.json({ data: { reference, delivery: projectTelegramReceiptProgress(progress) }, request_id: context.get("requestId") }, progress.state === "sent" ? 200 : 202);
  });
  app.notFound((context) => context.json(safeErrorEnvelope("not_found", "The requested route does not exist.", context.get("requestId")), 404));
  app.onError((error, context) => {
    if (error instanceof ReceiptOperationInterruptedError) return context.json({ data: { delivery: { state: "uncertain" } }, request_id: context.get("requestId") }, 202);
    let status = 503; let code: SafeErrorCode = "service_unavailable";
    if (error instanceof ProofHttpError) { status = error.status; code = error.code; }
    else if (error instanceof P6DomainError) {
      if (error.code === "idempotency_conflict") { status = 409; code = "conflict"; }
      else if (error.code !== "service_unavailable" && error.code !== "revision_conflict" && error.code !== "object_mismatch") { status = 422; code = "unprocessable_entity"; }
    }
    return new Response(JSON.stringify(safeErrorEnvelope(code, "The receipt operation could not be completed.", context.get("requestId"))), { status, headers: { "Content-Type": "application/json" } });
  });
  return async (request) => {
    try { return await app.fetch(request); }
    finally {
      // Early admission/route failures may never acquire the body reader. Do not drain or retain an upload.
      if (request.body && !request.body.locked) void request.body.cancel().catch(() => {});
    }
  };
}
