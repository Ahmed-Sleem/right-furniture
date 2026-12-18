import { Hono } from "hono";

import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import { P6_PUBLIC_ROUTE_MANIFEST } from "../routes.js";
import type { P4TurnstileVerifier } from "./p4-repository.js";
import { requireIdempotencyKey } from "./p4-validation.js";
import type { P5WorkflowConfig } from "./p5-config.js";
import { P6ProofValidationError } from "./p6-image.js";
import { isP6OrderReference } from "./p6-reference.js";
import { P6DomainError } from "./p6-repository.js";
import type { P6ProofWorkflow } from "./p6-workflow.js";
import { applyPublicResponseHeaders } from "./public-http.js";

import { P6_PROOF_ACTION } from "./p6-proof-contract.js";
export { P6_PROOF_ACTION } from "./p6-proof-contract.js";
import { ProofHttpError, multipartBoundary, readProofForm } from "./receipt-multipart.js";
export { P6_MULTIPART_BODY_LIMIT } from "./receipt-multipart.js";

/** Injected policy seam only. No client-selected identity, raw request, or credential is sent to it. */
export interface P6ProofRateLimiter {
  consume(input: { readonly action: typeof P6_PROOF_ACTION; readonly requestId: string }): Promise<boolean>;
}

export interface P6PublicProofDependencies {
  readonly mode: "synthetic" | "manual";
  readonly workflow: P6ProofWorkflow;
  readonly rateLimiter: P6ProofRateLimiter;
}

export function isP6PublicProofComplete(value: unknown): value is P6PublicProofDependencies {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<P6PublicProofDependencies>;
  return (candidate.mode === "synthetic" || candidate.mode === "manual")
    && typeof candidate.workflow?.submitProof === "function"
    && typeof candidate.rateLimiter?.consume === "function";
}

/** Reachable only through the complete explicitly injected P5 receipt/proof bundle; synthetic mode retains its test-host gate. */
export function createP6PublicRequestHandler(
  config: P5WorkflowConfig,
  dependencies: P6PublicProofDependencies,
  turnstileVerifier: P4TurnstileVerifier,
): (request: Request) => Promise<Response> {
  if (!isP6PublicProofComplete(dependencies) || typeof turnstileVerifier?.verify !== "function"
    || (dependencies.mode === "synthetic" && !config.expectedPublicHost.endsWith(".test"))) throw new Error("The proof bundle is incomplete.");
  const app = new Hono<{ Variables: { requestId: string } }>();
  app.use("*", async (context, next) => {
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    await next();
    applyPublicResponseHeaders(context.res.headers);
  });
  app.post(P6_PUBLIC_ROUTE_MANIFEST[0].path, async (context) => {
    const request = context.req.raw;
    const url = new URL(request.url);
    if (!isExactHttpsHostRequest(request, config.expectedPublicHost) || request.headers.get("Origin") !== config.expectedPublicOrigin) throw new ProofHttpError(404, "not_found");
    const reference = context.req.param("publicReference");
    if (url.search !== "" || !isP6OrderReference(reference)) throw new ProofHttpError(400);
    let key: string;
    try { key = requireIdempotencyKey(context.req.header("Idempotency-Key")); }
    catch { throw new ProofHttpError(400); }
    const boundary = multipartBoundary(request);
    let allowed: boolean;
    try { allowed = await dependencies.rateLimiter.consume({ action: P6_PROOF_ACTION, requestId: context.get("requestId") }); }
    catch { throw new ProofHttpError(503, "service_unavailable"); }
    if (allowed !== true) throw new ProofHttpError(429, "too_many_requests");
    const form = await readProofForm(request, boundary);
    let verification;
    try {
      verification = await turnstileVerifier.verify({ token: form.turnstileToken, expectedAction: P6_PROOF_ACTION, expectedHostname: config.expectedTurnstileHostname });
    } catch { throw new ProofHttpError(503, "service_unavailable"); }
    if (verification.success !== true || verification.action !== P6_PROOF_ACTION || verification.hostname !== config.expectedTurnstileHostname) throw new ProofHttpError(422, "unprocessable_entity");
    await dependencies.workflow.submitProof(form.capability, [form.bytes], { orderReference: reference, idempotencyKey: key });
    return context.json({ data: { reference, payment_state: "awaiting_manual_check" }, request_id: context.get("requestId") });
  });
  app.notFound((context) => context.json(safeErrorEnvelope("not_found", "The requested route does not exist.", context.get("requestId")), 404));
  app.onError((error, context) => {
    let status = 503;
    let code: SafeErrorCode = "service_unavailable";
    if (error instanceof ProofHttpError) { status = error.status; code = error.code; }
    else if (error instanceof P6ProofValidationError) { status = 422; code = "unprocessable_entity"; }
    else if (error instanceof P6DomainError) {
      if (error.code === "idempotency_conflict") { status = 409; code = "conflict"; }
      else if (!["object_mismatch", "revision_conflict", "service_unavailable"].includes(error.code)) { status = 422; code = "unprocessable_entity"; }
    }
    return new Response(JSON.stringify(safeErrorEnvelope(code, "The proof submission could not be accepted.", context.get("requestId"))), {
      status, headers: { "Content-Type": "application/json" },
    });
  });
  return async (request) => await app.fetch(request);
}
