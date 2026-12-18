/** Dormant native D1 P7 card-state persistence. No provider client or route exists here. */
import {
  batch, guard, guardOneChange, query, resultRows, statement,
  type D1DatabaseLike, type D1PreparedStatementLike, type SqlValue,
} from "./binding.js";
import {
  assertIncrementable, newId, numberField, oneRow, requiredRow, safeNow, stringField, type D1RepositoryOptions,
} from "./common.js";
import { D1ConstraintError, D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { requireUuid } from "./identity.js";
import { isRequestId } from "../../request-id.js";
import type { P7WorkflowConfig } from "../../workflows/p7-config.js";
import type {
  P7GatewayOutcome, P7PaymobInquiryResult, P7VerifiedCallback,
} from "../../workflows/p7-paymob.js";
import type { P7GatewayAttempt } from "../../workflows/p7-repository.js";

const CARD_STATES = ["gateway_initializing", "awaiting_gateway", "gateway_unknown", "paid", "failed", "expired", "voided", "refunded"] as const;
const OUTCOMES = ["paid", "failed", "pending", "expired", "voided", "refunded"] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{3,256}$/u;
const MERCHANT_REFERENCE_PATTERN = /^RF-CARD-[A-F0-9]{16,128}$/u;

export interface D1CardRepositoryOptions extends D1RepositoryOptions {
  readonly merchantReferenceFactory?: () => string;
}

export interface D1CardCallbackResult {
  readonly replayed: boolean;
  readonly outcome?: P7GatewayOutcome;
}

interface AttemptRow extends Record<string, unknown> {
  readonly id: string;
  readonly order_id: string;
  readonly amount_piastres: number;
  readonly currency: string;
  readonly state: string;
  readonly merchant_reference: string;
  readonly provider_order_id: string | null;
  readonly provider_intention_id: string | null;
  readonly provider_transaction_id: string | null;
  readonly provider_status: string | null;
  readonly payment_method: string;
  readonly payment_state: string;
  readonly revision: number;
  readonly total_piastres: number;
}

const ATTEMPT_SELECT = `
  SELECT a.id, a.order_id, a.amount_piastres, a.currency, a.state, a.merchant_reference,
    a.provider_order_id, a.provider_intention_id, a.provider_transaction_id, a.provider_status,
    a.method, o.payment_method, o.payment_state, o.revision, o.total_piastres
  FROM payment_attempts a JOIN orders o ON o.id = a.order_id
`;

function providerIdentifier(value: unknown): value is string {
  return typeof value === "string" && PROVIDER_ID_PATTERN.test(value);
}

function digest(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) throw new D1DomainError("correlation_rejected");
  return value;
}

function requireRequestId(value: unknown): string {
  if (!isRequestId(value)) throw new D1DomainError("invalid_submission");
  return value;
}

function storedUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value) || value !== value.toLowerCase()) {
    throw new D1ServiceUnavailableError();
  }
  return value;
}

function inputUuid(value: unknown): string {
  if (typeof value !== "string") throw new D1DomainError("invalid_submission");
  try { return requireUuid(value); }
  catch { throw new D1DomainError("invalid_submission"); }
}

function attemptFromRow(row: AttemptRow): AttemptRow {
  const id = storedUuid(row.id);
  const orderId = storedUuid(row.order_id);
  const state = stringField(row, "state");
  const paymentMethod = stringField(row, "payment_method");
  const paymentState = stringField(row, "payment_state");
  const method = stringField(row, "method");
  const merchantReference = stringField(row, "merchant_reference");
  const amount = numberField(row.amount_piastres);
  const total = numberField(row.total_piastres);
  const revision = numberField(row.revision);
  if (
    method !== "card" || paymentMethod !== "card" || state !== paymentState
    || !(CARD_STATES as readonly string[]).includes(state)
    || !MERCHANT_REFERENCE_PATTERN.test(merchantReference) || row.currency !== "EGP"
    || amount <= 0 || amount !== total
    || (row.provider_order_id !== null && !providerIdentifier(row.provider_order_id))
    || (row.provider_intention_id !== null && !providerIdentifier(row.provider_intention_id))
    || (row.provider_transaction_id !== null && !providerIdentifier(row.provider_transaction_id))
    || (row.provider_status !== null && typeof row.provider_status !== "string")
  ) throw new D1ServiceUnavailableError();
  return { ...row, id, order_id: orderId, state, revision };
}

function asAttempt(row: AttemptRow): P7GatewayAttempt {
  return {
    attemptId: row.id, orderId: row.order_id, merchantReference: row.merchant_reference,
    amountPiastres: row.amount_piastres, state: row.state as P7GatewayAttempt["state"],
    ...(row.provider_order_id === null ? {} : { providerOrderId: row.provider_order_id }),
    ...(row.provider_intention_id === null ? {} : { providerIntentionId: row.provider_intention_id }),
    orderRevision: row.revision,
  };
}

function outcome(value: unknown): P7GatewayOutcome {
  if (typeof value !== "string" || !(OUTCOMES as readonly string[]).includes(value)) {
    throw new D1DomainError("correlation_rejected");
  }
  return value as P7GatewayOutcome;
}

/** Native persistence only; the existing P7 workflow/client remains separate and unmounted. */
export class D1CardRepository {
  private readonly now: () => number;
  private readonly idFactory: ((now: number) => string) | undefined;
  private readonly merchantReferenceFactory: () => string;
  private readonly cardIntegrationId: number;

  public constructor(
    private readonly database: D1DatabaseLike,
    config: Pick<P7WorkflowConfig, "cardIntegrationId">,
    options: D1CardRepositoryOptions = {},
  ) {
    if (!Number.isSafeInteger(config.cardIntegrationId) || config.cardIntegrationId < 1) {
      throw new D1DomainError("service_unavailable");
    }
    this.cardIntegrationId = config.cardIntegrationId;
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory;
    this.merchantReferenceFactory = options.merchantReferenceFactory ?? (() => {
      const bytes = crypto.getRandomValues(new Uint8Array(20));
      return `RF-CARD-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    });
  }

  private timestamp(): number {
    return safeNow(this.now());
  }

  private id(now: number): string {
    return newId(this.idFactory, now);
  }

  private async readAttempt(attemptId: string): Promise<AttemptRow> {
    const rows = await query<AttemptRow>(this.database, `${ATTEMPT_SELECT} WHERE a.id = ?;`, [attemptId]);
    if (rows.length === 0) throw new D1DomainError("not_found");
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    return attemptFromRow(rows[0]!);
  }

  private async findBoundAttempt(providerOrderId: string, merchantReference: string): Promise<AttemptRow | undefined> {
    const rows = await query<AttemptRow>(this.database, `${ATTEMPT_SELECT}
      WHERE a.method = 'card' AND a.provider_order_id = ? AND a.merchant_reference = ? LIMIT 1;`,
    [providerOrderId, merchantReference]);
    if (rows.length === 0) return undefined;
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    return attemptFromRow(rows[0]!);
  }

  private changeGuard(callbackId: string | undefined, code: "revision_conflict" | "invalid_transition" = "revision_conflict") {
    if (callbackId === undefined) return guardOneChange(this.database, code);
    return guard(this.database, code, "EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?) AND changes() <> 1", [callbackId]);
  }

  private event(
    orderId: string,
    type: string,
    requestIdValue: string,
    now: number,
    callbackId?: string,
  ): D1PreparedStatementLike {
    const values: SqlValue[] = [this.id(now), orderId, type, null, requestIdValue, null, now];
    if (callbackId === undefined) {
      return statement(this.database, `
        INSERT INTO order_events(id, order_id, event_type, actor_id, request_id, safe_note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?);
      `, values);
    }
    return statement(this.database, `
      INSERT INTO order_events(id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?);
    `, [...values, callbackId]);
  }

  private audit(
    attemptId: string,
    action: string,
    requestIdValue: string,
    now: number,
    metadata: Record<string, string>,
    callbackId?: string,
  ): D1PreparedStatementLike {
    const values: SqlValue[] = [this.id(now), null, action, "payment_attempt", attemptId, requestIdValue,
      JSON.stringify(metadata), now];
    if (callbackId === undefined) {
      return statement(this.database, `
        INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?);
      `, values);
    }
    return statement(this.database, `
      INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?);
    `, [...values, callbackId]);
  }

  private finalSelect(attemptId: string): D1PreparedStatementLike {
    return statement(this.database, `${ATTEMPT_SELECT} WHERE a.id = ?;`, [attemptId]);
  }

  private transitionStatements(
    attempt: AttemptRow,
    nextState: P7GatewayAttempt["state"],
    providerStatus: string,
    eventType: string,
    requestIdValue: string,
    now: number,
    options: {
      readonly transactionId?: string | null;
      readonly providerOrderId?: string | null;
      readonly providerIntentionId?: string | null;
      readonly providerConstraint?: "null" | "same-or-null" | "none";
      readonly callbackId?: string;
    } = {},
  ): D1PreparedStatementLike[] {
    assertIncrementable(attempt.revision, "revision_conflict");
    const callbackId = options.callbackId;
    const callbackCondition = callbackId === undefined ? "" : " AND EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?)";
    const values: SqlValue[] = [nextState, providerStatus, options.transactionId ?? null,
      options.providerOrderId ?? null, options.providerIntentionId ?? null, now, attempt.id, attempt.state];
    let providerPredicate = "";
    if (options.providerConstraint === "null") {
      providerPredicate = " AND provider_order_id IS NULL AND provider_intention_id IS NULL";
    } else if (options.providerConstraint === "same-or-null") {
      providerPredicate = " AND (provider_order_id IS NULL OR provider_order_id = ?)";
      values.push(options.providerOrderId ?? null);
      if (options.providerIntentionId !== undefined && options.providerIntentionId !== null) {
        providerPredicate += " AND (provider_intention_id IS NULL OR provider_intention_id = ?)";
        values.push(options.providerIntentionId);
      }
    }
    if (callbackId !== undefined) values.push(callbackId);
    const statements: D1PreparedStatementLike[] = [
      statement(this.database, `
        UPDATE payment_attempts SET state = ?, provider_status = ?,
          provider_transaction_id = COALESCE(provider_transaction_id, ?),
          provider_order_id = COALESCE(provider_order_id, ?),
          provider_intention_id = COALESCE(provider_intention_id, ?), updated_at = ?
        WHERE id = ? AND state = ? AND method = 'card'${providerPredicate}${callbackCondition}
        RETURNING id;
      `, values),
      this.changeGuard(callbackId),
      statement(this.database, `
        UPDATE orders SET payment_state = ?, revision = revision + 1, updated_at = ?
        WHERE id = ? AND payment_method = 'card' AND payment_state = ? AND revision = ?
        ${callbackId === undefined ? "" : "AND EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?)"}
        RETURNING id;
      `, [nextState, now, attempt.order_id, attempt.payment_state, attempt.revision,
        ...(callbackId === undefined ? [] : [callbackId])]),
      this.changeGuard(callbackId),
      this.event(attempt.order_id, eventType, requestIdValue, now, callbackId),
      this.audit(attempt.id, eventType, requestIdValue, now, { provider: "paymob", outcome: nextState }, callbackId),
      this.finalSelect(attempt.id),
    ];
    return statements;
  }

  private async finishTransition(
    statements: readonly D1PreparedStatementLike[],
    attemptId: string,
    expectedState: P7GatewayAttempt["state"],
    expectedRevision: number,
  ): Promise<P7GatewayAttempt> {
    const results = await batch(this.database, statements);
    const row = requiredRow(resultRows<AttemptRow>(results.at(-1)));
    const attempt = attemptFromRow(row);
    if (attempt.id !== attemptId || attempt.state !== expectedState || attempt.revision !== expectedRevision) {
      throw new D1ServiceUnavailableError();
    }
    return asAttempt(attempt);
  }

  /** Persist one local attempt for an already card-initialized synthetic order; no provider call. */
  public async createGatewayAttempt(orderIdValue: string, requestIdValue: string): Promise<P7GatewayAttempt> {
    const now = this.timestamp();
    const requestId = requireRequestId(requestIdValue);
    let orderId: string;
    try { orderId = requireUuid(orderIdValue); }
    catch { throw new D1DomainError("invalid_submission"); }
    const orders = await query<Record<string, unknown>>(this.database, `
      SELECT id, total_piastres, payment_method, payment_state, revision FROM orders WHERE id = ?;`, [orderId]);
    const order = oneRow(orders);
    if (stringField(order, "payment_method") !== "card" || stringField(order, "payment_state") !== "gateway_initializing") {
      throw new D1DomainError("invalid_transition");
    }
    const amount = numberField(order.total_piastres);
    const revision = numberField(order.revision);
    if (amount <= 0) throw new D1DomainError("invalid_transition");
    const existing = await query<{ id: string }>(this.database, "SELECT id FROM payment_attempts WHERE order_id = ?;", [orderId]);
    if (existing.length !== 0) throw new D1DomainError("invalid_transition");
    const attemptId = this.id(now);
    let merchantReference: string;
    try { merchantReference = this.merchantReferenceFactory(); }
    catch { throw new D1ServiceUnavailableError(); }
    if (!MERCHANT_REFERENCE_PATTERN.test(merchantReference)) throw new D1ServiceUnavailableError();
    try {
      return await this.finishTransition([
        statement(this.database, `
          INSERT INTO payment_attempts(
            id, order_id, method, amount_piastres, currency, state, merchant_reference, provider_status, created_at, updated_at
          )
          SELECT ?, ?, 'card', ?, 'EGP', 'gateway_initializing', ?, 'local_created', ?, ?
          WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND payment_method = 'card' AND payment_state = 'gateway_initializing')
            AND NOT EXISTS (SELECT 1 FROM payment_attempts WHERE order_id = ?);
        `, [attemptId, orderId, amount, merchantReference, now, now, orderId, orderId]),
        guard(this.database, "invalid_transition", `
          NOT EXISTS (SELECT 1 FROM payment_attempts WHERE id = ? AND order_id = ? AND state = 'gateway_initializing')
        `, [attemptId, orderId]),
        this.event(orderId, "card_gateway_initializing", requestId, now),
        this.audit(attemptId, "card_gateway_initializing", requestId, now, { provider: "paymob" }),
        this.finalSelect(attemptId),
      ], attemptId, "gateway_initializing", revision);
    } catch (error) {
      if (error instanceof D1DomainError || error instanceof D1ServiceUnavailableError) throw error;
      if (error instanceof D1ConstraintError && error.constraint === "payment_attempts.order_id") {
        throw new D1DomainError("invalid_transition");
      }
      throw error;
    }
  }

  public async bindCreatedIntention(
    attemptIdValue: string,
    providerOrderId: string,
    providerIntentionId: string,
    requestIdValue: string,
  ): Promise<P7GatewayAttempt> {
    if (!providerIdentifier(providerOrderId) || !providerIdentifier(providerIntentionId)) {
      throw new D1DomainError("correlation_rejected");
    }
    const now = this.timestamp();
    const requestId = requireRequestId(requestIdValue);
    const attemptId = inputUuid(attemptIdValue);
    const attempt = await this.readAttempt(attemptId);
    if (attempt.state !== "gateway_initializing" || attempt.payment_state !== "gateway_initializing"
      || attempt.provider_order_id !== null || attempt.provider_intention_id !== null) {
      throw new D1DomainError("invalid_transition");
    }
    return await this.finishTransition(this.transitionStatements(attempt, "awaiting_gateway", "intention_created",
      "card_intention_bound", requestId, now, {
        providerOrderId, providerIntentionId, providerConstraint: "null",
      }), attemptId, "awaiting_gateway", attempt.revision + 1);
  }

  public async markGatewayUnknown(attemptIdValue: string, requestIdValue: string): Promise<P7GatewayAttempt> {
    const now = this.timestamp();
    const requestId = requireRequestId(requestIdValue);
    const attemptId = inputUuid(attemptIdValue);
    const attempt = await this.readAttempt(attemptId);
    if (attempt.state !== "gateway_initializing" || attempt.payment_state !== "gateway_initializing") {
      throw new D1DomainError("invalid_transition");
    }
    return await this.finishTransition(this.transitionStatements(attempt, "gateway_unknown", "create_ambiguous",
      "card_gateway_unknown", requestId, now), attemptId, "gateway_unknown", attempt.revision + 1);
  }

  public async getGatewayAttempt(attemptIdValue: string): Promise<P7GatewayAttempt> {
    let attemptId: string;
    try { attemptId = inputUuid(attemptIdValue); }
    catch { throw new D1DomainError("invalid_submission"); }
    return asAttempt(await this.readAttempt(attemptId));
  }

  private callbackInsert(
    callbackId: string,
    eventId: string,
    attemptId: string,
    payloadDigest: string,
    decision: string,
    now: number,
  ): D1PreparedStatementLike {
    return statement(this.database, `
      INSERT INTO payment_provider_callbacks(
        id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at
      ) VALUES (?, 'paymob', ?, ?, ?, 1, ?, ?)
      ON CONFLICT(provider, provider_event_id) WHERE provider_event_id IS NOT NULL DO NOTHING
      RETURNING id;
    `, [callbackId, eventId, attemptId, payloadDigest, decision, now]);
  }

  private callbackEvidenceGuard(
    eventId: string,
    attemptId: string,
    payloadDigest: string,
    decision: string,
  ): D1PreparedStatementLike {
    return guard(this.database, "correlation_rejected", `
      NOT EXISTS (
        SELECT 1 FROM payment_provider_callbacks
        WHERE provider = 'paymob' AND provider_event_id = ? AND payload_digest = ?
          AND payment_attempt_id IS ? AND hmac_verified = 1 AND decision_code = ?
      )
    `, [eventId, payloadDigest, attemptId, decision]);
  }

  private async findCallback(eventId: string): Promise<Record<string, unknown> | undefined> {
    const rows = await query<Record<string, unknown>>(this.database, `
      SELECT provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code
      FROM payment_provider_callbacks WHERE provider = 'paymob' AND provider_event_id = ?;
    `, [eventId]);
    if (rows.length > 1) throw new D1ServiceUnavailableError();
    return rows[0];
  }

  private assertCallbackReplay(
    row: Record<string, unknown> | undefined,
    eventId: string,
    attemptId: string,
    payloadDigest: string,
    decisions: readonly string[],
  ): void {
    if (row === undefined || row.provider_event_id !== eventId
      || row.payment_attempt_id !== attemptId || row.payload_digest !== payloadDigest
      || row.hmac_verified !== 1 || typeof row.decision_code !== "string"
      || !decisions.includes(row.decision_code)) {
      throw new D1DomainError("correlation_rejected");
    }
  }

  private async callbackReplayed(
    eventId: string,
    attemptId: string,
    payloadDigest: string,
    decisions: readonly string[],
  ): Promise<void> {
    this.assertCallbackReplay(await this.findCallback(eventId), eventId, attemptId, payloadDigest, decisions);
  }

  public async applyVerifiedCallback(verified: P7VerifiedCallback, requestIdValue: string): Promise<D1CardCallbackResult> {
    const now = this.timestamp();
    const requestId = requireRequestId(requestIdValue);
    if (verified === null || typeof verified !== "object" || verified.callback === null || typeof verified.callback !== "object") {
      throw new D1DomainError("correlation_rejected");
    }
    const callback = verified.callback;
    if (!providerIdentifier(callback.providerOrderId) || !providerIdentifier(callback.merchantReference)
      || !providerIdentifier(callback.transactionId) || !Number.isSafeInteger(callback.amountCents)
      || callback.amountCents < 0 || !Number.isSafeInteger(callback.integrationId)) {
      throw new D1DomainError("correlation_rejected");
    }
    const payloadDigest = digest(verified.payloadDigest);
    const callbackOutcome = outcome(verified.outcome);
    const attempt = await this.findBoundAttempt(callback.providerOrderId, callback.merchantReference);
    if (attempt === undefined || callback.amountCents !== attempt.amount_piastres
      || callback.currency !== "EGP" || callback.integrationId !== this.cardIntegrationId) {
      await batch(this.database, [statement(this.database, `
        INSERT INTO payment_provider_callbacks(
          id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at
        ) VALUES (?, 'paymob', NULL, NULL, ?, 1, 'correlation_rejected', ?);
      `, [this.id(now), payloadDigest, now])]);
      return { replayed: false };
    }
    // A persisted event is a read-only replay, even if a later revision or
    // lifecycle change would make a fresh transition ineligible. The decision
    // also binds the resolver's outcome to the event identity and digest.
    const replayDecisions = [`applied_${callbackOutcome}`, `transition_rejected_${callbackOutcome}`] as const;
    const existingCallback = await this.findCallback(callback.transactionId);
    if (existingCallback !== undefined) {
      this.assertCallbackReplay(existingCallback, callback.transactionId, attempt.id, payloadDigest, replayDecisions);
      return { replayed: true };
    }
    const canApply = callbackOutcome === "refunded" ? attempt.state === "paid" : attempt.state === "awaiting_gateway";
    const callbackId = this.id(now);
    if (!canApply) {
      const decision = `transition_rejected_${callbackOutcome}`;
      const results = await batch(this.database, [
        this.callbackInsert(callbackId, callback.transactionId, attempt.id, payloadDigest, decision, now),
        this.callbackEvidenceGuard(callback.transactionId, attempt.id, payloadDigest, decision),
        guard(this.database, "revision_conflict", `
          EXISTS (SELECT 1 FROM payment_provider_callbacks WHERE id = ?)
          AND NOT EXISTS (SELECT 1 FROM payment_attempts WHERE id = ? AND state = ?)
        `, [callbackId, attempt.id, attempt.state]),
        this.finalSelect(attempt.id),
      ]);
      const inserted = resultRows(results[0]).length === 1;
      if (!inserted) await this.callbackReplayed(callback.transactionId, attempt.id, payloadDigest, replayDecisions);
      const finalAttempt = attemptFromRow(requiredRow(resultRows<AttemptRow>(results.at(-1))));
      if (finalAttempt.id !== attempt.id) throw new D1ServiceUnavailableError();
      return { replayed: !inserted };
    }
    if (attempt.provider_transaction_id !== null && attempt.provider_transaction_id !== callback.transactionId
      && callbackOutcome !== "refunded") throw new D1DomainError("correlation_rejected");
    const decision = `applied_${callbackOutcome}`;
    const results = await batch(this.database, [
      this.callbackInsert(callbackId, callback.transactionId, attempt.id, payloadDigest, decision, now),
      this.callbackEvidenceGuard(callback.transactionId, attempt.id, payloadDigest, decision),
      ...this.transitionStatements(attempt, callbackOutcome === "pending" ? "awaiting_gateway" : callbackOutcome,
        callbackOutcome, `card_callback_${callbackOutcome}`, requestId, now, {
          transactionId: callback.transactionId, callbackId,
        }),
    ]);
    const inserted = resultRows(results[0]).length === 1;
    if (!inserted) {
      await this.callbackReplayed(callback.transactionId, attempt.id, payloadDigest, replayDecisions);
      return { replayed: true };
    }
    const row = requiredRow(resultRows<AttemptRow>(results.at(-1)));
    const updated = attemptFromRow(row);
    const expectedState = callbackOutcome === "pending" ? "awaiting_gateway" : callbackOutcome;
    if (updated.state !== expectedState || updated.revision !== attempt.revision + 1) {
      throw new D1ServiceUnavailableError();
    }
    return { replayed: false, outcome: callbackOutcome };
  }

  public async recordInvalidCallback(payloadDigestValue: string): Promise<void> {
    const now = this.timestamp();
    const payloadDigest = digest(payloadDigestValue);
    await batch(this.database, [statement(this.database, `
      INSERT INTO payment_provider_callbacks(
        id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at
      ) VALUES (?, 'paymob', NULL, NULL, ?, 0, 'hmac_invalid', ?);
    `, [this.id(now), payloadDigest, now])]);
  }

  public async reconcileGatewayUnknown(
    attemptIdValue: string,
    inquiry: P7PaymobInquiryResult,
    requestIdValue: string,
  ): Promise<P7GatewayAttempt> {
    const now = this.timestamp();
    const requestId = requireRequestId(requestIdValue);
    const attemptId = inputUuid(attemptIdValue);
    const attempt = await this.readAttempt(attemptId);
    if (inquiry === null || typeof inquiry !== "object" || !providerIdentifier(inquiry.merchantReference)
      || !providerIdentifier(inquiry.providerOrderId)
      || (inquiry.providerIntentionId !== undefined && !providerIdentifier(inquiry.providerIntentionId))) {
      throw new D1DomainError("correlation_rejected");
    }
    const inquiryOutcome = outcome(inquiry.outcome);
    if (attempt.state !== "gateway_unknown" || attempt.merchant_reference !== inquiry.merchantReference
      || (attempt.provider_order_id !== null && attempt.provider_order_id !== inquiry.providerOrderId)
      || (attempt.provider_intention_id !== null && inquiry.providerIntentionId !== undefined
        && attempt.provider_intention_id !== inquiry.providerIntentionId)) {
      throw new D1DomainError("correlation_rejected");
    }
    if (inquiryOutcome === "refunded") throw new D1DomainError("invalid_transition");
    if (inquiryOutcome === "failed") {
      return await this.finishTransition(this.transitionStatements(attempt, "failed", "failed",
        "card_gateway_reconciled_failed", requestId, now), attemptId, "failed", attempt.revision + 1);
    }
    return await this.finishTransition(this.transitionStatements(attempt, "awaiting_gateway", `reconciled_${inquiryOutcome}`,
      "card_gateway_reconciled_awaiting_callback", requestId, now, {
        providerOrderId: inquiry.providerOrderId, providerIntentionId: inquiry.providerIntentionId ?? null,
        providerConstraint: "same-or-null",
      }), attemptId, "awaiting_gateway", attempt.revision + 1);
  }
}

export { D1CardRepository as D1PaymobRepository, D1CardRepository as D1P7Repository };
