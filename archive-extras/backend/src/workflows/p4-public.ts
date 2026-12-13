import { Hono } from "hono";

import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import { assertP4RouteManifestIsScoped } from "../routes.js";
import { InputValidationError } from "../validation.js";
import { validateP4WorkflowConfig, type P4WorkflowConfig, type P4WorkflowConfigInput } from "./p4-config.js";
import {
  P4DomainError,
  type P4TurnstileVerifier,
  type P4WorkflowRepository,
} from "./p4-repository.js";
import {
  P4ValidationError,
  parsePublicConsultationSubmission,
  parsePublicSubscriberSubmission,
  readBoundedJsonBody,
  requireIdempotencyKey,
} from "./p4-validation.js";

interface P4PublicVariables {
  readonly requestId: string;
}

type P4PublicEnvironment = { Variables: P4PublicVariables };

export type P4PublicRequestHandler = (request: Request) => Promise<Response>;

export interface P4PublicHandlerDependencies {
  readonly repository: P4WorkflowRepository;
  readonly turnstileVerifier: P4TurnstileVerifier;
}

class P4HttpError extends Error {
  public constructor(public readonly code: SafeErrorCode, public readonly status: number, message: string) {
    super(message);
    this.name = "P4HttpError";
  }
}

function applyP4PublicHeaders(headers: Headers): void {
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
}

function publicError(
  context: { json: (object: unknown, status: number) => Response; get: (key: "requestId") => string },
  code: SafeErrorCode,
  status: number,
  message: string,
): Response {
  return context.json(safeErrorEnvelope(code, message, context.get("requestId")), status);
}

function assertExpectedPublicRequest(request: Request, config: P4WorkflowConfig): void {
  if (!isExactHttpsHostRequest(request, config.expectedPublicHost)) {
    throw new P4HttpError("not_found", 404, "The requested route does not exist.");
  }
  if (request.headers.get("Origin") !== config.expectedPublicOrigin) {
    throw new P4HttpError("not_found", 404, "The requested route does not exist.");
  }
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new P4HttpError("bad_request", 400, "The request could not be accepted.");
  }
}

async function verifyTurnstile(
  verifier: P4TurnstileVerifier,
  token: string,
  expectedAction: string,
  expectedHostname: string,
): Promise<void> {
  const result = await verifier.verify({ token, expectedAction, expectedHostname });
  if (!result.success || result.action !== expectedAction || result.hostname !== expectedHostname) {
    throw new P4HttpError("unprocessable_entity", 422, "The request could not be accepted.");
  }
}

function mapP4Error(error: unknown): P4HttpError {
  if (error instanceof P4HttpError) {
    return error;
  }
  if (error instanceof InputValidationError || error instanceof P4ValidationError) {
    return new P4HttpError("bad_request", 400, "The request could not be accepted.");
  }
  if (error instanceof P4DomainError) {
    if (error.code === "idempotency_conflict") {
      return new P4HttpError("conflict", 409, "The request conflicts with an earlier submission.");
    }
    return new P4HttpError("unprocessable_entity", 422, "The request could not be accepted.");
  }
  return new P4HttpError("internal_error", 500, "The request could not be completed.");
}

/**
 * Creates the two P4 public-write Fetch handlers for synthetic testing only.
 * L1 may use them only through a complete injected composition bundle; the
 * default Worker/runtime never exposes this workflow.
 */
export function createP4PublicRequestHandler(
  configInput: P4WorkflowConfigInput,
  dependencies: P4PublicHandlerDependencies,
): P4PublicRequestHandler {
  const config = validateP4WorkflowConfig(configInput);
  assertP4RouteManifestIsScoped();
  const app = new Hono<P4PublicEnvironment>();

  app.use("*", async (context, next) => {
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    await next();
    applyP4PublicHeaders(context.res.headers);
  });

  app.post("/api/v1/public/consultations", async (context) => {
    assertExpectedPublicRequest(context.req.raw, config);
    const raw = await readBoundedJsonBody(context.req.raw, config.publicBodyLimitBytes);
    const submission = parsePublicConsultationSubmission(raw);
    await verifyTurnstile(
      dependencies.turnstileVerifier,
      submission.turnstileToken,
      config.consultationTurnstileAction,
      config.expectedTurnstileHostname,
    );
    const receipt = await dependencies.repository.createConsultation(
      submission,
      requireIdempotencyKey(context.req.header("Idempotency-Key")),
      context.get("requestId"),
    );
    return context.json({
      data: {
        reference: receipt.reference,
        status: receipt.status,
      },
      request_id: context.get("requestId"),
    }, receipt.replayed ? 200 : 201);
  });

  app.post("/api/v1/public/newsletter-subscribers", async (context) => {
    assertExpectedPublicRequest(context.req.raw, config);
    const raw = await readBoundedJsonBody(context.req.raw, config.publicBodyLimitBytes);
    const submission = parsePublicSubscriberSubmission(raw);
    await verifyTurnstile(
      dependencies.turnstileVerifier,
      submission.turnstileToken,
      config.newsletterTurnstileAction,
      config.expectedTurnstileHostname,
    );
    const receipt = await dependencies.repository.submitSubscriber(
      submission,
      requireIdempotencyKey(context.req.header("Idempotency-Key")),
      context.get("requestId"),
    );
    return context.json({
      data: { status: receipt.status },
      request_id: context.get("requestId"),
    }, receipt.replayed ? 200 : 201);
  });

  app.notFound((context) => publicError(context, "not_found", 404, "The requested route does not exist."));
  app.onError((error, context) => {
    const mapped = mapP4Error(error);
    return publicError(context, mapped.code, mapped.status, mapped.message);
  });

  return async (request) => await app.fetch(request);
}
