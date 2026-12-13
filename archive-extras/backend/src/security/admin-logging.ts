import type { AdminIdentity } from "./admin-security.js";

export type AdminLogErrorCategory = "access_denied" | "unexpected_host" | "internal_error";
export type SafeAuditOutcome = "accepted" | "rejected" | "no_op";

const SAFE_AUDIT_TOKEN_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;

export interface SafeAdminRequestLogRecord {
  readonly requestId: string;
  readonly route: string;
  readonly method: string;
  readonly status: number;
  readonly durationMs: number;
  readonly actorId?: string;
  readonly errorCategory?: AdminLogErrorCategory;
}

export interface SafeAdminAuditLogRecord {
  readonly requestId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly outcome: SafeAuditOutcome;
}

export type SafeAdminLogRecord = SafeAdminRequestLogRecord | SafeAdminAuditLogRecord;

/**
 * An injected sink has no provider/account implementation here. Its record
 * union excludes request headers, cookies, assertions, query strings, bodies,
 * contact data, proof data, secrets, connection strings, and raw callbacks.
 */
export interface SafeAdminLogSink {
  write(record: SafeAdminLogRecord): void | Promise<void>;
}

/**
 * Produces the only admin request-log shape used by P3 and later protected
 * routes. Query strings, headers, cookies, assertion tokens, email, and
 * request bodies are excluded by design.
 */
export function createSafeAdminRequestLogRecord(input: {
  readonly request: Request;
  readonly requestId: string;
  readonly status: number;
  readonly durationMs: number;
  readonly actor?: AdminIdentity;
  readonly errorCategory?: AdminLogErrorCategory;
}): SafeAdminRequestLogRecord {
  const url = new URL(input.request.url);
  return {
    requestId: input.requestId,
    route: url.pathname,
    method: input.request.method,
    status: input.status,
    durationMs: Math.max(0, Math.trunc(input.durationMs)),
    ...(input.actor === undefined ? {} : { actorId: input.actor.actorId }),
    ...(input.errorCategory === undefined ? {} : { errorCategory: input.errorCategory }),
  };
}

function safeAuditToken(value: string, label: string): string {
  if (!SAFE_AUDIT_TOKEN_PATTERN.test(value)) {
    throw new Error(`Safe admin audit ${label} must be a bounded opaque token.`);
  }
  return value;
}

/**
 * Produces a structured, correlation-ID-linked audit record without accepting
 * free-form reason text or any customer/provider/request material. Callers
 * must keep descriptive support/audit detail in the authority-owned database
 * event path rather than a general log sink.
 */
export function createSafeAdminAuditLogRecord(input: {
  readonly requestId: string;
  readonly actor: AdminIdentity;
  readonly action: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly outcome: SafeAuditOutcome;
}): SafeAdminAuditLogRecord {
  return {
    requestId: safeAuditToken(input.requestId, "request ID"),
    actorId: safeAuditToken(input.actor.actorId, "actor ID"),
    action: safeAuditToken(input.action, "action"),
    subjectType: safeAuditToken(input.subjectType, "subject type"),
    subjectId: safeAuditToken(input.subjectId, "subject ID"),
    outcome: input.outcome,
  };
}

/** Writes only a record created by this module to an explicitly injected sink. */
export async function writeSafeAdminLogRecord(sink: SafeAdminLogSink, record: SafeAdminLogRecord): Promise<void> {
  await sink.write(record);
}
