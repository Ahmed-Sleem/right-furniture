import * as z from "zod";

import { validateInput } from "../validation.js";
import { isP6ReviewCode } from "./p6-review.js";
import { normalizeBoundedPlainText } from "./p4-validation.js";

export const P6_REJECTION_REASON_MAX = 500;

const confirmationSchema = z.object({
  expected_revision: z.number().int().min(0),
  external_match_confirmed: z.literal(true),
  transfer_code:z.string().refine(isP6ReviewCode),
  amount_piastres:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
}).strict();

const rejectionSchema = z.object({
  expected_revision: z.number().int().min(0),
  rejection_reason: z.string(),
}).strict();

export interface P6ExternalMatch { readonly externalMatchConfirmed:true;readonly transferCode:string;readonly amountPiastres:number }
/** Native historical aliases remain accepted by the internal command port; HTTP has one strict snake-case shape. */
export function parseP6ExternalMatch(input:unknown):P6ExternalMatch {
  if(input===null || typeof input!=="object" || Array.isArray(input)) throw new Error("Invalid external match.");
  const value=input as Record<string,unknown>;
  const confirmations=[value.externalMatchConfirmed,value.external_match_confirmed].filter(v=>v!==undefined);
  const codes=[value.transferCode,value.transfer_code].filter(v=>v!==undefined),amounts=[value.amountPiastres,value.amount_piastres].filter(v=>v!==undefined);
  if(!confirmations.length||confirmations.some(v=>v!==true)||!codes.length||codes.some(v=>!isP6ReviewCode(v))||!codes.every(v=>v===codes[0])
    ||!amounts.length||amounts.some(v=>typeof v!=="number"||!Number.isSafeInteger(v)||v<=0)||!amounts.every(v=>v===amounts[0]))throw new Error("Invalid external match.");
  return {externalMatchConfirmed:true,transferCode:codes[0] as string,amountPiastres:amounts[0] as number};
}
export function parseP6Confirmation(input: unknown): { readonly expectedRevision: number;readonly match:P6ExternalMatch } {
  const parsed = validateInput(confirmationSchema, input);
  return { expectedRevision: parsed.expected_revision,match:parseP6ExternalMatch(parsed) };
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

/** Shared bounded reconciliation intent; no renewal or payment confirmation. */
const receiptReconciliationSchema = z.object({ expected_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict();
export function parseTelegramReceiptReconciliation(input: unknown): { readonly expected_revision: number } { return validateInput(receiptReconciliationSchema, input); }
