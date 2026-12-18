import { parseP6ExternalMatch,type P6ExternalMatch } from "../../workflows/p6-validation.js";
import { telegramOrderTarget } from "../../notifications/telegram-events.js";
import { telegramOrderStatements,type NativeTelegramEvents } from "./telegram-events.js";
/** Native D1 P6 InstaPay capability, metadata, review, and reconciliation commands. */
import {
  batch, guard, guardOneChange, query, resultRows, statement,
  type D1DatabaseLike, type SqlValue,
} from "./binding.js";
import {
  assertIncrementable, assertMutationContext, auditInsert, eventInsert, idempotencyClaim, invalidSubmission, nativeObject,
  newId, numberField, oneRow, requiredRow, safeNow, stringField, nullableStringField,
  type D1RepositoryOptions, type IdempotencyClaim,
} from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { epoch, iso, newObjectKey, requireUuid } from "./identity.js";
import { normalizeBoundedPlainText, requireIdempotencyKey } from "../../workflows/p4-validation.js";
import { isP6OrderReference } from "../../workflows/p6-reference.js";
import type { P6ProofMediaType, P6ProofMetadata } from "../../workflows/p6-image.js";
import {
  decodeP6ReviewCursor, encodeP6ReviewCursor, isP6ReviewCode, parseP6ReviewInput,
  p6ReviewEligibility, p6ReceiptEvidence, P6_REVIEW_STATES, type P6ReviewInput, type P6ReviewState,
  type P6ReviewSummary,
} from "../../workflows/p6-review.js";
import type { P5OrderStatus } from "../../workflows/p5-repository.js";
import type { P6ProofCapabilityClaims } from "../../workflows/p6-capability.js";
import type { P6MutationContext, P6ProofSubmissionContext } from "../../workflows/p6-repository.js";

export const D1_INSTAPAY_CAPABILITY_MAX_MS = 86_400_000;
export const D1_INSTAPAY_RECONCILIATION_GRACE_MS = 15 * 60 * 1000;
export const D1_INSTAPAY_RECONCILIATION_RETRY_MS = 15 * 60 * 1000;
const PROOF_ROUTE = "instapay-proof";
const PROOF_SCOPE = "p6-proof-submission";
const SYSTEM_REQUEST = "system-proof-reservation";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const ORDER_STATUSES = ["new", "contacted", "confirmed", "completed", "cancelled"] as const;
const PROOF_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
function isProofMediaType(value: unknown): value is P6ProofMediaType {
  return PROOF_MEDIA_TYPES.some((type) => type === value);
}

export interface D1InstaPayRepositoryOptions extends D1RepositoryOptions {
  /** Synthetic/test key factory only; the native layer has no object store. */
  readonly objectKeyFactory?: () => string;
  /** Explicit installed-schema profile, never a fallback or an active UI selector. */
  readonly telegramReceipts?: true;
  readonly telegram?: NativeTelegramEvents;
}

export interface D1ProofReservation extends P6ProofMetadata {
  readonly proofId: string;
  readonly attemptId: string;
  readonly orderId: string;
  readonly objectKey: string;
}

export interface D1ProofSubmissionReservation extends D1ProofReservation {
  readonly submission: "fresh" | "reserved" | "accepted";
}

export interface D1ReservedProof extends D1ProofReservation {}

/** Canonical explicit external evidence supplied by the protected staff adapter. */
export type D1ExternalMatch = P6ExternalMatch;

export interface D1PrivateProofMetadata extends P6ProofMetadata {
  readonly attemptId: string;
}

export interface D1ReviewPage {
  readonly items: readonly P6ReviewSummary[];
  readonly nextCursor?: string;
}

interface AttemptRow extends Record<string, unknown> {
  readonly id: string;
  readonly order_id: string;
  readonly state: string;
  readonly capability_version: number;
  readonly capability_expires_at: number | null;
  readonly capability_consumed_at: number | null;
  readonly manual_reference: string | null;
  readonly manual_instructions_snapshot: string | null;
  readonly public_reference: string;
  readonly payment_method: string;
  readonly payment_state: string;
  readonly revision: number;
}

interface StoredProof extends D1ProofReservation {
  readonly state: "reserved" | "accepted" | "abandoned";
  readonly attemptState: string;
  readonly paymentState: string;
  readonly publicReference: string;
  readonly paymentMethod: string;
  readonly capabilityVersion: number;
  readonly capabilityExpiresAt: number | null;
  readonly capabilityConsumedAt: number | null;
  readonly orderRevision: number;
  readonly reconciliationAfter: number | null;
  readonly createdAt: number;
  readonly acceptedAt: number | null;
}

interface ReviewRow extends Record<string, unknown> {
  readonly id: string;
  readonly order_id: string;
  readonly public_reference: string;
  readonly order_status: string;
  readonly revision: number;
  readonly manual_reference: string | null;
  readonly amount_piastres: number;
  readonly total_piastres: number;
  readonly currency: string;
  readonly state: string;
  readonly payment_state: string;
  readonly attempt_method: string;
  readonly payment_method: string;
  readonly created_at: number;
  readonly has_proof: number;
  readonly receipt_delivery_mode: string;
}

const ATTEMPT_SELECT = `
  SELECT a.id, a.order_id, a.state, a.capability_version, a.capability_expires_at,
    a.capability_consumed_at, a.manual_reference, a.manual_instructions_snapshot,
    o.public_reference, o.payment_method, o.payment_state, o.revision
  FROM payment_attempts a JOIN orders o ON o.id = a.order_id
`;

const PROOF_SELECT = `
  SELECT p.id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size,
    p.width, p.height, p.checksum_sha256, p.state, p.reconciliation_after,
    p.created_at, p.accepted_at, a.order_id, a.state AS attempt_state,
    a.capability_version, a.capability_expires_at, a.capability_consumed_at,
    o.public_reference, o.payment_method, o.payment_state, o.revision AS order_revision
  FROM proof_objects p
  JOIN payment_attempts a ON a.id = p.payment_attempt_id
  JOIN orders o ON o.id = a.order_id
`;

const REVIEW_SELECT = `
  SELECT a.id, a.order_id, o.public_reference, o.status AS order_status, o.revision,
    a.manual_reference, a.amount_piastres, o.total_piastres, a.currency, a.state,
    o.payment_state, a.method AS attempt_method, o.payment_method, a.created_at,
    EXISTS (SELECT 1 FROM proof_objects p WHERE p.payment_attempt_id = a.id AND p.state = 'accepted') AS has_proof,
    a.receipt_delivery_mode
  FROM payment_attempts a JOIN orders o ON o.id = a.order_id
`;

const TELEGRAM_REVIEW_SELECT = REVIEW_SELECT.replace("a.receipt_delivery_mode", `EXISTS(SELECT 1 FROM telegram_current_receipts r JOIN telegram_complete_manifests c
  ON c.event_id=r.event_id AND c.destination=r.destination WHERE r.payment_attempt_id=a.id AND r.state='accepted') AS telegram_forwarded, a.receipt_delivery_mode`);

function sameMetadata(left: P6ProofMetadata, right: P6ProofMetadata): boolean {
  return left.mediaType === right.mediaType && left.byteSize === right.byteSize
    && left.width === right.width && left.height === right.height
    && left.checksumSha256 === right.checksumSha256;
}

function assertMetadata(metadata: P6ProofMetadata, code: "invalid_proof" | "service_unavailable" = "invalid_proof"): void {
  if (
    metadata === null || typeof metadata !== "object"
    || !isProofMediaType(metadata.mediaType)
    || !Number.isSafeInteger(metadata.byteSize) || metadata.byteSize < 1 || metadata.byteSize > 2_097_152
    || !Number.isSafeInteger(metadata.width) || metadata.width < 1 || metadata.width > 4096
    || !Number.isSafeInteger(metadata.height) || metadata.height < 1 || metadata.height > 4096
    || metadata.width * metadata.height > 12_000_000
    || typeof metadata.checksumSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(metadata.checksumSha256)
  ) throw new D1DomainError(code);
}

function storedUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value) || value !== value.toLowerCase()) {
    throw new D1ServiceUnavailableError();
  }
  return value;
}

function reviewIso(milliseconds: number): string {
  return `${iso(milliseconds).slice(0, -1)}000Z`;
}

function cursorMilliseconds(value: string): number {
  const milliseconds = Date.parse(value);
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 || reviewIso(milliseconds) !== value) {
    throw new D1DomainError("invalid_submission");
  }
  return milliseconds;
}

function metadataFromRow(row: Record<string, unknown>): P6ProofMetadata {
  const mediaType = stringField(row, "media_type");
  if (!isProofMediaType(mediaType)) throw new D1ServiceUnavailableError();
  const metadata = {
    mediaType, byteSize: numberField(row.byte_size), width: numberField(row.width),
    height: numberField(row.height), checksumSha256: stringField(row, "checksum_sha256"),
  };
  assertMetadata(metadata, "service_unavailable");
  return metadata;
}

function proofFromRow(row: Record<string, unknown>): StoredProof {
  const state = stringField(row, "state");
  if (state !== "reserved" && state !== "accepted" && state !== "abandoned") throw new D1ServiceUnavailableError();
  const reconciliationAfter = row.reconciliation_after === null ? null : numberField(row.reconciliation_after);
  const acceptedAt = row.accepted_at === null ? null : numberField(row.accepted_at);
  const capabilityExpiresAt = row.capability_expires_at === null ? null : numberField(row.capability_expires_at);
  const capabilityConsumedAt = row.capability_consumed_at === null ? null : numberField(row.capability_consumed_at);
  if ((state === "accepted") !== (acceptedAt !== null)) throw new D1ServiceUnavailableError();
  return {
    proofId: storedUuid(row.id), attemptId: storedUuid(row.payment_attempt_id), orderId: storedUuid(row.order_id),
    objectKey: stringField(row, "object_key"), ...metadataFromRow(row), state,
    attemptState: stringField(row, "attempt_state"), paymentState: stringField(row, "payment_state"),
    publicReference: stringField(row, "public_reference"), paymentMethod: stringField(row, "payment_method"),
    capabilityVersion: numberField(row.capability_version), capabilityExpiresAt, capabilityConsumedAt,
    orderRevision: numberField(row.order_revision), reconciliationAfter,
    createdAt: numberField(row.created_at), acceptedAt,
  };
}

function reservedProof(proof: StoredProof): D1ReservedProof {
  return {
    proofId: proof.proofId, attemptId: proof.attemptId, orderId: proof.orderId, objectKey: proof.objectKey,
    mediaType: proof.mediaType, byteSize: proof.byteSize, width: proof.width, height: proof.height,
    checksumSha256: proof.checksumSha256,
  };
}

function reviewFromRow(row: ReviewRow, telegram = false): { readonly summary: P6ReviewSummary; readonly createdAt: number } {
  const id = storedUuid(row.id);
  const orderId = storedUuid(row.order_id);
  const reference = stringField(row, "public_reference");
  const orderStatus = stringField(row, "order_status");
  const state = stringField(row, "state");
  const paymentState = stringField(row, "payment_state");
  const attemptMethod = stringField(row, "attempt_method");
  const paymentMethod = stringField(row, "payment_method");
  const currency = stringField(row, "currency");
  const receiptMode = stringField(row, "receipt_delivery_mode");
  const manualReference = nullableStringField(row, "manual_reference");
  const amount = numberField(row.amount_piastres);
  const total = numberField(row.total_piastres);
  const revision = numberField(row.revision);
  const createdAt = numberField(row.created_at);
  if (
    !isP6OrderReference(reference) || !(ORDER_STATUSES as readonly string[]).includes(orderStatus)
    || attemptMethod !== "instapay" || paymentMethod !== "instapay" || currency !== "EGP"
    || (!telegram ? receiptMode !== "private" : !["private", "telegram"].includes(receiptMode)) || state !== paymentState
    || !(P6_REVIEW_STATES as readonly string[]).includes(state)
    || amount <= 0 || amount !== total || (manualReference !== null && !isP6ReviewCode(manualReference))
    || (row.has_proof !== 0 && row.has_proof !== 1)
  ) throw new D1ServiceUnavailableError();
  const hasProof = row.has_proof === 1;
  if (telegram && row.telegram_forwarded !== 0 && row.telegram_forwarded !== 1) throw new D1ServiceUnavailableError();
  const forwarded = telegram && row.telegram_forwarded === 1;
  const eligibility = p6ReviewEligibility(state, paymentState, p6ReceiptEvidence(receiptMode, hasProof, forwarded), manualReference);
  return {
    createdAt,
    summary: {
      attemptId: id, orderId, reference, orderStatus: orderStatus as P5OrderStatus, revision,
      transferCode: manualReference, expectedAmountPiastres: amount, currency: "EGP",
      paymentState: state as P6ReviewState, createdAt: reviewIso(createdAt), hasProof,
      ...(receiptMode === "telegram" ? { telegramReceiptForwarded: forwarded } : {}),
      ...eligibility,
    },
  };
}

function isContext(value: unknown): value is P6MutationContext {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as { readonly actorId?: unknown; readonly requestId?: unknown };
  return typeof candidate.actorId === "string" && typeof candidate.requestId === "string";
}

function confirmationArguments(third: unknown, fourth: unknown): { readonly context: P6MutationContext; readonly match: D1ExternalMatch } {
  let contextValue: unknown;
  let matchValue: unknown;
  if (isContext(third)) {
    contextValue = third;
    // Also accept one object containing both the staff context and match fields.
    matchValue = fourth === undefined ? third : fourth;
  } else {
    matchValue = third;
    contextValue = fourth;
  }
  assertMutationContext(contextValue);
  try {return {context:contextValue as P6MutationContext,match:parseP6ExternalMatch(matchValue)};}
  catch {throw new D1DomainError("invalid_submission");}
}

/** SQL-only native P6 authority. It never verifies HMACs or accesses proof bytes. */
export class D1InstaPayRepository {
  private readonly now: () => number;
  private readonly idFactory: ((now: number) => string) | undefined;
  private readonly objectKeyFactory: (() => string) | undefined;
  private readonly telegramReceipts: boolean;
  private readonly telegram:NativeTelegramEvents|undefined;

  public constructor(private readonly database: D1DatabaseLike, options: D1InstaPayRepositoryOptions = {}) {
    if (options.telegramReceipts !== undefined && options.telegramReceipts !== true) throw new D1DomainError("service_unavailable");
    this.telegramReceipts = options.telegramReceipts === true;
    this.telegram=options.telegram===undefined?undefined:{target:telegramOrderTarget(options.telegram.target),orders:options.telegram.orders};
    if(this.telegram && typeof this.telegram.orders?.getOrder!=="function")throw new D1ServiceUnavailableError();
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory;
    this.objectKeyFactory = options.objectKeyFactory;
  }

  private timestamp(): number {
    return safeNow(this.now());
  }

  private id(now: number): string {
    return newId(this.idFactory, now);
  }

  private objectKey(): string {
    const value = this.objectKeyFactory?.() ?? newObjectKey();
    if (typeof value !== "string" || !/^proof\/[A-Za-z0-9_-]{8,128}$/u.test(value)) {
      throw new D1ServiceUnavailableError();
    }
    return value;
  }

  private normalizeClaims(value: P6ProofCapabilityClaims, now: number): P6ProofCapabilityClaims & { readonly expiry: number } {
    if (value === null || typeof value !== "object") throw new D1DomainError("capability_invalid");
    let attemptId: string;
    let expiry: number;
    try { attemptId = requireUuid(value.attemptId); }
    catch { throw new D1DomainError("capability_invalid"); }
    if (!isP6OrderReference(value.orderReference) || !Number.isSafeInteger(value.capabilityVersion) || value.capabilityVersion < 1) {
      throw new D1DomainError("capability_invalid");
    }
    assertIncrementable(value.capabilityVersion, "capability_invalid");
    try { expiry = epoch(value.expiresAt); }
    catch { throw new D1DomainError("capability_invalid"); }
    if (expiry <= now) throw new D1DomainError("capability_expired");
    if (expiry - now > D1_INSTAPAY_CAPABILITY_MAX_MS) throw new D1DomainError("capability_invalid");
    return { attemptId, orderReference: value.orderReference, capabilityVersion: value.capabilityVersion, expiresAt: iso(expiry), expiry };
  }

  private async readAttempt(attemptId: string): Promise<AttemptRow> {
    const rows = await query<AttemptRow>(this.database, `${ATTEMPT_SELECT} WHERE a.id = ?;`, [attemptId]);
    const row = oneRow(rows);
    // Validate the stored shape before a command makes a decision from it.
    storedUuid(row.id); storedUuid(row.order_id); stringField(row, "public_reference");
    numberField(row.capability_version); numberField(row.revision);
    if (row.capability_expires_at !== null) numberField(row.capability_expires_at);
    if (row.capability_consumed_at !== null) numberField(row.capability_consumed_at);
    if (row.manual_instructions_snapshot !== null) stringField(row, "manual_instructions_snapshot");
    return row;
  }

  private async readProof(proofId: string): Promise<StoredProof> {
    const rows = await query<Record<string, unknown>>(this.database, `${PROOF_SELECT} WHERE p.id = ?;`, [proofId]);
    const row = oneRow(rows);
    return proofFromRow(row);
  }

  /** Issue a bounded, versioned claim for an existing synthetic/manual attempt. */
  public async prepareCapability(
    attemptIdValue: string,
    orderReference: string,
    expiresAt: string,
  ): Promise<P6ProofCapabilityClaims> {
    const now = this.timestamp();
    let attemptId: string;
    let expiry: number;
    try { attemptId = requireUuid(attemptIdValue); }
    catch (error) { return invalidSubmission(error); }
    if (!isP6OrderReference(orderReference)) throw new D1DomainError("invalid_submission");
    try { expiry = epoch(expiresAt); }
    catch (error) { return invalidSubmission(error); }
    if (expiry <= now) throw new D1DomainError("capability_expired");
    if (expiry - now > D1_INSTAPAY_CAPABILITY_MAX_MS) throw new D1DomainError("invalid_submission");
    const current = await this.readAttempt(attemptId);
    if (current.public_reference !== orderReference || current.payment_method !== "instapay"
      || current.payment_state !== "awaiting_proof" || current.state !== "awaiting_proof"
      || current.manual_instructions_snapshot !== null) throw new D1DomainError("invalid_transition");
    const version = numberField(current.capability_version);
    assertIncrementable(version, "revision_conflict");
    await batch(this.database, [
      statement(this.database, `
        UPDATE payment_attempts
        SET capability_version = capability_version + 1, capability_expires_at = ?, capability_consumed_at = NULL, updated_at = ?
        WHERE id = ? AND capability_version = ? AND capability_version < 9007199254740991
          AND method = 'instapay' AND state = 'awaiting_proof'
          AND manual_instructions_snapshot IS NULL
          AND EXISTS (SELECT 1 FROM orders o WHERE o.id = payment_attempts.order_id
            AND o.public_reference = ? AND o.payment_method = 'instapay' AND o.payment_state = 'awaiting_proof')
        RETURNING id;
      `, [expiry, now, attemptId, version, orderReference]),
      guardOneChange(this.database, "revision_conflict"),
    ]);
    return { attemptId, orderReference, capabilityVersion: version + 1, expiresAt: iso(expiry) };
  }

  private async reservationFailure(error: unknown, claims: P6ProofCapabilityClaims & { readonly expiry: number }): Promise<never> {
    if (!(error instanceof D1DomainError) || error.code !== "capability_invalid") throw error;
    const current = await this.readAttempt(claims.attemptId);
    const now = this.timestamp();
    if (current.capability_expires_at !== null && numberField(current.capability_expires_at) <= now) {
      throw new D1DomainError("capability_expired");
    }
    if (current.state !== "awaiting_proof" || current.capability_consumed_at !== null
      || numberField(current.capability_version) !== claims.capabilityVersion) throw new D1DomainError("capability_used");
    throw new D1DomainError("capability_invalid");
  }

  /** Reserve metadata and consume one exact capability version in one atomic batch. */
  public async reserveProof(
    claimsValue: P6ProofCapabilityClaims,
    metadataValue: P6ProofMetadata,
    submission?: P6ProofSubmissionContext,
  ): Promise<D1ProofSubmissionReservation> {
    const now = this.timestamp();
    const claims = this.normalizeClaims(claimsValue, now);
    const metadata = { ...metadataValue };
    assertMetadata(metadata);
    let context: P6ProofSubmissionContext | undefined;
    if (submission !== undefined) {
      const value = nativeObject(submission);
      if (value.orderReference !== claims.orderReference) throw new D1DomainError("capability_invalid");
      const idempotencyKey = typeof value.idempotencyKey === "string" ? value.idempotencyKey : undefined;
      try { requireIdempotencyKey(idempotencyKey); }
      catch (error) { return invalidSubmission(error); }
      context = { orderReference: claims.orderReference, idempotencyKey: idempotencyKey! };
    }
    // The predicate below closes the read/batch race without making an exact
    // replay depend on later lifecycle revisions.
    const expectedRevision = numberField((await this.readAttempt(claims.attemptId)).revision);
    const fingerprint = JSON.stringify({
      attemptId: claims.attemptId, orderReference: claims.orderReference,
      capabilityVersion: claims.capabilityVersion, expiresAt: claims.expiresAt,
      mediaType: metadata.mediaType, byteSize: metadata.byteSize, width: metadata.width,
      height: metadata.height, checksumSha256: metadata.checksumSha256,
    });
    const proofId = this.id(now);
    const objectKey = this.objectKey();
    const claim: IdempotencyClaim | undefined = context === undefined ? undefined : idempotencyClaim(this.database, {
      id: this.id(now), scope: PROOF_SCOPE, route: PROOF_ROUTE, key: context.idempotencyKey, fingerprint,
      safeResponseReference: proofId, now, ttlSeconds: (claims.expiry - now) / 1000, expiresAt: claims.expiry,
    });
    const claimCondition = claim === undefined ? "" : " AND EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)";
    const revisionCondition = claim === undefined
      ? " AND orders.revision = ? AND orders.revision < 9007199254740991"
      : " AND (NOT EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?) OR (orders.revision = ? AND orders.revision < 9007199254740991))";
    const claimGuardCondition = claim === undefined ? "changes() <> 1" : "EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?) AND changes() <> 1";
    const claimGuardValues: SqlValue[] = claim === undefined ? [] : [claim.id];
    const statements = claim === undefined ? [] : [claim.insert, claim.validate];
    statements.push(statement(this.database, `
      UPDATE payment_attempts
      SET state = 'proof_reserved', capability_consumed_at = ?, capability_version = capability_version + 1, updated_at = ?
      WHERE id = ? AND method = 'instapay' AND receipt_delivery_mode = 'private'
        AND state = 'awaiting_proof' AND capability_version = ? AND capability_version < 9007199254740991
        AND capability_expires_at = ? AND capability_expires_at > ? AND capability_consumed_at IS NULL
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = payment_attempts.order_id
          AND o.public_reference = ? AND o.payment_method = 'instapay' AND o.payment_state = 'awaiting_proof')
        ${claimCondition}
      RETURNING id, order_id;
    `, [now, now, claims.attemptId, claims.capabilityVersion, claims.expiry, now, claims.orderReference,
      ...(claim === undefined ? [] : [claim.id])]));
    statements.push(guard(this.database, "capability_invalid", claimGuardCondition, claimGuardValues));
    statements.push(statement(this.database, `
      UPDATE orders SET payment_state = 'proof_reserved', revision = revision + 1, updated_at = ?
      WHERE id = (SELECT order_id FROM payment_attempts WHERE id = ?)
        AND payment_method = 'instapay' AND payment_state = 'awaiting_proof'
        AND EXISTS (SELECT 1 FROM payment_attempts WHERE id = ? AND state = 'proof_reserved' AND capability_consumed_at = ?)
        ${claimCondition}${revisionCondition}
      RETURNING id, revision;
    `, [now, claims.attemptId, claims.attemptId, now,
      ...(claim === undefined ? [] : [claim.id]),
      ...(claim === undefined ? [expectedRevision] : [claim.id, expectedRevision])]));
    statements.push(guard(this.database, "revision_conflict", claimGuardCondition, claimGuardValues));
    statements.push(statement(this.database, `
      INSERT INTO proof_objects(
        id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256,
        state, created_at, accepted_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, NULL
      ${claim === undefined ? "" : "WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)"};
    `, [proofId, claims.attemptId, objectKey, metadata.mediaType, metadata.byteSize, metadata.width,
      metadata.height, metadata.checksumSha256, now, ...(claim === undefined ? [] : [claim.id])]));
    statements.push(guard(this.database, "service_unavailable", `
      ${claim === undefined ? "" : "EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?) AND"}
      NOT EXISTS (SELECT 1 FROM proof_objects WHERE id = ?)
    `, [...claimGuardValues, proofId]));
    statements.push(statement(this.database, `
      INSERT INTO order_events(id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      SELECT ?, order_id, 'instapay_proof_reserved', NULL, ?, NULL, ?
      FROM payment_attempts WHERE id = ?
      ${claim === undefined ? "" : "AND EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)"};
    `, [this.id(now), SYSTEM_REQUEST, now, claims.attemptId, ...(claim === undefined ? [] : [claim.id])]));
    statements.push(auditInsert(this.database, {
      id: this.id(now), actorId: null, action: "instapay_proof_reserved", entityType: "payment_attempt",
      entityId: claims.attemptId, requestId: SYSTEM_REQUEST, metadata: { proof_state: "reserved" }, createdAt: now,
      ...(claim === undefined ? {} : { claimId: claim.id }),
    }));
    const finalValues: SqlValue[] = claim === undefined ? [] : [PROOF_SCOPE, PROOF_ROUTE, context!.idempotencyKey, fingerprint, now];
    if (claim === undefined) {
      statements.push(guard(this.database, "service_unavailable", `
        NOT EXISTS (
          SELECT 1 FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id
          JOIN orders o ON o.id = a.order_id
          WHERE p.id = ? AND p.payment_attempt_id = ? AND p.media_type = ? AND p.byte_size = ?
            AND p.width = ? AND p.height = ? AND p.checksum_sha256 = ?
            AND a.id = ? AND a.method = 'instapay' AND a.capability_version = ?
            AND a.capability_consumed_at IS NOT NULL
            AND (a.capability_expires_at = ? OR p.state = 'abandoned')
            AND o.public_reference = ? AND o.payment_method = 'instapay'
        )
      `, [proofId, claims.attemptId, metadata.mediaType, metadata.byteSize, metadata.width, metadata.height,
        metadata.checksumSha256, claims.attemptId, claims.capabilityVersion + 1, claims.expiry, claims.orderReference]));
      statements.push(statement(this.database, `
        SELECT p.id AS proof_id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size, p.width, p.height,
          p.checksum_sha256, p.state, a.order_id, a.capability_version, a.capability_expires_at,
          a.capability_consumed_at, o.public_reference, o.payment_method, NULL AS claim_id
        FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id
        JOIN orders o ON o.id = a.order_id WHERE p.id = ?;
      `, [proofId]));
    } else {
      statements.push(guard(this.database, "service_unavailable", `
        NOT EXISTS (
          SELECT 1 FROM idempotency_keys k
          JOIN proof_objects p ON p.id = k.safe_response_reference
          JOIN payment_attempts a ON a.id = p.payment_attempt_id
          JOIN orders o ON o.id = a.order_id
          WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ? AND k.request_fingerprint = ? AND k.expires_at > ?
            AND p.payment_attempt_id = ? AND p.media_type = ? AND p.byte_size = ? AND p.width = ? AND p.height = ?
            AND p.checksum_sha256 = ? AND a.id = ? AND a.method = 'instapay' AND a.capability_version = ?
            AND a.capability_consumed_at IS NOT NULL
            AND (a.capability_expires_at = ? OR p.state = 'abandoned')
            AND o.public_reference = ? AND o.payment_method = 'instapay'
        )
      `, [...finalValues, claims.attemptId, metadata.mediaType, metadata.byteSize, metadata.width, metadata.height,
        metadata.checksumSha256, claims.attemptId, claims.capabilityVersion + 1, claims.expiry, claims.orderReference]));
      statements.push(statement(this.database, `
        SELECT k.id AS claim_id, p.id AS proof_id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size,
          p.width, p.height, p.checksum_sha256, p.state, a.order_id, a.capability_version,
          a.capability_expires_at, a.capability_consumed_at, o.public_reference, o.payment_method
        FROM idempotency_keys k
        JOIN proof_objects p ON p.id = k.safe_response_reference
        JOIN payment_attempts a ON a.id = p.payment_attempt_id
        JOIN orders o ON o.id = a.order_id
        WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ?;
      `, [PROOF_SCOPE, PROOF_ROUTE, context!.idempotencyKey]));
    }
    let results: Awaited<ReturnType<typeof batch>>;
    try { results = await batch(this.database, statements); }
    catch (error) { return await this.reservationFailure(error, claims); }
    const row = requiredRow(resultRows(results.at(-1)));
    const storedProofId = stringField(row, "proof_id");
    const storedAttemptId = stringField(row, "payment_attempt_id");
    const storedOrderId = stringField(row, "order_id");
    const storedMetadata = metadataFromRow(row);
    const storedState = stringField(row, "state");
    const replayed = claim !== undefined && stringField(row, "claim_id") !== claim.id;
    if (storedAttemptId !== claims.attemptId || storedMetadata.mediaType !== metadata.mediaType
      || !sameMetadata(storedMetadata, metadata)
      || stringField(row, "public_reference") !== claims.orderReference
      || stringField(row, "payment_method") !== "instapay"
      || numberField(row.capability_version) !== claims.capabilityVersion + 1
      || row.capability_consumed_at === null) throw new D1ServiceUnavailableError();
    if (!replayed && (claim !== undefined && storedProofId !== proofId || storedState !== "reserved")) {
      throw new D1ServiceUnavailableError();
    }
    if (storedState === "abandoned") throw new D1DomainError("capability_used");
    if (storedState !== "reserved" && storedState !== "accepted") throw new D1ServiceUnavailableError();
    if (replayed && row.capability_expires_at !== claims.expiry) {
      throw new D1DomainError("capability_invalid");
    }
    return {
      proofId: storedProofId, attemptId: storedAttemptId, orderId: storedOrderId,
      objectKey: stringField(row, "object_key"), ...storedMetadata,
      submission: !replayed ? "fresh" : storedState === "accepted" ? "accepted" : "reserved",
    } as D1ProofSubmissionReservation;
  }

  /** Finalize a reserved metadata row only when all observed metadata matches. */
  public async finalizeProof(proofIdValue: string, observedValue: P6ProofMetadata): Promise<void> {
    const now = this.timestamp();
    let proofId: string;
    try { proofId = requireUuid(proofIdValue); }
    catch (error) { return invalidSubmission(error); }
    const observed = { ...observedValue };
    assertMetadata(observed);
    const proof = await this.readProof(proofId);
    if (proof.state === "accepted") {
      if (sameMetadata(proof, observed)) return;
      throw new D1DomainError("object_mismatch");
    }
    if (proof.state !== "reserved" || proof.attemptState !== "proof_reserved" || proof.paymentState !== "proof_reserved"
      || !sameMetadata(proof, observed)) throw new D1DomainError("object_mismatch");
    assertIncrementable(proof.orderRevision, "revision_conflict");
    const eventId=this.id(now);
    const current=await this.readAttempt(proof.attemptId);
    const notification=await this.notification(proof.orderId,eventId,"instapay_proof_awaiting_manual_check",now,proof.orderRevision,"awaiting_manual_check",current.manual_reference);
    await batch(this.database, [
      statement(this.database, `
        UPDATE proof_objects SET state = 'accepted', accepted_at = ?
        WHERE id = ? AND state = 'reserved' AND media_type = ? AND byte_size = ? AND width = ? AND height = ?
          AND checksum_sha256 = ?;
      `, [now, proofId, observed.mediaType, observed.byteSize, observed.width, observed.height, observed.checksumSha256]),
      guardOneChange(this.database, "object_mismatch"),
      statement(this.database, `
        UPDATE payment_attempts SET state = 'awaiting_manual_check', updated_at = ?
        WHERE id = ? AND method = 'instapay' AND state = 'proof_reserved';
      `, [now, proof.attemptId]),
      guardOneChange(this.database, "revision_conflict"),
      statement(this.database, `
        UPDATE orders SET payment_state = 'awaiting_manual_check', revision = revision + 1, updated_at = ?
        WHERE id = ? AND payment_method = 'instapay' AND payment_state = 'proof_reserved' AND revision = ?;
      `, [now, proof.orderId, proof.orderRevision]),
      guardOneChange(this.database, "revision_conflict"),
      eventInsert(this.database, {
        id: eventId, orderId: proof.orderId, type: "instapay_proof_awaiting_manual_check", actorId: null,
        requestId: "system-proof-finalization", note: null, createdAt: now,
      }),
      auditInsert(this.database, {
        id: this.id(now), actorId: null, action: "instapay_proof_accepted", entityType: "payment_attempt",
        entityId: proof.attemptId, requestId: "system-proof-finalization",
        metadata: { proof_state: "accepted", payment_state: "awaiting_manual_check" }, createdAt: now,
      }),
      guard(this.database, "service_unavailable", `
        NOT EXISTS (
          SELECT 1 FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id
          JOIN orders o ON o.id = a.order_id
          WHERE p.id = ? AND p.state = 'accepted' AND p.accepted_at = ? AND a.id = ? AND a.state = 'awaiting_manual_check'
            AND o.id = ? AND o.payment_state = 'awaiting_manual_check'
        )
      `, [proofId, now, proof.attemptId, proof.orderId]),
      ...notification,
    ]);
  }

  /** Abandon a known reserved row without deleting its metadata or accepted evidence. */
  public async abandonProof(proofIdValue: string): Promise<void> {
    const now = this.timestamp();
    let proofId: string;
    try { proofId = requireUuid(proofIdValue); }
    catch (error) { return invalidSubmission(error); }
    const proof = await this.readProof(proofId);
    if (proof.state === "accepted") throw new D1DomainError("invalid_transition");
    if (proof.state === "abandoned") return;
    if (proof.state !== "reserved" || proof.attemptState !== "proof_reserved" || proof.paymentState !== "proof_reserved") {
      throw new D1DomainError("object_mismatch");
    }
    assertIncrementable(proof.orderRevision, "revision_conflict");
    await batch(this.database, [
      statement(this.database, "UPDATE proof_objects SET state = 'abandoned' WHERE id = ? AND state = 'reserved';", [proofId]),
      guardOneChange(this.database, "revision_conflict"),
      statement(this.database, `
        UPDATE payment_attempts SET state = 'awaiting_proof', capability_expires_at = NULL, updated_at = ?
        WHERE id = ? AND method = 'instapay' AND state = 'proof_reserved';
      `, [now, proof.attemptId]),
      guardOneChange(this.database, "revision_conflict"),
      statement(this.database, `
        UPDATE orders SET payment_state = 'awaiting_proof', revision = revision + 1, updated_at = ?
        WHERE id = ? AND payment_method = 'instapay' AND payment_state = 'proof_reserved' AND revision = ?;
      `, [now, proof.orderId, proof.orderRevision]),
      guardOneChange(this.database, "revision_conflict"),
      eventInsert(this.database, {
        id: this.id(now), orderId: proof.orderId, type: "instapay_proof_abandoned", actorId: null,
        requestId: "system-proof-reconciler", note: null, createdAt: now,
      }),
      auditInsert(this.database, {
        id: this.id(now), actorId: null, action: "instapay_proof_abandoned", entityType: "payment_attempt",
        entityId: proof.attemptId, requestId: "system-proof-reconciler", metadata: { proof_state: "abandoned" }, createdAt: now,
      }),
    ]);
  }

  /** Commit one due retry lease before any future object I/O; no object I/O occurs here. */
  public async claimReservedProof(): Promise<D1ReservedProof | undefined> {
    const now = this.timestamp();
    const grace = now - D1_INSTAPAY_RECONCILIATION_GRACE_MS;
    const retry = now + D1_INSTAPAY_RECONCILIATION_RETRY_MS;
    if (grace < 0 || !Number.isSafeInteger(retry)) throw new D1DomainError("service_unavailable");
    const results = await batch(this.database, [statement(this.database, `
      UPDATE proof_objects SET reconciliation_after = ?
      WHERE id = (
        SELECT p.id FROM proof_objects p
        JOIN payment_attempts a ON a.id = p.payment_attempt_id
        JOIN orders o ON o.id = a.order_id
        WHERE p.state = 'reserved' AND a.state = 'proof_reserved' AND o.payment_state = 'proof_reserved'
          AND a.method = 'instapay' AND o.payment_method = 'instapay'
          AND p.created_at <= ? AND a.capability_expires_at <= ?
          AND (p.reconciliation_after IS NULL OR p.reconciliation_after <= ?)
        ORDER BY COALESCE(p.reconciliation_after, p.created_at), p.id LIMIT 1
      ) AND state = 'reserved'
      RETURNING id;
    `, [retry, grace, grace, now])]);
    const rows = resultRows<{ id: string }>(results[0]);
    if (rows.length === 0) return undefined;
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    const proof = await this.readProof(storedUuid(rows[0]!.id));
    if (proof.state !== "reserved") throw new D1DomainError("revision_conflict");
    return reservedProof(proof);
  }

  public async listReservedProofs(limitValue: number): Promise<readonly D1ReservedProof[]> {
    if (!Number.isSafeInteger(limitValue) || limitValue < 1 || limitValue > 100) throw new D1DomainError("service_unavailable");
    const now = this.timestamp();
    const grace = now - D1_INSTAPAY_RECONCILIATION_GRACE_MS;
    if (grace < 0) throw new D1DomainError("service_unavailable");
    const rows = await query<Record<string, unknown>>(this.database, `
      ${PROOF_SELECT}
      WHERE p.state = 'reserved' AND a.state = 'proof_reserved' AND o.payment_state = 'proof_reserved'
        AND a.method = 'instapay' AND o.payment_method = 'instapay'
        AND p.created_at <= ? AND a.capability_expires_at <= ?
      ORDER BY COALESCE(p.reconciliation_after, p.created_at), p.id LIMIT ?;
    `, [grace, grace, limitValue]);
    return rows.map((row) => reservedProof(proofFromRow(row)));
  }

  public async listReviewAttempts(inputValue: P6ReviewInput): Promise<D1ReviewPage> {
    let input: P6ReviewInput;
    try { input = parseP6ReviewInput(inputValue); }
    catch (error) { return invalidSubmission(error); }
    let cursor: ReturnType<typeof decodeP6ReviewCursor>;
    try { cursor = decodeP6ReviewCursor(input); }
    catch (error) { return invalidSubmission(error); }
    const clauses = ["a.method = 'instapay'", "o.payment_method = 'instapay'"];
    const values: SqlValue[] = [];
    if (input.state !== "all") { values.push(input.state); clauses.push("a.state = ?"); }
    if (input.code !== undefined) { values.push(input.code); clauses.push("a.manual_reference = ?"); }
    if (cursor !== undefined) {
      const at = cursorMilliseconds(cursor.at);
      values.push(at, at, cursor.id);
      clauses.push("(a.created_at < ? OR (a.created_at = ? AND a.id < ?))");
    }
    values.push(input.limit + 1);
    const rows = await query<ReviewRow>(this.database, `${this.telegramReceipts ? TELEGRAM_REVIEW_SELECT : REVIEW_SELECT}
      WHERE ${clauses.join(" AND ")}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ?;
    `, values);
    const projected = rows.slice(0, input.limit).map((row) => reviewFromRow(row, this.telegramReceipts));
    const last = projected.at(-1);
    const rawLast = rows[input.limit - 1];
    if (rows.length > input.limit && last !== undefined && rawLast !== undefined) {
      return {
        items: projected.map((entry) => entry.summary),
        nextCursor: encodeP6ReviewCursor({
          at: reviewIso(last.createdAt), id: last.summary.attemptId, state: input.state, code: input.code ?? null,
        }),
      };
    }
    return { items: projected.map((entry) => entry.summary) };
  }

  public async getReviewAttempt(attemptIdValue: string): Promise<P6ReviewSummary> {
    let attemptId: string;
    try { attemptId = requireUuid(attemptIdValue); }
    catch (error) { return invalidSubmission(error); }
    const rows = await query<ReviewRow>(this.database, `${this.telegramReceipts ? TELEGRAM_REVIEW_SELECT : REVIEW_SELECT}
      WHERE a.id = ? AND a.method = 'instapay' AND o.payment_method = 'instapay';`, [attemptId]);
    if (rows.length === 0) throw new D1DomainError("not_found");
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    return reviewFromRow(rows[0]!, this.telegramReceipts).summary;
  }

  /** Internal metadata lookup only; no locator, bytes, object read, URL, or staff file response. */
  public async getPrivateProof(attemptIdValue: string): Promise<D1PrivateProofMetadata> {
    let attemptId: string;
    try { attemptId = requireUuid(attemptIdValue); }
    catch (error) { return invalidSubmission(error); }
    const rows = await query<Record<string, unknown>>(this.database, `${PROOF_SELECT}
      WHERE p.payment_attempt_id = ? AND p.state = 'accepted' AND a.method = 'instapay'
        AND a.state IN ('awaiting_manual_check', 'paid', 'rejected')
        AND o.payment_method = 'instapay' AND o.payment_state = a.state LIMIT 1;`, [attemptId]);
    const row = oneRow(rows);
    const proof = proofFromRow(row);
    return { attemptId: proof.attemptId, ...metadataFromRow(row) };
  }

  public async confirmInstapay(
    attemptId: string,
    expectedRevision: number,
    contextOrMatch: unknown,
    matchOrContext?: unknown,
  ): Promise<{ readonly paymentState: "paid"; readonly revision: number }> {
    const args = confirmationArguments(contextOrMatch, matchOrContext);
    return await this.reviewInstapay(attemptId, expectedRevision, "paid", args.context, args.match, undefined);
  }

  public async rejectInstapay(
    attemptId: string,
    expectedRevision: number,
    reason: string,
    context: P6MutationContext,
  ): Promise<{ readonly paymentState: "rejected"; readonly revision: number }> {
    assertMutationContext(context);
    if (typeof reason !== "string") throw new D1DomainError("invalid_submission");
    let normalized: string;
    try { normalized = normalizeBoundedPlainText(reason, 1, 500, "InstaPay reconciliation rejection reason"); }
    catch (error) { return invalidSubmission(error); }
    return await this.reviewInstapay(attemptId, expectedRevision, "rejected", context, undefined, normalized);
  }

  private async notification(orderId:string,eventId:string,event:import("../../notifications/telegram-order.js").TelegramOrderEvent,now:number,
    revision:number,state:string,code:string|null) {
    if(!this.telegram)return [];
    const order=await this.telegram.orders.getOrder(orderId);
    if(order.id!==orderId||order.revision!==revision)throw new D1DomainError("revision_conflict");
    return telegramOrderStatements(this.database,this.telegram.target,eventId,event,now,{...order,paymentState:state,revision:revision+1},code);
  }

  private reviewEvidence(alias: "a" | "payment_attempts"): string {
    const proof = `EXISTS(SELECT 1 FROM proof_objects p WHERE p.payment_attempt_id=${alias}.id AND p.state='accepted')`;
    const privateEvidence = `(${alias}.receipt_delivery_mode='private' AND ${proof})`;
    return !this.telegramReceipts ? privateEvidence : `(${privateEvidence} OR (${alias}.receipt_delivery_mode='telegram' AND NOT ${proof}
      AND EXISTS(SELECT 1 FROM telegram_current_receipts r JOIN telegram_complete_manifests c ON c.event_id=r.event_id AND c.destination=r.destination
        WHERE r.payment_attempt_id=${alias}.id AND r.state='accepted')))`;
  }

  private async reviewInstapay<State extends "paid" | "rejected">(
    attemptIdValue: string,
    expectedRevisionValue: number,
    nextState: State,
    context: P6MutationContext,
    match: D1ExternalMatch | undefined,
    reason: string | undefined,
  ): Promise<{ readonly paymentState: State; readonly revision: number }> {
    const now = this.timestamp();
    let attemptId: string;
    try { attemptId = requireUuid(attemptIdValue); }
    catch (error) { return invalidSubmission(error); }
    assertIncrementable(expectedRevisionValue, "invalid_submission");
    const expectedRevision = expectedRevisionValue;
    const review = await this.getReviewAttempt(attemptId);
    if (review.paymentState !== "awaiting_manual_check" || !review.canReject) {
      throw new D1DomainError("invalid_transition");
    }
    if (nextState === "paid") {
      if (match === undefined || !review.canConfirm || review.transferCode !== match.transferCode
        || review.expectedAmountPiastres !== match.amountPiastres) throw new D1DomainError("invalid_transition");
    }
    if (review.revision !== expectedRevision) throw new D1DomainError("revision_conflict");
    const event = nextState === "paid" ? "instapay_manually_confirmed" : "instapay_manually_rejected";
    const eventId=this.id(now);
    const notification=await this.notification(review.orderId,eventId,event,now,expectedRevision,nextState,review.transferCode);
    const paymentValues: SqlValue[] = [nextState, now, attemptId];
    let matchPredicate = "";
    if (match !== undefined) {
      matchPredicate = " AND manual_reference = ? AND amount_piastres = ?";
      paymentValues.push(match.transferCode, match.amountPiastres);
    }
    paymentValues.push(expectedRevision, review.expectedAmountPiastres);
    const nextRevision = expectedRevision + 1;
    const results = await batch(this.database, [
      statement(this.database, `
        UPDATE payment_attempts SET state = ?, updated_at = ?
        WHERE id = ? AND method = 'instapay' AND state = 'awaiting_manual_check'
          ${matchPredicate}
          AND currency = 'EGP'
          AND ${this.reviewEvidence("payment_attempts")}
          AND EXISTS (SELECT 1 FROM orders o WHERE o.id = payment_attempts.order_id
            AND o.payment_method = 'instapay' AND o.payment_state = 'awaiting_manual_check'
            AND o.revision = ? AND o.total_piastres = ?)
        RETURNING id;
      `, paymentValues),
      guardOneChange(this.database, "revision_conflict"),
      statement(this.database, `
        UPDATE orders SET payment_state = ?, revision = revision + 1, updated_at = ?
        WHERE id = ? AND payment_method = 'instapay' AND payment_state = 'awaiting_manual_check' AND revision = ?;
      `, [nextState, now, review.orderId, expectedRevision]),
      guardOneChange(this.database, "revision_conflict"),
      eventInsert(this.database, {
        id: eventId, orderId: review.orderId, type: event, actorId: context.actorId,
        requestId: context.requestId, note: reason ?? null, createdAt: now,
      }),
      auditInsert(this.database, {
        id: this.id(now), actorId: context.actorId, action: event, entityType: "payment_attempt", entityId: attemptId,
        requestId: context.requestId,
        metadata: { payment_state: nextState, reconciliation: nextState === "paid" ? "externally_confirmed" : "rejected" },
        createdAt: now,
      }),
      guard(this.database, "service_unavailable", `
        NOT EXISTS (
          SELECT 1 FROM payment_attempts a JOIN orders o ON o.id = a.order_id
          WHERE a.id = ? AND a.state = ? AND o.id = ? AND o.payment_state = ? AND o.revision = ?
            AND ${this.reviewEvidence("a")}
        )
      `, [attemptId, nextState, review.orderId, nextState, nextRevision]),
      ...notification,
      statement(this.database, "SELECT revision FROM orders WHERE id = ?;", [review.orderId]),
    ]);
    const revision = numberField(requiredRow(resultRows(results.at(-1))).revision);
    if (revision !== nextRevision) throw new D1ServiceUnavailableError();
    return { paymentState: nextState, revision };
  }
}

export { D1InstaPayRepository as D1ProofRepository, D1InstaPayRepository as D1P6Repository };
