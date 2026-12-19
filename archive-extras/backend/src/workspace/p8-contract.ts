import type { SafeErrorCode } from "../errors.js";
import type { P6ReviewInput } from "../workflows/p6-review.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";

/** P8 is a pure UI contract; it does not own authorization or money. */
export const P8_WORKSPACE_VIEWS = ["orders", "customers", "consultations", "subscribers", "analytics", "instapay"] as const;
export type P8WorkspaceView = typeof P8_WORKSPACE_VIEWS[number];
export type P8LoadState = "loading" | "ready" | "empty" | "error" | "conflict" | "denied";

/** These values are display-only server facts; P8 exposes no payment-state mutation command. */
export const P8_READ_ONLY_PAYMENT_STATES = [
  "pay_on_delivery",
  "awaiting_proof",
  "proof_reserved",
  "awaiting_manual_check",
  "paid",
  "rejected",
  "gateway_initializing",
  "awaiting_gateway",
  "gateway_unknown",
  "failed",
  "expired",
  "voided",
  "refunded",
] as const;
export type P8ReadOnlyPaymentState = typeof P8_READ_ONLY_PAYMENT_STATES[number];

export type P8SafeProblemCode = SafeErrorCode;

export interface P8SafeProblem {
  readonly code: P8SafeProblemCode;
  readonly requestId: string;
}

/** `data` is the safe API envelope's already-unwrapped `data` value, never raw proof bytes. */
export interface P8HttpResponse {
  readonly status: number;
  readonly data?: unknown;
  readonly nextCursor?: string;
  readonly problem?: P8SafeProblem;
}

export interface P8HttpRequest {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Readonly<Record<string, unknown>> | FormData;
}

/** Pure request seam; native staff/checkout codecs share browser/http.ts, never put IO in this contract. */
export interface P8SameOriginTransport {
  send(request: P8HttpRequest): Promise<P8HttpResponse>;
}

type P8OptionalNote = { readonly note?: string };

export type P8AdminCommand =
  | { readonly kind: "instapay_reconcile_receipt"; readonly attemptId: string; readonly expectedRevision: number }
  | { readonly kind: "instapay_authorize_receipt_recovery"; readonly attemptId: string; readonly expectedRevision: number; readonly supportCode: string; readonly reason: string; readonly customerContactConfirmed: true; readonly duplicateDeliveryAcknowledged: true }
  | ({ readonly kind: "order_contact" | "order_confirm" | "order_complete"; readonly orderId: string; readonly expectedRevision: number } & P8OptionalNote)
  | { readonly kind: "order_cancel"; readonly orderId: string; readonly expectedRevision: number; readonly reason: string }
  | ({ readonly kind: "cod_confirm_collected"; readonly orderId: string; readonly expectedRevision: number } & P8OptionalNote)
  | { readonly kind: "instapay_confirm"; readonly attemptId: string; readonly expectedRevision: number; readonly externalMatchConfirmed: true;readonly transferCode:string;readonly amountPiastres:number }
  | { readonly kind: "instapay_reject"; readonly attemptId: string; readonly expectedRevision: number; readonly reason: string }
  | ({ readonly kind: "consultation_contact" | "consultation_complete"; readonly consultationId: string; readonly expectedRevision: number } & P8OptionalNote)
  | { readonly kind: "consultation_note"; readonly consultationId: string; readonly expectedRevision: number; readonly note: string }
  | ({ readonly kind: "consultation_follow_up"; readonly consultationId: string; readonly expectedRevision: number; readonly followUpAt: string } & P8OptionalNote)
  | ({ readonly kind: "consultation_appointment"; readonly consultationId: string; readonly expectedRevision: number; readonly startsAt: string; readonly endsAt?: string } & P8OptionalNote)
  | ({ readonly kind: "consultation_cancel_appointment"; readonly consultationId: string; readonly appointmentId: string; readonly expectedRevision: number } & P8OptionalNote)
  | ({ readonly kind: "consultation_close"; readonly consultationId: string; readonly expectedRevision: number; readonly outcome: "won" | "lost" } & P8OptionalNote);

export type P8AdminRead =
  | { readonly kind: "instapay_receipt_recovery"; readonly attemptId: string }
  | ({ readonly kind: "instapay_attempts" } & Partial<P6ReviewInput>)
  | { readonly kind: "instapay_attempt"; readonly attemptId: string }
  | { readonly kind: "orders"; readonly limit?: number; readonly cursor?: string; readonly query?: string; readonly status?: "new" | "contacted" | "confirmed" | "completed" | "cancelled" }
  | { readonly kind: "order"; readonly orderId: string }
  | { readonly kind: "customers"; readonly limit?: number; readonly cursor?: string; readonly query?: string }
  | { readonly kind: "customer"; readonly customerId: string }
  | { readonly kind: "consultations"; readonly limit?: number; readonly cursor?: string }
  | { readonly kind: "consultation"; readonly consultationId: string }
  | { readonly kind: "subscribers"; readonly limit?: number; readonly cursor?: string; readonly query?: string }
  | { readonly kind: "subscriber_csv"; readonly from: string; readonly to: string; readonly source?: string }
  | { readonly kind: "order_analytics"; readonly from: string; readonly to: string }
  | { readonly kind: "workflow_analytics"; readonly from: string; readonly to: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SAFE_CURSOR = /^[A-Za-z0-9_-]{16,512}$/u;
const SAFE_SOURCE = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;

export function assertP8Uuid(value: string, label: string): void {
  if (!UUID.test(value)) throw new Error(`P8 ${label} must be an opaque UUID.`);
}

export function assertP8ExpectedRevision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("P8 expected revision must be a non-negative integer.");
}

/** Allows only a bounded, encoded same-origin API path; no host, fragment, traversal, or protocol is valid. */
export function assertP8RelativeApiPath(path: string): void {
  if (!/^\/api\/v1\/(?:admin|public)\/[A-Za-z0-9_./-]{1,512}(?:\?[A-Za-z0-9_.~%=&+\-]{1,1536})?$/u.test(path) || path.includes("//") || path.includes("..") || path.includes("://") || path.includes("#")) {
    throw new Error("P8 API paths must be bounded same-origin relative API paths.");
  }
}

export function assertP8Pagination(limit: number | undefined, cursor: string | undefined, maximum: number): void {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > maximum)) throw new Error("P8 list limit is outside the server's bounded range.");
  if (cursor !== undefined && !SAFE_CURSOR.test(cursor)) throw new Error("P8 cursor has an invalid local shape.");
}

export function assertP8IsoDay(value: string, label: string): void {
  if (!ISO_DAY.test(value) || Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()) || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw new Error(`P8 ${label} must be an ISO calendar day.`);
  }
}

export function assertP8Source(value: string): void {
  if (!SAFE_SOURCE.test(value)) throw new Error("P8 subscriber export source has an invalid local shape.");
}

export function assertP8OffsetTimestamp(value: string, label: string): void {
  if (value.length < 20 || value.length > 64 || parseStrictExplicitOffsetTimestamp(value) === undefined) {
    throw new Error(`P8 ${label} must be a bounded calendar-valid timestamp with an explicit offset.`);
  }
}

export function p8SafeProblem(response: P8HttpResponse): P8SafeProblem | undefined {
  return response.status >= 200 && response.status < 300 ? undefined : response.problem;
}
