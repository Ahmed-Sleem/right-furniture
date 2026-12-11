/** Finite protected read projection only; P6 owns review authority and exact filter/cursor rules. */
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
export function adminInstapayAttempt(value: unknown, id: string): AdminInstapayAttempt {
  const attempt = attemptSchema.parse(value);
  if (attempt.attempt_id !== id) throw new Error("The review detail does not match the selection.");
  return attempt;
}
