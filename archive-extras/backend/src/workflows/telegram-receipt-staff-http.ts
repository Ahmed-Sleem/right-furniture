/** Hidden request-owned staff metadata/reconciliation seam; reuses existing handoff approval, identity, CSRF and lifetime owners. */
import { safeErrorEnvelope } from "../errors.js";
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import type { TelegramReceiptWorkflow } from "../notifications/telegram-receipt.js";
import { requestIdFromHeader } from "../request-id.js";
import { applyAdminResponseHeaders } from "../security/admin-headers.js";
import { createProtectedAdminRequestHandler, createRequestAuthenticatedAdminRequestHandler, type AdminRouteRegistrar, type AdminShellRequestHandler, type RequestAuthenticatedAdminShellOptions, type AdminShellOptions } from "../security/admin-shell.js";
import { validateAdminMutationRequest, validateAdminSecurityConfig, validateAdminHostSecurityConfig, type AdminHostSecurityConfig, type AdminHostSecurityConfigInput, type AdminSecurityConfigInput } from "../security/admin-security.js";
import { P4ValidationError, readBoundedJsonBody } from "./p4-validation.js";
import { requireUuid } from "./p5-validation.js";
import { mapP6OperationError } from "./p6-admin.js";
import { parseTelegramReceiptReconciliation } from "./p6-validation.js";
import { createTelegramHandoffStaffRequestHandler, createRequestAuthenticatedTelegramHandoffStaffRequestHandler, admitted, HandoffHttpError } from "./telegram-handoff-http.js";
import { TELEGRAM_HANDOFF_APPROVAL_PATH } from "./telegram-handoff-contract.js";
import { TELEGRAM_STAFF_RECEIPT_PATH, TELEGRAM_STAFF_RECONCILE_PATH, parseTelegramStaffReceiptSnapshot, type TelegramStaffReceiptSnapshot } from "./telegram-receipt-staff-contract.js";
export type TelegramStaffReceiptWorkflow = Pick<TelegramReceiptWorkflow, "reconcileForStaff" | "authorizeRecoveryHandoff"> & {
  readStaffReceipt(id: string): Promise<TelegramStaffReceiptSnapshot>;
};
export interface TelegramStaffReceiptDependencies {
  readonly admission: { consume(input: { readonly actorId: string; readonly signal: AbortSignal }): Promise<boolean> };
  /** Isolated request-owned repository and cleanup; no shared executor, captured credentials or background DB work. */
  readonly withWorkflow: <Value>(signal: AbortSignal, work: (workflow: TelegramStaffReceiptWorkflow) => Promise<Value>) => Promise<Value>;
}
export function createTelegramReceiptStaffRequestHandler(configInput: AdminSecurityConfigInput, dependencies: TelegramStaffReceiptDependencies, options: AdminShellOptions = {}): (request: Request) => Promise<Response> {
  return createTelegramReceiptStaffRoutes(validateAdminSecurityConfig(configInput), dependencies,
    routes => createProtectedAdminRequestHandler(configInput, options, routes), createTelegramHandoffStaffRequestHandler(configInput, dependencies, options));
}

/** Explicit request-session variant; route/validation/admission/lifetime owners are shared with legacy Access. */
export function createRequestAuthenticatedTelegramReceiptStaffRequestHandler(configInput: AdminHostSecurityConfigInput,
  dependencies: TelegramStaffReceiptDependencies, options: RequestAuthenticatedAdminShellOptions): AdminShellRequestHandler {
  // Validate/capture identity even when a route creates its protected pipeline lazily per request.
  createRequestAuthenticatedAdminRequestHandler(configInput, options, () => {});
  const captured = { ...options, identityPort: { resolve: options.identityPort.resolve.bind(options.identityPort) } };
  return createTelegramReceiptStaffRoutes(validateAdminHostSecurityConfig(configInput), dependencies,
    routes => createRequestAuthenticatedAdminRequestHandler(configInput, captured, routes), createRequestAuthenticatedTelegramHandoffStaffRequestHandler(configInput, dependencies, options));
}

function createTelegramReceiptStaffRoutes(config: AdminHostSecurityConfig, dependencies: TelegramStaffReceiptDependencies,
  protect: (routes: AdminRouteRegistrar) => AdminShellRequestHandler, approval: AdminShellRequestHandler): AdminShellRequestHandler {
  if (typeof dependencies?.withWorkflow !== "function" || typeof dependencies.admission?.consume !== "function") throw new Error("Incomplete staff receipt bundle.");
  const approvalSuffix = TELEGRAM_HANDOFF_APPROVAL_PATH.split(":attemptId")[1]!;
  return async original => {
    if (new URL(original.url).pathname.endsWith(approvalSuffix)) return await approval(original);
    const requestId = requestIdFromHeader(original.headers.get("X-Request-ID") ?? undefined), headers = new Headers(original.headers); headers.set("X-Request-ID", requestId);
    const request = new Request(original, { headers });
    try {
      return await withinReceiptLifetime(request.signal, async signal => {
        const handler = protect(app => {
          for (const mutation of [false, true]) app.on(mutation ? "POST" : "GET", mutation ? TELEGRAM_STAFF_RECONCILE_PATH : TELEGRAM_STAFF_RECEIPT_PATH, async context => {
            const fail = (status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503, code: Parameters<typeof safeErrorEnvelope>[0]) => context.json(safeErrorEnvelope(code, "The staff receipt action could not be completed.", requestId), status);
            const actor = context.get("actor");
            if (actor?.capability !== "staff" || mutation && !validateAdminMutationRequest(request, config).ok) return fail(403, "unauthorized");
            try {
              signal.throwIfAborted();
              if (new URL(request.url).search) throw new P4ValidationError("Unexpected receipt query.");
              const id = requireUuid(context.req.param("attemptId"), "payment attempt ID");
              await admitted(() => dependencies.admission.consume({ actorId: actor.actorId, signal }), signal);
              const input = mutation ? parseTelegramReceiptReconciliation(await readBoundedJsonBody(request, 1024, { signal, strict: true })) : undefined;
              const result = await dependencies.withWorkflow(signal, async workflow => {
                signal.throwIfAborted();
                if (input) {
                  const value = await workflow.reconcileForStaff(id, input.expected_revision, { actorId: actor.actorId, requestId });
                  return { payment_state: value.paymentState, revision: value.revision };
                }
                return parseTelegramStaffReceiptSnapshot(await workflow.readStaffReceipt(id), id);
              });
              signal.throwIfAborted(); return context.json({ data: result, request_id: requestId });
            } catch (error) {
              if (signal.aborted) throw error;
              if (error instanceof HandoffHttpError) return fail(error.status, error.code);
              const mapped = mapP6OperationError(error); return fail(mapped.status, mapped.code);
            }
          });
        });
        const response = await handler(request); signal.throwIfAborted(); return response;
      });
    } catch {
      const response = new Response(JSON.stringify(safeErrorEnvelope("service_unavailable", "The staff receipt action could not be completed.", requestId)), { status: 503, headers: { "Content-Type": "application/json" } });
      applyAdminResponseHeaders(response.headers, "api"); return response;
    } finally { if (request.body && !request.body.locked) void request.body.cancel().catch(() => {}); }
  };
}
