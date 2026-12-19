import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import { assertP5RouteManifestIsScoped } from "../routes.js";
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
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "./p5-config.js";
import { P5DomainError, type P5OrderRepository } from "./p5-repository.js";
import {
  parseP5BoundedLimit,
  parseP5Day,
  parseP5ExpectedRevision,
  parseP5OrderStatus,
  parseP5Search,
  requireUuid,
} from "./p5-validation.js";

/** Structural staff-only port shared by native and legacy repositories; not a second domain owner. */
export type P5AdminRepository = Pick<P5OrderRepository,
  "listOrders" | "getOrder" | "contactOrder" | "confirmOrder" | "completeOrder" | "cancelOrder" |
  "confirmCodCollection" | "listCustomers" | "getCustomer" | "aggregateOrders">;
export interface P5AdminHandlerDependencies {
  readonly repository: P5AdminRepository;
}

export interface P5AdminHandlerOptions {
  readonly admin?: AdminShellOptions;
}

interface AdminMappedError {
  readonly code: SafeErrorCode;
  readonly status: number;
  readonly message: string;
}

function mapAdminError(error: unknown): AdminMappedError {
  if (error instanceof InputValidationError || error instanceof P4ValidationError) {
    return { code: "bad_request", status: 400, message: "The request could not be accepted." };
  }
  if (error instanceof P5DomainError) {
    if (error.code === "not_found") {
      return { code: "not_found", status: 404, message: "The requested route does not exist." };
    }
    if (error.code === "revision_conflict" || error.code === "idempotency_conflict") {
      return { code: "conflict", status: 409, message: "The request conflicts with a newer record." };
    }
    if (error.code === "quote_stale") {
      return { code: "quote_stale", status: 409, message: "The quote is no longer current." };
    }
    if (error.code === "payment_method_unavailable") {
      return { code: "payment_method_unavailable", status: 422, message: "The selected payment method is not available." };
    }
    if (error.code === "service_unavailable") {
      return { code: "service_unavailable", status: 503, message: "The service is not available." };
    }
    return { code: "unprocessable_entity", status: 422, message: "The request could not be accepted." };
  }
  return { code: "internal_error", status: 500, message: "The request could not be completed." };
}

/**
 * Protected P5 order/customer/COD seam. It reuses the P3 Access/CSRF/no-store
 * shell and is reachable only through a complete L1 injected composition bundle; the default Worker/runtime expose no P5 workflow.
 */
export function createP5AdminRequestHandler(
  adminConfigInput: AdminSecurityConfigInput,
  workflowConfigInput: P5WorkflowConfigInput,
  dependencies: P5AdminHandlerDependencies,
  options: P5AdminHandlerOptions = {},
): AdminShellRequestHandler {
  return createP5Routes(validateAdminSecurityConfig(adminConfigInput),
    (routes) => createProtectedAdminRequestHandler(adminConfigInput, options.admin ?? {}, routes), workflowConfigInput, dependencies, options);
}

/** Same routes and mutation rules, with explicitly selected request-aware staff identity; never Access fallback. */
export function createRequestAuthenticatedP5AdminRequestHandler(
  config: AdminHostSecurityConfigInput,
  workflowConfigInput: P5WorkflowConfigInput,
  dependencies: P5AdminHandlerDependencies,
  options: Omit<P5AdminHandlerOptions, "admin"> & { readonly admin: RequestAuthenticatedAdminShellOptions },
): AdminShellRequestHandler {
  return createP5Routes(validateAdminHostSecurityConfig(config),
    (routes) => createRequestAuthenticatedAdminRequestHandler(config, options.admin, routes), workflowConfigInput, dependencies, options);
}

function createP5Routes(adminConfig: AdminHostSecurityConfig,
  protect: (routes: AdminRouteRegistrar) => AdminShellRequestHandler,
  workflowConfigInput: P5WorkflowConfigInput,
  dependencies: P5AdminHandlerDependencies, options: Omit<P5AdminHandlerOptions, "admin">,
): AdminShellRequestHandler {
  const workflowConfig = validateP5WorkflowConfig(workflowConfigInput);
  assertP5RouteManifestIsScoped();

  return protect((app) => {
    const mutationError = (context: {
      json: (object: unknown, status: number) => Response;
      get: (key: "requestId") => string;
    }): Response => context.json(
      safeErrorEnvelope("unauthorized", "The request is not authorized.", context.get("requestId")),
      403,
    );
    const operationError = (context: {
      json: (object: unknown, status: number) => Response;
      get: (key: "requestId") => string;
    }, error: unknown): Response => {
      const mapped = mapAdminError(error);
      return context.json(safeErrorEnvelope(mapped.code, mapped.message, context.get("requestId")), mapped.status);
    };
    const actor = (context: { get: (key: "actor") => { actorId: string } | undefined }): { actorId: string } | undefined => context.get("actor");

    app.get("/api/v1/admin/orders", async (context) => {
      try {
        const page = await dependencies.repository.listOrders(
          parseP5BoundedLimit(context.req.query("limit"), 20, workflowConfig.orderListMaxLimit),
          context.req.query("cursor"),
          parseP5Search(context.req.query("query")),
          parseP5OrderStatus(context.req.query("status")),
        );
        return context.json({
          data: { orders: page.items, ...(page.nextCursor === undefined ? {} : { next_cursor: page.nextCursor }) },
          request_id: context.get("requestId"),
        });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/orders/:id", async (context) => {
      try {
        const order = await dependencies.repository.getOrder(requireUuid(context.req.param("id"), "order ID"));
        return context.json({ data: { order }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    const orderMutation = (
      path: "/contact" | "/confirm" | "/complete" | "/cancel" | "/cod/confirm-collected",
      operation: (id: string, input: ReturnType<typeof parseP5ExpectedRevision>, actorId: string, requestId: string) => Promise<unknown>,
      parseOptions: Parameters<typeof parseP5ExpectedRevision>[1] = {},
    ): void => {
      app.post(`/api/v1/admin/orders/:id${path}`, async (context) => {
        if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
          return mutationError(context);
        }
        try {
          const input = parseP5ExpectedRevision(
            await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes, { signal: context.req.raw.signal }),
            parseOptions,
          );
          const identity = actor(context);
          if (identity === undefined) {
            return mutationError(context);
          }
          const order = await operation(
            requireUuid(context.req.param("id"), "order ID"),
            input,
            identity.actorId,
            context.get("requestId"),
          );
          return context.json({ data: { order }, request_id: context.get("requestId") });
        } catch (error) {
          return operationError(context, error);
        }
      });
    };

    orderMutation("/contact", async (id, input, actorId, requestId) => await dependencies.repository.contactOrder(
      id, input.expectedRevision, input.note, { actorId, requestId },
    ));
    orderMutation("/confirm", async (id, input, actorId, requestId) => await dependencies.repository.confirmOrder(
      id, input.expectedRevision, input.note, { actorId, requestId },
    ));
    orderMutation("/complete", async (id, input, actorId, requestId) => await dependencies.repository.completeOrder(
      id, input.expectedRevision, input.note, { actorId, requestId },
    ));
    orderMutation("/cancel", async (id, input, actorId, requestId) => {
      if (input.reason === undefined) {
        throw new P4ValidationError("P5 cancellation reason is required.");
      }
      return await dependencies.repository.cancelOrder(id, input.expectedRevision, input.reason, { actorId, requestId });
    }, { cancellationReasonRequired: true });
    orderMutation("/cod/confirm-collected", async (id, input, actorId, requestId) => await dependencies.repository.confirmCodCollection(
      id, input.expectedRevision, input.note, { actorId, requestId },
    ), { codConfirmationRequired: true });

    app.get("/api/v1/admin/customers", async (context) => {
      try {
        const page = await dependencies.repository.listCustomers(
          parseP5BoundedLimit(context.req.query("limit"), 20, workflowConfig.orderListMaxLimit),
          context.req.query("cursor"),
          parseP5Search(context.req.query("query")),
        );
        return context.json({
          data: { customers: page.items, ...(page.nextCursor === undefined ? {} : { next_cursor: page.nextCursor }) },
          request_id: context.get("requestId"),
        });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/customers/:id", async (context) => {
      try {
        const customer = await dependencies.repository.getCustomer(requireUuid(context.req.param("id"), "customer ID"));
        return context.json({ data: { customer }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/analytics/orders", async (context) => {
      try {
        const from = parseP5Day(context.req.query("from"), "analytics start");
        const to = parseP5Day(context.req.query("to"), "analytics end");
        const days = Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
        if (days < 1 || days > workflowConfig.aggregateMaxDays) {
          throw new P4ValidationError("P5 analytics date range is not permitted.");
        }
        const orderAggregates = await dependencies.repository.aggregateOrders(from, to);
        return context.json({ data: { order_aggregates: orderAggregates }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });
  });
}
