import { Hono } from "hono";

import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import { P6_PUBLIC_ROUTE_MANIFEST, assertP5RouteManifestIsScoped } from "../routes.js";
import { InputValidationError } from "../validation.js";
import { type P4TurnstileVerifier } from "./p4-repository.js";
import { P4ValidationError, readBoundedJsonBody, requireIdempotencyKey } from "./p4-validation.js";
import { validateP5WorkflowConfig, type P5WorkflowConfig, type P5WorkflowConfigInput } from "./p5-config.js";
import { type P5QuoteTokenService } from "./p5-quote-token.js";
import { P5DomainError, type P5OrderRepository } from "./p5-repository.js";
import { parseP5OrderSubmission, parseP5QuoteRequest } from "./p5-validation.js";

import { projectL4InstapayContinuation } from "./l4-instapay-receipt.js";
import { createP6PublicRequestHandler, isP6PublicProofComplete, type P6PublicProofDependencies } from "./p6-public.js";
import { applyPublicResponseHeaders } from "./public-http.js";

interface P5PublicVariables {
  readonly requestId: string;
}

type P5PublicEnvironment = { Variables: P5PublicVariables };

export type P5PublicRequestHandler = (request: Request) => Promise<Response>;

/** Public HTTP needs only these operations; neither a PG transaction nor native SQL is an HTTP authority. */
export interface P5PublicRepository {
  quote(...args: Parameters<P5OrderRepository["quote"]>): ReturnType<P5OrderRepository["quote"]> | Promise<ReturnType<P5OrderRepository["quote"]>>;
  createOrder: P5OrderRepository["createOrder"];
  hasInstapayReceiptService?: P5OrderRepository["hasInstapayReceiptService"];
}
export interface P5PublicHandlerDependencies {
  readonly repository: P5PublicRepository;
  readonly turnstileVerifier: P4TurnstileVerifier;
  readonly quoteTokens: P5QuoteTokenService;
  /** Deliberate local/test opt-in; no runtime binding or request flag enables it. */
  readonly instapayProof?: P6PublicProofDependencies;
}

class P5HttpError extends Error {
  public constructor(public readonly code: SafeErrorCode, public readonly status: number, message: string) {
    super(message);
    this.name = "P5HttpError";
  }
}

function publicError(
  context: { json: (object: unknown, status: number) => Response; get: (key: "requestId") => string },
  code: SafeErrorCode,
  status: number,
  message: string,
): Response {
  return context.json(safeErrorEnvelope(code, message, context.get("requestId")), status);
}

function assertExpectedPublicRequest(request: Request, config: P5WorkflowConfig): void {
  if (!isExactHttpsHostRequest(request, config.expectedPublicHost)) {
    throw new P5HttpError("not_found", 404, "The requested route does not exist.");
  }
  if (request.headers.get("Origin") !== config.expectedPublicOrigin) {
    throw new P5HttpError("not_found", 404, "The requested route does not exist.");
  }
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new P5HttpError("bad_request", 400, "The request could not be accepted.");
  }
}

async function verifyOrderTurnstile(
  verifier: P4TurnstileVerifier,
  token: string,
  config: P5WorkflowConfig,
): Promise<void> {
  const result = await verifier.verify({
    token,
    expectedAction: config.orderTurnstileAction,
    expectedHostname: config.expectedTurnstileHostname,
  });
  if (!result.success || result.action !== config.orderTurnstileAction || result.hostname !== config.expectedTurnstileHostname) {
    throw new P5HttpError("unprocessable_entity", 422, "The request could not be accepted.");
  }
}

function mapP5Error(error: unknown): P5HttpError {
  if (error instanceof P5HttpError) {
    return error;
  }
  if (error instanceof InputValidationError || error instanceof P4ValidationError) {
    return new P5HttpError("bad_request", 400, "The request could not be accepted.");
  }
  if (error instanceof P5DomainError) {
    if (error.code === "idempotency_conflict") {
      return new P5HttpError("conflict", 409, "The request conflicts with an earlier submission.");
    }
    if (error.code === "quote_stale") {
      return new P5HttpError("quote_stale", 409, "The quote is no longer current. Request a new quote.");
    }
    if (error.code === "payment_method_unavailable") {
      return new P5HttpError("payment_method_unavailable", 422, "The selected payment method is not available.");
    }
    if (error.code === "service_unavailable") {
      return new P5HttpError("service_unavailable", 503, "Ordering is not available.");
    }
    return new P5HttpError("unprocessable_entity", 422, "The request could not be accepted.");
  }
  return new P5HttpError("internal_error", 500, "The request could not be completed.");
}

/**
 * P5 public Fetch seams are local/synthetic only. L1 may use them only through
 * a complete injected composition bundle; the default Worker/static runtime
 * exposes no P5 workflow until later P0b/P8 approval.
 */
export function createP5PublicRequestHandler(
  configInput: P5WorkflowConfigInput,
  dependencies: P5PublicHandlerDependencies,
): P5PublicRequestHandler {
  return createP5PublicRoutes(configInput, dependencies, "private-proof");
}

/** Explicit hidden Telegram profile: shares validation, tokens, idempotency, DTOs and errors with P5.
 * The complete runtime must separately install receipt/status/handoff routes. Never substitutes a private file bundle. */
export function createTelegramP5PublicRequestHandler(configInput: P5WorkflowConfigInput,
  dependencies: Omit<P5PublicHandlerDependencies, "instapayProof">): P5PublicRequestHandler {
  if ("instapayProof" in dependencies || dependencies.repository.hasInstapayReceiptService?.() !== true)
    throw new Error("The native Telegram continuation bundle is incomplete.");
  return createP5PublicRoutes(configInput, dependencies, "telegram");
}

function createP5PublicRoutes(configInput: P5WorkflowConfigInput, dependencies: P5PublicHandlerDependencies,
  profile: "private-proof" | "telegram"): P5PublicRequestHandler {
  const config = validateP5WorkflowConfig(configInput);
  assertP5RouteManifestIsScoped();
  const proof = dependencies.instapayProof;
  if (proof !== undefined && (!isP6PublicProofComplete(proof)
    || typeof dependencies.repository.hasInstapayReceiptService !== "function"
    || !dependencies.repository.hasInstapayReceiptService())) throw new Error("The synthetic receipt/proof bundle is incomplete.");
  const proofHandler = proof === undefined ? undefined : createP6PublicRequestHandler(config, proof, dependencies.turnstileVerifier);
  const app = new Hono<P5PublicEnvironment>();

  app.use("*", async (context, next) => {
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    await next();
    applyPublicResponseHeaders(context.res.headers);
  });

  app.post("/api/v1/public/checkout/quote", async (context) => {
    assertExpectedPublicRequest(context.req.raw, config);
    const input = parseP5QuoteRequest(await readBoundedJsonBody(context.req.raw, config.publicBodyLimitBytes, { signal: context.req.raw.signal }));
    const quote = await dependencies.repository.quote(input);
    const quoteToken = await dependencies.quoteTokens.issue({
      catalogVersion: quote.catalogVersion,
      items: input.items,
      expiresAt: quote.expiresAt,
    });
    return context.json({
      data: {
        catalog_version: quote.catalogVersion,
        quote_token: quoteToken,
        quote_expires_at: quote.expiresAt,
        lines: quote.lines.map((line) => ({
          product_id: line.productId,
          product_label: line.productLabel,
          variant_id: line.variantId,
          variant_label: line.variantLabel,
          unit_price_piastres: line.unitPricePiastres,
          quantity: line.quantity,
          line_total_piastres: line.lineTotalPiastres,
        })),
        subtotal_piastres: quote.subtotalPiastres,
        delivery_fee_piastres: quote.deliveryFeePiastres,
        total_piastres: quote.totalPiastres,
        currency: quote.currency,
        tax_included: quote.taxIncluded,
      },
      request_id: context.get("requestId"),
    });
  });

  app.post("/api/v1/public/orders", async (context) => {
    assertExpectedPublicRequest(context.req.raw, config);
    const submission = parseP5OrderSubmission(await readBoundedJsonBody(context.req.raw, config.publicBodyLimitBytes, { signal: context.req.raw.signal }));
    await verifyOrderTurnstile(dependencies.turnstileVerifier, submission.turnstileToken, config);
    const verifiedQuote = await dependencies.quoteTokens.verify(submission.quoteToken, submission.items);
    if (verifiedQuote === undefined) {
      throw new P5DomainError("quote_stale");
    }
    const receipt = await dependencies.repository.createOrder(
      submission,
      verifiedQuote,
      requireIdempotencyKey(context.req.header("Idempotency-Key")),
      context.get("requestId"),
    );
    return context.json({
      data: {
        reference: receipt.reference,
        status: receipt.status,
        payment_state: receipt.paymentState,
        ...((profile === "telegram" || proofHandler !== undefined) && receipt.instapay !== undefined
          ? { instapay: projectL4InstapayContinuation(receipt.instapay) } : {}),
      },
      request_id: context.get("requestId"),
    }, receipt.replayed ? 200 : 201);
  });

  app.post(P6_PUBLIC_ROUTE_MANIFEST[0].path, async (context) => proofHandler === undefined
    ? publicError(context, "service_unavailable", 503, "The service is not configured for this environment.")
    : await proofHandler(context.req.raw));

  app.notFound((context) => publicError(context, "not_found", 404, "The requested route does not exist."));
  app.onError((error, context) => {
    const mapped = mapP5Error(error);
    return publicError(context, mapped.code, mapped.status, mapped.message);
  });

  return async (request) => await app.fetch(request);
}
