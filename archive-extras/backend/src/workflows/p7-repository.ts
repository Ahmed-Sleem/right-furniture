import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import type { P7WorkflowConfig } from "./p7-config.js";
import type { P7GatewayOutcome, P7PaymobInquiryResult, P7VerifiedCallback } from "./p7-paymob.js";

export class P7DomainError extends Error {
  public constructor(
    public readonly code: "not_found" | "invalid_transition" | "revision_conflict" | "correlation_rejected" | "service_unavailable",
  ) {
    super(`P7 domain rule rejected the operation: ${code}.`);
    this.name = "P7DomainError";
  }
}

export interface P7RepositoryOptions {
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly merchantReferenceFactory?: () => string;
}

export interface P7GatewayAttempt {
  readonly attemptId: string;
  readonly orderId: string;
  readonly merchantReference: string;
  readonly amountPiastres: number;
  readonly state: "gateway_initializing" | "awaiting_gateway" | "gateway_unknown" | "paid" | "failed" | "expired" | "voided" | "refunded";
  readonly providerOrderId?: string;
  readonly providerIntentionId?: string;
  readonly orderRevision: number;
}

interface AttemptRow extends Record<string, unknown> {
  readonly id: string;
  readonly order_id: string;
  readonly amount_piastres: number | string;
  readonly currency: string;
  readonly state: P7GatewayAttempt["state"];
  readonly merchant_reference: string;
  readonly provider_order_id: string | null;
  readonly provider_intention_id: string | null;
  readonly provider_transaction_id: string | null;
  readonly provider_status: string | null;
  readonly payment_method: string;
  readonly payment_state: string;
  readonly revision: number | string;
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

function safeMerchantReference(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return `RF-CARD-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function asAttempt(row: AttemptRow): P7GatewayAttempt {
  return {
    attemptId: row.id,
    orderId: row.order_id,
    merchantReference: row.merchant_reference,
    amountPiastres: Number(row.amount_piastres),
    state: row.state,
    ...(row.provider_order_id === null ? {} : { providerOrderId: row.provider_order_id }),
    ...(row.provider_intention_id === null ? {} : { providerIntentionId: row.provider_intention_id }),
    orderRevision: Number(row.revision),
  };
}

function providerIdentifier(value: string): boolean {
  return /^[A-Za-z0-9_-]{3,256}$/u.test(value);
}

/** SQL persistence for the local-only P7 card gateway state machine. */
export class P7PaymobRepository {
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly merchantReferenceFactory: () => string;

  public constructor(private readonly database: SqlExecutor, private readonly config: P7WorkflowConfig, options: P7RepositoryOptions = {}) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? safeUuidV7;
    this.merchantReferenceFactory = options.merchantReferenceFactory ?? safeMerchantReference;
  }

  /** Creates/persists exactly one local attempt before any injected provider client is called. */
  public async createGatewayAttempt(orderId: string, requestId: string): Promise<P7GatewayAttempt> {
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const order = await this.database.query<{ id: string; total_piastres: number | string; payment_method: string; payment_state: string; revision: number | string }>(`
        SELECT id, total_piastres, payment_method, payment_state, revision FROM orders WHERE id = $1;
      `, [orderId]);
      const current = order.rows[0];
      if (current === undefined) throw new P7DomainError("not_found");
      if (current.payment_method !== "card" || current.payment_state !== "gateway_initializing") throw new P7DomainError("invalid_transition");
      const existing = await this.database.query<{ id: string }>("SELECT id FROM payment_attempts WHERE order_id = $1 AND method = 'card' LIMIT 1;", [orderId]);
      if (existing.rows[0] !== undefined) throw new P7DomainError("invalid_transition");
      const attemptId = this.idFactory();
      const merchantReference = this.merchantReferenceFactory();
      const amountPiastres = Number(current.total_piastres);
      if (!Number.isSafeInteger(amountPiastres) || amountPiastres < 1 || !/^RF-CARD-[A-F0-9]{16,128}$/u.test(merchantReference)) throw new P7DomainError("service_unavailable");
      const inserted = await this.database.query<AttemptRow>(`
        INSERT INTO payment_attempts (id, order_id, method, amount_piastres, currency, state, merchant_reference, provider_status, created_at, updated_at)
        VALUES ($1, $2, 'card', $3, 'EGP', 'gateway_initializing', $4, 'local_created', $5, $5)
        RETURNING id, order_id, amount_piastres, currency, state, merchant_reference, provider_order_id, provider_intention_id,
          provider_transaction_id, provider_status, 'card'::text AS payment_method, 'gateway_initializing'::text AS payment_state,
          (SELECT revision FROM orders WHERE id = $2) AS revision;
      `, [attemptId, orderId, amountPiastres, merchantReference, timestamp]);
      const row = inserted.rows[0];
      if (row === undefined) throw new P7DomainError("revision_conflict");
      await this.appendEvent(orderId, "card_gateway_initializing", null, requestId, null, timestamp);
      await this.appendAudit(null, "card_gateway_initializing", "payment_attempt", attemptId, requestId, { environment: this.config.environment }, timestamp);
      return asAttempt(row);
    });
  }

  public async bindCreatedIntention(attemptId: string, providerOrderId: string, providerIntentionId: string, requestId: string): Promise<P7GatewayAttempt> {
    if (!providerIdentifier(providerOrderId) || !providerIdentifier(providerIntentionId)) throw new P7DomainError("correlation_rejected");
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const current = await this.requireAttempt(attemptId);
      if (current.state !== "gateway_initializing" || current.payment_method !== "card" || current.payment_state !== "gateway_initializing") throw new P7DomainError("invalid_transition");
      const payment = await this.database.query<AttemptRow>(`
        UPDATE payment_attempts SET provider_order_id = $1, provider_intention_id = $2, provider_status = 'intention_created',
          state = 'awaiting_gateway', updated_at = $3
        WHERE id = $4 AND state = 'gateway_initializing' AND provider_order_id IS NULL AND provider_intention_id IS NULL
        RETURNING id, order_id, amount_piastres, currency, state, merchant_reference, provider_order_id, provider_intention_id,
          provider_transaction_id, provider_status, (SELECT payment_method FROM orders WHERE id = payment_attempts.order_id) AS payment_method,
          (SELECT payment_state FROM orders WHERE id = payment_attempts.order_id) AS payment_state,
          (SELECT revision FROM orders WHERE id = payment_attempts.order_id) AS revision;
      `, [providerOrderId, providerIntentionId, timestamp, attemptId]);
      const updated = payment.rows[0];
      if (updated === undefined) throw new P7DomainError("revision_conflict");
      const order = await this.database.query<{ revision: number | string }>(`
        UPDATE orders SET payment_state = 'awaiting_gateway', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'card' AND payment_state = 'gateway_initializing' RETURNING revision;
      `, [timestamp, current.order_id]);
      if (order.rows[0] === undefined) throw new P7DomainError("revision_conflict");
      await this.appendEvent(current.order_id, "card_intention_bound", null, requestId, null, timestamp);
      await this.appendAudit(null, "card_intention_bound", "payment_attempt", attemptId, requestId, { provider: "paymob", environment: this.config.environment }, timestamp);
      return { ...asAttempt(updated), orderRevision: Number(order.rows[0].revision) };
    });
  }

  public async markGatewayUnknown(attemptId: string, requestId: string): Promise<P7GatewayAttempt> {
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const current = await this.requireAttempt(attemptId);
      if (current.state !== "gateway_initializing" || current.payment_state !== "gateway_initializing") throw new P7DomainError("invalid_transition");
      const payment = await this.database.query<AttemptRow>(`
        UPDATE payment_attempts SET state = 'gateway_unknown', provider_status = 'create_ambiguous', updated_at = $1
        WHERE id = $2 AND state = 'gateway_initializing' RETURNING id, order_id, amount_piastres, currency, state, merchant_reference,
          provider_order_id, provider_intention_id, provider_transaction_id, provider_status,
          (SELECT payment_method FROM orders WHERE id = payment_attempts.order_id) AS payment_method,
          (SELECT payment_state FROM orders WHERE id = payment_attempts.order_id) AS payment_state,
          (SELECT revision FROM orders WHERE id = payment_attempts.order_id) AS revision;
      `, [timestamp, attemptId]);
      const updated = payment.rows[0];
      if (updated === undefined) throw new P7DomainError("revision_conflict");
      const order = await this.database.query<{ revision: number | string }>(`
        UPDATE orders SET payment_state = 'gateway_unknown', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'card' AND payment_state = 'gateway_initializing' RETURNING revision;
      `, [timestamp, current.order_id]);
      if (order.rows[0] === undefined) throw new P7DomainError("revision_conflict");
      await this.appendEvent(current.order_id, "card_gateway_unknown", null, requestId, null, timestamp);
      await this.appendAudit(null, "card_gateway_unknown", "payment_attempt", attemptId, requestId, { provider: "paymob" }, timestamp);
      return { ...asAttempt(updated), orderRevision: Number(order.rows[0].revision) };
    });
  }

  public async getGatewayAttempt(attemptId: string): Promise<P7GatewayAttempt> {
    return asAttempt(await this.requireAttempt(attemptId));
  }

  public async applyVerifiedCallback(verified: P7VerifiedCallback, requestId: string): Promise<{ readonly replayed: boolean; readonly outcome?: P7GatewayOutcome }> {
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const callback = verified.callback;
      const attempt = await this.findBoundAttempt(callback.providerOrderId, callback.merchantReference);
      if (
        attempt === undefined
        || callback.amountCents !== Number(attempt.amount_piastres)
        || callback.currency !== "EGP"
        || callback.integrationId !== this.config.cardIntegrationId
      ) {
        // Do not reserve the provider replay identity while local correlation
        // is absent: a later successful inquiry may bind an earlier callback.
        await this.appendCallback(null, null, verified.payloadDigest, true, "correlation_rejected", timestamp);
        return { replayed: false };
      }
      const outcome = verified.outcome;
      if (!this.canApplyCallbackOutcome(attempt.state, outcome)) {
        const inserted = await this.insertCallback(callback.transactionId, attempt.id, verified.payloadDigest, true, "transition_rejected", timestamp);
        return { replayed: !inserted };
      }
      const inserted = await this.insertCallback(callback.transactionId, attempt.id, verified.payloadDigest, true, `applied_${outcome}`, timestamp);
      if (!inserted) return { replayed: true };
      await this.applyOutcome(attempt, outcome, callback.transactionId, `card_callback_${outcome}`, requestId, timestamp);
      return { replayed: false, outcome };
    });
  }

  public async recordInvalidCallback(payloadDigest: string): Promise<void> {
    await this.appendCallback(null, null, payloadDigest, false, "hmac_invalid", new Date(this.now()).toISOString());
  }

  /**
   * Inquiry establishes only correlation after an ambiguous create. A provider
   * inquiry can never turn a card attempt paid: a later verified callback is
   * still the sole payment-result authority.
   */
  public async reconcileGatewayUnknown(attemptId: string, inquiry: P7PaymobInquiryResult, requestId: string): Promise<P7GatewayAttempt> {
    const timestamp = new Date(this.now()).toISOString();
    return await withinTransaction(this.database, async () => {
      const attempt = await this.requireAttempt(attemptId);
      if (
        attempt.state !== "gateway_unknown"
        || attempt.merchant_reference !== inquiry.merchantReference
        || !providerIdentifier(inquiry.providerOrderId)
        || (inquiry.providerIntentionId !== undefined && !providerIdentifier(inquiry.providerIntentionId))
        || (attempt.provider_order_id !== null && attempt.provider_order_id !== inquiry.providerOrderId)
      ) throw new P7DomainError("correlation_rejected");

      if (inquiry.outcome === "failed") {
        await this.applyOutcome(attempt, "failed", undefined, "card_gateway_reconciled_failed", requestId, timestamp);
        return await this.getGatewayAttempt(attemptId);
      }
      if (inquiry.outcome === "refunded") throw new P7DomainError("invalid_transition");

      const payment = await this.database.query<{ id: string }>(`
        UPDATE payment_attempts SET provider_order_id = COALESCE(provider_order_id, $1),
          provider_intention_id = COALESCE(provider_intention_id, $2), state = 'awaiting_gateway',
          provider_status = $3, updated_at = $4
        WHERE id = $5 AND state = 'gateway_unknown' RETURNING id;
      `, [inquiry.providerOrderId, inquiry.providerIntentionId ?? null, `reconciled_${inquiry.outcome}`, timestamp, attemptId]);
      if (payment.rows[0] === undefined) throw new P7DomainError("revision_conflict");
      const order = await this.database.query<{ revision: number | string }>(`
        UPDATE orders SET payment_state = 'awaiting_gateway', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND payment_method = 'card' AND payment_state = 'gateway_unknown' RETURNING revision;
      `, [timestamp, attempt.order_id]);
      if (order.rows[0] === undefined) throw new P7DomainError("revision_conflict");
      await this.appendEvent(attempt.order_id, "card_gateway_reconciled_awaiting_callback", null, requestId, null, timestamp);
      await this.appendAudit(null, "card_gateway_reconciled_awaiting_callback", "payment_attempt", attemptId, requestId, { provider: "paymob", inquiry_outcome: inquiry.outcome }, timestamp);
      return await this.getGatewayAttempt(attemptId);
    });
  }

  private canApplyCallbackOutcome(state: AttemptRow["state"], outcome: P7GatewayOutcome): boolean {
    if (outcome === "refunded") return state === "paid";
    if (outcome === "pending") return state === "awaiting_gateway";
    return state === "awaiting_gateway";
  }

  private async applyOutcome(
    attempt: AttemptRow,
    outcome: P7GatewayOutcome,
    transactionId: string | undefined,
    event: string,
    requestId: string,
    timestamp: string,
  ): Promise<void> {
    const next = outcome === "pending" ? "awaiting_gateway" : outcome;
    const currentState = attempt.state;
    const permitted = outcome === "refunded" ? currentState === "paid" : ["awaiting_gateway", "gateway_unknown"].includes(currentState);
    if (!permitted || (transactionId !== undefined && !providerIdentifier(transactionId))) throw new P7DomainError("invalid_transition");
    // A refund can carry a later provider transaction/event identity. Keep the
    // original purchase transaction on the attempt and let the callback table
    // retain the replay-safe refund event identity.
    if (
      attempt.provider_transaction_id !== null
      && transactionId !== undefined
      && attempt.provider_transaction_id !== transactionId
      && outcome !== "refunded"
    ) throw new P7DomainError("correlation_rejected");
    const payment = await this.database.query<{ id: string }>(`
      UPDATE payment_attempts SET state = $1, provider_transaction_id = COALESCE(provider_transaction_id, $2), provider_status = $3, updated_at = $4
      WHERE id = $5 AND state = $6 RETURNING id;
    `, [next, transactionId ?? null, outcome, timestamp, attempt.id, currentState]);
    if (payment.rows[0] === undefined) throw new P7DomainError("revision_conflict");
    const order = await this.database.query<{ id: string }>(`
      UPDATE orders SET payment_state = $1, revision = revision + 1, updated_at = $2
      WHERE id = $3 AND payment_method = 'card' AND payment_state = $4 RETURNING id;
    `, [next, timestamp, attempt.order_id, currentState]);
    if (order.rows[0] === undefined) throw new P7DomainError("revision_conflict");
    await this.appendEvent(attempt.order_id, event, null, requestId, null, timestamp);
    await this.appendAudit(null, event, "payment_attempt", attempt.id, requestId, { provider: "paymob", outcome }, timestamp);
  }

  private async requireAttempt(attemptId: string): Promise<AttemptRow> {
    const result = await this.database.query<AttemptRow>(`
      SELECT a.id, a.order_id, a.amount_piastres, a.currency, a.state, a.merchant_reference, a.provider_order_id,
        a.provider_intention_id, a.provider_transaction_id, a.provider_status, o.payment_method, o.payment_state, o.revision
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE a.id = $1;
    `, [attemptId]);
    const row = result.rows[0];
    if (row === undefined) throw new P7DomainError("not_found");
    return row;
  }

  private async findBoundAttempt(providerOrderId: string, merchantReference: string): Promise<AttemptRow | undefined> {
    const result = await this.database.query<AttemptRow>(`
      SELECT a.id, a.order_id, a.amount_piastres, a.currency, a.state, a.merchant_reference, a.provider_order_id,
        a.provider_intention_id, a.provider_transaction_id, a.provider_status, o.payment_method, o.payment_state, o.revision
      FROM payment_attempts a JOIN orders o ON o.id = a.order_id
      WHERE a.method = 'card' AND a.provider_order_id = $1 AND a.merchant_reference = $2 LIMIT 1;
    `, [providerOrderId, merchantReference]);
    return result.rows[0];
  }

  private async insertCallback(providerEventId: string, attemptId: string, digest: string, verified: boolean, decision: string, timestamp: string): Promise<boolean> {
    const inserted = await this.database.query<{ id: string }>(`
      INSERT INTO payment_provider_callbacks (id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at)
      VALUES ($1, 'paymob', $2, $3, $4, $5, $6, $7)
      ON CONFLICT (provider, provider_event_id) WHERE provider_event_id IS NOT NULL DO NOTHING RETURNING id;
    `, [this.idFactory(), providerEventId, attemptId, digest, verified, decision, timestamp]);
    return inserted.rows[0] !== undefined;
  }

  private async appendCallback(attemptId: string | null, eventId: string | null, digest: string, verified: boolean, decision: string, timestamp: string): Promise<void> {
    await this.database.query(`
      INSERT INTO payment_provider_callbacks (id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at)
      VALUES ($1, 'paymob', $2, $3, $4, $5, $6, $7);
    `, [this.idFactory(), eventId, attemptId, digest, verified, decision, timestamp]);
  }

  private async appendEvent(orderId: string, type: string, actorId: string | null, requestId: string, note: string | null, timestamp: string): Promise<void> {
    await this.database.query(`
      INSERT INTO order_events (id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7);
    `, [this.idFactory(), orderId, type, actorId, requestId, note, timestamp]);
  }

  private async appendAudit(actorId: string | null, action: string, entityType: string, entityId: string, requestId: string, metadata: Record<string, string>, timestamp: string): Promise<void> {
    await this.database.query(`
      INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8);
    `, [this.idFactory(), actorId, action, entityType, entityId, requestId, JSON.stringify(metadata), timestamp]);
  }
}
