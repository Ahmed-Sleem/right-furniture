/** Browser-safe staff receipt metadata contract only. No customer accounts, files, credentials or mutation authority. */
import * as z from "zod";
import { assertP8Uuid } from "../workspace/p8-contract.js";
import { isP6OrderReference } from "./p6-reference.js";
import { P5_ORDER_HISTORY_LIMIT } from "./p5-order-policy.js";
import { P6_REVIEW_STATES } from "./p6-review.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
export const TELEGRAM_STAFF_RECEIPT_PATH = "/api/v1/admin/instapay/attempts/:attemptId/receipt-recovery";
export const TELEGRAM_STAFF_RECONCILE_PATH = "/api/v1/admin/instapay/attempts/:attemptId/reconcile-receipt";
const id = z.string().refine(value => { try { assertP8Uuid(value, "receipt attempt"); return true; } catch { return false; } });
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const snapshotSchema = z.object({
  attempt_id: id, order_id: id, reference: z.string().refine(isP6OrderReference), revision: integer,
  order_status: z.enum(["new", "contacted", "confirmed", "completed", "cancelled"]), payment_state: z.enum(P6_REVIEW_STATES),
  receipt_recorded: z.boolean(), delivery_complete: z.boolean(), delivery_in_flight: z.boolean(),
  can_reconcile: z.boolean(), can_authorize: z.boolean(), history_truncated: z.boolean(),
  history: z.array(z.object({ type: z.string().min(1).max(128), note: z.string().max(500).nullable(),
    created_at: z.string().max(64).refine(value => parseStrictExplicitOffsetTimestamp(value) !== undefined) }).strict()).max(P5_ORDER_HISTORY_LIMIT),
}).strict().superRefine((row, context) => {
  // Envelope consistency only; every mutation still checks current DB evidence/revision and staff identity.
  if ((row.delivery_complete || row.delivery_in_flight) && !row.receipt_recorded
    || row.can_reconcile && (row.payment_state !== "proof_reserved" || !row.delivery_complete)
    || row.can_authorize && (row.delivery_in_flight || ["completed", "cancelled"].includes(row.order_status)
      || !["awaiting_proof", "proof_reserved", "rejected"].includes(row.payment_state)
      || row.payment_state === "proof_reserved" && row.delivery_complete)
    || row.can_authorize && (row.payment_state === "awaiting_proof" ? row.receipt_recorded
      : row.payment_state === "rejected" ? !row.delivery_complete : !row.receipt_recorded)
    || (row.can_authorize || row.can_reconcile) && row.revision === Number.MAX_SAFE_INTEGER
    || row.can_reconcile && row.can_authorize) context.addIssue({ code: "custom", message: "Inconsistent receipt recovery projection." });
});
export type TelegramStaffReceiptSnapshot = z.infer<typeof snapshotSchema>;
export function parseTelegramStaffReceiptSnapshot(value: unknown, expectedAttemptId: string): TelegramStaffReceiptSnapshot {
  const row = snapshotSchema.parse(value);
  if (row.attempt_id !== expectedAttemptId) throw new Error("Receipt detail does not match the selection.");
  return row;
}
