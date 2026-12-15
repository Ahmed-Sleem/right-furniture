import { isTelegramOrderEvent, recordTelegramOrderEvent, telegramOrderTarget, type TelegramOrderTarget } from "../notifications/telegram-events.js";
import { P5_CUSTOMER_HISTORY_LIMIT } from "./p5-validation.js";
import { isP5OrderActionAllowed, p5AllowedOrderActions, P5_ORDER_HISTORY_LIMIT, P5_ORDER_TRANSITIONS, type P5OrderAction, type P5LifecycleAction } from "./p5-order-policy.js";
import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import { claimIdempotency, IdempotencyFingerprintConflictError, IdempotencyReplayExpiredError } from "../persistence/idempotency.js";
import type { P5CatalogLine } from "./p5-catalog.js";
import type { P5WorkflowConfig } from "./p5-config.js";
import { sameP5CartLines, type P5VerifiedQuote } from "./p5-quote-token.js";
import type { P5CartLineInput, P5OrderSubmission, P5QuoteRequest } from "./p5-validation.js";
import { L4InstapayReceiptService, L4InstapayReceiptUnavailableError, type L4InstapayContinuation } from "./l4-instapay-receipt.js";
import { insertL4InstapayAttempt, L4TransferCodeUnavailableError } from "./l4-transfer-code.js";
import { P4ValidationError } from "./p4-validation.js";

export type P5OrderStatus = "new" | "contacted" | "confirmed" | "completed" | "cancelled";
export type P5PaymentMethod = P5OrderSubmission["paymentMethod"];
export type P5InitialPaymentState = "pay_on_delivery" | "awaiting_proof" | "gateway_initializing";
export type P5CodPaymentState = "pay_on_delivery" | "paid";

export class P5DomainError extends Error {
  public constructor(
    public readonly code:
      | "not_found"
      | "revision_conflict"
      | "invalid_transition"
      | "idempotency_conflict"
      | "quote_stale"
      | "payment_method_unavailable"
      | "invalid_catalog_line"
      | "service_unavailable",
  ) {
    super(`P5 domain rule rejected the operation: ${code}.`);
    this.name = "P5DomainError";
  }
}

export interface P5RepositoryOptions {
  /** Opt-in transaction-only notification capture; no provider call or runtime activation. */
  readonly telegram?: TelegramOrderTarget;
  readonly instapayReceiptDelivery?: "telegram";
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly publicReferenceFactory?: () => string;
  /** Injected only for deterministic local collision tests; native Web Crypto is the default. */
  readonly transferCodeFactory?: () => string;
  /** Library continuation only; never enabled or serialized by the default HTTP composition. */
  readonly instapayReceipts?: L4InstapayReceiptService;
}

export interface P5OrderQuote {
  readonly catalogVersion: string;
  readonly expiresAt: string;
  readonly lines: readonly {
    readonly productId: string;
    readonly productLabel: string;
    readonly variantId: string;
    readonly variantLabel: string;
    readonly unitPricePiastres: number;
    readonly quantity: number;
    readonly lineTotalPiastres: number;
  }[];
  readonly subtotalPiastres: number;
  readonly deliveryFeePiastres: 100000;
  readonly totalPiastres: number;
  readonly currency: "EGP";
  readonly taxIncluded: true;
}

export interface P5OrderReceipt {
  readonly reference: string;
  readonly status: "new";
  readonly paymentState: P5InitialPaymentState;
  readonly replayed: boolean;
  readonly instapay?: L4InstapayContinuation;
}

export interface P5MutationContext {
  readonly actorId: string;
  readonly requestId: string;
}

export interface P5OrderSummary {
  readonly id: string;
  readonly reference: string;
  readonly status: P5OrderStatus;
  readonly paymentMethod: "cod" | "instapay" | "card";
  readonly paymentState: string;
  readonly totalPiastres: number;
  readonly revision: number;
  readonly createdAt: string;
}

export interface P5OrderDetail extends P5OrderSummary {
  readonly allowedActions: readonly P5OrderAction[];
  readonly eventHistoryTruncated: boolean;
  readonly catalogVersion: string;
  readonly subtotalPiastres: number;
  readonly deliveryFeePiastres: 100000;
  readonly contact: {
    readonly name: string;
    readonly primaryMobile: string;
    readonly email: string;
    readonly spareMobiles: readonly string[];
  };
  readonly delivery: {
    readonly governorateCity: string;
    readonly district: string;
    readonly address: string;
    readonly notes: string | null;
  };
  readonly lines: readonly {
    readonly productId: string;
    readonly productLabel: string;
    readonly variantId: string;
    readonly variantLabel: string;
    readonly unitPricePiastres: number;
    readonly quantity: number;
  }[];
  readonly events: readonly {
    readonly type: string;
    readonly actorId: string | null;
    readonly note: string | null;
    readonly createdAt: string;
  }[];
}

export interface P5CustomerSummary {
  readonly id: string;
  readonly primaryMobile: string;
  readonly latestName: string;
  readonly latestEmail: string | null;
  readonly lastActivityAt: string;
}

export interface P5CustomerDetail extends P5CustomerSummary {
  readonly orders: readonly P5OrderSummary[];
  readonly consultations: readonly {
    readonly id: string;
    readonly reference: string;
    readonly lifecycle: string;
    readonly createdAt: string;
  }[];
}

export interface P5Page<Item> {
  readonly items: readonly Item[];
  readonly nextCursor?: string;
}

export interface P5OrderAggregates {
  readonly orderCounts: Readonly<Record<P5OrderStatus, number>>;
  readonly requestedTotalPiastres: number;
  readonly codCollectedCount: number;
}

interface OrderRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly status: P5OrderStatus;
  readonly payment_method: "cod" | "instapay" | "card";
  readonly payment_state: string;
  readonly catalog_version: string;
  readonly subtotal_piastres: number | string;
  readonly delivery_fee_piastres: number | string;
  readonly total_piastres: number | string;
  readonly contact_snapshot: unknown;
  readonly delivery_snapshot: unknown;
  readonly revision: number | string;
  readonly created_at: string | Date;
}

interface OrderLineRow extends Record<string, unknown> {
  readonly product_id: string;
  readonly product_label: string;
  readonly variant_id: string;
  readonly variant_label: string;
  readonly unit_price_piastres: number | string;
  readonly quantity: number | string;
}

interface OrderEventRow extends Record<string, unknown> {
  readonly event_type: string;
  readonly actor_id: string | null;
  readonly safe_note: string | null;
  readonly created_at: string | Date;
}

interface CustomerRow extends Record<string, unknown> {
  readonly id: string;
  readonly primary_mobile_e164: string;
  readonly latest_name: string;
  readonly latest_email: string | null;
  readonly last_activity_at: string | Date;
}

interface ConsultationHistoryRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly lifecycle: string;
  readonly created_at: string | Date;
}

interface TimeCursor {
  readonly at: string;
  readonly id: string;
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return asObject(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asStringArray(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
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

function safePublicReference(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `RF-ORDER-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function encodeCursor(cursor: TimeCursor): string {
  return btoa(JSON.stringify(cursor)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeCursor(value: string | undefined): TimeCursor | undefined {
  if (value === undefined) {
    return undefined;
  }
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const parsed = JSON.parse(atob(padded)) as { at?: unknown; id?: unknown };
    if (
      typeof parsed.at !== "string"
      || typeof parsed.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(parsed.id)
      || Number.isNaN(new Date(parsed.at).getTime())
    ) {
      throw new Error("invalid cursor");
    }
    return { at: new Date(parsed.at).toISOString(), id: parsed.id.toLowerCase() };
  } catch {
    throw new P4ValidationError("P5 cursor is invalid.");
  }
}

function asOrderSummary(row: OrderRow): P5OrderSummary {
  return {
    id: row.id,
    reference: row.public_reference,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentState: row.payment_state,
    totalPiastres: Number(row.total_piastres),
    revision: Number(row.revision),
    createdAt: iso(row.created_at),
  };
}

function asCustomerSummary(row: CustomerRow): P5CustomerSummary {
  return {
    id: row.id,
    primaryMobile: row.primary_mobile_e164,
    latestName: row.latest_name,
    latestEmail: row.latest_email,
    lastActivityAt: iso(row.last_activity_at),
  };
}

/**
 * P5 persistence owns server-authoritative catalog arithmetic and orders. It
 * operates only through an injected SQL executor; PGlite is supplied by local
 * tests and no production transport/mount is created in this phase.
 */
export class P5OrderRepository {
  private readonly telegram: TelegramOrderTarget | undefined;
  private readonly instapayReceiptDelivery: "telegram" | undefined;
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly publicReferenceFactory: () => string;
  private readonly transferCodeFactory: (() => string) | undefined;
  private readonly instapayReceipts: L4InstapayReceiptService | undefined;

  public constructor(
    private readonly database: SqlExecutor,
    private readonly config: P5WorkflowConfig,
    options: P5RepositoryOptions = {},
  ) {
    this.telegram = options.telegram === undefined ? undefined : telegramOrderTarget(options.telegram);
    this.instapayReceiptDelivery = options.instapayReceiptDelivery;
    if (this.instapayReceiptDelivery && (!this.telegram || !options.instapayReceipts)) throw new Error("Telegram receipt target and initial continuation are required.");
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? safeUuidV7;
    this.publicReferenceFactory = options.publicReferenceFactory ?? safePublicReference;
    this.transferCodeFactory = options.transferCodeFactory;
    this.instapayReceipts = options.instapayReceipts;
  }

  /** Construction-time gate only; does not read any order or return receipt material. */
  public hasInstapayReceiptService(): boolean { return this.instapayReceipts !== undefined; }

  public quote(input: P5QuoteRequest): P5OrderQuote {
    const lines = input.items.map((item) => {
      const catalogLine = this.catalogLine(item);
      const lineTotalPiastres = catalogLine.unitPricePiastres * item.quantity;
      if (!Number.isSafeInteger(lineTotalPiastres)) {
        throw new P5DomainError("service_unavailable");
      }
      return { ...catalogLine, quantity: item.quantity, lineTotalPiastres };
    });
    const subtotalPiastres = lines.reduce((total, line) => total + line.lineTotalPiastres, 0);
    const totalPiastres = subtotalPiastres + this.config.catalog.deliveryFeePiastres;
    if (!Number.isSafeInteger(subtotalPiastres) || !Number.isSafeInteger(totalPiastres)) {
      throw new P5DomainError("service_unavailable");
    }
    return {
      catalogVersion: this.config.catalog.version,
      expiresAt: new Date(this.now() + this.config.quoteTtlSeconds * 1_000).toISOString(),
      lines,
      subtotalPiastres,
      deliveryFeePiastres: this.config.catalog.deliveryFeePiastres,
      totalPiastres,
      currency: "EGP",
      taxIncluded: true,
    };
  }

  /**
   * One local/test-only creation transaction for every locked payment method.
   * Browser input supplies only the requested method; this factory owns the
   * initial state, authoritative quote total, snapshots, single attempt,
   * idempotency response, and append-only evidence. Card remains disabled
   * before the transaction until its L7/P0b-owned configuration exists.
   */
  public async createOrder(
    submission: P5OrderSubmission,
    verifiedQuote: P5VerifiedQuote,
    idempotencyKey: string,
    requestId: string,
  ): Promise<P5OrderReceipt> {
    const paymentState = this.initialPaymentState(submission.paymentMethod);
    const quoteExpiresAt = new Date(verifiedQuote.expiresAt).getTime();
    if (
      verifiedQuote.catalogVersion !== this.config.catalog.version
      || !Number.isFinite(quoteExpiresAt)
      || quoteExpiresAt <= this.now()
      || !sameP5CartLines(verifiedQuote.items, submission.items)
      || submission.catalogVersion !== this.config.catalog.version
    ) {
      throw new P5DomainError("quote_stale");
    }
    const quote = this.quote({ items: submission.items, delivery: submission.delivery });
    const fingerprint = JSON.stringify({
      catalog_version: submission.catalogVersion,
      items: submission.items,
      contact: submission.contact,
      delivery: submission.delivery,
      payment_method: submission.paymentMethod,
    });

    return withinTransaction(this.database, async () => {
      const orderId = this.idFactory();
      const reference = this.publicReferenceFactory();
      const existing = await this.claimIdempotency(
        "public",
        "/api/v1/public/orders",
        idempotencyKey,
        fingerprint,
        reference,
      );
      if (existing !== undefined) {
        return { reference: existing, status: "new", paymentState, replayed: true,
          ...(submission.paymentMethod === "instapay" ? await this.instapayContinuation(existing) : {}),
        };
      }

      const timestamp = new Date(this.now()).toISOString();
      const customer = await this.database.query<{ id: string }>(`
        INSERT INTO customers (id, primary_mobile_e164, latest_name, latest_email, first_activity_at, last_activity_at)
        VALUES ($1, $2, $3, $4, $5, $5)
        ON CONFLICT (primary_mobile_e164) DO UPDATE
          SET latest_name = EXCLUDED.latest_name,
              latest_email = EXCLUDED.latest_email,
              last_activity_at = EXCLUDED.last_activity_at
        RETURNING id;
      `, [this.idFactory(), submission.contact.primaryMobile, submission.contact.name, submission.contact.email, timestamp]);
      const customerId = customer.rows[0]?.id;
      if (customerId === undefined) {
        throw new Error("P5 customer upsert did not return an ID.");
      }

      await this.database.query(`
        INSERT INTO orders (
          id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
          subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
          revision, created_at, updated_at
        ) VALUES ($1, $2, $3, 'new', $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, 0, $12, $12);
      `, [
        orderId,
        reference,
        customerId,
        submission.paymentMethod,
        paymentState,
        quote.catalogVersion,
        quote.subtotalPiastres,
        quote.deliveryFeePiastres,
        quote.totalPiastres,
        JSON.stringify({
          name: submission.contact.name,
          primary_mobile: submission.contact.primaryMobile,
          email: submission.contact.email,
          spare_mobiles: submission.contact.spareMobiles,
        }),
        JSON.stringify({
          governorate_city: submission.delivery.governorateCity,
          district: submission.delivery.district,
          address: submission.delivery.address,
          delivery_notes: submission.delivery.notes ?? null,
        }),
        timestamp,
      ]);
      for (const line of quote.lines) {
        await this.database.query(`
          INSERT INTO order_lines (
            id, order_id, product_id, variant_id, product_label, variant_label,
            unit_price_piastres, quantity, catalog_version, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);
        `, [
          this.idFactory(), orderId, line.productId, line.variantId, line.productLabel, line.variantLabel,
          line.unitPricePiastres, line.quantity, quote.catalogVersion, timestamp,
        ]);
      }
      if (submission.paymentMethod === "instapay") {
        try {
          await insertL4InstapayAttempt(this.database, {
            attemptId: this.idFactory(), orderId, amountPiastres: quote.totalPiastres, timestamp,
            ...(this.instapayReceiptDelivery ? { receiptDelivery: this.instapayReceiptDelivery } : {}),
          }, this.transferCodeFactory);
        } catch (error) {
          if (error instanceof L4TransferCodeUnavailableError) throw new P5DomainError("service_unavailable");
          throw error;
        }
      } else {
        await this.database.query(`
          INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $6);
        `, [this.idFactory(), orderId, submission.paymentMethod, quote.totalPiastres, paymentState, timestamp]);
      }
      await this.appendEvent(orderId, "order_requested", null, requestId, null, timestamp);
      await this.appendAudit(null, "order_requested", "order", orderId, requestId, {
        status: "new",
        payment_method: submission.paymentMethod,
        payment_state: paymentState,
      }, timestamp);
      return { reference, status: "new", paymentState, replayed: false,
        ...(submission.paymentMethod === "instapay" ? await this.instapayContinuation(reference, orderId) : {}),
      };
    });
  }

  public async listOrders(
    limit: number,
    cursorValue: string | undefined,
    query: string | undefined,
    status: P5OrderStatus | undefined,
  ): Promise<P5Page<P5OrderSummary>> {
    const cursor = decodeCursor(cursorValue);
    const clauses: string[] = [];
    const values: unknown[] = [];
    if (query !== undefined) {
      values.push(`%${query.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
      clauses.push(`(orders.public_reference ILIKE $${values.length} ESCAPE '\\' OR customers.primary_mobile_e164 LIKE $${values.length} ESCAPE '\\')`);
    }
    if (status !== undefined) {
      values.push(status);
      clauses.push(`orders.status = $${values.length}`);
    }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.id);
      clauses.push(`(orders.created_at < $${values.length - 1} OR (orders.created_at = $${values.length - 1} AND orders.id < $${values.length}))`);
    }
    values.push(limit + 1);
    const result = await this.database.query<OrderRow>(`
      SELECT orders.id, orders.public_reference, orders.status, orders.payment_method, orders.payment_state,
        orders.catalog_version, orders.subtotal_piastres, orders.delivery_fee_piastres, orders.total_piastres,
        orders.contact_snapshot, orders.delivery_snapshot, orders.revision, orders.created_at
      FROM orders JOIN customers ON customers.id = orders.customer_id
      ${clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`}
      ORDER BY orders.created_at DESC, orders.id DESC LIMIT $${values.length};
    `, values);
    const summaries = result.rows.map(asOrderSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      ...(summaries.length > limit && last !== undefined ? { nextCursor: encodeCursor({ at: last.createdAt, id: last.id }) } : {}),
    };
  }

  public async getOrder(id: string): Promise<P5OrderDetail> {
    const result = await this.database.query<OrderRow>(`
      SELECT id, public_reference, status, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at
      FROM orders WHERE id = $1;
    `, [id]);
    const row = result.rows[0];
    if (row === undefined) {
      throw new P5DomainError("not_found");
    }
    const [lines, events] = await Promise.all([
      this.database.query<OrderLineRow>(`
        SELECT product_id, product_label, variant_id, variant_label, unit_price_piastres, quantity
        FROM order_lines WHERE order_id = $1 ORDER BY created_at ASC, id ASC;
      `, [id]),
      this.database.query<OrderEventRow>(`
        SELECT event_type, actor_id, safe_note, created_at
        FROM order_events WHERE order_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2;
      `, [id, P5_ORDER_HISTORY_LIMIT + 1]),
    ]);
    const contact = asObject(row.contact_snapshot);
    const delivery = asObject(row.delivery_snapshot);
    return {
      ...asOrderSummary(row),
      allowedActions: p5AllowedOrderActions(asOrderSummary(row)),
      catalogVersion: row.catalog_version,
      subtotalPiastres: Number(row.subtotal_piastres),
      deliveryFeePiastres: 100000,
      contact: {
        name: typeof contact.name === "string" ? contact.name : "",
        primaryMobile: typeof contact.primary_mobile === "string" ? contact.primary_mobile : "",
        email: typeof contact.email === "string" ? contact.email : "",
        spareMobiles: asStringArray(contact.spare_mobiles),
      },
      delivery: {
        governorateCity: typeof delivery.governorate_city === "string" ? delivery.governorate_city : "",
        district: typeof delivery.district === "string" ? delivery.district : "",
        address: typeof delivery.address === "string" ? delivery.address : "",
        notes: typeof delivery.delivery_notes === "string" ? delivery.delivery_notes : null,
      },
      lines: lines.rows.map((line) => ({
        productId: line.product_id,
        productLabel: line.product_label,
        variantId: line.variant_id,
        variantLabel: line.variant_label,
        unitPricePiastres: Number(line.unit_price_piastres),
        quantity: Number(line.quantity),
      })),
      eventHistoryTruncated: events.rows.length > P5_ORDER_HISTORY_LIMIT,
      events: events.rows.slice(0, P5_ORDER_HISTORY_LIMIT).reverse().map((event) => ({
        type: event.event_type,
        actorId: event.actor_id,
        note: event.safe_note,
        createdAt: iso(event.created_at),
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
    return this.changeOrder(id, expectedRevision, "order_cancel", reason, context);
  }

  public async confirmCodCollection(id: string, expectedRevision: number, note: string | undefined, context: P5MutationContext): Promise<P5OrderSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireOrder(id);
      this.assertExpectedRevision(current, expectedRevision);
      if (!isP5OrderActionAllowed(current, "cod_confirm_collected")) {
        throw new P5DomainError("invalid_transition");
      }
      const timestamp = new Date(this.now()).toISOString();
      const payment = await this.database.query<{ id: string }>(`
        UPDATE payment_attempts SET state = 'paid', updated_at = $1
        WHERE order_id = $2 AND method = 'cod' AND state = 'pay_on_delivery'
        RETURNING id;
      `, [timestamp, id]);
      if (payment.rows[0] === undefined) {
        throw new P5DomainError("revision_conflict");
      }
      const updated = await this.database.query<OrderRow>(`
        UPDATE orders SET payment_state = 'paid', revision = revision + 1, updated_at = $1
        WHERE id = $2 AND revision = $3 AND payment_method = 'cod' AND payment_state = 'pay_on_delivery'
        RETURNING id, public_reference, status, payment_method, payment_state, catalog_version,
          subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at;
      `, [timestamp, id, expectedRevision]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P5DomainError("revision_conflict");
      }
      await this.appendEvent(id, "cod_collected", context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, "order_cod_collected", "order", id, context.requestId, { payment_state: "paid" }, timestamp);
      return asOrderSummary(row);
    });
  }

  public async listCustomers(limit: number, cursorValue: string | undefined, query: string | undefined): Promise<P5Page<P5CustomerSummary>> {
    const cursor = decodeCursor(cursorValue);
    const clauses: string[] = [];
    const values: unknown[] = [];
    if (query !== undefined) {
      values.push(`%${query.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
      clauses.push(`(primary_mobile_e164 LIKE $${values.length} ESCAPE '\\' OR latest_name ILIKE $${values.length} ESCAPE '\\')`);
    }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.id);
      clauses.push(`(last_activity_at < $${values.length - 1} OR (last_activity_at = $${values.length - 1} AND id < $${values.length}))`);
    }
    values.push(limit + 1);
    const result = await this.database.query<CustomerRow>(`
      SELECT id, primary_mobile_e164, latest_name, latest_email, last_activity_at FROM customers
      ${clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`}
      ORDER BY last_activity_at DESC, id DESC LIMIT $${values.length};
    `, values);
    const summaries = result.rows.map(asCustomerSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      ...(summaries.length > limit && last !== undefined ? { nextCursor: encodeCursor({ at: last.lastActivityAt, id: last.id }) } : {}),
    };
  }

  public async getCustomer(id: string): Promise<P5CustomerDetail> {
    const customer = await this.database.query<CustomerRow>(`
      SELECT id, primary_mobile_e164, latest_name, latest_email, last_activity_at FROM customers WHERE id = $1;
    `, [id]);
    const row = customer.rows[0];
    if (row === undefined) {
      throw new P5DomainError("not_found");
    }
    const [orders, consultations] = await Promise.all([
      this.database.query<OrderRow>(`
        SELECT id, public_reference, status, payment_method, payment_state, catalog_version,
          subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at
        FROM orders WHERE customer_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2;
      `, [id, P5_CUSTOMER_HISTORY_LIMIT]),
      this.database.query<ConsultationHistoryRow>(`
        SELECT id, public_reference, lifecycle, created_at FROM consultation_requests
        WHERE customer_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2;
      `, [id, P5_CUSTOMER_HISTORY_LIMIT]),
    ]);
    return {
      ...asCustomerSummary(row),
      orders: orders.rows.map(asOrderSummary),
      consultations: consultations.rows.map((consultation) => ({
        id: consultation.id,
        reference: consultation.public_reference,
        lifecycle: consultation.lifecycle,
        createdAt: iso(consultation.created_at),
      })),
    };
  }

  /** Emits only bounded order aggregates; it never returns a customer/order dataset as analytics. */
  public async aggregateOrders(from: Date, to: Date): Promise<P5OrderAggregates> {
    const endExclusive = new Date(to.getTime() + 86_400_000).toISOString();
    const [counts, money, collected] = await Promise.all([
      this.database.query<{ status: P5OrderStatus; count: number | string }>(`
        SELECT status, count(*)::text AS count FROM orders
        WHERE created_at >= $1 AND created_at < $2 GROUP BY status;
      `, [from.toISOString(), endExclusive]),
      this.database.query<{ total: number | string }>(`
        SELECT COALESCE(sum(total_piastres), 0)::text AS total FROM orders
        WHERE created_at >= $1 AND created_at < $2;
      `, [from.toISOString(), endExclusive]),
      this.database.query<{ count: number | string }>(`
        SELECT count(*)::text AS count FROM orders
        WHERE created_at >= $1 AND created_at < $2 AND payment_method = 'cod' AND payment_state = 'paid';
      `, [from.toISOString(), endExclusive]),
    ]);
    const orderCounts: Record<P5OrderStatus, number> = { new: 0, contacted: 0, confirmed: 0, completed: 0, cancelled: 0 };
    for (const row of counts.rows) {
      orderCounts[row.status] = Number(row.count);
    }
    return {
      orderCounts,
      requestedTotalPiastres: Number(money.rows[0]?.total ?? 0),
      codCollectedCount: Number(collected.rows[0]?.count ?? 0),
    };
  }

  private async instapayContinuation(reference: string, newOrderId?: string): Promise<{ readonly instapay?: L4InstapayContinuation }> {
    if (this.instapayReceipts === undefined) return {};
    try {
      const instapay = newOrderId === undefined
        ? await this.instapayReceipts.replay(this.database, reference, this.now())
        : await this.instapayReceipts.initialize(this.database, newOrderId, reference, this.now());
      return { instapay };
    } catch (error) {
      if (error instanceof L4InstapayReceiptUnavailableError) throw new P5DomainError("service_unavailable");
      throw error;
    }
  }

  private initialPaymentState(method: P5PaymentMethod): P5InitialPaymentState {
    if (method === "cod") {
      return "pay_on_delivery";
    }
    if (method === "instapay") {
      return "awaiting_proof";
    }
    // The P5 contract admits no enabled card configuration. Keep this branch
    // before quote/idempotency/transaction work so card cannot persist a row.
    throw new P5DomainError("payment_method_unavailable");
  }

  private catalogLine(item: P5CartLineInput): P5CatalogLine {
    const line = this.config.catalog.lines.get(`${item.productId}:${item.variantId}`);
    if (line === undefined) {
      throw new P5DomainError("invalid_catalog_line");
    }
    return line;
  }

  private async changeOrder(
    id: string,
    expectedRevision: number,
    action: P5LifecycleAction,
    note: string | undefined,
    context: P5MutationContext,
  ): Promise<P5OrderSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireOrder(id);
      this.assertExpectedRevision(current, expectedRevision);
      if (!isP5OrderActionAllowed(current, action)) throw new P5DomainError("invalid_transition");
      const { next, event } = P5_ORDER_TRANSITIONS[action];
      const timestamp = new Date(this.now()).toISOString();
      const updated = await this.database.query<OrderRow>(`
        UPDATE orders SET status = $1, revision = revision + 1, updated_at = $2
        WHERE id = $3 AND revision = $4 AND status = $5
        RETURNING id, public_reference, status, payment_method, payment_state, catalog_version,
          subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at;
      `, [next, timestamp, id, expectedRevision, current.status]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P5DomainError("revision_conflict");
      }
      await this.appendEvent(id, event, context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, event, "order", id, context.requestId, { status: next }, timestamp);
      return asOrderSummary(row);
    });
  }

  private async requireOrder(id: string): Promise<{
    readonly id: string;
    readonly status: P5OrderStatus;
    readonly revision: number;
    readonly paymentMethod: "cod" | "instapay" | "card";
    readonly paymentState: string;
  }> {
    const result = await this.database.query<OrderRow>(`
      SELECT id, public_reference, status, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, revision, created_at
      FROM orders WHERE id = $1;
    `, [id]);
    const row = result.rows[0];
    if (row === undefined) {
      throw new P5DomainError("not_found");
    }
    return {
      id: row.id,
      status: row.status,
      revision: Number(row.revision),
      paymentMethod: row.payment_method,
      paymentState: row.payment_state,
    };
  }

  private assertExpectedRevision(current: { readonly revision: number }, expectedRevision: number): void {
    if (current.revision !== expectedRevision) {
      throw new P5DomainError("revision_conflict");
    }
  }

  private async claimIdempotency(
    scope: string,
    route: string,
    idempotencyKey: string,
    fingerprint: string,
    safeResponseReference: string,
  ): Promise<string | undefined> {
    try {
      return await claimIdempotency(this.database, {
        scope,
        route,
        key: idempotencyKey,
        fingerprint,
        safeResponseReference,
        now: this.now(),
        ttlSeconds: this.config.idempotencyTtlSeconds,
        idFactory: this.idFactory,
      });
    } catch (error) {
      if (error instanceof IdempotencyFingerprintConflictError || error instanceof IdempotencyReplayExpiredError) {
        throw new P5DomainError("idempotency_conflict");
      }
      throw error;
    }
  }

  private async appendEvent(
    orderId: string,
    type: string,
    actorId: string | null,
    requestId: string,
    note: string | null,
    timestamp: string,
  ): Promise<void> {
    const eventId = this.idFactory();
    await this.database.query(`
      INSERT INTO order_events (id, order_id, event_type, actor_id, request_id, safe_note, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7);
    `, [eventId, orderId, type, actorId, requestId, note, timestamp]);
    if (this.telegram && isTelegramOrderEvent(type)) {
      await recordTelegramOrderEvent(this.database, this.telegram, { id: eventId, type, at: timestamp }, await this.getOrder(orderId));
    }
  }

  private async appendAudit(
    actorId: string | null,
    action: string,
    entityType: string,
    entityId: string,
    requestId: string,
    metadata: Record<string, string>,
    timestamp: string,
  ): Promise<void> {
    await this.database.query(`
      INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8);
    `, [this.idFactory(), actorId, action, entityType, entityId, requestId, JSON.stringify(metadata), timestamp]);
  }
}
