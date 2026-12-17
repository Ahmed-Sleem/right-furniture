/** Opt-in staff command only. Not mounted in a route manifest, Worker or UI. */
import * as z from "zod";
import { safeErrorEnvelope } from "../errors.js";
import type { TelegramReceiptWorkflow } from "../notifications/telegram-receipt.js";
import { createProtectedAdminRequestHandler, type AdminShellOptions, type AdminShellRequestHandler } from "../security/admin-shell.js";
import { validateAdminMutationRequest, validateAdminSecurityConfig, type AdminSecurityConfigInput } from "../security/admin-security.js";
import { validateInput } from "../validation.js";
import { P4ValidationError, readBoundedJsonBody } from "./p4-validation.js";
import { requireUuid } from "./p5-validation.js";
import { mapP6OperationError } from "./p6-admin.js";

const reconciliationSchema = z.object({ expected_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict();

export function createTelegramReceiptAdminRequestHandler(
  configInput: AdminSecurityConfigInput,
  dependencies: { readonly workflow: Pick<TelegramReceiptWorkflow, "reconcileForStaff"> },
  options: AdminShellOptions = {},
): AdminShellRequestHandler {
  const config = validateAdminSecurityConfig(configInput);
  return createProtectedAdminRequestHandler(configInput, options, (app) => {
    app.post("/api/v1/admin/instapay/attempts/:attemptId/reconcile-receipt", async (context) => {
      if (!validateAdminMutationRequest(context.req.raw, config).ok) {
        return context.json(safeErrorEnvelope("unauthorized", "The request is not authorized.", context.get("requestId")), 403);
      }
      try {
        if (new URL(context.req.raw.url).search !== "") throw new P4ValidationError("Unexpected reconciliation query.");
        const attemptId = requireUuid(context.req.param("attemptId"), "payment attempt ID");
        const input = validateInput(reconciliationSchema, await readBoundedJsonBody(context.req.raw, 1024));
        const actor = context.get("actor");
        if (actor?.capability !== "staff") return context.json(safeErrorEnvelope("unauthorized", "The request is not authorized.", context.get("requestId")), 403);
        const result = await dependencies.workflow.reconcileForStaff(attemptId, input.expected_revision,
          { actorId: actor.actorId, requestId: context.get("requestId") });
        return context.json({ data: { payment_state: result.paymentState, revision: result.revision }, request_id: context.get("requestId") });
      } catch (error) {
        const mapped = mapP6OperationError(error);
        return context.json(safeErrorEnvelope(mapped.code, mapped.message, context.get("requestId")), mapped.status);
      }
    });
  });
}
