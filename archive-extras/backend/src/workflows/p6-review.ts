/** Protected reconciliation query, cursor, eligibility and response contract; no public lookup authority. */
import * as z from "zod";
import { validateInput } from "../validation.js";
import { P4ValidationError } from "./p4-validation.js";
import { requireUuid } from "./p5-validation.js";
import type { P5OrderStatus } from "./p5-repository.js";

export const P6_REVIEW_STATES = ["awaiting_proof", "proof_reserved", "awaiting_manual_check", "paid", "rejected"] as const;
export type P6ReviewState = typeof P6_REVIEW_STATES[number];
export const P6_REVIEW_MAX_LIMIT = 50;
const stateSchema = z.enum([...P6_REVIEW_STATES, "all"]);
export const P6_REVIEW_CODE_MAX = 128;
const codeSchema = z.string().min(1).max(P6_REVIEW_CODE_MAX).regex(/^[!-~]+$/u);
const cursorText = z.string().min(1).max(768).regex(/^[A-Za-z0-9_-]+$/u);
const inputSchema = z.object({
  limit: z.number().int().min(1).max(P6_REVIEW_MAX_LIMIT).default(20),
  state: stateSchema.default("awaiting_manual_check"),
  code: codeSchema.optional(), cursor: cursorText.optional(),
}).strict();
export type P6ReviewInput = z.infer<typeof inputSchema>;

export interface P6ReviewSummary {
  readonly attemptId: string;
  readonly orderId: string;
  readonly reference: string;
  readonly orderStatus: P5OrderStatus;
  readonly revision: number;
  readonly transferCode: string | null;
  readonly expectedAmountPiastres: number;
  readonly currency: "EGP";
  readonly paymentState: P6ReviewState;
  readonly createdAt: string;
  readonly hasProof: boolean;
  readonly telegramReceiptForwarded?: boolean;
  readonly canConfirm: boolean;
  readonly canReject: boolean;
}

export function isP6ReviewCode(value: unknown): value is string { return codeSchema.safeParse(value).success; }

export function parseP6ReviewInput(input: unknown): P6ReviewInput { return validateInput(inputSchema, input); }

export function parseP6ReviewQuery(params: URLSearchParams): P6ReviewInput {
  for (const name of params.keys()) {
    if (!["limit", "state", "code", "cursor"].includes(name) || params.getAll(name).length !== 1) throw new P4ValidationError("P6 review query is invalid.");
  }
  const limit = params.get("limit");
  if (limit !== null && !/^\d{1,2}$/u.test(limit)) throw new P4ValidationError("P6 review limit is invalid.");
  return parseP6ReviewInput({
    ...(limit === null ? {} : { limit: Number(limit) }),
    ...(params.has("state") ? { state: params.get("state") } : {}),
    ...(params.has("code") ? { code: params.get("code") } : {}),
    ...(params.has("cursor") ? { cursor: params.get("cursor") } : {}),
  });
}

const reviewTimestampSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u).refine((value) => {
  try { return new Date(value).toISOString() === `${value.slice(0, 23)}Z`; } catch { return false; }
});
export function isP6ReviewTimestamp(value: string): boolean { return reviewTimestampSchema.safeParse(value).success; }
const cursorSchema = z.object({
  at: reviewTimestampSchema,
  id: z.string(), state: stateSchema, code: codeSchema.nullable(),
}).strict();
type ReviewCursor = z.infer<typeof cursorSchema>;

export function encodeP6ReviewCursor(cursor: ReviewCursor): string {
  return btoa(JSON.stringify({ at: cursor.at, id: cursor.id, state: cursor.state, code: cursor.code }))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function decodeP6ReviewCursor(input: P6ReviewInput): ReviewCursor | undefined {
  if (input.cursor === undefined) return undefined;
  try {
    const encoded = input.cursor.replaceAll("-", "+").replaceAll("_", "/");
    const cursor = validateInput(cursorSchema, JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="))));
    if (requireUuid(cursor.id, "review cursor") !== cursor.id
      || cursor.state !== input.state || cursor.code !== (input.code ?? null)
      || encodeP6ReviewCursor(cursor) !== input.cursor) throw new Error("invalid cursor");
    return cursor;
  } catch { throw new P4ValidationError("P6 review cursor is invalid."); }
}

/** Evidence sources stay distinct: a forwarded receipt is NOT a private proof object. */
export function p6ReceiptEvidence(mode: string, hasPrivateProof: boolean, telegramForwarded: boolean): boolean {
  return mode === "private" ? hasPrivateProof : mode === "telegram" && telegramForwarded && !hasPrivateProof;
}

/** One eligibility rule shared by protected projections and the existing atomic review mutation. */
export function p6ReviewEligibility(attemptState: string, orderState: string, hasReviewEvidence: boolean, code: string | null) {
  const canReject = attemptState === "awaiting_manual_check" && orderState === "awaiting_manual_check" && hasReviewEvidence;
  return { canConfirm: canReject && code !== null && code.length > 0, canReject };
}

/** Deliberate protected response allowlist. No contact/snapshot/capability/storage data belongs here. */
export function projectP6Review(summary: P6ReviewSummary) {
  return {
    attempt_id: summary.attemptId, order_id: summary.orderId, reference: summary.reference,
    order_status: summary.orderStatus, revision: summary.revision, transfer_code: summary.transferCode,
    expected_amount_piastres: summary.expectedAmountPiastres, currency: summary.currency,
    payment_state: summary.paymentState, created_at: summary.createdAt, has_proof: summary.hasProof,
    ...(summary.telegramReceiptForwarded === undefined ? {} : { telegram_receipt_forwarded: summary.telegramReceiptForwarded }),
    can_confirm: summary.canConfirm, can_reject: summary.canReject,
  };
}
