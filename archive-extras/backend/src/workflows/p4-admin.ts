import { safeErrorEnvelope, type SafeErrorCode } from "../errors.js";
import {
  createProtectedAdminRequestHandler,
  type AdminShellOptions,
  type AdminShellRequestHandler,
} from "../security/admin-shell.js";
import {
  validateAdminMutationRequest,
  validateAdminSecurityConfig,
  type AdminSecurityConfigInput,
} from "../security/admin-security.js";
import { InputValidationError } from "../validation.js";
import { assertP4RouteManifestIsScoped } from "../routes.js";
import { validateP4WorkflowConfig, type P4WorkflowConfigInput } from "./p4-config.js";
import { P4DomainError, type P4WorkflowRepository } from "./p4-repository.js";
import {
  P4ValidationError,
  parseAppointment,
  parseBoundedLimit,
  parseClose,
  parseExpectedRevisionAndOptionalNote,
  parseExportDay,
  parseFollowUp,
  parseSubscriberQuery,
  readBoundedJsonBody,
  requireUuid,
} from "./p4-validation.js";

export interface P4AdminHandlerDependencies {
  readonly repository: P4WorkflowRepository;
}

export interface P4AdminHandlerOptions {
  readonly admin?: AdminShellOptions;
  readonly now?: () => number;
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
  if (error instanceof P4DomainError) {
    if (error.code === "not_found") {
      return { code: "not_found", status: 404, message: "The requested route does not exist." };
    }
    if (error.code === "revision_conflict" || error.code === "idempotency_conflict") {
      return { code: "conflict", status: 409, message: "The request conflicts with a newer record." };
    }
    if (error.code === "export_too_large") {
      return { code: "unprocessable_entity", status: 422, message: "Narrow the export range before downloading." };
    }
    return { code: "unprocessable_entity", status: 422, message: "The request could not be accepted." };
  }
  return { code: "internal_error", status: 500, message: "The request could not be completed." };
}

function csvCell(value: string | number): string {
  const text = String(value);
  const formulaSafe = /^[=+\-@]/u.test(text) ? `'${text}` : text;
  return `"${formulaSafe.replaceAll("\"", "\"\"")}"`;
}

/**
 * Creates the P4 protected workflow seam. It uses the P3 host, Access, CSRF,
 * no-store, and redacted-log pipeline and is reachable only through a complete
 * L1 injected bundle; the default Worker/runtime expose no P4 workflow.
 */
export function createP4AdminRequestHandler(
  adminConfigInput: AdminSecurityConfigInput,
  workflowConfigInput: P4WorkflowConfigInput,
  dependencies: P4AdminHandlerDependencies,
  options: P4AdminHandlerOptions = {},
): AdminShellRequestHandler {
  const adminConfig = validateAdminSecurityConfig(adminConfigInput);
  const workflowConfig = validateP4WorkflowConfig(workflowConfigInput);
  assertP4RouteManifestIsScoped();
  const now = options.now ?? options.admin?.now ?? Date.now;
  const adminOptions = options.admin ?? {};

  return createProtectedAdminRequestHandler(adminConfigInput, adminOptions, (app) => {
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

    app.get("/api/v1/admin/consultations", async (context) => {
      try {
        const page = await dependencies.repository.listConsultations(
          parseBoundedLimit(context.req.query("limit"), 20, 50),
          context.req.query("cursor"),
        );
        return context.json({
          data: {
            consultations: page.items,
            ...(page.nextCursor === undefined ? {} : { next_cursor: page.nextCursor }),
          },
          request_id: context.get("requestId"),
        });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/consultations/:id", async (context) => {
      try {
        const consultation = await dependencies.repository.getConsultation(requireUuid(context.req.param("id"), "consultation ID"));
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/contact", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseExpectedRevisionAndOptionalNote(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes));
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.contactConsultation(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/follow-up", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseFollowUp(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes), now());
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.scheduleFollowUp(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.followUpAt,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/notes", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseExpectedRevisionAndOptionalNote(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes));
        if (input.note === undefined) {
          throw new P4ValidationError("P4 staff note is required.");
        }
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.addConsultationNote(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/appointments", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseAppointment(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes), now());
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.createOrRescheduleAppointment(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.startsAt,
          input.endsAt,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/appointments/:appointmentId/cancel", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseExpectedRevisionAndOptionalNote(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes));
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.cancelAppointment(
          requireUuid(context.req.param("id"), "consultation ID"),
          requireUuid(context.req.param("appointmentId"), "appointment ID"),
          input.expectedRevision,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/complete", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseExpectedRevisionAndOptionalNote(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes));
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.completeConsultation(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.post("/api/v1/admin/consultations/:id/close", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, adminConfig).ok) {
        return mutationError(context);
      }
      try {
        const input = parseClose(await readBoundedJsonBody(context.req.raw, workflowConfig.publicBodyLimitBytes));
        const actor = context.get("actor");
        if (actor === undefined) {
          return mutationError(context);
        }
        const consultation = await dependencies.repository.closeConsultation(
          requireUuid(context.req.param("id"), "consultation ID"),
          input.expectedRevision,
          input.outcome,
          input.note,
          { actorId: actor.actorId, requestId: context.get("requestId") },
        );
        return context.json({ data: { consultation }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/subscribers", async (context) => {
      try {
        const page = await dependencies.repository.searchSubscribers(
          parseSubscriberQuery(context.req.query("query")),
          parseBoundedLimit(context.req.query("limit"), 20, 50),
          context.req.query("cursor"),
        );
        return context.json({
          data: {
            subscribers: page.items,
            ...(page.nextCursor === undefined ? {} : { next_cursor: page.nextCursor }),
          },
          request_id: context.get("requestId"),
        });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/analytics/workflows", async (context) => {
      try {
        const from = parseExportDay(context.req.query("from"), "analytics start");
        const to = parseExportDay(context.req.query("to"), "analytics end");
        const dayCount = Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
        if (dayCount < 1 || dayCount > workflowConfig.subscriberExportMaxDays) {
          throw new P4ValidationError("P4 analytics date range is not permitted.");
        }
        const aggregates = await dependencies.repository.aggregateWorkflow(from, to);
        return context.json({ data: { aggregates }, request_id: context.get("requestId") });
      } catch (error) {
        return operationError(context, error);
      }
    });

    app.get("/api/v1/admin/subscribers/export.csv", async (context) => {
      try {
        const from = parseExportDay(context.req.query("from"), "export start");
        const to = parseExportDay(context.req.query("to"), "export end");
        const dayCount = Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
        if (dayCount < 1 || dayCount > workflowConfig.subscriberExportMaxDays) {
          throw new P4ValidationError("P4 subscriber export date range is not permitted.");
        }
        const source = context.req.query("source");
        if (source !== undefined && !workflowConfig.allowedSubscriberSources.has(source)) {
          throw new P4ValidationError("P4 subscriber export source is not recognized.");
        }
        const subscribers = await dependencies.repository.exportSubscribers(from, to, source);
        const csv = [
          "primary_mobile_e164,first_submitted_at,last_submitted_at,submit_count,source,displayed_copy_version",
          ...subscribers.map((subscriber) => [
            subscriber.primaryMobile,
            subscriber.firstSubmittedAt,
            subscriber.lastSubmittedAt,
            subscriber.submitCount,
            subscriber.source,
            subscriber.displayedCopyVersion,
          ].map(csvCell).join(",")),
        ].join("\r\n");
        return context.body(csv, 200, {
          "Content-Disposition": "attachment; filename=\"right-furniture-subscribers.csv\"",
          "Content-Type": "text/csv; charset=utf-8",
        });
      } catch (error) {
        return operationError(context, error);
      }
    });
  });
}
