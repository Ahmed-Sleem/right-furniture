/** Telegram receipt domain commands. No HTTP mount, image inspection, binary storage or payment approval. */
import { TelegramRecoveryHandoff, requireTelegramHandoffCode } from "./telegram-recovery-handoff.js";
import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import { claimIdempotency, IdempotencyFingerprintConflictError, IdempotencyReplayExpiredError } from "../persistence/idempotency.js";
import { P6ProofCapabilityService, type P6ProofCapabilityClaims } from "../workflows/p6-capability.js";
import { isAdminActorId } from "../security/admin-contract.js";
import { isRequestId } from "../request-id.js";
import { parseTelegramReceiptRecovery } from "../workflows/p6-validation.js";
import { requireUuid } from "../workflows/p5-validation.js";
import { P6DomainError, type P6MutationContext } from "../workflows/p6-repository.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import type { P5OrderRepository } from "../workflows/p5-repository.js";
import { recordTelegramOrderEvent, telegramOrderTarget, type TelegramOrderTarget } from "./telegram-events.js";
import { formatTelegramOrder } from "./telegram-order.js";
import { deliverTelegramPart, TelegramDeliveryLedger } from "./telegram-ledger.js";
import { TELEGRAM_LIMITS, type TelegramSender } from "./telegram-transport.js";

export interface TelegramReceiptProgress {
  readonly state: "pending" | "sending" | "sent" | "retry" | "uncertain" | "failed";
  readonly retryAfterSeconds?: number;
  readonly acceptedParts: number;
  readonly totalParts: number;
}
interface Attempt extends Record<string, unknown> {
  status: string; manual_instructions_snapshot: unknown; revision: number | string; id: string; order_id: string; state: string; payment_state: string; method: string; payment_method: string;
  public_reference: string; receipt_delivery_mode: string; capability_version: number;
  capability_expires_at: Date | string | null; capability_consumed_at: Date | string | null;
  amount_piastres: number | string; total_piastres: number | string; currency: string; manual_reference: string | null;
}
interface Receipt extends Record<string, unknown> {
  event_id: string; destination: string; state: "pending" | "accepted"; byte_size: number;
  capability_version: number; capability_expires_at: Date | string; transport_sha256: string;
}
const iso = (value: Date | string) => new Date(value).toISOString();
const bad = () => new P6DomainError("capability_invalid");

/** Orders must share this request-scoped SQL executor. Provider I/O is always outside transactions. */
export class TelegramReceiptWorkflow {
  private readonly target: TelegramOrderTarget;
  private readonly ledger: TelegramDeliveryLedger;
  public constructor(private readonly database: SqlExecutor, private readonly capabilities: P6ProofCapabilityService,
    private readonly orders: Pick<P5OrderRepository, "getOrder">, target: TelegramOrderTarget,
    private readonly sender: TelegramSender, private readonly now: () => number = Date.now) {
    this.target = telegramOrderTarget(target);
    if (sender.destination !== this.target.destination) throw new Error("Receipt destination mismatch.");
    this.ledger = new TelegramDeliveryLedger(database, now);
  }

  private async claims(capability: string, reference: string): Promise<P6ProofCapabilityClaims> {
    const result = await this.capabilities.verify(capability, { orderReference: reference });
    if (result.kind === "expired") throw new P6DomainError("capability_expired");
    if (result.kind !== "valid") throw bad();
    return result.claims;
  }
  private async lockedAttempt(id: string): Promise<Attempt | undefined> {
    return (await this.database.query<Attempt>(`SELECT a.*, o.public_reference, o.payment_method, o.payment_state, o.total_piastres, o.revision, o.status
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE a.id = $1 FOR UPDATE OF a, o;`, [id])).rows[0];
  }
  private businessMatches(row: Attempt): boolean {
    return row.method === "instapay" && row.payment_method === "instapay" && row.receipt_delivery_mode === "telegram"
      && !!row.manual_reference && row.currency === "EGP" && Number.isSafeInteger(Number(row.amount_piastres))
      && Number(row.amount_piastres) > 0 && Number(row.amount_piastres) === Number(row.total_piastres);
  }
  private async attempt(claims: P6ProofCapabilityClaims): Promise<Attempt> {
    const row = await this.lockedAttempt(claims.attemptId);
    if (!row || !this.businessMatches(row) || row.public_reference !== claims.orderReference
      || row.capability_expires_at === null || iso(row.capability_expires_at) !== claims.expiresAt
      || new Date(claims.expiresAt).getTime() <= this.now()) throw bad();
    return row;
  }
  private receiptMatches(row: Receipt, attempt: Attempt): boolean {
    return row.destination === this.target.destination && Number(attempt.capability_version) === Number(row.capability_version) + 1
      && attempt.capability_expires_at !== null && iso(attempt.capability_expires_at) === iso(row.capability_expires_at)
      && attempt.capability_consumed_at !== null && attempt.state === attempt.payment_state
      && (row.state === "pending" ? attempt.state === "proof_reserved" : ["awaiting_manual_check", "paid", "rejected"].includes(attempt.state));
  }
  private async receipt(claims: P6ProofCapabilityClaims, attempt: Attempt): Promise<Receipt | undefined> {
    const row = (await this.database.query<Receipt>("SELECT * FROM telegram_receipts WHERE payment_attempt_id = $1 AND capability_version = $2;", [claims.attemptId, claims.capabilityVersion])).rows[0];
    if (row) {
      if (!this.receiptMatches(row, attempt) || Number(row.capability_version) !== claims.capabilityVersion
        || iso(row.capability_expires_at) !== claims.expiresAt) throw bad();
    } else if (Number(attempt.capability_version) !== claims.capabilityVersion || attempt.capability_consumed_at !== null
      || attempt.state !== "awaiting_proof" || attempt.payment_state !== "awaiting_proof") throw bad();
    return row;
  }

  /** One admitted provider part per invocation; caller may continue under a separately bounded HTTP request budget. */
  public async submit(capability: string, reference: string, idempotencyKey: string, bytes: Uint8Array, signal?: AbortSignal): Promise<TelegramReceiptProgress> {
    const claims = await this.claims(capability, reference);
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > TELEGRAM_LIMITS.fileBytes) throw new P6DomainError("invalid_submission");
    try { requireIdempotencyKey(idempotencyKey); } catch { throw new P6DomainError("invalid_submission"); }
    // Opaque transport replay identity only: no type/signature/decoder/authenticity inspection.
    const transient = new Uint8Array(bytes);
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", transient))].map((n) => n.toString(16).padStart(2, "0")).join("");
    const eventId = await withinTransaction(this.database, async () => {
      const attempt = await this.attempt(claims); const existing = await this.receipt(claims, attempt);
      if (existing && (Number(existing.byte_size) !== transient.length || existing.transport_sha256 !== digest)) throw new P6DomainError("idempotency_conflict");
      const id = existing?.event_id ?? crypto.randomUUID();
      try {
        await claimIdempotency(this.database, { scope: "telegram-receipt", route: "instapay-receipt", key: idempotencyKey,
          fingerprint: JSON.stringify({ ...claims, destination: this.target.destination, byteSize: transient.length, transportSha256: digest }),
          safeResponseReference: id, now: this.now(), ttlSeconds: (new Date(claims.expiresAt).getTime() - this.now()) / 1000, idFactory: crypto.randomUUID.bind(crypto) });
      } catch (error) {
        if (error instanceof IdempotencyFingerprintConflictError || error instanceof IdempotencyReplayExpiredError) throw new P6DomainError("idempotency_conflict");
        throw error;
      }
      if (existing) return id;
      const timestamp = new Date(this.now()).toISOString();
      await this.database.query(`UPDATE payment_attempts SET state = 'proof_reserved', capability_version = capability_version + 1,
        capability_consumed_at = $2, updated_at = $2 WHERE id = $1;`, [claims.attemptId, timestamp]);
      await this.database.query(`UPDATE orders SET payment_state = 'proof_reserved', revision = revision + 1, updated_at = $2 WHERE id = $1;`, [attempt.order_id, timestamp]);
      await this.event(attempt.order_id, id, "instapay_receipt_forwarding_requested", timestamp);
      const order = await this.orders.getOrder(attempt.order_id);
      if (order.id !== attempt.order_id || order.reference !== reference) throw bad();
      const texts = formatTelegramOrder({ order, eventId: id, event: "instapay_receipt_forwarding_requested", occurredAt: timestamp,
        transferCode: attempt.manual_reference, dashboardOrigin: this.target.dashboardOrigin });
      await this.ledger.enqueue(id, this.target.destination, texts, `Order ${reference}\nTransfer code: ${attempt.manual_reference}\nReceipt for staff review. Not payment confirmation.`);
      await this.database.query(`INSERT INTO telegram_receipts (payment_attempt_id, event_id, destination, capability_version, capability_expires_at, byte_size, transport_sha256)
        VALUES ($1,$2,$3,$4,$5,$6,$7);`, [claims.attemptId, id, this.target.destination, claims.capabilityVersion, claims.expiresAt, transient.length, digest]);
      return id;
    });
    // Replays after accepted/paid/rejected acknowledge the original receipt; no new provider request.
    const before = await this.check(capability, reference);
    if (before.state === "sent" || before.state === "failed") return before;
    await deliverTelegramPart(this.ledger, this.sender, this.target.destination, { eventId, bytes: transient, ...(signal ? { signal } : {}) });
    return await this.check(capability, reference);
  }

  /** Scoped POST-style status/reconciliation command, NOT a public order-code lookup or side-effecting GET. */
  public async check(capability: string, reference: string): Promise<TelegramReceiptProgress> {
    const claims = await this.claims(capability, reference);
    return await withinTransaction(this.database, async () => {
      const attempt = await this.attempt(claims); const receipt = await this.receipt(claims, attempt);
      if (!receipt) return { state: "pending", acceptedParts: 0, totalParts: 0 };
      const progress = await this.ledger.status(receipt.event_id, receipt.destination);
      if (!progress) throw new P6DomainError("service_unavailable");
      if (receipt.state === "accepted") return { state: "sent", acceptedParts: progress.accepted, totalParts: progress.parts };
      if (progress.state === "accepted") {
        await this.finalize(attempt, receipt);
        return { state: "sent", acceptedParts: progress.accepted, totalParts: progress.parts };
      }
      const state = progress.state === "dead" ? "failed" : progress.state === "unknown" ? "uncertain" : progress.state;
      return { state, acceptedParts: progress.accepted, totalParts: progress.parts,
        ...(state === "retry" ? { retryAfterSeconds: await this.ledger.retryAfterSeconds(receipt.event_id, receipt.destination) } : {}) };
    });
  }
  /** Staff-only reconciliation of SAVED acknowledgements, not authority to send/renew or attest missing delivery. */
  public async reconcileForStaff(attemptId: string, expectedRevision: number, context: P6MutationContext): Promise<{ readonly paymentState: "awaiting_manual_check"; readonly revision: number }> {
    requireUuid(attemptId, "payment attempt ID");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0
      || !isAdminActorId(context.actorId) || !isRequestId(context.requestId)) throw new P6DomainError("invalid_submission");
    return await withinTransaction(this.database, async () => {
      const attempt = await this.lockedAttempt(attemptId);
      if (!attempt || !this.businessMatches(attempt)) throw new P6DomainError("not_found");
      if (Number(attempt.revision) !== expectedRevision) throw new P6DomainError("revision_conflict");
      const receipt = (await this.database.query<Receipt>("SELECT * FROM telegram_receipts WHERE payment_attempt_id = $1 AND capability_version = $2;", [attemptId, Number(attempt.capability_version) - 1])).rows[0];
      if (!receipt || !this.receiptMatches(receipt, attempt)
        || !["proof_reserved", "awaiting_manual_check"].includes(attempt.state)) throw new P6DomainError("invalid_transition");
      // Same finalization and SQL evidence guard as customer status. Never manufacture a lost acknowledgement.
      const changed = await this.finalize(attempt, receipt, context);
      return { paymentState: "awaiting_manual_check", revision: Number(attempt.revision) + (changed ? 1 : 0) };
    });
  }

  /** Library-only staff recovery. Caller must authenticate staff and arrange a separately secured customer handoff.
   * Never expose via code-only lookup, order replay, or automatic customer retry. Old generations stay immutable.
   */
  public async recoverForStaff(attemptId: string, input: unknown, context: P6MutationContext): Promise<{
    readonly paymentState: "awaiting_proof"; readonly revision: number;
    readonly proofUpload: { readonly capability: string; readonly expiresAt: string };
  }> {
    return await this.recover(attemptId, input, context);
  }

  /** Customer library challenge creation only; no order existence lookup or authority rotation. */
  public async createRecoveryHandoff(reference: string) { return await new TelegramRecoveryHandoff(this.database, this.capabilities, this.now).create(reference); }
  public async redeemRecoveryHandoff(reference: string, browserSecret: string) { return await new TelegramRecoveryHandoff(this.database, this.capabilities, this.now).redeem(reference, browserSecret); }

  /** Staff path returns NO customer credential. Authenticate staff and verify established customer phone contact before calling. */
  public async authorizeRecoveryHandoff(attemptId: string, code: string, input: unknown, context: P6MutationContext): Promise<{ readonly paymentState: "awaiting_proof"; readonly revision: number }> {
    requireTelegramHandoffCode(code);
    const result = await this.recover(attemptId, input, context, code);
    return { paymentState: result.paymentState, revision: result.revision };
  }

  private async recover(attemptId: string, input: unknown, context: P6MutationContext, handoffCode?: string): Promise<{
    readonly paymentState: "awaiting_proof"; readonly revision: number;
    readonly proofUpload: { readonly capability: string; readonly expiresAt: string };
  }> {
    requireUuid(attemptId, "payment attempt ID");
    const { expectedRevision, reason } = parseTelegramReceiptRecovery(input);
    if (!isAdminActorId(context.actorId) || !isRequestId(context.requestId)) throw new P6DomainError("invalid_submission");
    return await withinTransaction(this.database, async () => {
      const attempt = await this.lockedAttempt(attemptId);
      if (!attempt || !this.businessMatches(attempt)) throw new P6DomainError("not_found");
      if (Number(attempt.revision) !== expectedRevision) throw new P6DomainError("revision_conflict");
      if (!["awaiting_proof", "proof_reserved", "rejected"].includes(attempt.state) || attempt.state !== attempt.payment_state
        || ["completed", "cancelled"].includes(attempt.status) || !attempt.manual_instructions_snapshot
        || !Number.isSafeInteger(Number(attempt.capability_version)) || Number(attempt.capability_version) < 1
        || Number(attempt.capability_version) >= 2147483646 || attempt.capability_expires_at === null) throw new P6DomainError("invalid_transition");
      const receipt = (await this.database.query<Receipt>("SELECT * FROM telegram_receipts WHERE payment_attempt_id = $1 AND capability_version = $2;",
        [attemptId, Number(attempt.capability_version) - 1])).rows[0];
      if (attempt.state === "awaiting_proof" ? attempt.capability_consumed_at !== null || receipt !== undefined
        : !receipt || !this.receiptMatches(receipt, attempt)) throw new P6DomainError("invalid_transition");
      if (receipt) {
        const progress = await this.ledger.status(receipt.event_id, receipt.destination);
        const inFlight = (await this.database.query<{ active: boolean }>("SELECT rf_telegram_event_inflight($1, $2) AS active;", [receipt.event_id, new Date(this.now()).toISOString()])).rows[0]?.active;
        if (!progress || inFlight !== false || (attempt.state === "proof_reserved" && progress.state === "accepted")) throw new P6DomainError("invalid_transition");
      }
      const handoff = new TelegramRecoveryHandoff(this.database, this.capabilities, this.now);
      if (handoffCode !== undefined) await handoff.lockPending(handoffCode, attempt.public_reference);
      const id = crypto.randomUUID();
      const version = Number(attempt.capability_version) + 1;
      const proofUpload = await this.capabilities.issue({ attemptId, orderReference: attempt.public_reference, capabilityVersion: version });
      // Record after async signing: a full 24h capability must not exceed the recovery record's 24h bound by clock drift.
      const timestamp = new Date(this.now()).toISOString();
      await this.database.query(`INSERT INTO telegram_receipt_recoveries
        (id,payment_attempt_id,expected_revision,previous_version,next_version,expires_at,previous_event_id,previous_state,reason,actor_id,request_id,created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);`,
        [id, attemptId, expectedRevision, Number(attempt.capability_version), version, proofUpload.expiresAt, receipt?.event_id ?? null, attempt.state, reason, context.actorId, context.requestId, timestamp]);
      await this.database.query(`UPDATE payment_attempts SET state = 'awaiting_proof', capability_version = $2,
        capability_expires_at = $3, capability_consumed_at = NULL, updated_at = $4 WHERE id = $1;`, [attemptId, version, proofUpload.expiresAt, timestamp]);
      await this.database.query("UPDATE orders SET payment_state = 'awaiting_proof', revision = revision + 1, updated_at = $2 WHERE id = $1;", [attempt.order_id, timestamp]);
      await this.event(attempt.order_id, id, "instapay_receipt_recovery_authorized", timestamp, context, reason);
      await recordTelegramOrderEvent(this.database, this.target, { id, type: "instapay_receipt_recovery_authorized", at: timestamp }, await this.orders.getOrder(attempt.order_id));
      if (handoffCode !== undefined) await handoff.bind(handoffCode, id);
      return { paymentState: "awaiting_proof", revision: expectedRevision + 1, proofUpload };
    });
  }

  /** Called only under the attempt+order locks and transaction; the database owns the whole-manifest evidence predicate. */
  private async finalize(attempt: Attempt, receipt: Receipt, context?: P6MutationContext): Promise<boolean> {
    const complete = (await this.database.query<{ complete: boolean }>("SELECT rf_telegram_receipt_complete($1, $2) AS complete;", [receipt.event_id, receipt.destination])).rows[0]?.complete;
    if (complete !== true) throw new P6DomainError("invalid_transition");
    if (receipt.state === "accepted") return false;
    if (attempt.state !== "proof_reserved" || attempt.payment_state !== "proof_reserved") throw new P6DomainError("invalid_transition");
    const timestamp = new Date(this.now()).toISOString();
    await this.database.query("UPDATE telegram_receipts SET state = 'accepted', accepted_at = $2 WHERE event_id = $1;", [receipt.event_id, timestamp]);
    await this.database.query("UPDATE payment_attempts SET state = 'awaiting_manual_check', updated_at = $2 WHERE id = $1;", [attempt.id, timestamp]);
    await this.database.query("UPDATE orders SET payment_state = 'awaiting_manual_check', revision = revision + 1, updated_at = $2 WHERE id = $1;", [attempt.order_id, timestamp]);
    await this.event(attempt.order_id, crypto.randomUUID(), "instapay_receipt_forwarded", timestamp, context);
    return true;
  }
  private async event(orderId: string, id: string, type: string, timestamp: string, context?: P6MutationContext, note: string | null = null): Promise<void> {
    const requestId = context?.requestId ?? "system-telegram-receipt";
    const actorId = context?.actorId ?? null;
    await this.database.query(`INSERT INTO order_events (id,order_id,event_type,request_id,created_at,actor_id,safe_note)
      VALUES ($1,$2,$3,$4,$5,$6,$7);`, [id, orderId, type, requestId, timestamp, actorId, note]);
    await this.database.query(`INSERT INTO audit_events (id,action,entity_type,entity_id,request_id,safe_metadata,created_at,actor_id)
      VALUES ($1,$2,'order',$3,$4,'{}'::jsonb,$5,$6);`, [crypto.randomUUID(), type, orderId, requestId, timestamp, actorId]);
  }
}
