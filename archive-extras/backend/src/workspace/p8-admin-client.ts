import { TELEGRAM_STAFF_RECEIPT_PATH, TELEGRAM_STAFF_RECONCILE_PATH } from "../workflows/telegram-receipt-staff-contract.js";
import { TELEGRAM_HANDOFF_APPROVAL_PATH, isTelegramHandoffCode } from "../workflows/telegram-handoff-contract.js";
import { parseTelegramReceiptRecovery, parseTelegramReceiptReconciliation } from "../workflows/p6-validation.js";
import { P6_PROOF_MEDIA_TYPES } from "../workflows/p6-image.js";
import { ADMIN_CSRF_HEADER, isAdminCsrfToken } from "../security/admin-contract.js";
import { parseP6ReviewInput, decodeP6ReviewCursor } from "../workflows/p6-review.js";
import { parseP6Confirmation, parseP6Rejection } from "../workflows/p6-validation.js";
import {
  assertP8ExpectedRevision,
  assertP8IsoDay,
  assertP8OffsetTimestamp,
  assertP8Pagination,
  assertP8RelativeApiPath,
  assertP8Source,
  assertP8Uuid,
  type P8AdminCommand,
  type P8AdminRead,
  type P8HttpRequest,
  type P8HttpResponse,
  type P8SameOriginTransport,
} from "./p8-contract.js";

export interface P8AdminClientOptions {
  readonly csrfToken: string;
}

function mutation(path: string, body: Readonly<Record<string, unknown>>, csrfToken: string): P8HttpRequest {
  assertP8RelativeApiPath(path);
  if (!isAdminCsrfToken(csrfToken)) throw new Error("P8 CSRF token has an invalid local shape.");
  return { method: "POST", path, headers: { "Content-Type": "application/json", [ADMIN_CSRF_HEADER]: csrfToken }, body };
}

function safePlainText(value: string, maximum: number, label: string): string {
  const normalized = value.normalize("NFC").trim();
  if (normalized.length < 1 || normalized.length > maximum || /[\u0000-\u001F\u007F<>]/u.test(normalized)) throw new Error(`P8 ${label} must be bounded plain text.`);
  return normalized;
}

function safeOptionalNote(note: string | undefined, maximum = 1000): Readonly<Record<string, string>> {
  return note === undefined ? {} : { note: safePlainText(note, maximum, "note") };
}

function read(path: string, extraHeaders: Readonly<Record<string, string>> = {}): P8HttpRequest {
  assertP8RelativeApiPath(path);
  return { method: "GET", path, headers: { "Cache-Control": "no-store", ...extraHeaders } };
}

function queryPath(basePath: string, values: Readonly<Record<string, string | number | undefined>>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) query.set(key, String(value));
  }
  return `${basePath}${query.size === 0 ? "" : `?${query.toString()}`}`;
}

function safeSearch(value: string | undefined, minimum: number): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.normalize("NFC").trim();
  if (normalized.length < minimum || normalized.length > 80 || /[\u0000-\u001F\u007F<>]/u.test(normalized)) throw new Error("P8 protected search is not valid.");
  return normalized;
}

/** The local P4/P5 synthetic configurations cap exports and aggregate reads at 31 calendar days. */
export const P8_CURRENT_DATE_RANGE_MAX_DAYS = 31;
export function assertP8CurrentDateRange(from: string, to: string, label: string): void {
  assertP8IsoDay(from, `${label} start`);
  assertP8IsoDay(to, `${label} end`);
  const days = Math.floor((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000) + 1;
  if (days < 1 || days > P8_CURRENT_DATE_RANGE_MAX_DAYS) throw new Error(`P8 ${label} must span one through ${P8_CURRENT_DATE_RANGE_MAX_DAYS} calendar days.`);
}

/** Maps only exact protected read contracts; raw arbitrary admin paths are intentionally unavailable. */
export function p8AdminReadRequest(command: P8AdminRead): P8HttpRequest {
  switch (command.kind) {
    case "instapay_receipt_recovery":
      assertP8Uuid(command.attemptId, "payment attempt ID");
      return read(TELEGRAM_STAFF_RECEIPT_PATH.replace(":attemptId", command.attemptId));
    case "instapay_attempts": {
      const { kind: _kind, ...raw } = command;
      const query = parseP6ReviewInput(raw);
      decodeP6ReviewCursor(query);
      return read(queryPath("/api/v1/admin/instapay/attempts", query));
    }
    case "instapay_attempt":
      assertP8Uuid(command.attemptId, "payment attempt ID");
      return read(`/api/v1/admin/instapay/attempts/${command.attemptId}`);
    case "orders":
      assertP8Pagination(command.limit, command.cursor, 50);
      return read(queryPath("/api/v1/admin/orders", { limit: command.limit, cursor: command.cursor, query: safeSearch(command.query, 2), status: command.status }));
    case "order":
      assertP8Uuid(command.orderId, "order ID");
      return read(`/api/v1/admin/orders/${command.orderId}`);
    case "customers":
      assertP8Pagination(command.limit, command.cursor, 50);
      return read(queryPath("/api/v1/admin/customers", { limit: command.limit, cursor: command.cursor, query: safeSearch(command.query, 2) }));
    case "customer":
      assertP8Uuid(command.customerId, "customer ID");
      return read(`/api/v1/admin/customers/${command.customerId}`);
    case "consultations":
      assertP8Pagination(command.limit, command.cursor, 50);
      return read(queryPath("/api/v1/admin/consultations", { limit: command.limit, cursor: command.cursor }));
    case "consultation":
      assertP8Uuid(command.consultationId, "consultation ID");
      return read(`/api/v1/admin/consultations/${command.consultationId}`);
    case "subscribers": {
      assertP8Pagination(command.limit, command.cursor, 50);
      const query = command.query === undefined ? undefined : command.query.replace(/[^0-9٠-٩]/gu, "");
      if (query !== undefined && (query.length < 3 || query.length > 12)) throw new Error("P8 subscriber search must contain three through twelve digits.");
      return read(queryPath("/api/v1/admin/subscribers", { limit: command.limit, cursor: command.cursor, query }));
    }
    case "subscriber_csv":
      assertP8CurrentDateRange(command.from, command.to, "subscriber export");
      if (command.source !== undefined) assertP8Source(command.source);
      return read(queryPath("/api/v1/admin/subscribers/export.csv", { from: command.from, to: command.to, source: command.source }), { Accept: "text/csv" });
    case "order_analytics":
      assertP8CurrentDateRange(command.from, command.to, "order analytics");
      return read(queryPath("/api/v1/admin/analytics/orders", { from: command.from, to: command.to }));
    case "workflow_analytics":
      assertP8CurrentDateRange(command.from, command.to, "workflow analytics");
      return read(queryPath("/api/v1/admin/analytics/workflows", { from: command.from, to: command.to }));
  }
}

/**
 * Maps only established protected workflow commands to relative API requests.
 * There is intentionally no card paid/refund/void command, payment setting, or
 * browser command that changes a status outside the underlying P4–P6 schemas.
 */
export function p8AdminCommandRequest(command: P8AdminCommand, options: P8AdminClientOptions): P8HttpRequest {
  const revision = command.expectedRevision;
  assertP8ExpectedRevision(revision);
  switch (command.kind) {
    case "instapay_reconcile_receipt":
      assertP8Uuid(command.attemptId, "payment attempt ID");
      return mutation(TELEGRAM_STAFF_RECONCILE_PATH.replace(":attemptId", command.attemptId), parseTelegramReceiptReconciliation({ expected_revision: revision }), options.csrfToken);
    case "instapay_authorize_receipt_recovery": {
      assertP8Uuid(command.attemptId, "payment attempt ID");
      if (!isTelegramHandoffCode(command.supportCode)) throw new Error("Invalid support code.");
      const body = { expected_revision: revision, reason: command.reason, customer_contact_confirmed: command.customerContactConfirmed, duplicate_delivery_acknowledged: command.duplicateDeliveryAcknowledged };
      const parsed = parseTelegramReceiptRecovery(body);
      return mutation(TELEGRAM_HANDOFF_APPROVAL_PATH.replace(":attemptId", command.attemptId), { ...body, reason: parsed.reason, support_code: command.supportCode }, options.csrfToken);
    }
    case "order_contact": case "order_confirm": case "order_complete": {
      assertP8Uuid(command.orderId, "order ID");
      const suffix = command.kind.replace("order_", "");
      return mutation(`/api/v1/admin/orders/${command.orderId}/${suffix}`, { expected_revision: revision, ...safeOptionalNote(command.note) }, options.csrfToken);
    }
    case "order_cancel":
      assertP8Uuid(command.orderId, "order ID");
      return mutation(`/api/v1/admin/orders/${command.orderId}/cancel`, { expected_revision: revision, reason: safePlainText(command.reason, 500, "cancellation reason") }, options.csrfToken);
    case "cod_confirm_collected":
      assertP8Uuid(command.orderId, "order ID");
      return mutation(`/api/v1/admin/orders/${command.orderId}/cod/confirm-collected`, { expected_revision: revision, collection_confirmed: true, ...safeOptionalNote(command.note) }, options.csrfToken);
    case "instapay_confirm": {
      assertP8Uuid(command.attemptId, "payment attempt ID");
      const body = { expected_revision: revision, external_match_confirmed: command.externalMatchConfirmed,transfer_code:command.transferCode,amount_piastres:command.amountPiastres };
      parseP6Confirmation(body);
      return mutation(`/api/v1/admin/instapay/attempts/${command.attemptId}/confirm`, body, options.csrfToken);
    }
    case "instapay_reject": {
      assertP8Uuid(command.attemptId, "payment attempt ID");
      const parsed = parseP6Rejection({ expected_revision: revision, rejection_reason: command.reason });
      return mutation(`/api/v1/admin/instapay/attempts/${command.attemptId}/reject`, { expected_revision: parsed.expectedRevision, rejection_reason: parsed.reason }, options.csrfToken);
    }
    case "consultation_contact": case "consultation_complete": {
      assertP8Uuid(command.consultationId, "consultation ID");
      const suffix = command.kind.replace("consultation_", "");
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/${suffix}`, { expected_revision: revision, ...safeOptionalNote(command.note) }, options.csrfToken);
    }
    case "consultation_note":
      assertP8Uuid(command.consultationId, "consultation ID");
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/notes`, { expected_revision: revision, ...safeOptionalNote(command.note) }, options.csrfToken);
    case "consultation_follow_up":
      assertP8Uuid(command.consultationId, "consultation ID");
      assertP8OffsetTimestamp(command.followUpAt, "follow-up time");
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/follow-up`, { expected_revision: revision, follow_up_at: command.followUpAt, ...safeOptionalNote(command.note) }, options.csrfToken);
    case "consultation_appointment":
      assertP8Uuid(command.consultationId, "consultation ID");
      assertP8OffsetTimestamp(command.startsAt, "appointment start");
      if (command.endsAt !== undefined) {
        assertP8OffsetTimestamp(command.endsAt, "appointment end");
        if (new Date(command.endsAt).getTime() <= new Date(command.startsAt).getTime()) throw new Error("P8 appointment end must follow its start.");
      }
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/appointments`, { expected_revision: revision, starts_at: command.startsAt, time_zone: "Africa/Cairo", ...(command.endsAt === undefined ? {} : { ends_at: command.endsAt }), ...safeOptionalNote(command.note) }, options.csrfToken);
    case "consultation_cancel_appointment":
      assertP8Uuid(command.consultationId, "consultation ID");
      assertP8Uuid(command.appointmentId, "appointment ID");
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/appointments/${command.appointmentId}/cancel`, { expected_revision: revision, ...safeOptionalNote(command.note) }, options.csrfToken);
    case "consultation_close":
      assertP8Uuid(command.consultationId, "consultation ID");
      return mutation(`/api/v1/admin/consultations/${command.consultationId}/close`, { expected_revision: revision, outcome: command.outcome, ...safeOptionalNote(command.note) }, options.csrfToken);
  }
}

/** Exact protected binary intent shared by the contract client and native transport. */
export function p8AdminPrivateProofRequest(attemptId: string): P8HttpRequest {
  assertP8Uuid(attemptId, "payment attempt ID");
  return read(`/api/v1/admin/instapay/attempts/${attemptId}/proof`, { Accept: P6_PROOF_MEDIA_TYPES.join(", ") });
}

export class P8AdminClient {
  public constructor(private readonly transport: P8SameOriginTransport, private readonly options: P8AdminClientOptions) {}

  public async read(command: P8AdminRead): Promise<P8HttpResponse> {
    return await this.transport.send(p8AdminReadRequest(command));
  }

  public async command(command: P8AdminCommand): Promise<P8HttpResponse> {
    return await this.transport.send(p8AdminCommandRequest(command, this.options));
  }

  /** Private proof bytes are never cached or persisted by this contract; this only asks the protected path. */
  public async requestPrivateProof(attemptId: string): Promise<P8HttpResponse> {
    return await this.transport.send(p8AdminPrivateProofRequest(attemptId));
  }
}
