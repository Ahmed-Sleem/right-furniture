import type { D1DatabaseLike, D1PreparedStatementLike, SqlValue } from "./binding.js";
import { guard, statement } from "./binding.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { newUuid, requireUuid } from "./identity.js";
import { InputValidationError } from "../../validation.js";
import {
  normalizeBoundedPlainText, P4ValidationError, requireIdempotencyKey,
} from "../../workflows/p4-validation.js";
import { isAdminActorId } from "../../security/admin-contract.js";
import { isRequestId } from "../../request-id.js";

export interface D1RepositoryOptions {
  readonly now?: () => number;
  readonly idFactory?: (now: number) => string;
}

export interface IdempotencyInput {
  readonly id: string;
  readonly scope: string;
  readonly route: string;
  readonly key: string;
  readonly fingerprint: string;
  readonly safeResponseReference: string;
  readonly now: number;
  readonly ttlSeconds: number;
  /** Exact expiry for capability-bound claims; otherwise derived from TTL. */
  readonly expiresAt?: number;
}

export interface IdempotencyClaim {
  readonly insert: D1PreparedStatementLike;
  readonly validate: D1PreparedStatementLike;
  /** Backwards-compatible name for the same atomic validation guard. */
  readonly guard: D1PreparedStatementLike;
  readonly select: D1PreparedStatementLike;
  readonly newClaimSql: string;
  readonly id: string;
}

/** Runtime shape guards for typed APIs whose JavaScript callers can still send malformed values. */
export function nativeObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new D1DomainError("invalid_submission");
  }
  return value as Record<string, unknown>;
}

export function nativeArray(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new D1DomainError("invalid_submission");
  return value;
}

function boundedText(value: unknown, minimum: number, maximum: number, code: "invalid_submission" | "service_unavailable" = "invalid_submission"): string {
  if (typeof value !== "string" || value.length < minimum || value.length > maximum) throw new D1DomainError(code);
  return value;
}

function validNow(value: number): number {
  return safeNow(value);
}

export function invalidSubmission(error: unknown): never {
  if (error instanceof P4ValidationError || error instanceof InputValidationError) {
    throw new D1DomainError("invalid_submission");
  }
  throw error;
}

export function likePattern(value: string): string {
  return `%${value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
}

export function staffText(value: string | undefined, maximum: number, required = false): string | null {
  if (value === undefined) {
    if (required) throw new D1DomainError("invalid_submission");
    return null;
  }
  if (typeof value !== "string") throw new D1DomainError("invalid_submission");
  try {
    return normalizeBoundedPlainText(value, 1, maximum, "staff note");
  } catch (error) {
    return invalidSubmission(error);
  }
}

export function assertMutationContext(context: unknown): void {
  const candidate = context as { readonly actorId?: unknown; readonly requestId?: unknown } | null;
  if (candidate === null || typeof candidate !== "object" || !isAdminActorId(candidate.actorId)
    || !isRequestId(candidate.requestId)) throw new D1DomainError("invalid_submission");
}

export function safeNow(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new D1DomainError("service_unavailable");
  return value;
}

export function parseObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") throw new D1ServiceUnavailableError();
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new D1ServiceUnavailableError();
  }
}

export function stringField(object: Record<string, unknown>, key: string): string {
  const value = object[key];
  if (typeof value !== "string") throw new D1ServiceUnavailableError();
  return value;
}

export function nullableStringField(object: Record<string, unknown>, key: string): string | null {
  const value = object[key];
  if (value !== null && typeof value !== "string") throw new D1ServiceUnavailableError();
  return value;
}

export function stringArrayField(object: Record<string, unknown>, key: string): readonly string[] {
  const value = object[key];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw new D1ServiceUnavailableError();
  return value;
}

export function numberField(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new D1ServiceUnavailableError();
  return value;
}

export const D1_MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

/** A stored or caller-supplied integer may be incremented only while the result remains safe. */
export function assertIncrementable(
  value: unknown,
  code: "invalid_submission" | "revision_conflict" | "capability_invalid" = "revision_conflict",
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value === D1_MAX_SAFE_INTEGER) {
    throw new D1DomainError(code);
  }
  return value;
}

/**
 * Build the atomic idempotency claim and its live replay validation. Business
 * writes must be conditioned on `id`; exact replays then perform no writes.
 */
export function idempotencyClaim(database: D1DatabaseLike, input: IdempotencyInput): IdempotencyClaim {
  boundedText(input.scope, 1, 128);
  boundedText(input.route, 1, 256);
  boundedText(input.fingerprint, 1, 16_384, "service_unavailable");
  boundedText(input.safeResponseReference, 1, 256, "service_unavailable");
  const now = validNow(input.now);
  if (typeof input.ttlSeconds !== "number" || !Number.isFinite(input.ttlSeconds) || input.ttlSeconds <= 0) {
    throw new D1DomainError("service_unavailable");
  }
  const expiresAt = input.expiresAt ?? now + input.ttlSeconds * 1000;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) throw new D1DomainError("service_unavailable");
  const id = newId(undefined, now, input.id);
  let key: string;
  try {
    key = requireIdempotencyKey(input.key);
  } catch {
    throw new D1DomainError("invalid_submission");
  }
  const insert = statement(database, `
    INSERT INTO idempotency_keys(
      id, scope, route, idempotency_key, request_fingerprint, safe_response_reference, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(scope, route, idempotency_key) DO NOTHING;
  `, [id, input.scope, input.route, key, input.fingerprint, input.safeResponseReference, expiresAt, now]);
  const validate = guard(database, "idempotency_conflict", `
    NOT EXISTS (
      SELECT 1 FROM idempotency_keys
      WHERE scope = ? AND route = ? AND idempotency_key = ?
        AND request_fingerprint = ? AND safe_response_reference IS NOT NULL AND expires_at > ?
    )
  `, [input.scope, input.route, key, input.fingerprint, now]);
  const select = statement(database, `
    SELECT id, safe_response_reference FROM idempotency_keys
    WHERE scope = ? AND route = ? AND idempotency_key = ?;
  `, [input.scope, input.route, key]);
  return {
    insert, validate, guard: validate, select,
    newClaimSql: "EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)", id,
  };
}

export function eventInsert(
  database: D1DatabaseLike,
  input: {
    readonly id: string;
    readonly orderId: string;
    readonly type: string;
    readonly actorId: string | null;
    readonly requestId: string;
    readonly note: string | null;
    readonly createdAt: number;
    /** When supplied, insert only for this new idempotency claim. */
    readonly claimId?: string;
  },
): D1PreparedStatementLike {
  validNow(input.createdAt);
  boundedText(input.requestId, 1, 128, "service_unavailable");
  const values: SqlValue[] = [input.id, input.orderId, input.type, input.actorId, input.requestId, input.note, input.createdAt];
  if (input.claimId === undefined) {
    return statement(database, `
      INSERT INTO order_events(id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?);
    `, values);
  }
  return statement(database, `
    INSERT INTO order_events(id, order_id, event_type, actor_id, request_id, safe_note, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
  `, [...values, input.claimId]);
}

export function auditInsert(
  database: D1DatabaseLike,
  input: {
    readonly id: string;
    readonly actorId: string | null;
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
    readonly requestId: string;
    readonly metadata: Record<string, string>;
    readonly createdAt: number;
    readonly claimId?: string;
  },
): D1PreparedStatementLike {
  validNow(input.createdAt);
  boundedText(input.requestId, 1, 128, "service_unavailable");
  const values: SqlValue[] = [input.id, input.actorId, input.action, input.entityType, input.entityId,
    input.requestId, JSON.stringify(input.metadata), input.createdAt];
  if (input.claimId === undefined) {
    return statement(database, `
      INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?);
    `, values);
  }
  return statement(database, `
    INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
  `, [...values, input.claimId]);
}

export function newId(factory: ((now: number) => string) | undefined, now: number, supplied?: string): string {
  validNow(now);
  const id = supplied ?? factory?.(now) ?? newUuid(now);
  try {
    return requireUuid(id);
  } catch {
    throw new D1ServiceUnavailableError();
  }
}

/** Exactly one primary-key row is required; absence is not_found and ambiguity is unavailable. */
export function oneRow<Row extends Record<string, unknown>>(rows: readonly Row[] | null | undefined): Row {
  if (rows === null || rows === undefined || rows.length === 0) throw new D1DomainError("not_found");
  if (rows.length !== 1) throw new D1ServiceUnavailableError();
  return rows[0]!;
}

/** Exactly one row is required; multiple rows are a malformed projection. */
export function requiredRow<Row extends Record<string, unknown>>(rows: readonly Row[] | null | undefined): Row {
  if (rows?.length !== 1) throw new D1ServiceUnavailableError();
  const row = rows[0];
  if (row === undefined) throw new D1ServiceUnavailableError();
  return row;
}

export function sqlValues(...values: readonly (SqlValue | undefined)[]): SqlValue[] {
  return values.map((value) => value ?? null);
}
