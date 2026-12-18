import { parseP6ExternalMatch,type P6ExternalMatch } from "./p6-validation.js";
/** Private-proof and opt-in Telegram review evidence share the same revision-protected payment mutation. */
import { isTelegramOrderEvent, recordTelegramOrderEvent, telegramOrderTarget, type TelegramOrderTarget } from "../notifications/telegram-events.js";
import type { P5OrderRepository } from "./p5-repository.js";
import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import { claimIdempotency, IdempotencyFingerprintConflictError, IdempotencyReplayExpiredError } from "../persistence/idempotency.js";
import { requireIdempotencyKey } from "./p4-validation.js";
import type { P6ProofCapabilityClaims } from "./p6-capability.js";
import { isP6ProofMediaType, type P6ProofMediaType, type P6ProofMetadata } from "./p6-image.js";
import { requireUuid } from "./p5-validation.js";
import { decodeP6ReviewCursor, encodeP6ReviewCursor, isP6ReviewCode, parseP6ReviewInput, p6ReceiptEvidence, p6ReviewEligibility, P6_REVIEW_STATES, type P6ReviewInput, type P6ReviewState, type P6ReviewSummary } from "./p6-review.js";

export class P6DomainError extends Error {
  public constructor(
    public readonly code:
      | "not_found"
      | "capability_invalid"
      | "capability_expired"
      | "capability_used"
      | "invalid_transition"
      | "revision_conflict"
      | "object_mismatch"
      | "invalid_proof"
      | "service_unavailable"
      | "idempotency_conflict"
      | "invalid_submission",
  ) {
    super(`P6 domain rule rejected the operation: ${code}.`);
    this.name = "P6DomainError";
  }
}

export interface P6RepositoryOptions {
  readonly telegram?: { readonly target: TelegramOrderTarget; readonly orders: Pick<P5OrderRepository, "getOrder"> };
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly objectKeyFactory?: () => string;
}

export interface P6MutationContext {
  readonly actorId: string;
  readonly requestId: string;
}

export interface P6ProofReservation extends P6ProofMetadata {
  readonly proofId: string;
  readonly attemptId: string;
  readonly orderId: string;
  readonly objectKey: string;
}

/** Optional library-only context; HTTP exposure remains a separate gated bundle. */
export interface P6ProofSubmissionContext {
  readonly orderReference: string;
  readonly idempotencyKey: string;
}

export interface P6ProofSubmissionReservation extends P6ProofReservation {
  readonly submission: "fresh" | "reserved" | "accepted";
}

export interface P6ReservedProof extends P6ProofReservation {}

export interface P6PrivateProofRecord extends P6ProofMetadata {
  readonly attemptId: string;
  readonly objectKey: string;
}

interface AttemptRow extends Record<string, unknown> {
  readonly id: string;
  readonly order_id: string;
  readonly state: string;
  readonly capability_version: number | string;
  readonly capability_expires_at: string | Date | null;
  readonly capability_consumed_at: string | Date | null;
  readonly manual_reference: string | null;
  readonly public_reference: string;
  readonly payment_method: string;
  readonly payment_state: string;
  readonly revision: number | string;
}

interface ProofRow extends Record<string, unknown> {
  readonly id: string;
  readonly payment_attempt_id: string;
  readonly object_key: string;
  readonly media_type: P6ProofMediaType;
  readonly byte_size: number | string;
  readonly width: number | string;
  readonly height: number | string;
  readonly checksum_sha256: string;
  readonly state: "reserved" | "accepted" | "abandoned";
  readonly order_id: string;
  readonly payment_state: string;
}

interface ReviewRow extends Record<string, unknown> {
  readonly id: string; readonly order_id: string; readonly public_reference: string;
  readonly order_status: P6ReviewSummary["orderStatus"]; readonly revision: number | string;
  readonly manual_reference: string | null; readonly amount_piastres: number | string;
  readonly total_piastres: number | string; readonly currency: string; readonly state: string;
  readonly payment_state: string; readonly attempt_method: string; readonly payment_method: string;
  readonly created_at: string; readonly has_proof: boolean; readonly receipt_delivery_mode: string; readonly telegram_forwarded: boolean;
}

// A single narrow SELECT shared by list/detail. Preserve PostgreSQL microseconds for keyset cursors.
const REVIEW_SELECT = `
  SELECT a.id, a.order_id, o.public_reference, o.status AS order_status, o.revision,
    a.manual_reference, a.amount_piastres, o.total_piastres, a.currency, a.state, o.payment_state,
    a.method AS attempt_method, o.payment_method,
    to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
    EXISTS (SELECT 1 FROM proof_objects p WHERE p.payment_attempt_id = a.id AND p.state = 'accepted') AS has_proof,
    a.receipt_delivery_mode,
    EXISTS (SELECT 1 FROM telegram_receipts r WHERE r.payment_attempt_id = a.id AND r.state = 'accepted'
      AND r.capability_version + 1 = a.capability_version AND a.capability_consumed_at IS NOT NULL
      AND r.capability_expires_at = a.capability_expires_at
      AND rf_telegram_receipt_complete(r.event_id, r.destination)) AS telegram_forwarded
  FROM payment_attempts a JOIN orders o ON o.id = a.order_id
`;

function reviewSummary(row: ReviewRow): P6ReviewSummary {
  const amount = Number(row.amount_piastres);
  const revision = Number(row.revision);
  if (row.attempt_method !== "instapay" || row.payment_method !== "instapay"
    || !P6_REVIEW_STATES.includes(row.state as P6ReviewState) || row.state !== row.payment_state
    || row.currency !== "EGP" || !Number.isSafeInteger(amount) || amount <= 0 || amount !== Number(row.total_piastres)
    || !Number.isSafeInteger(revision) || revision < 0 || typeof row.has_proof !== "boolean" || typeof row.telegram_forwarded !== "boolean"
    || !["private", "telegram"].includes(row.receipt_delivery_mode)
    || (row.manual_reference !== null && !isP6ReviewCode(row.manual_reference))) throw new P6DomainError("service_unavailable");
  return {
    attemptId: row.id, orderId: row.order_id, reference: row.public_reference, orderStatus: row.order_status,
    revision, transferCode: row.manual_reference, expectedAmountPiastres: amount, currency: "EGP",
    paymentState: row.state as P6ReviewState, createdAt: row.created_at, hasProof: row.has_proof,
    ...(row.receipt_delivery_mode === "telegram" ? { telegramReceiptForwarded: row.telegram_forwarded } : {}),
    ...p6ReviewEligibility(row.state, row.payment_state, p6ReceiptEvidence(row.receipt_delivery_mode, row.has_proof, row.telegram_forwarded), row.manual_reference),
  };
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function safeUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let timestamp = BigInt(Date.now());
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function safeObjectKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `proof/${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function metadataFrom(row: ProofRow): P6ProofMetadata {
  return {
    mediaType: row.media_type,
    byteSize: Number(row.byte_size),
    width: Number(row.width),
    height: Number(row.height),
    checksumSha256: row.checksum_sha256,
  };
}

function sameMetadata(left: P6ProofMetadata, right: P6ProofMetadata): boolean {
  return left.mediaType === right.mediaType
    && left.byteSize === right.byteSize
    && left.width === right.width
    && left.height === right.height
    && left.checksumSha256 === right.checksumSha256;
}

function assertProofMetadata(metadata: P6ProofMetadata): void {
  if (
    !isP6ProofMediaType(metadata.mediaType)
    || !Number.isSafeInteger(metadata.byteSize) || metadata.byteSize < 1 || metadata.byteSize > 2 * 1024 * 1024
    || !Number.isSafeInteger(metadata.width) || metadata.width < 1 || metadata.width > 4096
    || !Number.isSafeInteger(metadata.height) || metadata.height < 1 || metadata.height > 4096
    || metadata.width * metadata.height > 12_000_000
    || !/^[a-f0-9]{64}$/u.test(metadata.checksumSha256)
  ) throw new P6DomainError("invalid_proof");
}

/** Minimum quiet window is eligibility only; object fencing still arbitrates any unresolved put. */
export const P6_RECONCILIATION_GRACE_MS = 15 * 60 * 1000;
export const P6_RECONCILIATION_RETRY_MS = 15 * 60 * 1000;
const RESERVED_PROOF_SELECT = `SELECT p.id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size,
  p.width, p.height, p.checksum_sha256, p.state, a.order_id, o.payment_state
  FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id JOIN orders o ON o.id = a.order_id`;
const RESERVED_PROOF_ELIGIBILITY = `WHERE p.state = 'reserved' AND a.state = 'proof_reserved' AND o.payment_state = 'proof_reserved'
  AND a.method = 'instapay' AND o.payment_method = 'instapay'
  AND p.created_at <= $2 AND a.capability_expires_at <= $2`;
function reservedProofFrom(row: ProofRow): P6ReservedProof {
  return { proofId: row.id, attemptId: row.payment_attempt_id, orderId: row.order_id, objectKey: row.object_key, ...metadataFrom(row) };
}

/** SQL-only P6 state machine. It never creates a storage client, URL, or route. */
export class P6ProofRepository {
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly objectKeyFactory: () => string;
  private readonly telegram: P6RepositoryOptions["telegram"];

  public constructor(private readonly database: SqlExecutor, options: P6RepositoryOptions = {}) {
    this.telegram = options.telegram ? { target: telegramOrderTarget(options.telegram.target), orders: options.telegram.orders } : undefined;
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? safeUuidV7;
    this.objectKeyFactory = options.objectKeyFactory ?? safeObjectKey;
  }

  /** Issues only capability claims for a pre-existing synthetic/manual InstaPay attempt. */
  public async prepareCapability(attemptId: string, orderReference: string, expiresAt: string): Promise<P6ProofCapabilityClaims> {
    const timestamp = new Date(this.now()).toISOString();
    if (Number.isNaN(new Date(expiresAt).getTime()) || new Date(expiresAt).getTime() <= this.now()) throw new P6DomainError("capability_expired");
    return await withinTransaction(this.database, async () => {
      const current = await this.requireAttempt(attemptId);
      if (current.public_reference !== orderReference || current.payment_method !== "instapay" || current.payment_state !== "awaiting_proof" || current.state !== "awaiting_proof") {
        throw new P6DomainError("invalid_transition");
      }
      const updated = await this.database.query<AttemptRow>(`
        UPDATE payment_attempts
        SET capability_version = capability_version + 1, capability_expires_at = $1,
          capability_consumed_at = NULL, updated_at = $2
        WHERE id = $3 AND state = 'awaiting_proof' AND capability_version = $4
          AND manual_instructions_snapshot IS NULL
        RETURNING id, order_id, state, capability_version, capability_expires_at, capability_consumed_at,
          manual_reference, (SELECT public_reference FROM orders WHERE id = payment_attempts.order_id) AS public_reference,
          (SELECT payment_method FROM orders WHERE id = payment_attempts.order_id) AS payment_method,
          (SELECT payment_state FROM orders WHERE id = payment_attempts.order_id) AS payment_state,
          (SELECT revision FROM orders WHERE id = payment_attempts.order_id) AS revision;
      `, [expiresAt, timestamp, attemptId, Number(current.capability_version)]);
      const row = updated.rows[0];
      if (row === undefined) throw new P6DomainError("revision_conflict");
      return {
        attemptId: row.id,
        orderReference: row.public_reference,
        capabilityVersion: Number(row.capability_version),
        expiresAt: iso(row.capability_expires_at ?? expiresAt),
      };
    });
  }

  /** Reserves one random object key and consumes a verified capability atomically. */
  public async reserveProof(
    claims: P6ProofCapabilityClaims,
    metadata: P6ProofMetadata,
    submission?: P6ProofSubmissionContext,
  ): Promise<P6ProofSubmissionReservation> {
    assertProofMetadata(metadata);
    if (submission !== undefined) {
      if (submission.orderReference !== claims.orderReference) throw new P6DomainError("capability_invalid");
      try { requireIdempotencyKey(submission.idempotencyKey); }
      catch { throw new P6DomainError("invalid_submission"); }
    }
    const now = this.now();
    if (new Date(claims.expiresAt).getTime() <= now) throw new P6DomainError("capability_expired");
    const timestamp = new Date(now).toISOString();
    return await withinTransaction(this.database, async () => {
      const proofId = this.idFactory();
      if (submission !== undefined) {
        let replay: string | undefined;
        try {
          replay = await claimIdempotency(this.database, {
            scope: "p6-proof-submission", route: "instapay-proof", key: submission.idempotencyKey,
            fingerprint: JSON.stringify({
              attemptId: claims.attemptId, orderReference: claims.orderReference,
              capabilityVersion: claims.capabilityVersion, expiresAt: claims.expiresAt,
              mediaType: metadata.mediaType, byteSize: metadata.byteSize,
              width: metadata.width, height: metadata.height, checksumSha256: metadata.checksumSha256,
            }),
            safeResponseReference: proofId, now,
            ttlSeconds: (new Date(claims.expiresAt).getTime() - now) / 1_000,
            idFactory: this.idFactory,
          });
        } catch (error) {
          if (error instanceof IdempotencyFingerprintConflictError || error instanceof IdempotencyReplayExpiredError) {
            throw new P6DomainError("idempotency_conflict");
          }
          throw error;
        }
        if (replay !== undefined) {
          const proof = await this.requireProof(replay);
          const attempt = await this.requireAttempt(claims.attemptId);
          if (proof.payment_attempt_id !== claims.attemptId || attempt.public_reference !== claims.orderReference
            || attempt.payment_method !== "instapay" || Number(attempt.capability_version) !== claims.capabilityVersion + 1
            || attempt.capability_consumed_at === null || attempt.capability_expires_at === null
            || iso(attempt.capability_expires_at) !== claims.expiresAt
            || !sameMetadata(metadataFrom(proof), metadata)) throw new P6DomainError("capability_invalid");
          if (proof.state === "abandoned") throw new P6DomainError("capability_used");
          // Accepted retries acknowledge the original submission, never live staff/payment status.
          return { proofId: proof.id, attemptId: proof.payment_attempt_id, orderId: proof.order_id,
            objectKey: proof.object_key, ...metadataFrom(proof), submission: proof.state };
        }
      }
      const claimed = await this.database.query<AttemptRow>(`
        UPDATE payment_attempts
        SET state = 'proof_reserved', capability_consumed_at = $1,
          capability_version = capability_version + 1, updated_at = $1
        WHERE id = $2 AND method = 'instapay' AND receipt_delivery_mode = 'private' AND state = 'awaiting_proof'
          AND capability_version = $3 AND capability_expires_at = $4
          AND capability_expires_at > $1 AND capability_consumed_at IS NULL
        RETURNING id, order_id, state, capability_version, capability_expires_at, capability_consumed_at, manual_reference,
          (SELECT public_reference FROM orders WHERE id = payment_attempts.order_id) AS public_reference,
          (SELECT payment_method FROM orders WHERE id = payment_attempts.order_id) AS payment_method,
          (SELECT payment_state FROM orders WHERE id = payment_attempts.order_id) AS payment_state,
          (SELECT revision FROM orders WHERE id = payment_attempts.order_id) AS revision;
      `, [timestamp, claims.attemptId, claims.capabilityVersion, claims.expiresAt]);
      const attempt = claimed.rows[0];
      if (attempt === undefined) {
        const current = await this.requireAttempt(claims.attemptId);
        if (current.capability_expires_at !== null && new Date(iso(current.capability_expires_at)).getTime() <= this.now()) throw new P6DomainError("capability_expired");
        if (current.state !== "awaiting_proof" || current.capability_consumed_at !== null) throw new P6DomainError("capability_used");
        throw new P6DomainError("capability_invalid");
      }
      if (attempt.public_reference !== claims.orderReference || attempt.payment_state !== "awaiting_proof") throw new P6DomainError("capability_invalid");
      const order = await this.database.query<{ id: string }>(`
        UPDATE orders SET payment_state = 'proof_reserved', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'instapay' AND payment_state = 'awaiting_proof'
        RETURNING id;
      `, [timestamp, attempt.order_id]);
      if (order.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const objectKey = this.objectKeyFactory();
      await this.database.query(`
        INSERT INTO proof_objects (
          id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, created_at, accepted_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'reserved', $9, NULL);
      `, [proofId, attempt.id, objectKey, metadata.mediaType, metadata.byteSize, metadata.width, metadata.height, metadata.checksumSha256, timestamp]);
      await this.appendEvent(attempt.order_id, "instapay_proof_reserved", null, "system-proof-reservation", null, timestamp);
      await this.appendAudit(null, "instapay_proof_reserved", "payment_attempt", attempt.id, "system-proof-reservation", { proof_state: "reserved" }, timestamp);
      return { proofId, attemptId: attempt.id, orderId: attempt.order_id, objectKey, ...metadata, submission: "fresh" };
    });
  }

  /** Finalizes only a reservation whose observed private object still matches all saved metadata. */
  public async finalizeProof(proofId: string, observed: P6ProofMetadata): Promise<void> {
    assertProofMetadata(observed);
    const timestamp = new Date(this.now()).toISOString();
    await withinTransaction(this.database, async () => {
      const proof = await this.requireProof(proofId);
      if (proof.state === "accepted") {
        if (!sameMetadata(metadataFrom(proof), observed)) throw new P6DomainError("object_mismatch");
        return;
      }
      if (proof.state !== "reserved" || proof.payment_state !== "proof_reserved" || !sameMetadata(metadataFrom(proof), observed)) throw new P6DomainError("object_mismatch");
      const proofUpdate = await this.database.query<{ id: string }>(`
        UPDATE proof_objects SET state = 'accepted', accepted_at = $1 WHERE id = $2 AND state = 'reserved' RETURNING id;
      `, [timestamp, proofId]);
      if (proofUpdate.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const payment = await this.database.query<{ id: string }>(`
        UPDATE payment_attempts SET state = 'awaiting_manual_check', updated_at = $1
        WHERE id = $2 AND method = 'instapay' AND state = 'proof_reserved' RETURNING id;
      `, [timestamp, proof.payment_attempt_id]);
      if (payment.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const order = await this.database.query<{ id: string }>(`
        UPDATE orders SET payment_state = 'awaiting_manual_check', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'instapay' AND payment_state = 'proof_reserved' RETURNING id;
      `, [timestamp, proof.order_id]);
      if (order.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      await this.appendEvent(proof.order_id, "instapay_proof_awaiting_manual_check", null, "system-proof-finalization", null, timestamp);
      await this.appendAudit(null, "instapay_proof_accepted", "payment_attempt", proof.payment_attempt_id, "system-proof-finalization", { proof_state: "accepted", payment_state: "awaiting_manual_check" }, timestamp);
    });
  }

  /** Abandons only a known failed reservation; a future capability issuance uses a newer version. */
  public async abandonProof(proofId: string): Promise<void> {
    const timestamp = new Date(this.now()).toISOString();
    await withinTransaction(this.database, async () => {
      const proof = await this.requireProof(proofId);
      if (proof.state === "accepted") throw new P6DomainError("invalid_transition");
      if (proof.state === "abandoned") return;
      const proofUpdate = await this.database.query<{ id: string }>(`
        UPDATE proof_objects SET state = 'abandoned' WHERE id = $1 AND state = 'reserved' RETURNING id;
      `, [proofId]);
      if (proofUpdate.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const payment = await this.database.query<{ id: string }>(`
        UPDATE payment_attempts SET state = 'awaiting_proof', capability_expires_at = NULL, updated_at = $1
        WHERE id = $2 AND method = 'instapay' AND state = 'proof_reserved' RETURNING id;
      `, [timestamp, proof.payment_attempt_id]);
      if (payment.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const order = await this.database.query<{ id: string }>(`
        UPDATE orders SET payment_state = 'awaiting_proof', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'instapay' AND payment_state = 'proof_reserved' RETURNING id;
      `, [timestamp, proof.order_id]);
      if (order.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      await this.appendEvent(proof.order_id, "instapay_proof_abandoned", null, "system-proof-reconciler", null, timestamp);
      await this.appendAudit(null, "instapay_proof_abandoned", "payment_attempt", proof.payment_attempt_id, "system-proof-reconciler", { proof_state: "abandoned" }, timestamp);
    });
  }

  /** One persisted retry lease, committed before object I/O; no business-state/evidence mutation. */
  public async claimReservedProof(): Promise<P6ReservedProof | undefined> {
    const now = this.now();
    const result = await this.database.query<ProofRow>(`
      WITH candidate AS (
        ${RESERVED_PROOF_SELECT}
        ${RESERVED_PROOF_ELIGIBILITY}
          AND (p.reconciliation_after IS NULL OR p.reconciliation_after <= $1)
        ORDER BY COALESCE(p.reconciliation_after, p.created_at), p.id
        LIMIT 1 FOR UPDATE OF p SKIP LOCKED
      )
      UPDATE proof_objects p SET reconciliation_after = $3
      FROM candidate c WHERE p.id = c.id AND p.state = 'reserved'
      RETURNING p.id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size, p.width, p.height,
        p.checksum_sha256, p.state, c.order_id, c.payment_state;
    `, [new Date(now).toISOString(), new Date(now - P6_RECONCILIATION_GRACE_MS).toISOString(),
      new Date(now + P6_RECONCILIATION_RETRY_MS).toISOString()]);
    const row = result.rows[0];
    return row === undefined ? undefined : reservedProofFrom(row);
  }

  public async listReservedProofs(limit: number): Promise<readonly P6ReservedProof[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new P6DomainError("service_unavailable");
    const result = await this.database.query<ProofRow>(`
      ${RESERVED_PROOF_SELECT}
      ${RESERVED_PROOF_ELIGIBILITY}
      ORDER BY p.created_at ASC, p.id ASC LIMIT $1;
    `, [limit, new Date(this.now() - P6_RECONCILIATION_GRACE_MS).toISOString()]);
    return result.rows.map(reservedProofFrom);
  }

  /** Protected-only keyset queue. No customer join, broad snapshots, COUNT or object-store access. */
  public async listReviewAttempts(input: P6ReviewInput): Promise<{ readonly items: readonly P6ReviewSummary[]; readonly nextCursor?: string }> {
    const query = parseP6ReviewInput(input);
    const cursor = decodeP6ReviewCursor(query);
    const clauses = ["a.method = 'instapay'", "o.payment_method = 'instapay'"];
    const values: unknown[] = [];
    if (query.state !== "all") { values.push(query.state); clauses.push(`a.state = $${values.length}`); }
    if (query.code !== undefined) { values.push(query.code); clauses.push(`a.manual_reference = $${values.length}`); }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.id);
      clauses.push(`(a.created_at, a.id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
    }
    values.push(query.limit + 1);
    const result = await this.database.query<ReviewRow>(`${REVIEW_SELECT}
      WHERE ${clauses.join(" AND ")}
      ORDER BY a.created_at DESC, a.id DESC LIMIT $${values.length};
    `, values);
    const items = result.rows.slice(0, query.limit).map(reviewSummary);
    const last = items.at(-1);
    return { items, ...(result.rows.length > query.limit && last !== undefined ? {
      nextCursor: encodeP6ReviewCursor({ at: last.createdAt, id: last.attemptId, state: query.state, code: query.code ?? null }),
    } : {}) };
  }

  public async getReviewAttempt(attemptId: string): Promise<P6ReviewSummary> {
    const id = requireUuid(attemptId, "payment attempt ID");
    const result = await this.database.query<ReviewRow>(`${REVIEW_SELECT}
      WHERE a.id = $1 AND a.method = 'instapay' AND o.payment_method = 'instapay' LIMIT 1;
    `, [id]);
    if (result.rows[0] === undefined) throw new P6DomainError("not_found");
    return reviewSummary(result.rows[0]);
  }

  public async getPrivateProof(attemptId: string): Promise<P6PrivateProofRecord> {
    const result = await this.database.query<ProofRow>(`
      SELECT p.id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size, p.width, p.height, p.checksum_sha256, p.state,
        a.order_id, o.payment_state
      FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id JOIN orders o ON o.id = a.order_id
      WHERE p.payment_attempt_id = $1 AND p.state = 'accepted' AND a.method = 'instapay'
        AND a.state IN ('awaiting_manual_check', 'paid', 'rejected')
      LIMIT 1;
    `, [attemptId]);
    const row = result.rows[0];
    if (row === undefined) throw new P6DomainError("not_found");
    return { attemptId: row.payment_attempt_id, objectKey: row.object_key, ...metadataFrom(row) };
  }

  public async confirmInstapay(attemptId: string, expectedRevision: number, context: P6MutationContext, match:P6ExternalMatch): Promise<{ readonly paymentState: "paid"; readonly revision: number }> {
    let parsed:P6ExternalMatch;try{parsed=parseP6ExternalMatch(match);}catch{throw new P6DomainError("invalid_submission");}
    return await this.reviewInstapay(attemptId, expectedRevision, "paid", context, undefined,parsed);
  }

  public async rejectInstapay(attemptId: string, expectedRevision: number, reason: string, context: P6MutationContext): Promise<{ readonly paymentState: "rejected"; readonly revision: number }> {
    return await this.reviewInstapay(attemptId, expectedRevision, "rejected", context, reason);
  }

  private async reviewInstapay<State extends "paid" | "rejected">(
    attemptId: string,
    expectedRevision: number,
    nextState: State,
    context: P6MutationContext,
    reason: string | undefined,
    match?:P6ExternalMatch,
  ): Promise<{ readonly paymentState: State; readonly revision: number }> {
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const attempt = (await this.database.query<ReviewRow>(`${REVIEW_SELECT} WHERE a.id = $1 FOR UPDATE OF a, o;`, [attemptId])).rows[0];
      if (!attempt) throw new P6DomainError("not_found");
      const eligibility = reviewSummary(attempt);
      if (nextState === "paid" ? !eligibility.canConfirm : !eligibility.canReject) throw new P6DomainError("invalid_transition");
      if(nextState==="paid" && (!match || eligibility.transferCode!==match.transferCode || eligibility.expectedAmountPiastres!==match.amountPiastres))throw new P6DomainError("invalid_transition");
      if (Number(attempt.revision) !== expectedRevision) throw new P6DomainError("revision_conflict");
      const payment = await this.database.query<{ id: string }>(`
        UPDATE payment_attempts SET state = $1, updated_at = $2
        WHERE id = $3 AND method = 'instapay' AND state = 'awaiting_manual_check'
          AND ($4::text IS NULL OR (manual_reference=$4 AND amount_piastres=$5)) RETURNING id;
      `, [nextState, timestamp, attemptId,match?.transferCode??null,match?.amountPiastres??null]);
      if (payment.rows[0] === undefined) throw new P6DomainError("revision_conflict");
      const order = await this.database.query<{ revision: number | string }>(`
        UPDATE orders SET payment_state = $1, revision = revision + 1, updated_at = $2
        WHERE id = $3 AND payment_method = 'instapay' AND payment_state = 'awaiting_manual_check' AND revision = $4
        RETURNING revision;
      `, [nextState, timestamp, attempt.order_id, expectedRevision]);
      const row = order.rows[0];
      if (row === undefined) throw new P6DomainError("revision_conflict");
      const event = nextState === "paid" ? "instapay_manually_confirmed" : "instapay_manually_rejected";
      await this.appendEvent(attempt.order_id, event, context.actorId, context.requestId, reason ?? null, timestamp);
      await this.appendAudit(context.actorId, event, "payment_attempt", attemptId, context.requestId, {
        payment_state: nextState,
        reconciliation: nextState === "paid" ? "externally_confirmed" : "rejected",
      }, timestamp);
      return { paymentState: nextState, revision: Number(row.revision) } as { readonly paymentState: State; readonly revision: number };
    });
  }

  private async requireAttempt(attemptId: string): Promise<AttemptRow> {
    const result = await this.database.query<AttemptRow>(`
      SELECT a.id, a.order_id, a.state, a.capability_version, a.capability_expires_at, a.capability_consumed_at, a.manual_reference,
        o.public_reference, o.payment_method, o.payment_state, o.revision
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE a.id = $1;
    `, [attemptId]);
    const row = result.rows[0];
    if (row === undefined) throw new P6DomainError("not_found");
    return row;
  }

  private async requireProof(proofId: string): Promise<ProofRow> {
    const result = await this.database.query<ProofRow>(`
      SELECT p.id, p.payment_attempt_id, p.object_key, p.media_type, p.byte_size, p.width, p.height, p.checksum_sha256, p.state,
        a.order_id, o.payment_state
      FROM proof_objects p JOIN payment_attempts a ON a.id = p.payment_attempt_id JOIN orders o ON o.id = a.order_id WHERE p.id = $1;
    `, [proofId]);
    const row = result.rows[0];
    if (row === undefined) throw new P6DomainError("not_found");
    return row;
  }

  private async appendEvent(orderId: string, type: string, actorId: string | null, requestId: string, note: string | null, timestamp: string): Promise<void> {
    const eventId = this.idFactory();
    await this.database.query(`
      INSERT INTO order_events (id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7);
    `, [eventId, orderId, type, actorId, requestId, note, timestamp]);
    if (this.telegram && isTelegramOrderEvent(type)) {
      await recordTelegramOrderEvent(this.database, this.telegram.target, { id: eventId, type, at: timestamp }, await this.telegram.orders.getOrder(orderId));
    }
  }

  private async appendAudit(actorId: string | null, action: string, entityType: string, entityId: string, requestId: string, metadata: Record<string, string>, timestamp: string): Promise<void> {
    await this.database.query(`
      INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8);
    `, [this.idFactory(), actorId, action, entityType, entityId, requestId, JSON.stringify(metadata), timestamp]);
  }
}
