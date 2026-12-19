import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { assertP6RouteManifestIsScoped } from "../routes.js";
import {
  createProtectedAdminRequestHandler,
  createRequestAuthenticatedAdminRequestHandler,
  type RequestAuthenticatedAdminShellOptions,
  type AdminRouteRegistrar,
  type AdminShellOptions,
  type AdminShellRequestHandler,
} from "../security/admin-shell.js";
import {
  validateAdminMutationRequest,
  validateAdminSecurityConfig,
  validateAdminHostSecurityConfig,
  type AdminHostSecurityConfigInput,
  type AdminHostSecurityConfig,
  type AdminSecurityConfigInput,
} from "../security/admin-security.js";
import { InputValidationError } from "../validation.js";
import { P4ValidationError, readBoundedJsonBody } from "./p4-validation.js";
import { requireUuid } from "./p5-validation.js";
import { P6DomainError } from "./p6-repository.js";
import { parseP6Confirmation, parseP6Rejection } from "./p6-validation.js";
import { parseP6ReviewQuery, projectP6Review, projectP6NoFileReview, type P6ReceiptProfile, parseP6ReceiptProfile } from "./p6-review.js";
import type { P6ProofWorkflow } from "./p6-workflow.js";

/** Review does not require an object-store/file reader in the explicit no-file profile. */
export type P6AdminReviewWorkflow = Pick<P6ProofWorkflow, "listReviewAttempts" | "getReviewAttempt" | "confirmInstapay" | "rejectInstapay">;
export interface P6AdminHandlerDependencies {
  readonly workflow: P6AdminReviewWorkflow & Partial<Pick<P6ProofWorkflow, "readPrivateProof">>;
}

export interface P6AdminHandlerOptions {
  readonly admin?: AdminShellOptions;
  readonly bodyLimitBytes?: number;
  readonly receiptProfile?: P6ReceiptProfile;
}

interface MappedError {
  readonly code: SafeErrorCode;
  readonly status: 400 | 404 | 409 | 422 | 503 | 500;
  readonly message: string;
}

export function mapP6OperationError(error: unknown): MappedError {
  if (error instanceof InputValidationError || error instanceof P4ValidationError) {
    return { code: "bad_request", status: 400, message: "The request could not be accepted." };
  }
  if (error instanceof P6DomainError) {
    if (error.code === "service_unavailable") return { code: "service_unavailable", status: 503, message: "The service is not available." };
    if (error.code === "not_found") return { code: "not_found", status: 404, message: "The requested route does not exist." };
    if (error.code === "revision_conflict") return { code: "conflict", status: 409, message: "The request conflicts with a newer record." };
    if (error.code === "invalid_transition") return { code: "unprocessable_entity", status: 422, message: "The requested state change is not permitted." };
    return { code: "unprocessable_entity", status: 422, message: "The request could not be accepted." };
  }
  return { code: "internal_error", status: 500, message: "The request could not be completed." };
}

/**
 * Protected P6-only Fetch seam. It has no public upload route, no object URL,
 * and no mount in the current Worker/default foundation handler.
 */
export function createP6AdminRequestHandler(
  adminConfigInput: AdminSecurityConfigInput,
  dependencies: P6AdminHandlerDependencies,
  options: P6AdminHandlerOptions = {},
): AdminShellRequestHandler {
  return createP6Routes(validateAdminSecurityConfig(adminConfigInput),
    (routes) => createProtectedAdminRequestHandler(adminConfigInput, options.admin ?? {}, routes), dependencies, options);
}

/** Same routes and mutation rules, with explicitly selected request-aware staff identity; never Access fallback. */
export function createRequestAuthenticatedP6AdminRequestHandler(
  config: AdminHostSecurityConfigInput,
  dependencies: P6AdminHandlerDependencies,
  options: Omit<P6AdminHandlerOptions, "admin"> & { readonly admin: RequestAuthenticatedAdminShellOptions },
): AdminShellRequestHandler {
  return createP6Routes(validateAdminHostSecurityConfig(config),
    (routes) => createRequestAuthenticatedAdminRequestHandler(config, options.admin, routes), dependencies, options);
}

function createP6Routes(adminConfig: AdminHostSecurityConfig,
  protect: (routes: AdminRouteRegistrar) => AdminShellRequestHandler,
  dependencies: P6AdminHandlerDependencies, options: Omit<P6AdminHandlerOptions, "admin">,
): AdminShellRequestHandler {
  const bodyLimitBytes = options.bodyLimitBytes ?? 8192;
  if (!Number.isSafeInteger(bodyLimitBytes) || bodyLimitBytes < 128 || bodyLimitBytes > 16384) throw new Error("P6 admin body limit is invalid.");
  const profile = parseP6ReceiptProfile(options.receiptProfile === undefined ? "private" : options.receiptProfile);
  if (profile === "private" && typeof dependencies.workflow.readPrivateProof !== "function") throw new Error("Private review requires its complete file bundle.");
  const project = profile === "telegram" ? projectP6NoFileReview : projectP6Review;
  assertP6RouteManifestIsScoped();
  return protect((app) => {
    const denyMutation = (context: { json: (object: unknown, status: number) => Response; get: (key: "requestId") => string }): Response => context.json(
      safeErrorEnvelope("unauthorized", "The request is not authorized.", context.get("requestId")), 403,
    );
    const operationError = (context: { json: (object: unknown, status: number) => Response; get: (key: "requestId") => string }, error: unknown): Response => {
      const mapped = mapP6OperationError(error);
      return context.json(safeErrorEnvelope(mapped.code, mapped.message, context.get("requestId")), mapped.status);
    };

    app.get("/api/v1/admin/instapay/attempts", async (context) => {
      try {
        const page = await dependencies.workflow.listReviewAttempts(parseP6ReviewQuery(new URL(context.req.raw.url).searchParams));
        return context.json({ data: page.items.map(item => project(item)), ...(page.nextCursor === undefined ? {} : { next_cursor: page.nextCursor }), request_id: context.get("requestId") });
      } catch (error) { return operationError(context, error); }
    });

    app.get("/api/v1/admin/instapay/attempts/:attemptId", async (context) => {
      try {
        if (new URL(context.req.raw.url).search !== "") throw new P4ValidationError("P6 detail query is invalid.");
        const detail = await dependencies.workflow.getReviewAttempt(requireUuid(context.req.param("attemptId"), "payment attempt ID"));
        return context.json({ data: { ...project(detail),
          ...(profile === "private" ? {proof_path: detail.hasProof ? `/api/v1/admin/instapay/attempts/${detail.attemptId}/proof` : null} : {}),
        }, request_id: context.get("requestId") });
      } catch (error) { return operationError(context, error); }
    });

    if (profile === "private") app.get("/api/v1/admin/instapay/attempts/:attemptId/proof", async (context) => {
      try {
        const proof = await dependencies.workflow.readPrivateProof!(requireUuid(context.req.param("attemptId"), "payment attempt ID"));
        return new Response(new Blob([proof.bytes.slice().buffer], { type: proof.mediaType }), {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "Content-Disposition": "attachment; filename=private-payment-proof",
            "Content-Type": proof.mediaType,
            "X-Content-Type-Options": "nosniff",
          },
        });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/instapay/attempts/:attemptId/confirm", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) return denyMutation(context);
      try {
        const input = parseP6Confirmation(await readBoundedJsonBody(context.req.raw, bodyLimitBytes, { signal: context.req.raw.signal }));
        const actor = context.get("actor");
        if (actor === undefined) return denyMutation(context);
        const result = await dependencies.workflow.confirmInstapay(
          requireUuid(context.req.param("attemptId"), "payment attempt ID"), input.expectedRevision,
          { actorId: actor.actorId, requestId: context.get("requestId") }, input.match,
        );
        return context.json({ data: { payment_state: result.paymentState, revision: result.revision }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/instapay/attempts/:attemptId/reject", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) return denyMutation(context);
      try {
        const input = parseP6Rejection(await readBoundedJsonBody(context.req.raw, bodyLimitBytes, { signal: context.req.raw.signal }));
        const actor = context.get("actor");
        if (actor === undefined) return denyMutation(context);
        const result = await dependencies.workflow.rejectInstapay(
          requireUuid(context.req.param("attemptId"), "payment attempt ID"), input.expectedRevision, input.reason,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { payment_state: result.paymentState, revision: result.revision }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });
  });
}
