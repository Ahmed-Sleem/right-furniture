import type { L4InstapayReceiptService } from "../../workflows/l4-instapay-receipt.js";
import { telegramOrderTarget,type TelegramOrderTarget } from "../../notifications/telegram-events.js";
import { initializeInstapayStatements,replayInstapayContinuation } from "./instapay-continuation.js";
import { telegramOrderStatements } from "./telegram-events.js";
/** Native D1 P5 catalogue, order, customer, lifecycle, and aggregate commands. */
import {
  batch, guard, guardOneChange, query, queryResult, resultRows, statement,
  type D1DatabaseLike, type D1ResultLike, type SqlValue,
} from "./binding.js";
import {
  assertIncrementable, assertMutationContext, auditInsert, eventInsert, idempotencyClaim, invalidSubmission,
  likePattern, nativeArray, nativeObject, newId, numberField, oneRow, parseObject, requiredRow, safeNow, staffText,
  stringArrayField, stringField, nullableStringField, type D1RepositoryOptions,
} from "./common.js";
import { D1ConstraintError, D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import {
  dateMilliseconds, decodeCursor, encodeCursor, epoch, iso, newPublicReference,
  newTransferCode, requireUuid,
} from "./identity.js";
import { requireIdempotencyKey } from "../../workflows/p4-validation.js";
import {
  parseP5BoundedLimit, parseP5OrderStatus, parseP5OrderSubmission, parseP5QuoteRequest,
  parseP5Search, P5_CANCELLATION_REASON_MAX, P5_CUSTOMER_HISTORY_LIMIT,
  P5_STAFF_NOTE_MAX, type P5OrderSubmission, type P5QuoteRequest,
} from "../../workflows/p5-validation.js";
import type { P5WorkflowConfig } from "../../workflows/p5-config.js";
import { sameP5CartLines, type P5VerifiedQuote } from "../../workflows/p5-quote-token.js";
import {
  isP5OrderActionAllowed, p5AllowedOrderActions, P5_ORDER_HISTORY_LIMIT,
  P5_ORDER_TRANSITIONS, type P5LifecycleAction,
} from "../../workflows/p5-order-policy.js";
import type {
  P5CustomerDetail, P5CustomerSummary, P5OrderAggregates, P5OrderDetail,
  P5OrderReceipt, P5OrderStatus, P5OrderSummary, P5Page, P5MutationContext,
  P5OrderQuote,
} from "../../workflows/p5-repository.js";
import { L4_TRANSFER_CODE_MAX_ATTEMPTS } from "../../workflows/l4-transfer-code.js";
import { isRequestId } from "../../request-id.js";

export interface D1OrderRepositoryOptions extends D1RepositoryOptions {
  readonly publicReferenceFactory?: () => string;
  readonly transferCodeFactory?: () => string;
  /** Explicit new-attempt opt-in only; requires the separately installed native Telegram schema. */
  readonly receiptDelivery?: "telegram";
  readonly instapayReceipts?: L4InstapayReceiptService;
  readonly telegram?: TelegramOrderTarget;
}

interface OrderRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly status: P5OrderStatus;
  readonly payment_method: "cod" | "instapay" | "card";
  readonly payment_state: string;
  readonly catalog_version: string;
  readonly subtotal_piastres: number;
  readonly delivery_fee_piastres: number;
  readonly total_piastres: number;
  readonly contact_snapshot: string;
  readonly delivery_snapshot: string;
  readonly revision: number;
  readonly created_at: number;
}

const ORDER_COLUMNS = `id, public_reference, status, payment_method, payment_state, catalog_version,
  subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at`;
const ORDER_SELECT_COLUMNS = ORDER_COLUMNS.split(",").map((column) => `orders.${column.trim()}`).join(", ");
const ORDER_STATUSES = ["new", "contacted", "confirmed", "completed", "cancelled"] as const;
const PAYMENT_METHODS = ["cod", "instapay", "card"] as const;
const PAYMENT_STATES: Record<string, readonly string[]> = {
  cod: ["pay_on_delivery", "paid"],
  instapay: ["awaiting_proof", "proof_reserved", "awaiting_manual_check", "paid", "rejected"],
  card: ["gateway_initializing", "awaiting_gateway", "gateway_unknown", "paid", "failed", "expired", "voided", "refunded"],
};
const ORDER_ROUTE = "/api/v1/public/orders";
const TRANSFER_CODE_PATTERN = /^RF-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/u;

function orderSummary(row: OrderRow): P5OrderSummary {
  const status = stringField(row, "status");
  const method = stringField(row, "payment_method");
  if (!(ORDER_STATUSES as readonly string[]).includes(status) || !(PAYMENT_METHODS as readonly string[]).includes(method)) {
    throw new D1ServiceUnavailableError();
  }
  const deliveryFee = numberField(row.delivery_fee_piastres);
  const subtotal = numberField(row.subtotal_piastres);
  const total = numberField(row.total_piastres);
  const paymentState = stringField(row, "payment_state");
  if (deliveryFee !== 100000 || !Number.isSafeInteger(subtotal + deliveryFee)
    || total !== subtotal + deliveryFee || !Number.isSafeInteger(total)
    || !(PAYMENT_STATES[method] ?? []).includes(paymentState)) {
    throw new D1ServiceUnavailableError();
  }
  return {
    id: stringField(row, "id"), reference: stringField(row, "public_reference"), status: status as P5OrderStatus,
    paymentMethod: method as P5OrderSummary["paymentMethod"], paymentState,
    totalPiastres: total, revision: numberField(row.revision), createdAt: iso(numberField(row.created_at)),
  };
}

function customerSummary(row: Record<string, unknown>): P5CustomerSummary {
  return {
    id: stringField(row, "id"), primaryMobile: stringField(row, "primary_mobile_e164"),
    latestName: stringField(row, "latest_name"), latestEmail: nullableStringField(row, "latest_email"),
    lastActivityAt: iso(numberField(row.last_activity_at)),
  };
}

function boundedLimit(value: number, maximum: number): number {
  try {
    return parseP5BoundedLimit(String(value), 20, maximum);
  } catch (error) {
    return invalidSubmission(error);
  }
}

function validReference(value: string): string {
  if (typeof value !== "string" || !/^RF-ORDER-[A-Z0-9-]{8,128}$/u.test(value)) {
    throw new D1DomainError("service_unavailable");
  }
  return value;
}

function validTransferCode(value: string): string {
  if (typeof value !== "string" || !TRANSFER_CODE_PATTERN.test(value)) throw new D1DomainError("service_unavailable");
  return value;
}

/** Native D1 implementation; catalogue and transition policy stay in their owners. */
export class D1OrderRepository {
  private readonly now: () => number;
  private readonly idFactory: ((now: number) => string) | undefined;
  private readonly publicReferenceFactory: () => string;
  private readonly transferCodeFactory: () => string;
  private readonly receiptDelivery: "private" | "telegram";
  private readonly instapayReceipts:L4InstapayReceiptService|undefined;
  private readonly telegram:TelegramOrderTarget|undefined;

  public constructor(
    private readonly database: D1DatabaseLike,
    private readonly config: P5WorkflowConfig,
    options: D1OrderRepositoryOptions = {},
  ) {
    if (options.receiptDelivery !== undefined && options.receiptDelivery !== "telegram") throw new D1DomainError("service_unavailable");
    this.receiptDelivery = options.receiptDelivery ?? "private";
    this.instapayReceipts=options.instapayReceipts;
    this.telegram=options.telegram===undefined?undefined:telegramOrderTarget(options.telegram);
    if(this.instapayReceipts && (this.receiptDelivery!=="telegram" || !this.telegram)) throw new D1ServiceUnavailableError();
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory;
    this.publicReferenceFactory = options.publicReferenceFactory ?? (() => newPublicReference("order"));
    this.transferCodeFactory = options.transferCodeFactory ?? newTransferCode;
  }

  public hasInstapayReceiptService():boolean { return this.instapayReceipts!==undefined; }

  private timestamp(): number {
    return safeNow(this.now());
  }

  private calculateQuote(input: P5QuoteRequest, now: number): P5OrderQuote {
    const value = nativeObject(input);
    const items = nativeArray(value.items);
    const delivery = nativeObject(value.delivery);
    let normalized: P5QuoteRequest;
    try {
      normalized = parseP5QuoteRequest({
        items: items.map((item) => {
          const line = nativeObject(item);
          return { product_id: line.productId, variant_id: line.variantId, quantity: line.quantity };
        }),
        governorate_city: delivery.governorateCity,
        district: delivery.district,
        address: delivery.address,
      });
    } catch (error) {
      return invalidSubmission(error);
    }
    if (this.config.catalog.deliveryFeePiastres !== 100000) throw new D1DomainError("service_unavailable");
    const lines = normalized.items.map((item) => {
      const line = this.config.catalog.lines.get(`${item.productId}:${item.variantId}`);
      if (line === undefined) throw new D1DomainError("invalid_catalog_line");
      if (!Number.isSafeInteger(line.unitPricePiastres) || line.unitPricePiastres < 1
        || !Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new D1DomainError("service_unavailable");
      const lineTotal = line.unitPricePiastres * item.quantity;
      if (!Number.isSafeInteger(lineTotal) || lineTotal < 1) throw new D1DomainError("service_unavailable");
      return { ...line, quantity: item.quantity, lineTotalPiastres: lineTotal };
    });
    const subtotal = lines.reduce((sum, line) => sum + line.lineTotalPiastres, 0);
    const total = subtotal + 100000;
    if (!Number.isSafeInteger(subtotal) || subtotal < 1 || !Number.isSafeInteger(total) || total !== subtotal + 100000) {
      throw new D1DomainError("service_unavailable");
    }
    const quoteTtlSeconds = this.config.quoteTtlSeconds;
    const expiresAt = now + quoteTtlSeconds * 1000;
    if (!Number.isSafeInteger(quoteTtlSeconds) || quoteTtlSeconds <= 0 || quoteTtlSeconds > 3600
      || !Number.isSafeInteger(expiresAt) || expiresAt <= now) throw new D1DomainError("service_unavailable");
    return {
      catalogVersion: this.config.catalog.version, expiresAt: iso(expiresAt),
      lines, subtotalPiastres: subtotal, deliveryFeePiastres: 100000, totalPiastres: total,
      currency: "EGP", taxIncluded: true,
    };
  }

  public quote(input: P5QuoteRequest): P5OrderQuote {
    return this.calculateQuote(input, this.timestamp());
  }

  public async createOrder(
    submission: P5OrderSubmission,
    verifiedQuote: P5VerifiedQuote,
    idempotencyKey: string,
    requestId: string,
  ): Promise<P5OrderReceipt> {
    const normalized = this.normalizeSubmission(submission);
    if (normalized.paymentMethod === "card") throw new D1DomainError("payment_method_unavailable");
    let key: string;
    try {
      key = requireIdempotencyKey(idempotencyKey);
    } catch (error) {
      return invalidSubmission(error);
    }
    if (!isRequestId(requestId)) throw new D1DomainError("invalid_submission");
    const now = this.timestamp();
    let quoteExpiresAt: number;
    let verifiedItems: P5VerifiedQuote["items"];
    try {
      const value = nativeObject(verifiedQuote);
      quoteExpiresAt = epoch(value.expiresAt as string);
      if (!Array.isArray(value.items) || value.items.some((item) => item === null || typeof item !== "object")) {
        throw new Error("items");
      }
      verifiedItems = value.items as P5VerifiedQuote["items"];
    } catch {
      throw new D1DomainError("quote_stale");
    }
    if (nativeObject(verifiedQuote).catalogVersion !== this.config.catalog.version || quoteExpiresAt <= now
      || normalized.catalogVersion !== this.config.catalog.version
      || !sameP5CartLines(verifiedItems, normalized.items)) {
      throw new D1DomainError("quote_stale");
    }
    // Prices and totals are recomputed from the server-owned catalogue.
    const quote = this.calculateQuote(normalized, now);
    const fingerprint = JSON.stringify({
      catalog_version: normalized.catalogVersion, items: normalized.items,
      contact: normalized.contact, delivery: normalized.delivery, payment_method: normalized.paymentMethod,
      ...(normalized.paymentMethod === "instapay" && this.receiptDelivery === "telegram" ? { receipt_delivery_mode: "telegram" } : {}),
    });
    for (let attempt = 0; attempt < L4_TRANSFER_CODE_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.createOrderOnce(normalized, quote, key, requestId, fingerprint, now);
      } catch (error) {
        if (error instanceof D1ConstraintError && (error.constraint === "orders.public_reference"
          || (normalized.paymentMethod === "instapay" && error.constraint === "payment_attempts.manual_reference"))) continue;
        throw error;
      }
    }
    throw new D1DomainError("service_unavailable");
  }

  private normalizeSubmission(submission: P5OrderSubmission): P5OrderSubmission {
    const value = nativeObject(submission);
    const items = nativeArray(value.items);
    const delivery = nativeObject(value.delivery);
    const contact = nativeObject(value.contact);
    try {
      return parseP5OrderSubmission({
        quote_token: value.quoteToken, catalog_version: value.catalogVersion,
        items: items.map((item) => {
          const line = nativeObject(item);
          return { product_id: line.productId, variant_id: line.variantId, quantity: line.quantity };
        }),
        governorate_city: delivery.governorateCity, district: delivery.district,
        address: delivery.address,
        ...(delivery.notes === undefined ? {} : { delivery_notes: delivery.notes }),
        name: contact.name, primary_mobile: contact.primaryMobile,
        email: contact.email, spare_mobiles: contact.spareMobiles,
        payment_method: value.paymentMethod, turnstile_token: value.turnstileToken,
      });
    } catch (error) {
      return invalidSubmission(error);
    }
  }

  private async createOrderOnce(
    submission: P5OrderSubmission,
    quote: P5OrderQuote,
    idempotencyKey: string,
    requestId: string,
    fingerprint: string,
    now: number,
  ): Promise<P5OrderReceipt> {
    const orderId = newId(this.idFactory, now);
    let reference: string;
    try {
      reference = validReference(this.publicReferenceFactory());
    } catch (error) {
      if (error instanceof D1DomainError) throw error;
      throw new D1DomainError("service_unavailable");
    }
    const customerId = newId(this.idFactory, now);
    const attemptId = newId(this.idFactory, now);
    const eventId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const claimId = newId(this.idFactory, now);
    const paymentState = submission.paymentMethod === "cod" ? "pay_on_delivery" : "awaiting_proof";
    const claim = idempotencyClaim(this.database, {
      id: claimId, scope: "public", route: ORDER_ROUTE, key: idempotencyKey, fingerprint,
      safeResponseReference: reference, now, ttlSeconds: this.config.idempotencyTtlSeconds,
    });
    const statements = [claim.insert, claim.validate];
    // All business writes below are conditional on this exact new claim ID.
    statements.push(statement(this.database, `
      INSERT INTO customers(id, primary_mobile_e164, latest_name, latest_email, first_activity_at, last_activity_at)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      ON CONFLICT(primary_mobile_e164) DO UPDATE SET
        latest_name = excluded.latest_name, latest_email = excluded.latest_email, last_activity_at = excluded.last_activity_at;
    `, [customerId, submission.contact.primaryMobile, submission.contact.name, submission.contact.email, now, now, claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM customers WHERE primary_mobile_e164 = ?)
    `, [claim.id, submission.contact.primaryMobile]));
    const contactSnapshot = JSON.stringify({
      name: submission.contact.name, primary_mobile: submission.contact.primaryMobile,
      email: submission.contact.email, spare_mobiles: submission.contact.spareMobiles,
    });
    const deliverySnapshot = JSON.stringify({
      governorate_city: submission.delivery.governorateCity, district: submission.delivery.district,
      address: submission.delivery.address, delivery_notes: submission.delivery.notes ?? null,
    });
    statements.push(statement(this.database, `
      INSERT INTO orders(
        id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
        revision, created_at, updated_at
      )
      SELECT ?, ?, (SELECT id FROM customers WHERE primary_mobile_e164 = ?), 'new', ?, ?, ?, ?, 100000, ?, ?, ?, 0, ?, ?
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
    `, [orderId, reference, submission.contact.primaryMobile, submission.paymentMethod, paymentState,
      quote.catalogVersion, quote.subtotalPiastres, quote.totalPiastres, contactSnapshot, deliverySnapshot, now, now, claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM orders WHERE id = ? AND public_reference = ?)
    `, [claim.id, orderId, reference]));
    const lineRecords = quote.lines.map((line) => ({
      id: newId(this.idFactory, now), productId: line.productId, variantId: line.variantId,
      productLabel: line.productLabel, variantLabel: line.variantLabel,
      unitPricePiastres: line.unitPricePiastres, quantity: line.quantity,
    }));
    statements.push(statement(this.database, `
      INSERT INTO order_lines(
        id, order_id, product_id, variant_id, product_label, variant_label,
        unit_price_piastres, quantity, catalog_version, created_at
      )
      SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.productId'), json_extract(value, '$.variantId'),
        json_extract(value, '$.productLabel'), json_extract(value, '$.variantLabel'),
        json_extract(value, '$.unitPricePiastres'), json_extract(value, '$.quantity'), ?, ?
      FROM json_each(?)
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
    `, [orderId, quote.catalogVersion, now, JSON.stringify(lineRecords), claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND (SELECT count(*) FROM order_lines WHERE order_id = ?) <> ?
    `, [claim.id, orderId, lineRecords.length]));
    let transferCode: string | null = null;
    if (submission.paymentMethod === "instapay") {
      try {
        transferCode = validTransferCode(this.transferCodeFactory());
      } catch (error) {
        if (error instanceof D1DomainError) throw error;
        throw new D1DomainError("service_unavailable");
      }
    }
    const initial=submission.paymentMethod==="instapay" && this.instapayReceipts
      ? await this.instapayReceipts.prepareInitial(attemptId,orderId,reference,transferCode!,quote.totalPiastres,now).catch(()=>{throw new D1ServiceUnavailableError();}):undefined;
    statements.push(statement(this.database, `
      INSERT INTO payment_attempts(
        id, order_id, method, amount_piastres, currency, state, manual_reference, created_at, updated_at, receipt_delivery_mode
      )
      SELECT ?, ?, ?, ?, 'EGP', ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
    `, [attemptId, orderId, submission.paymentMethod, quote.totalPiastres, paymentState, transferCode, now, now, submission.paymentMethod === "instapay" ? this.receiptDelivery : "private", claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (
        SELECT 1 FROM payment_attempts
        WHERE id = ? AND order_id = ? AND method = ? AND amount_piastres = ? AND state = ?
      )
    `, [claim.id, attemptId, orderId, submission.paymentMethod, quote.totalPiastres, paymentState]));
    if(initial) statements.push(...initializeInstapayStatements(this.database,initial,claim.id,now));
    statements.push(eventInsert(this.database, {
      id: eventId, orderId, type: "order_requested", actorId: null, requestId, note: null, createdAt: now, claimId: claim.id,
    }));
    statements.push(auditInsert(this.database, {
      id: auditId, actorId: null, action: "order_requested", entityType: "order", entityId: orderId,
      requestId, metadata: { status: "new", payment_method: submission.paymentMethod, payment_state: paymentState },
      createdAt: now, claimId: claim.id,
    }));
    if(this.telegram) {
      const snapshot:P5OrderDetail={id:orderId,reference,status:"new",paymentMethod:submission.paymentMethod,paymentState,
        totalPiastres:quote.totalPiastres,revision:0,createdAt:iso(now),catalogVersion:quote.catalogVersion,
        subtotalPiastres:quote.subtotalPiastres,deliveryFeePiastres:100000,contact:submission.contact,
        delivery:{...submission.delivery,notes:submission.delivery.notes??null},lines:quote.lines,
        allowedActions:[],eventHistoryTruncated:false,events:[]};
      statements.push(...telegramOrderStatements(this.database,this.telegram,eventId,"order_requested",now,snapshot,transferCode,claim.id));
    }
    // This guard covers both fresh creation and exact replay. It also makes a
    // missing business result roll back a newly inserted idempotency claim.
    statements.push(guard(this.database, "service_unavailable", `
      NOT EXISTS (
        SELECT 1 FROM idempotency_keys k
        JOIN orders o ON o.public_reference = k.safe_response_reference
        JOIN payment_attempts p ON p.order_id = o.id
        WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ? AND k.request_fingerprint = ?
          AND k.safe_response_reference IS NOT NULL AND k.expires_at > ?
          AND o.catalog_version = ? AND o.total_piastres = ? AND p.method = o.payment_method
          AND p.amount_piastres = o.total_piastres
          AND EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.event_type = 'order_requested')
          AND EXISTS (SELECT 1 FROM audit_events a WHERE a.entity_type = 'order' AND a.entity_id = o.id
            AND a.action = 'order_requested')
      )
    `, ["public", ORDER_ROUTE, idempotencyKey, fingerprint, now, quote.catalogVersion, quote.totalPiastres]));
    statements.push(statement(this.database, `
      SELECT k.id AS claim_id, k.safe_response_reference, o.payment_method, o.status, o.payment_state
      FROM idempotency_keys k
      JOIN orders o ON o.public_reference = k.safe_response_reference
      JOIN payment_attempts p ON p.order_id = o.id
      WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ?;
    `, ["public", ORDER_ROUTE, idempotencyKey]));
    const results = await batch(this.database, statements);
    const row = requiredRow(resultRows(results.at(-1)));
    const storedClaimId = stringField(row, "claim_id");
    const storedReference = stringField(row, "safe_response_reference");
    const method = stringField(row, "payment_method");
    if (method !== "cod" && method !== "instapay") throw new D1ServiceUnavailableError();
    const replayed = storedClaimId !== claim.id;
    if (!replayed && storedReference !== reference) throw new D1ServiceUnavailableError();
    let instapay: import("../../workflows/l4-instapay-receipt.js").L4InstapayContinuation|undefined;
    if(method==="instapay" && this.instapayReceipts) {
      if(!replayed && initial) {
        instapay={kind:"awaiting_proof",transferCode:transferCode!,expectedTotalPiastres:quote.totalPiastres,currency:"EGP",instructions:initial.instructions,proofUpload:initial.proofUpload};
        if(Date.parse(initial.expiresAt)<=this.timestamp()) instapay={kind:"support_required"};
      } else instapay=await replayInstapayContinuation(this.database,this.instapayReceipts,storedReference,this.now);
    }
    return { reference: storedReference, status: "new", paymentState: method === "cod" ? "pay_on_delivery" : "awaiting_proof", replayed,...(instapay===undefined?{}:{instapay}) };
  }

  public async listOrders(
    limitValue: number,
    cursorValue: string | undefined,
    searchValue: string | undefined,
    statusValue: P5OrderStatus | undefined,
  ): Promise<P5Page<P5OrderSummary>> {
    const limit = boundedLimit(limitValue, this.config.orderListMaxLimit);
    let search: string | undefined;
    let status: P5OrderStatus | undefined;
    try {
      if (searchValue !== undefined && typeof searchValue !== "string") throw new D1DomainError("invalid_submission");
      search = parseP5Search(searchValue);
      status = parseP5OrderStatus(statusValue);
    } catch (error) {
      return invalidSubmission(error);
    }
    const cursor = decodeCursor(cursorValue);
    const clauses: string[] = [];
    const values: SqlValue[] = [];
    if (search !== undefined) {
      values.push(likePattern(search));
      clauses.push(`(LOWER(orders.public_reference) LIKE LOWER(?) ESCAPE '\\'
        OR customers.primary_mobile_e164 LIKE ? ESCAPE '\\')`);
      values.push(likePattern(search));
    }
    if (status !== undefined) {
      values.push(status); clauses.push("orders.status = ?");
    }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.at, cursor.id);
      clauses.push("(orders.created_at < ? OR (orders.created_at = ? AND orders.id < ?))");
    }
    values.push(limit + 1);
    const rows = await query<OrderRow>(this.database, `
      SELECT ${ORDER_SELECT_COLUMNS}
      FROM orders JOIN customers ON customers.id = orders.customer_id
      ${clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`}
      ORDER BY orders.created_at DESC, orders.id DESC LIMIT ?;
    `, values);
    const summaries = rows.map(orderSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return { items, ...(summaries.length > limit && last !== undefined
      ? { nextCursor: encodeCursor({ at: epoch(last.createdAt), id: last.id }) } : {}) };
  }

  public async getOrder(idValue: string): Promise<P5OrderDetail> {
    const id = requireUuid(idValue);
    const rows = await query<OrderRow>(this.database, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?;`, [id]);
    const row = oneRow(rows);
    const summary = orderSummary(row);
    const lines = await query<Record<string, unknown>>(this.database, `
      SELECT product_id, product_label, variant_id, variant_label, unit_price_piastres, quantity
      FROM order_lines WHERE order_id = ? ORDER BY created_at ASC, id ASC;
    `, [id]);
    const events = await query<Record<string, unknown>>(this.database, `
      SELECT event_type, actor_id, safe_note, created_at FROM order_events
      WHERE order_id = ? ORDER BY created_at DESC, id DESC LIMIT ?;
    `, [id, P5_ORDER_HISTORY_LIMIT + 1]);
    const contact = parseObject(row.contact_snapshot);
    const delivery = parseObject(row.delivery_snapshot);
    return {
      ...summary, allowedActions: p5AllowedOrderActions(summary), eventHistoryTruncated: events.length > P5_ORDER_HISTORY_LIMIT,
      catalogVersion: stringField(row, "catalog_version"), subtotalPiastres: numberField(row.subtotal_piastres), deliveryFeePiastres: 100000,
      contact: {
        name: stringField(contact, "name"), primaryMobile: stringField(contact, "primary_mobile"),
        email: stringField(contact, "email"), spareMobiles: stringArrayField(contact, "spare_mobiles"),
      },
      delivery: {
        governorateCity: stringField(delivery, "governorate_city"), district: stringField(delivery, "district"),
        address: stringField(delivery, "address"), notes: nullableStringField(delivery, "delivery_notes"),
      },
      lines: lines.map((line) => ({
        productId: stringField(line, "product_id"), productLabel: stringField(line, "product_label"),
        variantId: stringField(line, "variant_id"), variantLabel: stringField(line, "variant_label"),
        unitPricePiastres: numberField(line.unit_price_piastres), quantity: numberField(line.quantity),
      })),
      events: events.slice(0, P5_ORDER_HISTORY_LIMIT).reverse().map((event) => ({
        type: stringField(event, "event_type"), actorId: nullableStringField(event, "actor_id"),
        note: nullableStringField(event, "safe_note"), createdAt: iso(numberField(event.created_at)),
      })),
    };
  }

  public async contactOrder(id: string, expectedRevision: number, note: string | undefined, context: P5MutationContext): Promise<P5OrderSummary> {
    return this.changeOrder(id, expectedRevision, "order_contact", note, context);
  }
  public async confirmOrder(id: string, expectedRevision: number, note: string | undefined, context: P5MutationContext): Promise<P5OrderSummary> {
    return this.changeOrder(id, expectedRevision, "order_confirm", note, context);
  }
  public async completeOrder(id: string, expectedRevision: number, note: string | undefined, context: P5MutationContext): Promise<P5OrderSummary> {
    return this.changeOrder(id, expectedRevision, "order_complete", note, context);
  }
  public async cancelOrder(id: string, expectedRevision: number, reason: string, context: P5MutationContext): Promise<P5OrderSummary> {
    return this.changeOrder(id, expectedRevision, "order_cancel", reason, context, true);
  }

  private async changeOrder(
    idValue: string,
    expectedRevision: number,
    action: P5LifecycleAction,
    noteValue: string | undefined,
    context: P5MutationContext,
    reasonRequired = false,
  ): Promise<P5OrderSummary> {
    assertMutationContext(context);
    const id = requireUuid(idValue);
    assertIncrementable(expectedRevision, "invalid_submission");
    const current = this.telegram ? await this.getOrder(id) : await this.requireOrder(id);
    if (current.revision !== expectedRevision) throw new D1DomainError("revision_conflict");
    if (!isP5OrderActionAllowed(current, action)) throw new D1DomainError("invalid_transition");
    const transition = P5_ORDER_TRANSITIONS[action];
    const now = this.timestamp();
    const safeNote = staffText(noteValue, reasonRequired ? P5_CANCELLATION_REASON_MAX : P5_STAFF_NOTE_MAX, reasonRequired);
    const eventId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const notification=this.telegram ? await this.notification(current as P5OrderDetail,eventId,transition.event,now,{status:transition.next,revision:expectedRevision+1}):[];
    const results = await batch(this.database, [
      statement(this.database, `
        UPDATE orders SET status = ?, revision = revision + 1, updated_at = ?
        WHERE id = ? AND revision = ? AND status = ?;
      `, [transition.next, now, id, expectedRevision, current.status]),
      guardOneChange(this.database, "revision_conflict"),
      eventInsert(this.database, {
        id: eventId, orderId: id, type: transition.event, actorId: context.actorId, requestId: context.requestId, note: safeNote, createdAt: now,
      }),
      auditInsert(this.database, {
        id: auditId, actorId: context.actorId, action: transition.event, entityType: "order", entityId: id,
        requestId: context.requestId, metadata: { status: transition.next }, createdAt: now,
      }),
      ...notification,
      statement(this.database, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?;`, [id]),
    ]);
    return orderSummary(requiredRow(resultRows(results.at(-1))) as OrderRow);
  }

  public async confirmCodCollection(idValue: string, expectedRevision: number, note: string | undefined, context: P5MutationContext): Promise<P5OrderSummary> {
    assertMutationContext(context);
    const id = requireUuid(idValue);
    assertIncrementable(expectedRevision, "invalid_submission");
    const current = this.telegram ? await this.getOrder(id) : await this.requireOrder(id);
    if (current.revision !== expectedRevision) throw new D1DomainError("revision_conflict");
    if (!isP5OrderActionAllowed(current, "cod_confirm_collected")) throw new D1DomainError("invalid_transition");
    const attempts = await query<Record<string, unknown>>(this.database, `
      SELECT id, state FROM payment_attempts WHERE order_id = ? AND method = 'cod';
    `, [id]);
    if (attempts.length !== 1 || stringField(attempts[0]!, "state") !== "pay_on_delivery") {
      throw new D1DomainError("revision_conflict");
    }
    const attemptId = stringField(attempts[0]!, "id");
    const now = this.timestamp();
    const safeNote = staffText(note, P5_STAFF_NOTE_MAX);
    const eventId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const notification=this.telegram ? await this.notification(current as P5OrderDetail,eventId,"cod_collected",now,{paymentState:"paid",revision:expectedRevision+1}):[];
    const results = await batch(this.database, [
      statement(this.database, `
        UPDATE payment_attempts SET state = 'paid', updated_at = ?
        WHERE id = ? AND order_id = ? AND method = 'cod' AND state = 'pay_on_delivery';
      `, [now, attemptId, id]),
      guardOneChange(this.database, "revision_conflict"),
      statement(this.database, `
        UPDATE orders SET payment_state = 'paid', revision = revision + 1, updated_at = ?
        WHERE id = ? AND revision = ? AND payment_method = 'cod' AND payment_state = 'pay_on_delivery';
      `, [now, id, expectedRevision]),
      guardOneChange(this.database, "revision_conflict"),
      eventInsert(this.database, {
        id: eventId, orderId: id, type: "cod_collected", actorId: context.actorId, requestId: context.requestId, note: safeNote, createdAt: now,
      }),
      auditInsert(this.database, {
        id: auditId, actorId: context.actorId, action: "order_cod_collected", entityType: "order", entityId: id,
        requestId: context.requestId, metadata: { payment_state: "paid" }, createdAt: now,
      }),
      ...notification,
      statement(this.database, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?;`, [id]),
    ]);
    return orderSummary(requiredRow(resultRows(results.at(-1))) as OrderRow);
  }

  private async notification(order:P5OrderDetail,eventId:string,type:import("../../notifications/telegram-order.js").TelegramOrderEvent,at:number,patch:Partial<P5OrderSummary>) {
    let transferCode:string|null=null;
    if(order.paymentMethod==="instapay") {
      const attempts=await query(this.database,"SELECT manual_reference FROM payment_attempts WHERE order_id=? AND method='instapay'",[order.id]);
      if(attempts.length!==1)throw new D1ServiceUnavailableError();transferCode=stringField(attempts[0]!,"manual_reference");
    }
    return telegramOrderStatements(this.database,this.telegram!,eventId,type,at,{...order,...patch},transferCode);
  }

  private async requireOrder(id: string): Promise<P5OrderSummary> {
    const rows = await query<OrderRow>(this.database, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?;`, [id]);
    const row = oneRow(rows);
    return orderSummary(row);
  }

  public async listCustomers(limitValue: number, cursorValue: string | undefined, searchValue: string | undefined): Promise<P5Page<P5CustomerSummary>> {
    const limit = boundedLimit(limitValue, 100);
    let search: string | undefined;
    try {
      if (searchValue !== undefined && typeof searchValue !== "string") throw new D1DomainError("invalid_submission");
      search = parseP5Search(searchValue);
    } catch (error) {
      return invalidSubmission(error);
    }
    const cursor = decodeCursor(cursorValue);
    const clauses: string[] = [];
    const values: SqlValue[] = [];
    if (search !== undefined) {
      values.push(likePattern(search), likePattern(search));
      clauses.push("(primary_mobile_e164 LIKE ? ESCAPE '\\' OR LOWER(latest_name) LIKE LOWER(?) ESCAPE '\\')");
    }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.at, cursor.id);
      clauses.push("(last_activity_at < ? OR (last_activity_at = ? AND id < ?))");
    }
    values.push(limit + 1);
    const rows = await query<Record<string, unknown>>(this.database, `
      SELECT id, primary_mobile_e164, latest_name, latest_email, last_activity_at FROM customers
      ${clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`}
      ORDER BY last_activity_at DESC, id DESC LIMIT ?;
    `, values);
    const summaries = rows.map(customerSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return { items, ...(summaries.length > limit && last !== undefined
      ? { nextCursor: encodeCursor({ at: epoch(last.lastActivityAt), id: last.id }) } : {}) };
  }

  public async getCustomer(idValue: string): Promise<P5CustomerDetail> {
    const id = requireUuid(idValue);
    const rows = await query<Record<string, unknown>>(this.database, `
      SELECT id, primary_mobile_e164, latest_name, latest_email, last_activity_at FROM customers WHERE id = ?;
    `, [id]);
    const row = oneRow(rows);
    const orders = await query<OrderRow>(this.database, `
      SELECT ${ORDER_COLUMNS} FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT ?;
    `, [id, P5_CUSTOMER_HISTORY_LIMIT]);
    const consultations = await query<Record<string, unknown>>(this.database, `
      SELECT id, public_reference, lifecycle, created_at FROM consultation_requests
      WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT ?;
    `, [id, P5_CUSTOMER_HISTORY_LIMIT]);
    return {
      ...customerSummary(row), orders: orders.map(orderSummary),
      consultations: consultations.map((consultation) => ({
        id: stringField(consultation, "id"), reference: stringField(consultation, "public_reference"),
        lifecycle: stringField(consultation, "lifecycle"), createdAt: iso(numberField(consultation.created_at)),
      })),
    };
  }

  public async aggregateOrders(from: Date, to: Date): Promise<P5OrderAggregates> {
    const start = dateMilliseconds(from, "from");
    const end = dateMilliseconds(to, "to");
    if (from.getUTCHours() !== 0 || from.getUTCMinutes() !== 0 || from.getUTCSeconds() !== 0 || from.getUTCMilliseconds() !== 0
      || to.getUTCHours() !== 0 || to.getUTCMinutes() !== 0 || to.getUTCSeconds() !== 0 || to.getUTCMilliseconds() !== 0
      || end < start || (end - start) / 86_400_000 + 1 > this.config.aggregateMaxDays) {
      throw new D1DomainError("invalid_submission");
    }
    const endExclusive = end + 86_400_000;
    if (!Number.isSafeInteger(endExclusive)) throw new D1DomainError("invalid_submission");
    const result = await queryResult<Record<string, unknown>>(this.database, `
      SELECT
        COALESCE(SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END), 0) AS new_count,
        COALESCE(SUM(CASE WHEN status = 'contacted' THEN 1 ELSE 0 END), 0) AS contacted_count,
        COALESCE(SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END), 0) AS confirmed_count,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
        COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count,
        COALESCE(SUM(total_piastres), 0) AS requested_total,
        COALESCE(SUM(CASE WHEN payment_method = 'cod' AND payment_state = 'paid' THEN 1 ELSE 0 END), 0) AS cod_count
      FROM orders WHERE created_at >= ? AND created_at < ?;
    `, [start, endExclusive]);
    const row = requiredRow(result.results);
    return {
      orderCounts: {
        new: numberField(row.new_count), contacted: numberField(row.contacted_count), confirmed: numberField(row.confirmed_count),
        completed: numberField(row.completed_count), cancelled: numberField(row.cancelled_count),
      },
      requestedTotalPiastres: numberField(row.requested_total), codCollectedCount: numberField(row.cod_count),
    };
  }
}
