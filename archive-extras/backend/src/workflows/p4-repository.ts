import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import type { P4WorkflowConfig } from "./p4-config.js";
import { P4ValidationError, type P4ConsultationSubmission, type P4SubscriberSubmission } from "./p4-validation.js";

export type ConsultationLifecycle =
  | "requested"
  | "contacting"
  | "follow_up"
  | "booked"
  | "completed"
  | "closed_won"
  | "closed_lost";

export class P4DomainError extends Error {
  public constructor(
    public readonly code:
      | "not_found"
      | "revision_conflict"
      | "invalid_transition"
      | "idempotency_conflict"
      | "export_too_large",
  ) {
    super(`P4 domain rule rejected the operation: ${code}.`);
    this.name = "P4DomainError";
  }
}

export interface P4TurnstileVerification {
  readonly success: boolean;
  readonly action: string | undefined;
  readonly hostname: string | undefined;
}

/**
 * Injected verification seam. P4 deliberately supplies no remote Siteverify
 * client and does not make a provider request while it remains code-only.
 */
export interface P4TurnstileVerifier {
  verify(input: {
    readonly token: string;
    readonly expectedAction: string;
    readonly expectedHostname: string;
  }): Promise<P4TurnstileVerification>;
}

export interface P4RepositoryOptions {
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly publicReferenceFactory?: () => string;
}

export interface P4ConsultationReceipt {
  readonly reference: string;
  readonly status: "requested";
  readonly replayed: boolean;
}

export interface P4SubscriberReceipt {
  readonly status: "submitted" | "updated";
  readonly replayed: boolean;
}

export interface P4MutationContext {
  readonly actorId: string;
  readonly requestId: string;
}

export interface P4ConsultationSummary {
  readonly id: string;
  readonly reference: string;
  readonly lifecycle: ConsultationLifecycle;
  readonly revision: number;
  readonly followUpAt: string | null;
  readonly createdAt: string;
}

export interface P4ConsultationDetail extends P4ConsultationSummary {
  readonly submittedContact: {
    readonly name: string;
    readonly primaryMobile: string;
  };
  readonly source: string;
  readonly productId: string | null;
  readonly appointment: {
    readonly id: string;
    readonly startsAt: string;
    readonly endsAt: string | null;
    readonly state: "active" | "cancelled";
  } | null;
  readonly activities: readonly {
    readonly action: string;
    readonly actorId: string | null;
    readonly note: string | null;
    readonly createdAt: string;
  }[];
}

export interface P4SubscriberSummary {
  readonly id: string;
  readonly primaryMobile: string;
  readonly firstSubmittedAt: string;
  readonly lastSubmittedAt: string;
  readonly submitCount: number;
  readonly source: string;
  readonly displayedCopyVersion: string;
}

export interface P4WorkflowAggregates {
  readonly consultationCounts: Readonly<Record<ConsultationLifecycle, number>>;
  readonly subscriberRecordsUpdated: number;
}

export interface P4Page<Item> {
  readonly items: readonly Item[];
  readonly nextCursor?: string;
}

interface ConsultationRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly lifecycle: ConsultationLifecycle;
  readonly revision: number;
  readonly follow_up_at: string | Date | null;
  readonly created_at: string | Date;
  readonly source: string;
  readonly product_context: unknown;
  readonly submitted_contact_snapshot: unknown;
}

interface AppointmentRow extends Record<string, unknown> {
  readonly id: string;
  readonly starts_at: string | Date;
  readonly ends_at: string | Date | null;
  readonly state: "active" | "cancelled";
}

interface ActivityRow extends Record<string, unknown> {
  readonly action: string;
  readonly actor_id: string | null;
  readonly safe_note: string | null;
  readonly created_at: string | Date;
}

interface SubscriberRow extends Record<string, unknown> {
  readonly id: string;
  readonly primary_mobile_e164: string;
  readonly first_submitted_at: string | Date;
  readonly last_submitted_at: string | Date;
  readonly submit_count: number | string;
  readonly source: string;
  readonly displayed_copy_version: string;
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
  return `RF-CALL-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function asConsultationSummary(row: ConsultationRow): P4ConsultationSummary {
  return {
    id: row.id,
    reference: row.public_reference,
    lifecycle: row.lifecycle,
    revision: Number(row.revision),
    followUpAt: row.follow_up_at === null ? null : iso(row.follow_up_at),
    createdAt: iso(row.created_at),
  };
}

function asSubscriberSummary(row: SubscriberRow): P4SubscriberSummary {
  return {
    id: row.id,
    primaryMobile: row.primary_mobile_e164,
    firstSubmittedAt: iso(row.first_submitted_at),
    lastSubmittedAt: iso(row.last_submitted_at),
    submitCount: Number(row.submit_count),
    source: row.source,
    displayedCopyVersion: row.displayed_copy_version,
  };
}

interface P4PageCursor {
  readonly at: string;
  readonly id: string;
}

function encodeCursor(cursor: P4PageCursor): string {
  return btoa(JSON.stringify(cursor)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeCursor(value: string | undefined): P4PageCursor | undefined {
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
    throw new P4ValidationError("P4 cursor is invalid.");
  }
}

function assertLifecycle(current: ConsultationLifecycle, allowed: readonly ConsultationLifecycle[]): void {
  if (!allowed.includes(current)) {
    throw new P4DomainError("invalid_transition");
  }
}

/**
 * The P4 repository owns all consultation/subscriber persistence rules. Its
 * executor is injected: production transports remain disabled until P0b and
 * PGlite is supplied only by the local synthetic test harness.
 */
export class P4WorkflowRepository {
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly publicReferenceFactory: () => string;

  public constructor(
    private readonly database: SqlExecutor,
    private readonly config: P4WorkflowConfig,
    options: P4RepositoryOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? safeUuidV7;
    this.publicReferenceFactory = options.publicReferenceFactory ?? safePublicReference;
  }

  public async createConsultation(
    submission: P4ConsultationSubmission,
    idempotencyKey: string,
    requestId: string,
  ): Promise<P4ConsultationReceipt> {
    if (submission.productId !== undefined && !this.config.allowedProductIds.has(submission.productId)) {
      throw new P4DomainError("invalid_transition");
    }
    const fingerprint = JSON.stringify({
      name: submission.name,
      primary_mobile: submission.primaryMobile,
      source: submission.source,
      product_id: submission.productId ?? null,
    });

    return withinTransaction(this.database, async () => {
      const consultationId = this.idFactory();
      const reference = this.publicReferenceFactory();
      const existing = await this.claimIdempotency(
        "public",
        "/api/v1/public/consultations",
        idempotencyKey,
        fingerprint,
        reference,
      );
      if (existing !== undefined) {
        return { reference: existing, status: "requested", replayed: true };
      }

      const timestamp = new Date(this.now()).toISOString();
      const customer = await this.database.query<{ id: string }>(`
        INSERT INTO customers (id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
        VALUES ($1, $2, $3, $4, $4)
        ON CONFLICT (primary_mobile_e164) DO UPDATE
          SET latest_name = EXCLUDED.latest_name,
              last_activity_at = EXCLUDED.last_activity_at
        RETURNING id;
      `, [this.idFactory(), submission.primaryMobile, submission.name, timestamp]);
      const customerId = customer.rows[0]?.id;
      if (customerId === undefined) {
        throw new Error("P4 customer upsert did not return an ID.");
      }

      await this.database.query(`
        INSERT INTO consultation_requests (
          id, public_reference, customer_id, source, product_context,
          submitted_contact_snapshot, lifecycle, revision, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 'requested', 0, $7, $7);
      `, [
        consultationId,
        reference,
        customerId,
        submission.source,
        JSON.stringify(submission.productId === undefined ? {} : { product_id: submission.productId }),
        JSON.stringify({ name: submission.name, primary_mobile: submission.primaryMobile }),
        timestamp,
      ]);
      await this.appendActivity(consultationId, "requested", null, requestId, null, timestamp);
      await this.appendAudit(null, "consultation_requested", "consultation", consultationId, requestId, { lifecycle: "requested" }, timestamp);
      return { reference, status: "requested", replayed: false };
    });
  }

  public async submitSubscriber(
    submission: P4SubscriberSubmission,
    idempotencyKey: string,
    requestId: string,
  ): Promise<P4SubscriberReceipt> {
    if (
      !this.config.allowedSubscriberSources.has(submission.source)
      || !this.config.allowedSubscriberCopyVersions.has(submission.displayedCopyVersion)
    ) {
      throw new P4DomainError("invalid_transition");
    }
    const fingerprint = JSON.stringify({
      primary_mobile: submission.primaryMobile,
      source: submission.source,
      displayed_copy_version: submission.displayedCopyVersion,
    });

    return withinTransaction(this.database, async () => {
      const subscriberId = this.idFactory();
      const existing = await this.claimIdempotency(
        "public",
        "/api/v1/public/newsletter-subscribers",
        idempotencyKey,
        fingerprint,
        subscriberId,
      );
      if (existing !== undefined) {
        return { status: "submitted", replayed: true };
      }

      const timestamp = new Date(this.now()).toISOString();
      const subscriber = await this.database.query<{ id: string; submit_count: number | string }>(`
        INSERT INTO phone_list_subscribers (
          id, primary_mobile_e164, first_submitted_at, last_submitted_at,
          submit_count, source, displayed_copy_version
        ) VALUES ($1, $2, $3, $3, 1, $4, $5)
        ON CONFLICT (primary_mobile_e164) DO UPDATE
          SET last_submitted_at = EXCLUDED.last_submitted_at,
              submit_count = phone_list_subscribers.submit_count + 1,
              source = EXCLUDED.source,
              displayed_copy_version = EXCLUDED.displayed_copy_version
        RETURNING id, submit_count;
      `, [
        subscriberId,
        submission.primaryMobile,
        timestamp,
        submission.source,
        submission.displayedCopyVersion,
      ]);
      const stored = subscriber.rows[0];
      if (stored === undefined) {
        throw new Error("P4 subscriber upsert did not return an ID.");
      }
      await this.appendAudit(null, "subscriber_submitted", "subscriber", stored.id, requestId, {
        source: submission.source,
        displayed_copy_version: submission.displayedCopyVersion,
      }, timestamp);
      return { status: Number(stored.submit_count) > 1 ? "updated" : "submitted", replayed: false };
    });
  }

  public async listConsultations(limit: number, cursorValue: string | undefined): Promise<P4Page<P4ConsultationSummary>> {
    const cursor = decodeCursor(cursorValue);
    const result = cursor === undefined
      ? await this.database.query<ConsultationRow>(`
          SELECT id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot
          FROM consultation_requests
          ORDER BY created_at DESC, id DESC LIMIT $1;
        `, [limit + 1])
      : await this.database.query<ConsultationRow>(`
          SELECT id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot
          FROM consultation_requests
          WHERE created_at < $1 OR (created_at = $1 AND id < $2)
          ORDER BY created_at DESC, id DESC LIMIT $3;
        `, [cursor.at, cursor.id, limit + 1]);
    const summaries = result.rows.map(asConsultationSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      ...(summaries.length > limit && last !== undefined
        ? { nextCursor: encodeCursor({ at: last.createdAt, id: last.id }) }
        : {}),
    };
  }

  public async getConsultation(id: string): Promise<P4ConsultationDetail> {
    const consultation = await this.database.query<ConsultationRow>(`
      SELECT id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot
      FROM consultation_requests WHERE id = $1;
    `, [id]);
    const row = consultation.rows[0];
    if (row === undefined) {
      throw new P4DomainError("not_found");
    }
    const appointment = await this.database.query<AppointmentRow>(`
      SELECT id, starts_at, ends_at, state FROM consultation_appointments
      WHERE consultation_request_id = $1 ORDER BY created_at DESC LIMIT 1;
    `, [id]);
    const activities = await this.database.query<ActivityRow>(`
      SELECT action, actor_id, safe_note, created_at FROM consultation_activities
      WHERE consultation_request_id = $1 ORDER BY created_at ASC, id ASC;
    `, [id]);
    const snapshot = asObject(row.submitted_contact_snapshot);
    const product = asObject(row.product_context);
    return {
      ...asConsultationSummary(row),
      submittedContact: {
        name: typeof snapshot.name === "string" ? snapshot.name : "",
        primaryMobile: typeof snapshot.primary_mobile === "string" ? snapshot.primary_mobile : "",
      },
      source: row.source,
      productId: typeof product.product_id === "string" ? product.product_id : null,
      appointment: appointment.rows[0] === undefined ? null : {
        id: appointment.rows[0].id,
        startsAt: iso(appointment.rows[0].starts_at),
        endsAt: appointment.rows[0].ends_at === null ? null : iso(appointment.rows[0].ends_at),
        state: appointment.rows[0].state,
      },
      activities: activities.rows.map((activity) => ({
        action: activity.action,
        actorId: activity.actor_id,
        note: activity.safe_note,
        createdAt: iso(activity.created_at),
      })),
    };
  }

  public async contactConsultation(id: string, expectedRevision: number, note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return this.changeConsultation(id, expectedRevision, ["requested", "follow_up"], "contacting", "contacted", note, context);
  }

  public async scheduleFollowUp(
    id: string,
    expectedRevision: number,
    followUpAt: Date,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireConsultation(id);
      assertLifecycle(current.lifecycle, ["contacting", "follow_up"]);
      this.assertExpectedRevision(current, expectedRevision);
      const timestamp = new Date(this.now()).toISOString();
      const updated = await this.database.query<ConsultationRow>(`
        UPDATE consultation_requests
        SET lifecycle = 'follow_up', follow_up_at = $1, revision = revision + 1, updated_at = $2
        WHERE id = $3 AND revision = $4 AND lifecycle = $5
        RETURNING id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot;
      `, [followUpAt.toISOString(), timestamp, id, expectedRevision, current.lifecycle]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P4DomainError("revision_conflict");
      }
      await this.appendActivity(id, "follow_up_scheduled", context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, "consultation_follow_up_scheduled", "consultation", id, context.requestId, { lifecycle: "follow_up" }, timestamp);
      return asConsultationSummary(row);
    });
  }

  public async addConsultationNote(id: string, expectedRevision: number, note: string, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireConsultation(id);
      this.assertExpectedRevision(current, expectedRevision);
      const timestamp = new Date(this.now()).toISOString();
      const updated = await this.database.query<ConsultationRow>(`
        UPDATE consultation_requests
        SET revision = revision + 1, updated_at = $1
        WHERE id = $2 AND revision = $3
        RETURNING id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot;
      `, [timestamp, id, expectedRevision]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P4DomainError("revision_conflict");
      }
      await this.appendActivity(id, "note_added", context.actorId, context.requestId, note, timestamp);
      await this.appendAudit(context.actorId, "consultation_note_added", "consultation", id, context.requestId, {}, timestamp);
      return asConsultationSummary(row);
    });
  }

  public async createOrRescheduleAppointment(
    id: string,
    expectedRevision: number,
    startsAt: Date,
    endsAt: Date | undefined,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireConsultation(id);
      this.assertExpectedRevision(current, expectedRevision);
      assertLifecycle(current.lifecycle, ["follow_up", "booked"]);
      const timestamp = new Date(this.now()).toISOString();
      const active = await this.database.query<AppointmentRow>(`
        SELECT id, starts_at, ends_at, state FROM consultation_appointments
        WHERE consultation_request_id = $1 AND state = 'active' LIMIT 1;
      `, [id]);
      const existing = active.rows[0];
      if (current.lifecycle === "follow_up" && existing !== undefined) {
        throw new P4DomainError("invalid_transition");
      }
      if (current.lifecycle === "booked" && existing === undefined) {
        throw new P4DomainError("invalid_transition");
      }
      if (existing === undefined) {
        await this.database.query(`
          INSERT INTO consultation_appointments (
            id, consultation_request_id, starts_at, ends_at, state, booked_actor_id, created_at
          ) VALUES ($1, $2, $3, $4, 'active', $5, $6);
        `, [this.idFactory(), id, startsAt.toISOString(), endsAt?.toISOString() ?? null, context.actorId, timestamp]);
      } else {
        await this.database.query(`
          UPDATE consultation_appointments
          SET starts_at = $1, ends_at = $2, booked_actor_id = $3
          WHERE id = $4 AND consultation_request_id = $5 AND state = 'active';
        `, [startsAt.toISOString(), endsAt?.toISOString() ?? null, context.actorId, existing.id, id]);
      }
      const updated = await this.database.query<ConsultationRow>(`
        UPDATE consultation_requests
        SET lifecycle = 'booked', follow_up_at = NULL, revision = revision + 1, updated_at = $1
        WHERE id = $2 AND revision = $3 AND lifecycle = $4
        RETURNING id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot;
      `, [timestamp, id, expectedRevision, current.lifecycle]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P4DomainError("revision_conflict");
      }
      const action = existing === undefined ? "appointment_booked" : "appointment_rescheduled";
      await this.appendActivity(id, action, context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, `consultation_${action}`, "consultation", id, context.requestId, { lifecycle: "booked" }, timestamp);
      return asConsultationSummary(row);
    });
  }

  public async cancelAppointment(
    id: string,
    appointmentId: string,
    expectedRevision: number,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireConsultation(id);
      this.assertExpectedRevision(current, expectedRevision);
      assertLifecycle(current.lifecycle, ["booked"]);
      const timestamp = new Date(this.now()).toISOString();
      const cancelled = await this.database.query<{ id: string }>(`
        UPDATE consultation_appointments SET state = 'cancelled'
        WHERE id = $1 AND consultation_request_id = $2 AND state = 'active'
        RETURNING id;
      `, [appointmentId, id]);
      if (cancelled.rows[0] === undefined) {
        throw new P4DomainError("not_found");
      }
      const updated = await this.database.query<ConsultationRow>(`
        UPDATE consultation_requests
        SET lifecycle = 'follow_up', follow_up_at = NULL, revision = revision + 1, updated_at = $1
        WHERE id = $2 AND revision = $3 AND lifecycle = 'booked'
        RETURNING id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot;
      `, [timestamp, id, expectedRevision]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P4DomainError("revision_conflict");
      }
      await this.appendActivity(id, "appointment_cancelled", context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, "consultation_appointment_cancelled", "consultation", id, context.requestId, { lifecycle: "follow_up" }, timestamp);
      return asConsultationSummary(row);
    });
  }

  public async completeConsultation(id: string, expectedRevision: number, note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return this.changeConsultation(id, expectedRevision, ["booked"], "completed", "completed", note, context);
  }

  public async closeConsultation(
    id: string,
    expectedRevision: number,
    outcome: "won" | "lost",
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    const allowed = outcome === "won" ? ["completed"] as const : ["requested", "contacting", "follow_up", "completed"] as const;
    return this.changeConsultation(id, expectedRevision, allowed, outcome === "won" ? "closed_won" : "closed_lost", `closed_${outcome}`, note, context);
  }

  /** Returns only bounded aggregate counts; it never sends a raw workflow dataset to the browser. */
  public async aggregateWorkflow(from: Date, to: Date): Promise<P4WorkflowAggregates> {
    const endExclusive = new Date(to.getTime() + 86_400_000).toISOString();
    const consultationRows = await this.database.query<{ lifecycle: ConsultationLifecycle; count: number | string }>(`
      SELECT lifecycle, count(*)::text AS count
      FROM consultation_requests
      WHERE created_at >= $1 AND created_at < $2
      GROUP BY lifecycle;
    `, [from.toISOString(), endExclusive]);
    const subscriberRows = await this.database.query<{ count: number | string }>(`
      SELECT count(*)::text AS count
      FROM phone_list_subscribers
      WHERE last_submitted_at >= $1 AND last_submitted_at < $2;
    `, [from.toISOString(), endExclusive]);
    const consultationCounts: Record<ConsultationLifecycle, number> = {
      requested: 0,
      contacting: 0,
      follow_up: 0,
      booked: 0,
      completed: 0,
      closed_won: 0,
      closed_lost: 0,
    };
    for (const row of consultationRows.rows) {
      consultationCounts[row.lifecycle] = Number(row.count);
    }
    return {
      consultationCounts,
      subscriberRecordsUpdated: Number(subscriberRows.rows[0]?.count ?? 0),
    };
  }

  public async searchSubscribers(query: string | undefined, limit: number, cursorValue: string | undefined): Promise<P4Page<P4SubscriberSummary>> {
    const cursor = decodeCursor(cursorValue);
    const result = query === undefined && cursor === undefined
      ? await this.database.query<SubscriberRow>(`
          SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
          FROM phone_list_subscribers ORDER BY last_submitted_at DESC, id DESC LIMIT $1;
        `, [limit + 1])
      : query === undefined
        ? await this.database.query<SubscriberRow>(`
            SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
            FROM phone_list_subscribers
            WHERE last_submitted_at < $1 OR (last_submitted_at = $1 AND id < $2)
            ORDER BY last_submitted_at DESC, id DESC LIMIT $3;
          `, [cursor!.at, cursor!.id, limit + 1])
        : cursor === undefined
          ? await this.database.query<SubscriberRow>(`
              SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
              FROM phone_list_subscribers
              WHERE primary_mobile_e164 LIKE $1
              ORDER BY last_submitted_at DESC, id DESC LIMIT $2;
            `, [`%${query}%`, limit + 1])
          : await this.database.query<SubscriberRow>(`
              SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
              FROM phone_list_subscribers
              WHERE primary_mobile_e164 LIKE $1
                AND (last_submitted_at < $2 OR (last_submitted_at = $2 AND id < $3))
              ORDER BY last_submitted_at DESC, id DESC LIMIT $4;
            `, [`%${query}%`, cursor.at, cursor.id, limit + 1]);
    const summaries = result.rows.map(asSubscriberSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      ...(summaries.length > limit && last !== undefined
        ? { nextCursor: encodeCursor({ at: last.lastSubmittedAt, id: last.id }) }
        : {}),
    };
  }

  public async exportSubscribers(from: Date, to: Date, source: string | undefined): Promise<readonly P4SubscriberSummary[]> {
    const endExclusive = new Date(to.getTime() + 86_400_000).toISOString();
    const result = source === undefined
      ? await this.database.query<SubscriberRow>(`
          SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
          FROM phone_list_subscribers
          WHERE last_submitted_at >= $1 AND last_submitted_at < $2
          ORDER BY last_submitted_at ASC, id ASC LIMIT $3;
        `, [from.toISOString(), endExclusive, this.config.subscriberExportMaxRows + 1])
      : await this.database.query<SubscriberRow>(`
          SELECT id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
          FROM phone_list_subscribers
          WHERE last_submitted_at >= $1 AND last_submitted_at < $2 AND source = $3
          ORDER BY last_submitted_at ASC, id ASC LIMIT $4;
        `, [from.toISOString(), endExclusive, source, this.config.subscriberExportMaxRows + 1]);
    if (result.rows.length > this.config.subscriberExportMaxRows) {
      throw new P4DomainError("export_too_large");
    }
    return result.rows.map(asSubscriberSummary);
  }

  private async changeConsultation(
    id: string,
    expectedRevision: number,
    allowed: readonly ConsultationLifecycle[],
    next: ConsultationLifecycle,
    action: string,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    return withinTransaction(this.database, async () => {
      const current = await this.requireConsultation(id);
      this.assertExpectedRevision(current, expectedRevision);
      assertLifecycle(current.lifecycle, allowed);
      const timestamp = new Date(this.now()).toISOString();
      const updated = await this.database.query<ConsultationRow>(`
        UPDATE consultation_requests
        SET lifecycle = $1, revision = revision + 1, updated_at = $2
        WHERE id = $3 AND revision = $4 AND lifecycle = $5
        RETURNING id, public_reference, lifecycle, revision, follow_up_at, created_at, source, product_context, submitted_contact_snapshot;
      `, [next, timestamp, id, expectedRevision, current.lifecycle]);
      const row = updated.rows[0];
      if (row === undefined) {
        throw new P4DomainError("revision_conflict");
      }
      await this.appendActivity(id, action, context.actorId, context.requestId, note ?? null, timestamp);
      await this.appendAudit(context.actorId, `consultation_${action}`, "consultation", id, context.requestId, { lifecycle: next }, timestamp);
      return asConsultationSummary(row);
    });
  }

  private async requireConsultation(id: string): Promise<{ readonly id: string; readonly lifecycle: ConsultationLifecycle; readonly revision: number }> {
    const result = await this.database.query<{ id: string; lifecycle: ConsultationLifecycle; revision: number }>(`
      SELECT id, lifecycle, revision FROM consultation_requests WHERE id = $1;
    `, [id]);
    const row = result.rows[0];
    if (row === undefined) {
      throw new P4DomainError("not_found");
    }
    return { id: row.id, lifecycle: row.lifecycle, revision: Number(row.revision) };
  }

  private assertExpectedRevision(current: { readonly revision: number }, expectedRevision: number): void {
    if (current.revision !== expectedRevision) {
      throw new P4DomainError("revision_conflict");
    }
  }

  private async claimIdempotency(
    scope: string,
    route: string,
    idempotencyKey: string,
    fingerprint: string,
    safeResponseReference: string,
  ): Promise<string | undefined> {
    const timestamp = new Date(this.now()).toISOString();
    const expiry = new Date(this.now() + this.config.idempotencyTtlSeconds * 1000).toISOString();
    const inserted = await this.database.query<{ id: string }>(`
      INSERT INTO idempotency_keys (
        id, scope, route, idempotency_key, request_fingerprint, safe_response_reference, expires_at, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (scope, route, idempotency_key) DO NOTHING
      RETURNING id;
    `, [this.idFactory(), scope, route, idempotencyKey, fingerprint, safeResponseReference, expiry, timestamp]);
    if (inserted.rows[0] !== undefined) {
      return undefined;
    }
    const existing = await this.database.query<{ request_fingerprint: string; safe_response_reference: string | null }>(`
      SELECT request_fingerprint, safe_response_reference
      FROM idempotency_keys WHERE scope = $1 AND route = $2 AND idempotency_key = $3;
    `, [scope, route, idempotencyKey]);
    const row = existing.rows[0];
    if (row === undefined || row.request_fingerprint !== fingerprint || row.safe_response_reference === null) {
      throw new P4DomainError("idempotency_conflict");
    }
    return row.safe_response_reference;
  }

  private async appendActivity(
    consultationId: string,
    action: string,
    actorId: string | null,
    requestId: string,
    note: string | null,
    timestamp: string,
  ): Promise<void> {
    await this.database.query(`
      INSERT INTO consultation_activities (id, consultation_request_id, action, actor_id, request_id, safe_note, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7);
    `, [this.idFactory(), consultationId, action, actorId, requestId, note, timestamp]);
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
