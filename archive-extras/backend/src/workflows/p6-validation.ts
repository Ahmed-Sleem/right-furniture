import * as z from "zod";

import { validateInput } from "../validation.js";
import { normalizeBoundedPlainText } from "./p4-validation.js";

export const P6_REJECTION_REASON_MAX = 500;

const confirmationSchema = z.object({
  expected_revision: z.number().int().min(0),
  external_match_confirmed: z.literal(true),
}).strict();

const rejectionSchema = z.object({
  expected_revision: z.number().int().min(0),
  rejection_reason: z.string(),
}).strict();

export function parseP6Confirmation(input: unknown): { readonly expectedRevision: number } {
  const parsed = validateInput(confirmationSchema, input);
  return { expectedRevision: parsed.expected_revision };
}

export function parseP6Rejection(input: unknown): { readonly expectedRevision: number; readonly reason: string } {
  const parsed = validateInput(rejectionSchema, input);
  return {
    expectedRevision: parsed.expected_revision,
    reason: normalizeBoundedPlainText(parsed.rejection_reason, 1, P6_REJECTION_REASON_MAX, "InstaPay reconciliation rejection reason"),
  };
}

/** Explicit operator consent, not a public renewal or a claim that a transfer was paid. */
const telegramRecoverySchema = z.object({
  expected_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  reason: z.string(),
  customer_contact_confirmed: z.literal(true),
  duplicate_delivery_acknowledged: z.literal(true),
}).strict();
export function parseTelegramReceiptRecovery(input: unknown): { readonly expectedRevision: number; readonly reason: string } {
  const parsed = validateInput(telegramRecoverySchema, input);
  return { expectedRevision: parsed.expected_revision,
    reason: normalizeBoundedPlainText(parsed.reason, 1, P6_REJECTION_REASON_MAX, "Telegram receipt recovery reason") };
}
