/** Telegram receipt domain commands. No HTTP mount, image inspection, binary storage or payment approval. */
import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import { claimIdempotency, IdempotencyFingerprintConflictError, IdempotencyReplayExpiredError } from "../persistence/idempotency.js";
import { P6ProofCapabilityService, type P6ProofCapabilityClaims } from "../workflows/p6-capability.js";
import { P6DomainError } from "../workflows/p6-repository.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import type { P5OrderRepository } from "../workflows/p5-repository.js";
import { telegramOrderTarget, type TelegramOrderTarget } from "./telegram-events.js";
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
  id: string; order_id: string; state: string; payment_state: string; method: string; payment_method: string;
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
  private async attempt(claims: P6ProofCapabilityClaims): Promise<Attempt> {
    const result = await this.database.query<Attempt>(`SELECT a.*, o.public_reference, o.payment_method, o.payment_state, o.total_piastres
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE a.id = $1 FOR UPDATE OF a, o;`, [claims.attemptId]);
    const row = result.rows[0];
    if (!row || row.method !== "instapay" || row.payment_method !== "instapay" || row.receipt_delivery_mode !== "telegram"
      || row.public_reference !== claims.orderReference || !row.manual_reference || row.currency !== "EGP"
      || !Number.isSafeInteger(Number(row.amount_piastres)) || Number(row.amount_piastres) <= 0 || Number(row.amount_piastres) !== Number(row.total_piastres)
      || row.capability_expires_at === null || iso(row.capability_expires_at) !== claims.expiresAt
      || new Date(claims.expiresAt).getTime() <= this.now()) throw bad();
    return row;
  }
  private async receipt(claims: P6ProofCapabilityClaims, attempt: Attempt): Promise<Receipt | undefined> {
    const row = (await this.database.query<Receipt>("SELECT * FROM telegram_receipts WHERE payment_attempt_id = $1;", [claims.attemptId])).rows[0];
    if (row) {
      if (row.destination !== this.target.destination || Number(row.capability_version) !== claims.capabilityVersion
        || iso(row.capability_expires_at) !== claims.expiresAt || Number(attempt.capability_version) !== claims.capabilityVersion + 1
        || attempt.capability_consumed_at === null
        || attempt.state !== attempt.payment_state
        || (row.state === "pending" ? attempt.state !== "proof_reserved" : !["awaiting_manual_check", "paid", "rejected"].includes(attempt.state))) throw bad();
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
        if (attempt.state !== "proof_reserved" || attempt.payment_state !== "proof_reserved") throw new P6DomainError("invalid_transition");
        const timestamp = new Date(this.now()).toISOString();
        await this.database.query("UPDATE telegram_receipts SET state = 'accepted', accepted_at = $2 WHERE payment_attempt_id = $1;", [claims.attemptId, timestamp]);
        await this.database.query("UPDATE payment_attempts SET state = 'awaiting_manual_check', updated_at = $2 WHERE id = $1;", [claims.attemptId, timestamp]);
        await this.database.query("UPDATE orders SET payment_state = 'awaiting_manual_check', revision = revision + 1, updated_at = $2 WHERE id = $1;", [attempt.order_id, timestamp]);
        await this.event(attempt.order_id, crypto.randomUUID(), "instapay_receipt_forwarded", timestamp);
        return { state: "sent", acceptedParts: progress.accepted, totalParts: progress.parts };
      }
      const state = progress.state === "dead" ? "failed" : progress.state === "unknown" ? "uncertain" : progress.state;
      return { state, acceptedParts: progress.accepted, totalParts: progress.parts,
        ...(state === "retry" ? { retryAfterSeconds: await this.ledger.retryAfterSeconds(receipt.event_id, receipt.destination) } : {}) };
    });
  }
  private async event(orderId: string, id: string, type: string, timestamp: string): Promise<void> {
    await this.database.query(`INSERT INTO order_events (id,order_id,event_type,request_id,created_at)
      VALUES ($1,$2,$3,'system-telegram-receipt',$4);`, [id, orderId, type, timestamp]);
    await this.database.query(`INSERT INTO audit_events (id,action,entity_type,entity_id,request_id,safe_metadata,created_at)
      VALUES ($1,$2,'order',$3,'system-telegram-receipt','{}'::jsonb,$4);`, [crypto.randomUUID(), type, orderId, timestamp]);
  }
}
