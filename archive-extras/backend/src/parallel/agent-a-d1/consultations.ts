/** Native D1 P4 consultation, appointment, subscriber, and workflow commands. */
import {
  batch, guard, guardOneChange, query, queryResult, resultRows, statement,
  type D1DatabaseLike, type D1PreparedStatementLike, type SqlValue,
} from "./binding.js";
import {
  assertIncrementable, assertMutationContext, auditInsert, idempotencyClaim, invalidSubmission, likePattern, nativeObject, newId,
  numberField, oneRow, parseObject, requiredRow, safeNow, staffText, stringField,
  nullableStringField, type D1RepositoryOptions,
} from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import {
  dateMilliseconds, decodeCursor, encodeCursor, epoch, iso, newPublicReference, requireUuid,
} from "./identity.js";
import {
  normalizeBoundedPlainText, normalizeEgyptianMobile, parseBoundedLimit,
  parseSubscriberQuery, requireIdempotencyKey,
  type P4ConsultationSubmission, type P4SubscriberSubmission,
} from "../../workflows/p4-validation.js";
import type { P4WorkflowConfig } from "../../workflows/p4-config.js";
import type {
  P4ConsultationDetail, P4ConsultationReceipt,
  P4ConsultationSummary, P4MutationContext, P4Page, P4SubscriberReceipt,
  P4SubscriberSummary, P4WorkflowAggregates,
  ConsultationLifecycle,
} from "../../workflows/p4-repository.js";
import { isRequestId } from "../../request-id.js";

export interface D1ConsultationRepositoryOptions extends D1RepositoryOptions {
  readonly publicReferenceFactory?: () => string;
}

interface ConsultationRow extends Record<string, unknown> {
  readonly id: string;
  readonly public_reference: string;
  readonly lifecycle: ConsultationLifecycle;
  readonly revision: number;
  readonly follow_up_at: number | null;
  readonly created_at: number;
  readonly source: string;
  readonly product_context: string | null;
  readonly submitted_contact_snapshot: string;
}

const LIFECYCLES = ["requested", "contacting", "follow_up", "booked", "completed", "closed_won", "closed_lost"] as const;
const CONSULTATION_COLUMNS = `id, public_reference, lifecycle, revision, follow_up_at, created_at,
  source, product_context, submitted_contact_snapshot`;
const SUBSCRIBER_COLUMNS = `id, primary_mobile_e164, first_submitted_at, last_submitted_at,
  submit_count, source, displayed_copy_version`;
const CONSULTATION_ROUTE = "/api/v1/public/consultations";
const SUBSCRIBER_ROUTE = "/api/v1/public/newsletter-subscribers";
const ACTIVITY_HISTORY_LIMIT = 100;

function consultationSummary(row: ConsultationRow): P4ConsultationSummary {
  const lifecycle = stringField(row, "lifecycle");
  if (!(LIFECYCLES as readonly string[]).includes(lifecycle)) throw new D1ServiceUnavailableError();
  return {
    id: stringField(row, "id"), reference: stringField(row, "public_reference"), lifecycle: lifecycle as ConsultationLifecycle,
    revision: numberField(row.revision), followUpAt: row.follow_up_at === null ? null : iso(numberField(row.follow_up_at)),
    createdAt: iso(numberField(row.created_at)),
  };
}

function subscriberSummary(row: Record<string, unknown>): P4SubscriberSummary {
  return {
    id: stringField(row, "id"), primaryMobile: stringField(row, "primary_mobile_e164"),
    firstSubmittedAt: iso(numberField(row.first_submitted_at)), lastSubmittedAt: iso(numberField(row.last_submitted_at)),
    submitCount: numberField(row.submit_count), source: stringField(row, "source"),
    displayedCopyVersion: stringField(row, "displayed_copy_version"),
  };
}

function boundedLimit(value: number, maximum: number): number {
  try {
    return parseBoundedLimit(String(value), 20, maximum);
  } catch (error) {
    return invalidSubmission(error);
  }
}

function validReference(value: string): string {
  if (typeof value !== "string" || !/^RF-CALL-[A-Z0-9-]{8,128}$/u.test(value)) {
    throw new D1DomainError("service_unavailable");
  }
  return value;
}

function publicKey(value: string): string {
  try {
    return requireIdempotencyKey(value);
  } catch (error) {
    return invalidSubmission(error);
  }
}

function publicRequestId(value: string): void {
  if (!isRequestId(value)) throw new D1DomainError("invalid_submission");
}

function dayRange(from: Date, to: Date, maximumDays: number): { readonly start: number; readonly endExclusive: number } {
  const start = dateMilliseconds(from, "from");
  const end = dateMilliseconds(to, "to");
  if (from.getUTCHours() !== 0 || from.getUTCMinutes() !== 0 || from.getUTCSeconds() !== 0 || from.getUTCMilliseconds() !== 0
    || to.getUTCHours() !== 0 || to.getUTCMinutes() !== 0 || to.getUTCSeconds() !== 0 || to.getUTCMilliseconds() !== 0
    || end < start || (end - start) / 86_400_000 + 1 > maximumDays) throw new D1DomainError("invalid_submission");
  const endExclusive = end + 86_400_000;
  if (!Number.isSafeInteger(endExclusive)) throw new D1DomainError("invalid_submission");
  return { start, endExclusive };
}

function activityInsert(
  database: D1DatabaseLike,
  input: {
    readonly id: string; readonly consultationId: string; readonly action: string;
    readonly actorId: string | null; readonly requestId: string; readonly note: string | null;
    readonly createdAt: number; readonly claimId?: string;
  },
) {
  const values: SqlValue[] = [input.id, input.consultationId, input.action, input.actorId, input.requestId, input.note, input.createdAt];
  if (input.claimId === undefined) {
    return statement(database, `
      INSERT INTO consultation_activities(id, consultation_request_id, action, actor_id, request_id, safe_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?);
    `, values);
  }
  return statement(database, `
    INSERT INTO consultation_activities(id, consultation_request_id, action, actor_id, request_id, safe_note, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
  `, [...values, input.claimId]);
}

/** Native P4 repository; HTTP authentication/Turnstile remain composition concerns. */
export class D1ConsultationRepository {
  private readonly now: () => number;
  private readonly idFactory: ((now: number) => string) | undefined;
  private readonly publicReferenceFactory: () => string;

  public constructor(
    private readonly database: D1DatabaseLike,
    private readonly config: P4WorkflowConfig,
    options: D1ConsultationRepositoryOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory;
    this.publicReferenceFactory = options.publicReferenceFactory ?? (() => newPublicReference("consultation"));
  }

  private timestamp(): number {
    return safeNow(this.now());
  }

  private normalizeConsultation(submissionValue: P4ConsultationSubmission): P4ConsultationSubmission {
    const value = nativeObject(submissionValue);
    if (typeof value.name !== "string" || typeof value.primaryMobile !== "string"
      || typeof value.source !== "string" || (value.productId !== undefined && typeof value.productId !== "string")) {
      throw new D1DomainError("invalid_submission");
    }
    const submission = value as unknown as P4ConsultationSubmission;
    try {
      const name = normalizeBoundedPlainText(submission.name, 2, 120, "consultation name");
      const primaryMobile = normalizeEgyptianMobile(submission.primaryMobile);
      if (submission.source !== "custom_spaces" && submission.source !== "product_page") {
        throw new D1DomainError("invalid_transition");
      }
      let productId: string | undefined;
      if (submission.productId !== undefined) {
        if (typeof submission.productId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(submission.productId)
          || !this.config.allowedProductIds.has(submission.productId)) throw new D1DomainError("invalid_transition");
        productId = submission.productId;
      }
      return { name, primaryMobile, source: submission.source, ...(productId === undefined ? {} : { productId }) };
    } catch (error) {
      return invalidSubmission(error);
    }
  }

  private normalizeSubscriber(submissionValue: P4SubscriberSubmission): P4SubscriberSubmission {
    const value = nativeObject(submissionValue);
    if (typeof value.primaryMobile !== "string" || typeof value.source !== "string"
      || typeof value.displayedCopyVersion !== "string") {
      throw new D1DomainError("invalid_submission");
    }
    const submission = value as unknown as P4SubscriberSubmission;
    try {
      const primaryMobile = normalizeEgyptianMobile(submission.primaryMobile);
      if (typeof submission.source !== "string" || !this.config.allowedSubscriberSources.has(submission.source)
        || typeof submission.displayedCopyVersion !== "string" || !this.config.allowedSubscriberCopyVersions.has(submission.displayedCopyVersion)) {
        throw new D1DomainError("invalid_transition");
      }
      return { primaryMobile, source: submission.source, displayedCopyVersion: submission.displayedCopyVersion };
    } catch (error) {
      return invalidSubmission(error);
    }
  }

  public async createConsultation(
    submissionValue: P4ConsultationSubmission,
    idempotencyKeyValue: string,
    requestId: string,
  ): Promise<P4ConsultationReceipt> {
    const submission = this.normalizeConsultation(submissionValue);
    const idempotencyKey = publicKey(idempotencyKeyValue);
    publicRequestId(requestId);
    const now = this.timestamp();
    const fingerprint = JSON.stringify({
      name: submission.name, primary_mobile: submission.primaryMobile,
      source: submission.source, product_id: submission.productId ?? null,
    });
    const consultationId = newId(this.idFactory, now);
    let reference: string;
    try {
      reference = validReference(this.publicReferenceFactory());
    } catch (error) {
      if (error instanceof D1DomainError) throw error;
      throw new D1DomainError("service_unavailable");
    }
    const customerId = newId(this.idFactory, now);
    const activityId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const claimId = newId(this.idFactory, now);
    const claim = idempotencyClaim(this.database, {
      id: claimId, scope: "public", route: CONSULTATION_ROUTE, key: idempotencyKey, fingerprint,
      safeResponseReference: reference, now, ttlSeconds: this.config.idempotencyTtlSeconds,
    });
    const productContext = JSON.stringify(submission.productId === undefined ? {} : { product_id: submission.productId });
    const contactSnapshot = JSON.stringify({ name: submission.name, primary_mobile: submission.primaryMobile });
    const statements = [claim.insert, claim.validate];
    statements.push(statement(this.database, `
      INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      ON CONFLICT(primary_mobile_e164) DO UPDATE SET
        latest_name = excluded.latest_name, last_activity_at = excluded.last_activity_at;
    `, [customerId, submission.primaryMobile, submission.name, now, now, claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM customers WHERE primary_mobile_e164 = ?)
    `, [claim.id, submission.primaryMobile]));
    statements.push(statement(this.database, `
      INSERT INTO consultation_requests(
        id, public_reference, customer_id, source, product_context, submitted_contact_snapshot,
        lifecycle, revision, created_at, updated_at
      )
      SELECT ?, ?, (SELECT id FROM customers WHERE primary_mobile_e164 = ?), ?, ?, ?, 'requested', 0, ?, ?
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
    `, [consultationId, reference, submission.primaryMobile, submission.source, productContext, contactSnapshot, now, now, claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM consultation_requests WHERE id = ? AND public_reference = ?)
    `, [claim.id, consultationId, reference]));
    statements.push(activityInsert(this.database, {
      id: activityId, consultationId, action: "requested", actorId: null, requestId, note: null, createdAt: now, claimId: claim.id,
    }));
    statements.push(auditInsert(this.database, {
      id: auditId, actorId: null, action: "consultation_requested", entityType: "consultation", entityId: consultationId,
      requestId, metadata: { lifecycle: "requested" }, createdAt: now, claimId: claim.id,
    }));
    statements.push(guard(this.database, "service_unavailable", `
      NOT EXISTS (
        SELECT 1 FROM idempotency_keys k JOIN consultation_requests c ON c.public_reference = k.safe_response_reference
        WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ? AND k.request_fingerprint = ?
          AND k.safe_response_reference IS NOT NULL AND k.expires_at > ?
          AND EXISTS (SELECT 1 FROM consultation_activities a WHERE a.consultation_request_id = c.id AND a.action = 'requested')
          AND EXISTS (SELECT 1 FROM audit_events a WHERE a.entity_type = 'consultation' AND a.entity_id = c.id
            AND a.action = 'consultation_requested')
      )
    `, ["public", CONSULTATION_ROUTE, idempotencyKey, fingerprint, now]));
    statements.push(statement(this.database, `
      SELECT id AS claim_id, safe_response_reference FROM idempotency_keys
      WHERE scope = ? AND route = ? AND idempotency_key = ?;
    `, ["public", CONSULTATION_ROUTE, idempotencyKey]));
    const results = await batch(this.database, statements);
    const row = requiredRow(resultRows(results.at(-1)));
    const storedClaimId = stringField(row, "claim_id");
    const storedReference = stringField(row, "safe_response_reference");
    const replayed = storedClaimId !== claim.id;
    if (!replayed && storedReference !== reference) throw new D1ServiceUnavailableError();
    return { reference: storedReference, status: "requested", replayed };
  }

  public async submitSubscriber(
    submissionValue: P4SubscriberSubmission,
    idempotencyKeyValue: string,
    requestId: string,
  ): Promise<P4SubscriberReceipt> {
    const submission = this.normalizeSubscriber(submissionValue);
    const idempotencyKey = publicKey(idempotencyKeyValue);
    publicRequestId(requestId);
    const now = this.timestamp();
    const fingerprint = JSON.stringify({
      primary_mobile: submission.primaryMobile, source: submission.source,
      displayed_copy_version: submission.displayedCopyVersion,
    });
    const subscriberId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const claimId = newId(this.idFactory, now);
    const claim = idempotencyClaim(this.database, {
      id: claimId, scope: "public", route: SUBSCRIBER_ROUTE, key: idempotencyKey, fingerprint,
      safeResponseReference: subscriberId, now, ttlSeconds: this.config.idempotencyTtlSeconds,
    });
    const statements = [claim.insert, claim.validate];
    statements.push(statement(this.database, `
      INSERT INTO phone_list_subscribers(
        id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
      )
      SELECT ?, ?, ?, ?, 1, ?, ? WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      ON CONFLICT(primary_mobile_e164) DO UPDATE SET
        last_submitted_at = excluded.last_submitted_at,
        submit_count = phone_list_subscribers.submit_count + 1,
        source = excluded.source, displayed_copy_version = excluded.displayed_copy_version
      WHERE phone_list_subscribers.submit_count < 9007199254740991;
    `, [subscriberId, submission.primaryMobile, now, now, submission.source, submission.displayedCopyVersion, claim.id]));
    statements.push(guard(this.database, "revision_conflict", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?) AND changes() <> 1
    `, [claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM phone_list_subscribers WHERE primary_mobile_e164 = ?)
    `, [claim.id, submission.primaryMobile]));
    statements.push(statement(this.database, `
      INSERT INTO audit_events(id, actor_id, action, entity_type, entity_id, request_id, safe_metadata, created_at)
      SELECT ?, NULL, 'subscriber_submitted', 'subscriber',
        (SELECT id FROM phone_list_subscribers WHERE primary_mobile_e164 = ?), ?,
        json_object(
          'source', ?, 'displayed_copy_version', ?, 'claim_id', ?,
          'submit_count', (SELECT submit_count FROM phone_list_subscribers WHERE primary_mobile_e164 = ?)
        ), ?
      WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE id = ?);
    `, [auditId, submission.primaryMobile, requestId, submission.source,
      submission.displayedCopyVersion, claim.id, submission.primaryMobile, now, claim.id]));
    statements.push(guard(this.database, "service_unavailable", `
      NOT EXISTS (
        SELECT 1 FROM idempotency_keys k
        JOIN phone_list_subscribers s ON s.primary_mobile_e164 = ?
        JOIN audit_events a ON a.entity_type = 'subscriber' AND a.entity_id = s.id
          AND a.action = 'subscriber_submitted'
          AND json_extract(a.safe_metadata, '$.claim_id') = k.id
        WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ? AND k.request_fingerprint = ?
          AND k.safe_response_reference IS NOT NULL AND k.expires_at > ?
          AND json_extract(a.safe_metadata, '$.source') = ?
          AND json_extract(a.safe_metadata, '$.displayed_copy_version') = ?
          AND json_extract(a.safe_metadata, '$.submit_count') BETWEEN 1 AND 9007199254740991
      )
    `, [submission.primaryMobile, "public", SUBSCRIBER_ROUTE, idempotencyKey, fingerprint, now,
      submission.source, submission.displayedCopyVersion]));
    statements.push(statement(this.database, `
      SELECT k.id AS claim_id, k.safe_response_reference,
        json_extract(a.safe_metadata, '$.submit_count') AS original_submit_count
      FROM idempotency_keys k
      JOIN phone_list_subscribers s ON s.primary_mobile_e164 = ?
      JOIN audit_events a ON a.entity_type = 'subscriber' AND a.entity_id = s.id
        AND a.action = 'subscriber_submitted'
        AND json_extract(a.safe_metadata, '$.claim_id') = k.id
      WHERE k.scope = ? AND k.route = ? AND k.idempotency_key = ?;
    `, [submission.primaryMobile, "public", SUBSCRIBER_ROUTE, idempotencyKey]));
    const results = await batch(this.database, statements);
    const row = requiredRow(resultRows(results.at(-1)));
    const storedClaimId = stringField(row, "claim_id");
    const storedReference = stringField(row, "safe_response_reference");
    const replayed = storedClaimId !== claim.id;
    if (!replayed && storedReference !== subscriberId) throw new D1ServiceUnavailableError();
    const originalCount = numberField(row.original_submit_count);
    return { status: originalCount > 1 ? "updated" : "submitted", replayed };
  }

  public async listConsultations(limitValue: number, cursorValue: string | undefined): Promise<P4Page<P4ConsultationSummary>> {
    const limit = boundedLimit(limitValue, 100);
    const cursor = decodeCursor(cursorValue);
    const values: SqlValue[] = cursor === undefined ? [limit + 1] : [cursor.at, cursor.at, cursor.id, limit + 1];
    const rows = await query<ConsultationRow>(this.database, `
      SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests
      ${cursor === undefined ? "" : "WHERE created_at < ? OR (created_at = ? AND id < ?)"}
      ORDER BY created_at DESC, id DESC LIMIT ?;
    `, values);
    const summaries = rows.map(consultationSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return { items, ...(summaries.length > limit && last !== undefined
      ? { nextCursor: encodeCursor({ at: epoch(last.createdAt), id: last.id }) } : {}) };
  }

  public async getConsultation(idValue: string): Promise<P4ConsultationDetail> {
    const id = requireUuid(idValue);
    const rows = await query<ConsultationRow>(this.database, `SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests WHERE id = ?;`, [id]);
    const row = oneRow(rows);
    const appointmentRows = await query<Record<string, unknown>>(this.database, `
      SELECT id, starts_at, ends_at, state FROM consultation_appointments
      WHERE consultation_request_id = ? ORDER BY created_at DESC, id DESC LIMIT 1;
    `, [id]);
    const activities = await query<Record<string, unknown>>(this.database, `
      SELECT action, actor_id, safe_note, created_at FROM consultation_activities
      WHERE consultation_request_id = ? ORDER BY created_at ASC, id ASC LIMIT ?;
    `, [id, ACTIVITY_HISTORY_LIMIT]);
    const snapshot = parseObject(row.submitted_contact_snapshot);
    const product = row.product_context === null ? {} : parseObject(row.product_context);
    const appointment = appointmentRows[0];
    return {
      ...consultationSummary(row),
      submittedContact: { name: stringField(snapshot, "name"), primaryMobile: stringField(snapshot, "primary_mobile") },
      source: stringField(row, "source"),
      productId: product.product_id === undefined ? null : stringField(product, "product_id"),
      appointment: appointment === undefined ? null : {
        id: stringField(appointment, "id"), startsAt: iso(numberField(appointment.starts_at)),
        endsAt: appointment.ends_at === null ? null : iso(numberField(appointment.ends_at)),
        state: stringField(appointment, "state") as "active" | "cancelled",
      },
      activities: activities.map((activity) => ({
        action: stringField(activity, "action"), actorId: nullableStringField(activity, "actor_id"),
        note: nullableStringField(activity, "safe_note"), createdAt: iso(numberField(activity.created_at)),
      })),
    };
  }

  public async contactConsultation(id: string, expectedRevision: number, note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return this.changeConsultation(id, expectedRevision, ["requested", "follow_up"], "contacting", "contacted", note, context);
  }

  public async scheduleFollowUp(id: string, expectedRevision: number, followUpAt: Date, note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    const now = this.timestamp();
    const followUp = dateMilliseconds(followUpAt, "follow-up");
    if (followUp <= now) throw new D1DomainError("invalid_submission");
    return this.changeConsultation(id, expectedRevision, ["contacting", "follow_up"], "follow_up", "follow_up_scheduled", note, context, { value: followUp }, false, now);
  }

  public async addConsultationNote(id: string, expectedRevision: number, note: string, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return this.changeConsultation(id, expectedRevision, LIFECYCLES, undefined, "note_added", note, context, undefined, true);
  }

  public async createOrRescheduleAppointment(
    idValue: string,
    expectedRevision: number,
    startsAt: Date,
    endsAt: Date | undefined,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    assertMutationContext(context);
    const id = requireUuid(idValue);
    this.assertRevision(expectedRevision);
    const current = await this.requireConsultation(id);
    this.assertExpectedRevision(current, expectedRevision);
    if (current.lifecycle !== "follow_up" && current.lifecycle !== "booked") throw new D1DomainError("invalid_transition");
    const now = this.timestamp();
    const start = dateMilliseconds(startsAt, "appointment start");
    const end = endsAt === undefined ? null : dateMilliseconds(endsAt, "appointment end");
    if (start <= now || (end !== null && (end <= now || end <= start))) throw new D1DomainError("invalid_submission");
    const activeRows = await query<Record<string, unknown>>(this.database, `
      SELECT id FROM consultation_appointments WHERE consultation_request_id = ? AND state = 'active' LIMIT 1;
    `, [id]);
    if (activeRows.length > 1) throw new D1ServiceUnavailableError();
    const existing = activeRows[0];
    if ((current.lifecycle === "follow_up" && existing !== undefined) || (current.lifecycle === "booked" && existing === undefined)) {
      throw new D1DomainError("invalid_transition");
    }
    const appointmentId = existing === undefined ? newId(this.idFactory, now) : stringField(existing, "id");
    const activityId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const action = existing === undefined ? "appointment_booked" : "appointment_rescheduled";
    const statements: D1PreparedStatementLike[] = [];
    if (existing === undefined) {
      statements.push(statement(this.database, `
        INSERT INTO consultation_appointments(id, consultation_request_id, starts_at, ends_at, state, booked_actor_id, created_at)
        SELECT ?, ?, ?, ?, 'active', ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM consultation_appointments WHERE consultation_request_id = ? AND state = 'active'
        );
      `, [appointmentId, id, start, end, context.actorId, now, id]));
      statements.push(guardOneChange(this.database, "revision_conflict"));
    } else {
      statements.push(statement(this.database, `
        UPDATE consultation_appointments SET starts_at = ?, ends_at = ?, booked_actor_id = ?
        WHERE id = ? AND consultation_request_id = ? AND state = 'active';
      `, [start, end, context.actorId, appointmentId, id]));
      statements.push(guardOneChange(this.database, "revision_conflict"));
    }
    statements.push(statement(this.database, `
      UPDATE consultation_requests SET lifecycle = 'booked', follow_up_at = NULL, revision = revision + 1, updated_at = ?
      WHERE id = ? AND revision = ? AND lifecycle = ?;
    `, [now, id, expectedRevision, current.lifecycle]));
    statements.push(guardOneChange(this.database, "revision_conflict"));
    statements.push(activityInsert(this.database, {
      id: activityId, consultationId: id, action, actorId: context.actorId, requestId: context.requestId,
      note: staffText(note, 1000), createdAt: now,
    }));
    statements.push(auditInsert(this.database, {
      id: auditId, actorId: context.actorId, action: `consultation_${action}`, entityType: "consultation", entityId: id,
      requestId: context.requestId, metadata: { lifecycle: "booked" }, createdAt: now,
    }));
    statements.push(statement(this.database, `SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests WHERE id = ?;`, [id]));
    const results = await batch(this.database, statements);
    return consultationSummary(requiredRow(resultRows(results.at(-1))) as ConsultationRow);
  }

  public async cancelAppointment(
    idValue: string,
    appointmentIdValue: string,
    expectedRevision: number,
    note: string | undefined,
    context: P4MutationContext,
  ): Promise<P4ConsultationSummary> {
    assertMutationContext(context);
    const id = requireUuid(idValue);
    const appointmentId = requireUuid(appointmentIdValue);
    this.assertRevision(expectedRevision);
    const current = await this.requireConsultation(id);
    this.assertExpectedRevision(current, expectedRevision);
    if (current.lifecycle !== "booked") throw new D1DomainError("invalid_transition");
    const now = this.timestamp();
    const activityId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    const results = await batch(this.database, [
      statement(this.database, `
        UPDATE consultation_appointments SET state = 'cancelled'
        WHERE id = ? AND consultation_request_id = ? AND state = 'active';
      `, [appointmentId, id]),
      guardOneChange(this.database, "not_found"),
      statement(this.database, `
        UPDATE consultation_requests SET lifecycle = 'follow_up', follow_up_at = NULL, revision = revision + 1, updated_at = ?
        WHERE id = ? AND revision = ? AND lifecycle = 'booked';
      `, [now, id, expectedRevision]),
      guardOneChange(this.database, "revision_conflict"),
      activityInsert(this.database, {
        id: activityId, consultationId: id, action: "appointment_cancelled", actorId: context.actorId,
        requestId: context.requestId, note: staffText(note, 1000), createdAt: now,
      }),
      auditInsert(this.database, {
        id: auditId, actorId: context.actorId, action: "consultation_appointment_cancelled", entityType: "consultation", entityId: id,
        requestId: context.requestId, metadata: { lifecycle: "follow_up" }, createdAt: now,
      }),
      statement(this.database, `SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests WHERE id = ?;`, [id]),
    ]);
    return consultationSummary(requiredRow(resultRows(results.at(-1))) as ConsultationRow);
  }

  public async completeConsultation(id: string, expectedRevision: number, note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    return this.changeConsultation(id, expectedRevision, ["booked"], "completed", "completed", note, context);
  }

  public async closeConsultation(id: string, expectedRevision: number, outcome: "won" | "lost", note: string | undefined, context: P4MutationContext): Promise<P4ConsultationSummary> {
    if (outcome !== "won" && outcome !== "lost") throw new D1DomainError("invalid_submission");
    const allowed = outcome === "won" ? ["completed"] as const : ["requested", "contacting", "follow_up", "completed"] as const;
    return this.changeConsultation(id, expectedRevision, allowed, outcome === "won" ? "closed_won" : "closed_lost", `closed_${outcome}`, note, context);
  }

  public async searchSubscribers(
    queryValue: string | undefined,
    limitValue: number,
    cursorValue: string | undefined,
  ): Promise<P4Page<P4SubscriberSummary>> {
    let search: string | undefined;
    try {
      if (queryValue !== undefined && typeof queryValue !== "string") throw new D1DomainError("invalid_submission");
      search = parseSubscriberQuery(queryValue);
    } catch (error) {
      return invalidSubmission(error);
    }
    const limit = boundedLimit(limitValue, 100);
    const cursor = decodeCursor(cursorValue);
    const clauses: string[] = [];
    const values: SqlValue[] = [];
    if (search !== undefined) { values.push(likePattern(search)); clauses.push("primary_mobile_e164 LIKE ?"); }
    if (cursor !== undefined) {
      values.push(cursor.at, cursor.at, cursor.id);
      clauses.push("(last_submitted_at < ? OR (last_submitted_at = ? AND id < ?))");
    }
    values.push(limit + 1);
    const rows = await query<Record<string, unknown>>(this.database, `
      SELECT ${SUBSCRIBER_COLUMNS} FROM phone_list_subscribers
      ${clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`}
      ORDER BY last_submitted_at DESC, id DESC LIMIT ?;
    `, values);
    const summaries = rows.map(subscriberSummary);
    const items = summaries.slice(0, limit);
    const last = items.at(-1);
    return { items, ...(summaries.length > limit && last !== undefined
      ? { nextCursor: encodeCursor({ at: epoch(last.lastSubmittedAt), id: last.id }) } : {}) };
  }

  public async exportSubscribers(from: Date, to: Date, source: string | undefined): Promise<readonly P4SubscriberSummary[]> {
    const { start, endExclusive } = dayRange(from, to, this.config.subscriberExportMaxDays);
    if (source !== undefined && !this.config.allowedSubscriberSources.has(source)) throw new D1DomainError("invalid_submission");
    const values: SqlValue[] = [start, endExclusive];
    let sourceClause = "";
    if (source !== undefined) { values.push(source); sourceClause = " AND source = ?"; }
    values.push(this.config.subscriberExportMaxRows + 1);
    const rows = await query<Record<string, unknown>>(this.database, `
      SELECT ${SUBSCRIBER_COLUMNS} FROM phone_list_subscribers
      WHERE last_submitted_at >= ? AND last_submitted_at < ?${sourceClause}
      ORDER BY last_submitted_at ASC, id ASC LIMIT ?;
    `, values);
    if (rows.length > this.config.subscriberExportMaxRows) throw new D1DomainError("export_too_large");
    return rows.map(subscriberSummary);
  }

  public async aggregateWorkflow(from: Date, to: Date): Promise<P4WorkflowAggregates> {
    const { start, endExclusive } = dayRange(from, to, this.config.subscriberExportMaxDays);
    const values: SqlValue[] = [];
    const selections = LIFECYCLES.map((lifecycle) => {
      values.push(start, endExclusive, lifecycle);
      return `(SELECT count(*) FROM consultation_requests WHERE created_at >= ? AND created_at < ? AND lifecycle = ?) AS ${lifecycle}_count`;
    });
    values.push(start, endExclusive);
    selections.push(`(SELECT count(*) FROM phone_list_subscribers WHERE last_submitted_at >= ? AND last_submitted_at < ?) AS subscriber_records_updated`);
    const result = await queryResult<Record<string, unknown>>(this.database, `SELECT ${selections.join(", ")};`, values);
    const row = requiredRow(result.results);
    const counts = {} as Record<ConsultationLifecycle, number>;
    for (const lifecycle of LIFECYCLES) counts[lifecycle] = numberField(row[`${lifecycle}_count`]);
    return { consultationCounts: counts, subscriberRecordsUpdated: numberField(row.subscriber_records_updated) };
  }

  private async requireConsultation(id: string): Promise<ConsultationRow> {
    const rows = await query<ConsultationRow>(this.database, `SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests WHERE id = ?;`, [id]);
    const row = oneRow(rows);
    return row;
  }

  private assertRevision(value: number): void {
    assertIncrementable(value, "invalid_submission");
  }

  private assertExpectedRevision(current: { readonly revision: number }, expected: number): void {
    if (current.revision !== expected) throw new D1DomainError("revision_conflict");
  }

  private async changeConsultation(
    idValue: string,
    expectedRevision: number,
    allowed: readonly ConsultationLifecycle[],
    nextValue: ConsultationLifecycle | undefined,
    action: string,
    noteValue: string | undefined,
    context: P4MutationContext,
    followUp?: { readonly value: number | null },
    noteRequired = false,
    suppliedNow?: number,
  ): Promise<P4ConsultationSummary> {
    assertMutationContext(context);
    const id = requireUuid(idValue);
    this.assertRevision(expectedRevision);
    const current = await this.requireConsultation(id);
    this.assertExpectedRevision(current, expectedRevision);
    if (!allowed.includes(current.lifecycle)) throw new D1DomainError("invalid_transition");
    const next = nextValue ?? current.lifecycle;
    const now = suppliedNow ?? this.timestamp();
    const note = staffText(noteValue, 1000, noteRequired);
    const activityId = newId(this.idFactory, now);
    const auditId = newId(this.idFactory, now);
    let update = "UPDATE consultation_requests SET lifecycle = ?";
    const updateValues: SqlValue[] = [next];
    if (followUp !== undefined) {
      if (followUp.value === null) update += ", follow_up_at = NULL";
      else { update += ", follow_up_at = ?"; updateValues.push(followUp.value); }
    }
    update += ", revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND lifecycle = ?";
    updateValues.push(now, id, expectedRevision, current.lifecycle);
    const results = await batch(this.database, [
      statement(this.database, update, updateValues),
      guardOneChange(this.database, "revision_conflict"),
      activityInsert(this.database, {
        id: activityId, consultationId: id, action, actorId: context.actorId, requestId: context.requestId, note, createdAt: now,
      }),
      auditInsert(this.database, {
        id: auditId, actorId: context.actorId, action: `consultation_${action}`, entityType: "consultation", entityId: id,
        requestId: context.requestId, metadata: { lifecycle: next }, createdAt: now,
      }),
      statement(this.database, `SELECT ${CONSULTATION_COLUMNS} FROM consultation_requests WHERE id = ?;`, [id]),
    ]);
    return consultationSummary(requiredRow(resultRows(results.at(-1))) as ConsultationRow);
  }
}


/** Alias for callers that name repositories by workflow phase. */
export { D1ConsultationRepository as D1P4Repository };
