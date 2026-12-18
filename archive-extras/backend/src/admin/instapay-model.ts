/** Finite protected display/action projection; P6 owns review authority and exact filter/cursor rules. */
import { parseP6Confirmation, parseP6Rejection } from "../workflows/p6-validation.js";
import { assertP8ExpectedRevision, type P8AdminCommand } from "../workspace/p8-contract.js";
import * as z from "zod";
import { decodeP6ReviewCursor, isP6ReviewCode, isP6ReviewTimestamp, parseP6ReviewInput, P6_REVIEW_STATES, type P6ReviewInput } from "../workflows/p6-review.js";
import { adminNonnegativeInteger, adminRecordId, ADMIN_RECORD_PAGE_SIZE, summarySchema } from "./orders-model.js";

export type AdminInstapayFilter = Pick<P6ReviewInput, "state" | "code">;
export function adminInstapayFilter(state?: string, code = ""): AdminInstapayFilter {
  const parsed = parseP6ReviewInput({ ...(state === undefined ? {} : { state }), ...(code === "" ? {} : { code }) });
  return { state: parsed.state, ...(parsed.code === undefined ? {} : { code: parsed.code }) };
}
const attemptSchema = z.object({
  attempt_id: adminRecordId, order_id: adminRecordId, reference: summarySchema.shape.reference,
  order_status: summarySchema.shape.status, revision: summarySchema.shape.revision,
  transfer_code: z.string().refine(isP6ReviewCode).nullable(), expected_amount_piastres: adminNonnegativeInteger,
  currency: z.literal("EGP"), payment_state: z.enum(P6_REVIEW_STATES),
  created_at: z.string().refine(isP6ReviewTimestamp),
  has_proof: z.boolean(),
});
export type AdminInstapayAction = "instapay_confirm" | "instapay_reject";
export function isAdminInstapayAction(kind: string): kind is AdminInstapayAction { return kind === "instapay_confirm" || kind === "instapay_reject"; }
export interface AdminInstapayDetail extends AdminInstapayAttempt { readonly allowedActions: readonly AdminInstapayAction[] }
export type AdminInstapayAttempt = z.infer<typeof attemptSchema>;
export interface AdminInstapayPage { readonly attempts: readonly AdminInstapayAttempt[]; readonly nextCursor?: string }

/** P6 puts continuation at envelope level, unlike the P5 list data object. Never normalize timestamps/codes. */
export function adminInstapayPage(value: unknown, nextCursor: string | undefined, filter: AdminInstapayFilter): AdminInstapayPage {
  const attempts = z.array(attemptSchema).max(ADMIN_RECORD_PAGE_SIZE).parse(value);
  const query = parseP6ReviewInput({ ...filter, limit: ADMIN_RECORD_PAGE_SIZE, ...(nextCursor === undefined ? {} : { cursor: nextCursor }) });
  decodeP6ReviewCursor(query);
  if (attempts.length === 0 && nextCursor !== undefined) throw new Error("An empty review page cannot continue.");
  return { attempts, ...(nextCursor === undefined ? {} : { nextCursor }) };
}
export function adminInstapayAttempt(value: unknown, id: string): AdminInstapayDetail {
  const attempt = attemptSchema.parse(value);
  const flags = z.object({ can_confirm: z.boolean(), can_reject: z.boolean() }).parse(value);
  if (attempt.attempt_id !== id) throw new Error("The review detail does not match the selection.");
  const allowedActions: AdminInstapayAction[] = [];
  if (flags.can_confirm) allowedActions.push("instapay_confirm");
  if (flags.can_reject) allowedActions.push("instapay_reject");
  return { ...attempt, allowedActions };
}

/** Explicit checked intent only, never a browser payment authority; P6/P8 validate again server-side. */
export function adminInstapayCommand(attempt: AdminInstapayDetail, kind: AdminInstapayAction, value: string, confirmed: boolean): P8AdminCommand {
  if (!confirmed || !attempt.allowedActions.includes(kind)) throw new Error("Review and acknowledge an available decision first.");
  assertP8ExpectedRevision(attempt.revision);
  if (kind === "instapay_confirm") {
    if (attempt.transfer_code === null) throw new Error("A missing transfer code cannot be confirmed.");
    const parsed = parseP6Confirmation({
      expected_revision: attempt.revision, external_match_confirmed: confirmed,
      transfer_code: attempt.transfer_code, amount_piastres: attempt.expected_amount_piastres,
    });
    return {
      kind, attemptId: attempt.attempt_id, expectedRevision: parsed.expectedRevision, externalMatchConfirmed: true,
      transferCode: parsed.transferCode, amountPiastres: parsed.amountPiastres,
    };
  }
  const parsed = parseP6Rejection({ expected_revision: attempt.revision, rejection_reason: value });
  return { kind, attemptId: attempt.attempt_id, expectedRevision: parsed.expectedRevision, reason: parsed.reason };
}
