/** Hidden handoff HTTP factories. No mount, selected runtime adapter, raw staff credential or automatic renewal. */
import { Hono } from "hono";
import * as z from "zod";
import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import type { TelegramReceiptWorkflow } from "../notifications/telegram-receipt.js";
import { requireTelegramHandoffCode, type TelegramHandoffResult } from "../notifications/telegram-recovery-handoff.js";
import { ReceiptOperationInterruptedError, withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import { requestIdFromHeader } from "../request-id.js";
import { applyAdminResponseHeaders } from "../security/admin-headers.js";
import { createProtectedAdminRequestHandler, createRequestAuthenticatedAdminRequestHandler, type AdminRouteRegistrar, type AdminShellRequestHandler, type RequestAuthenticatedAdminShellOptions, type AdminShellOptions } from "../security/admin-shell.js";
import { validateAdminMutationRequest, validateAdminSecurityConfig, validateAdminHostSecurityConfig, type AdminHostSecurityConfig, type AdminHostSecurityConfigInput, type AdminSecurityConfigInput } from "../security/admin-security.js";
import { InputValidationError, validateInput } from "../validation.js";
import type { P4TurnstileVerifier } from "./p4-repository.js";
import { P4ValidationError, readBoundedJsonBody } from "./p4-validation.js";
import type { P5WorkflowConfig } from "./p5-config.js";
import { requireUuid } from "./p5-validation.js";
import { mapP6OperationError } from "./p6-admin.js";
import { isP6OrderReference } from "./p6-reference.js";
import { P6DomainError } from "./p6-repository.js";
import { parseTelegramReceiptRecovery } from "./p6-validation.js";
import { applyPublicResponseHeaders } from "./public-http.js";

import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, TELEGRAM_HANDOFF_PATH, TELEGRAM_HANDOFF_REDEEM_PATH,
  TELEGRAM_HANDOFF_APPROVAL_PATH, isTelegramHandoffToken, isTelegramHandoffSecret } from "./telegram-handoff-contract.js";
export { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, TELEGRAM_HANDOFF_PATH, TELEGRAM_HANDOFF_REDEEM_PATH,
  TELEGRAM_HANDOFF_APPROVAL_PATH } from "./telegram-handoff-contract.js";
const BODY_LIMIT = 4096;
const createSchema = z.object({ turnstile_token: z.string().refine(isTelegramHandoffToken) }).strict();
const redeemSchema = createSchema.extend({ browser_secret: z.string().refine(isTelegramHandoffSecret) }).strict();
type PublicAction = typeof TELEGRAM_HANDOFF_CREATE_ACTION | typeof TELEGRAM_HANDOFF_REDEEM_ACTION;
export interface TelegramHandoffPublicDependencies {
  /** Must enforce real global AND trusted-client budgets before body/SQL. Never key by caller request ID/code/reference.
   * The client adapter must derive identity from trusted ingress, not spoofable headers; selected adapter remains an activation gate. */
  readonly admission: {
    global(input: { readonly action: PublicAction; readonly signal: AbortSignal }): Promise<boolean>;
    client(input: { readonly action: PublicAction; readonly request: Request; readonly signal: AbortSignal }): Promise<boolean>;
  };
  readonly turnstileVerifier: P4TurnstileVerifier;
  /** Request-local SQL/session MUST retire on signal and finish cleanup before resolving; no shared executor/background promises. */
  readonly withWorkflow: <Result>(signal: AbortSignal, work: (workflow: Pick<TelegramReceiptWorkflow, "createRecoveryHandoff" | "redeemRecoveryHandoff">) => Promise<Result>) => Promise<Result>;
}
export interface TelegramHandoffStaffDependencies {
  readonly admission: { consume(input: { readonly actorId: string; readonly signal: AbortSignal }): Promise<boolean> };
  readonly withWorkflow: <Result>(signal: AbortSignal, work: (workflow: Pick<TelegramReceiptWorkflow, "authorizeRecoveryHandoff">) => Promise<Result>) => Promise<Result>;
}
export class HandoffHttpError extends Error {
  public constructor(public readonly status: 404 | 422 | 429 | 503, public readonly code: SafeErrorCode) { super("The handoff operation could not be completed."); }
}
export async function admitted(work: () => Promise<boolean>, signal: AbortSignal): Promise<void> {
  let result: boolean;
  try { result = await work(); } catch { throw new HandoffHttpError(503, "service_unavailable"); }
  signal.throwIfAborted();
  if (result !== true && result !== false) throw new HandoffHttpError(503, "service_unavailable");
  if (!result) throw new HandoffHttpError(429, "too_many_requests");
}
function errorResponse(requestId: string, status: number, code: SafeErrorCode): Response {
  return new Response(JSON.stringify(safeErrorEnvelope(code, "The handoff operation could not be completed.", requestId)),
    { status, headers: { "Content-Type": "application/json", "X-Request-ID": requestId } });
}
function cancelUnread(request: Request): void {
  // Rejections before a reader is acquired must not drain or retain a credential-bearing body.
  if (request.body && !request.body.locked) void request.body.cancel().catch(() => {});
}
function projectRedemption(result: TelegramHandoffResult) {
  return result.state === "pending" ? { state: result.state, retry_after_seconds: result.retryAfterSeconds }
    : { state: result.state, reference: result.reference, proof_upload: { capability: result.proofUpload.capability, expires_at: result.proofUpload.expiresAt } };
}

export function createTelegramHandoffPublicRequestHandler(config: P5WorkflowConfig, dependencies: TelegramHandoffPublicDependencies): (request: Request) => Promise<Response> {
  if (typeof dependencies?.withWorkflow !== "function" || typeof dependencies.admission?.global !== "function"
    || typeof dependencies.admission?.client !== "function" || typeof dependencies.turnstileVerifier?.verify !== "function") throw new Error("Incomplete public handoff bundle.");
  const app = new Hono<{ Variables: { requestId: string } }>();
  app.use("*", async (context, next) => {
    context.set("requestId", requestIdFromHeader(context.req.header("X-Request-ID")));
    context.header("X-Request-ID", context.get("requestId"));
    await next(); applyPublicResponseHeaders(context.res.headers);
  });
  for (const redeem of [false, true]) app.post(redeem ? TELEGRAM_HANDOFF_REDEEM_PATH : TELEGRAM_HANDOFF_PATH, async (context) => {
    const request = context.req.raw;
    if (!isExactHttpsHostRequest(request, config.expectedPublicHost) || request.headers.get("Origin") !== config.expectedPublicOrigin) throw new HandoffHttpError(404, "not_found");
    const reference = context.req.param("publicReference");
    if (new URL(request.url).search || !isP6OrderReference(reference)
      || (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")) throw new P4ValidationError("Invalid handoff request.");
    return await withinReceiptLifetime(request.signal, async (signal) => {
      const action = redeem ? TELEGRAM_HANDOFF_REDEEM_ACTION : TELEGRAM_HANDOFF_CREATE_ACTION;
      await admitted(async () => await dependencies.admission.global({ action, signal }), signal);
      await admitted(async () => await dependencies.admission.client({ action, request, signal }), signal);
      const body = await readBoundedJsonBody(request, BODY_LIMIT, { signal, strict: true });
      const form = validateInput(redeem ? redeemSchema : createSchema, body);
      const verified = await dependencies.turnstileVerifier.verify({ token: form.turnstile_token, expectedAction: action, expectedHostname: config.expectedTurnstileHostname, signal });
      signal.throwIfAborted();
      if (verified.success !== true || verified.action !== action || verified.hostname !== config.expectedTurnstileHostname) throw new HandoffHttpError(422, "unprocessable_entity");
      return await dependencies.withWorkflow(signal, async (workflow) => {
        signal.throwIfAborted();
        if (!redeem) {
          const result = await workflow.createRecoveryHandoff(reference);
          signal.throwIfAborted();
          return context.json({ data: { support_code: result.supportCode, browser_secret: result.browserSecret, expires_at: result.expiresAt, poll_after_seconds: result.pollAfterSeconds }, request_id: context.get("requestId") }, 201);
        }
        if (!("browser_secret" in form) || typeof form.browser_secret !== "string") throw new P4ValidationError("Missing browser authority.");
        const result = await workflow.redeemRecoveryHandoff(reference, form.browser_secret);
        signal.throwIfAborted();
        if (result.state === "pending") context.header("Retry-After", String(result.retryAfterSeconds));
        return context.json({ data: projectRedemption(result), request_id: context.get("requestId") }, result.state === "ready" ? 200 : 202);
      });
    });
  });
  app.notFound((context) => errorResponse(context.get("requestId"), 404, "not_found"));
  app.onError((error, context) => {
    if (error instanceof HandoffHttpError) return errorResponse(context.get("requestId"), error.status, error.code);
    if (error instanceof P4ValidationError || error instanceof InputValidationError) return errorResponse(context.get("requestId"), 400, "bad_request");
    if (error instanceof P6DomainError && error.code !== "service_unavailable") return errorResponse(context.get("requestId"), 422, "unprocessable_entity");
    // A timeout may follow a committed write. Never claim approval/delivery, or automatically retry a rotation.
    return errorResponse(context.get("requestId"), 503, "service_unavailable");
  });
  return async (request) => { try { return await app.fetch(request); } finally { cancelUnread(request); } };
}

export function createTelegramHandoffStaffRequestHandler(configInput: AdminSecurityConfigInput, dependencies: TelegramHandoffStaffDependencies,
  options: AdminShellOptions = {}): (request: Request) => Promise<Response> {
  return createTelegramHandoffStaffRoutes(validateAdminSecurityConfig(configInput), dependencies,
    routes => createProtectedAdminRequestHandler(configInput, options, routes));
}

/** Explicit request-session variant; route/validation/admission/lifetime owners are shared with legacy Access. */
export function createRequestAuthenticatedTelegramHandoffStaffRequestHandler(configInput: AdminHostSecurityConfigInput,
  dependencies: TelegramHandoffStaffDependencies, options: RequestAuthenticatedAdminShellOptions): AdminShellRequestHandler {
  // Validate/capture identity even when a route creates its protected pipeline lazily per request.
  createRequestAuthenticatedAdminRequestHandler(configInput, options, () => {});
  const captured = { ...options, identityPort: { resolve: options.identityPort.resolve.bind(options.identityPort) } };
  return createTelegramHandoffStaffRoutes(validateAdminHostSecurityConfig(configInput), dependencies,
    routes => createRequestAuthenticatedAdminRequestHandler(configInput, captured, routes));
}

function createTelegramHandoffStaffRoutes(config: AdminHostSecurityConfig, dependencies: TelegramHandoffStaffDependencies,
  protect: (routes: AdminRouteRegistrar) => AdminShellRequestHandler): AdminShellRequestHandler {
  if (typeof dependencies?.withWorkflow !== "function" || typeof dependencies.admission?.consume !== "function") throw new Error("Incomplete staff handoff bundle.");
  return async (original) => {
    const requestId = requestIdFromHeader(original.headers.get("X-Request-ID") ?? undefined);
    const headers = new Headers(original.headers); headers.set("X-Request-ID", requestId);
    const request = new Request(original, { headers });
    try {
      return await withinReceiptLifetime(request.signal, async (signal) => {
        const handler = protect((app) => {
          app.post(TELEGRAM_HANDOFF_APPROVAL_PATH, async (context) => {
            signal.throwIfAborted();
            if (!validateAdminMutationRequest(request, config).ok) return errorResponse(requestId, 403, "unauthorized");
            const actor = context.get("actor");
            if (actor?.capability !== "staff") return errorResponse(requestId, 403, "unauthorized");
            try {
              if (new URL(request.url).search) throw new P4ValidationError("Unexpected approval query.");
              const attemptId = requireUuid(context.req.param("attemptId"), "payment attempt ID");
              await admitted(async () => await dependencies.admission.consume({ actorId: actor.actorId, signal }), signal);
              const body = await readBoundedJsonBody(request, BODY_LIMIT, { signal, strict: true });
              if (body === null || typeof body !== "object" || Array.isArray(body)) throw new P4ValidationError("Invalid approval body.");
              const { support_code: supportCode, ...recovery } = body as Record<string, unknown>;
              requireTelegramHandoffCode(supportCode);
              parseTelegramReceiptRecovery(recovery); // Shared rule, not a second recovery policy; domain checks it too.
              const result = await dependencies.withWorkflow(signal, async (workflow) => {
                signal.throwIfAborted();
                return await workflow.authorizeRecoveryHandoff(attemptId, supportCode, recovery, { actorId: actor.actorId, requestId });
              });
              signal.throwIfAborted();
              return context.json({ data: { payment_state: result.paymentState, revision: result.revision }, request_id: requestId });
            } catch (error) {
              if (error instanceof HandoffHttpError) return errorResponse(requestId, error.status, error.code);
              if (signal.aborted) throw new ReceiptOperationInterruptedError();
              const mapped = mapP6OperationError(error);
              return errorResponse(requestId, mapped.status, mapped.code);
            }
          });
        });
        const result = await handler(request); signal.throwIfAborted(); return result;
      });
    } catch {
      const response = errorResponse(requestId, 503, "service_unavailable");
      applyAdminResponseHeaders(response.headers, "api"); return response;
    } finally { cancelUnread(request); }
  };
}
