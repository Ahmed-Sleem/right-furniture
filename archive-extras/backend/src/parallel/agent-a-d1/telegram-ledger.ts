/** Native A2a metadata delivery ledger. No PG shim, provider calls, bytes, route or receipt/payment authority. */
import { TELEGRAM_DELIVERY_POLICY as POLICY, TELEGRAM_GROUP_SPACING_MS, telegramDeliveryDecision } from "../../notifications/telegram-delivery-policy.js";
import type { TelegramDeliveryPort, TelegramEventStatus, TelegramPart } from "../../notifications/telegram-ledger.js";
import { TELEGRAM_LIMITS, splitTelegramText, telegramDestination, type TelegramOutcome } from "../../notifications/telegram-transport.js";
import { batch, guard, query, resultRows, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "./binding.js";
import { nativeObject, numberField, safeNow, stringField } from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { requireUuid } from "./identity.js";

function destination(value: string): string {
  if (typeof value !== "string") throw new D1DomainError("invalid_submission");
  try { return telegramDestination(value); } catch { throw new D1DomainError("invalid_submission"); }
}
function plus(now: number, delay: number): number { return safeNow(now + delay); }
function invalid(): never { throw new D1DomainError("invalid_submission"); }

/** Caller appends these statements to the SAME native event/order batch. Never execute piecemeal.
 * JSON is a bound manifest, not SQL text. One multirow statement keeps maximum manifests below 50 queries. */
export function telegramEnqueueStatements(database: D1DatabaseLike, eventIdValue: string, destinationValue: string,
  texts: readonly string[], nowValue: number, documentCaption?: string, newClaimId?: string): readonly D1PreparedStatementLike[] {
  const eventId = requireUuid(eventIdValue), target = destination(destinationValue), now = safeNow(nowValue);
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > POLICY.maxTextParts) invalid();
  const parts = Array.from(texts, (content) => ({ kind: "text", content }));
  if (documentCaption !== undefined) parts.push({ kind: "document", content: documentCaption });
  for (const part of parts) {
    if (typeof part.content !== "string") invalid();
    try { if (splitTelegramText(part.content).length !== 1 || (part.kind === "document" && part.content.length > TELEGRAM_LIMITS.caption)) invalid(); }
    catch { invalid(); }
  }
  const manifest = JSON.stringify(parts);
  const condition=newClaimId===undefined?"1=1":"EXISTS(SELECT 1 FROM idempotency_keys WHERE id=?)";
  const conditional=newClaimId===undefined?[]:[requireUuid(newClaimId)];
  return Object.freeze([
    statement(database, `INSERT INTO telegram_destinations(destination, next_send_at) SELECT ?, ? WHERE ${condition} ON CONFLICT(destination) DO NOTHING;`, [target, now,...conditional]),
    statement(database, `INSERT INTO telegram_delivery_events(event_id, destination, part_count) SELECT ?, ?, ? WHERE ${condition}
      ON CONFLICT(event_id, destination) DO NOTHING;`, [eventId, target, parts.length,...conditional]),
    statement(database, `INSERT INTO telegram_delivery_parts(event_id, destination, part, kind, content, due_at)
      SELECT ?, ?, CAST(j.key AS INTEGER), json_extract(j.value, '$.kind'), json_extract(j.value, '$.content'), ?
      FROM json_each(?) j WHERE ${condition} ON CONFLICT(event_id, destination, part) DO NOTHING;`, [eventId, target, now, manifest,...conditional]),
    guard(database, "service_unavailable", `
      (${condition}) AND (NOT EXISTS (SELECT 1 FROM telegram_delivery_events WHERE event_id = ? AND destination = ? AND part_count = ?)
      OR (SELECT count(*) FROM telegram_delivery_parts WHERE event_id = ? AND destination = ?) <> ?
      OR EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (
        SELECT 1 FROM telegram_delivery_parts p WHERE p.event_id = ? AND p.destination = ? AND p.part = CAST(j.key AS INTEGER)
          AND p.kind = json_extract(j.value, '$.kind') AND p.content = json_extract(j.value, '$.content')
      )))`, [...conditional,eventId, target, parts.length, eventId, target, parts.length, manifest, eventId, target]),
  ]);
}

/** Implements the shared sender's structural port. Use withD1BusinessRequest for an abort-owned request scope. */
export class D1TelegramDeliveryLedger implements TelegramDeliveryPort {
  public constructor(private readonly database: D1DatabaseLike, private readonly now: () => number = Date.now) {}
  public async enqueue(eventId: string, target: string, texts: readonly string[], documentCaption?: string): Promise<void> {
    await batch(this.database, telegramEnqueueStatements(this.database, eventId, target, texts, this.now(), documentCaption));
  }

  /** One atomic destination+part lease; D1 serializes the batch, not a read-then-write application lock.
   * Expired fifth leases project dead immediately; lazy maintenance writes at most64 terminal rows. */
  public async claim(targetValue: string, eventValue?: string, withDocument = false): Promise<TelegramPart | undefined> {
    const target = destination(targetValue), event = eventValue === undefined ? null : requireUuid(eventValue);
    if (typeof withDocument !== "boolean" || (withDocument && event === null)) invalid();
    const now = safeNow(this.now()), until = plus(now, POLICY.leaseMs), next = plus(now, TELEGRAM_GROUP_SPACING_MS);
    const lease = crypto.randomUUID();
    const results = await batch(this.database, [
      statement(this.database, `UPDATE telegram_delivery_parts SET state = 'dead', lease_id = NULL, lease_until = NULL
        WHERE rowid IN (SELECT p.rowid FROM telegram_delivery_parts p
          WHERE p.destination = ? AND p.attempts = ${POLICY.maxAttempts} AND p.state NOT IN ('accepted', 'dead')
            AND (p.lease_until IS NULL OR p.lease_until <= ?) AND (? IS NULL OR p.event_id = ?)
            AND EXISTS (SELECT 1 FROM telegram_sendable_events s WHERE s.event_id = p.event_id)
          ORDER BY p.lease_until, p.event_id, p.part LIMIT ${POLICY.maxParts});`, [target, now, event, event]),
      statement(this.database, `UPDATE telegram_delivery_parts SET state = 'sending', attempts = attempts + 1,
        lease_id = ?, lease_until = ?, due_at = ? WHERE rowid = (
          SELECT p.rowid FROM telegram_delivery_parts p JOIN telegram_destinations d ON d.destination = p.destination
          WHERE p.destination = ? AND (? IS NULL OR p.event_id = ?) AND p.attempts < ${POLICY.maxAttempts}
            AND p.state IN ('pending', 'retry', 'unknown', 'sending') AND d.next_send_at <= ?
            AND EXISTS (SELECT 1 FROM telegram_sendable_events s WHERE s.event_id = p.event_id)
            AND (p.kind = 'text' OR (? = 1 AND ? IS NOT NULL))
            AND ((p.state IN ('pending', 'retry', 'unknown') AND p.due_at <= ?) OR (p.state = 'sending' AND p.lease_until <= ?))
          ORDER BY p.due_at, p.event_id, p.part LIMIT 1
        ) RETURNING event_id, destination, part, kind, content, lease_id;`, [lease, until, until, target, event, event, now, withDocument ? 1 : 0, event, now, now]),
      statement(this.database, `UPDATE telegram_destinations SET next_send_at = ? WHERE destination = ? AND EXISTS (
        SELECT 1 FROM telegram_delivery_parts WHERE destination = ? AND state = 'sending' AND lease_id = ?
          AND EXISTS (SELECT 1 FROM telegram_sendable_events s WHERE s.event_id=telegram_delivery_parts.event_id)
      );`, [next, target, target, lease]),
    ]);
    const rows = resultRows(results[1]);
    if (rows.length === 0) return undefined;
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    const row = rows[0]!, part = numberField(row.part), kind = stringField(row, "kind"), content = stringField(row, "content");
    if (part >= POLICY.maxParts || (kind !== "text" && kind !== "document") || row.destination !== target
      || row.lease_id !== lease || (event !== null && row.event_id !== event)) throw new D1ServiceUnavailableError();
    const id = stringField(row, "event_id");
    let validId: string;
    try { validId = requireUuid(id); } catch { throw new D1ServiceUnavailableError(); }
    if (validId !== id || !content.length || content.length > (kind === "document" ? TELEGRAM_LIMITS.caption : TELEGRAM_LIMITS.text)) throw new D1ServiceUnavailableError();
    return Object.freeze({ eventId: id, destination: target, part, kind, content, leaseId: lease });
  }

  /** Same lease fences cooldown and acknowledgement in ONE batch. Stale finish cannot extend global cooldown. */
  public async finish(partValue: TelegramPart, outcome: TelegramOutcome): Promise<boolean> {
    const part = nativeObject(partValue), id = requireUuid(part.eventId as string), target = destination(part.destination as string);
    const lease = requireUuid(part.leaseId as string);
    if (typeof part.part !== "number" || !Number.isSafeInteger(part.part) || part.part < 0 || part.part >= POLICY.maxParts
      || (part.kind !== "text" && part.kind !== "document")) invalid();
    let decision: ReturnType<typeof telegramDeliveryDecision>;
    try { decision = telegramDeliveryDecision(part.kind, outcome); } catch { return invalid(); }
    const now = safeNow(this.now()), retry = decision.retrySeconds;
    const due = plus(now, Math.max(POLICY.retryFloorMs, (retry ?? 0) * 1000)), cooldown = plus(now, (retry ?? 0) * 1000);
    const results = await batch(this.database, [
      statement(this.database, `UPDATE telegram_destinations SET next_send_at = max(next_send_at, ?) WHERE destination = ? AND ? = 1 AND EXISTS (
        SELECT 1 FROM telegram_delivery_parts WHERE event_id = ? AND destination = ? AND part = ? AND kind = ? AND state = 'sending' AND lease_id = ?
          AND EXISTS (SELECT 1 FROM telegram_sendable_events s WHERE s.event_id=telegram_delivery_parts.event_id)
      );`, [cooldown, target, retry === undefined ? 0 : 1, id, target, part.part, part.kind, lease]),
      statement(this.database, `UPDATE telegram_delivery_parts SET state = CASE WHEN attempts = ${POLICY.maxAttempts} AND ? IN ('retry', 'unknown') THEN 'dead' ELSE ? END,
        due_at = ?, lease_id = NULL, lease_until = NULL, message_id = ?, file_id = ?
        WHERE event_id = ? AND destination = ? AND part = ? AND kind = ? AND state = 'sending' AND lease_id = ?
          AND EXISTS (SELECT 1 FROM telegram_sendable_events s WHERE s.event_id=telegram_delivery_parts.event_id) RETURNING part;`,
      [decision.state, decision.state, due, decision.messageId, decision.fileId, id, target, part.part, part.kind, lease]),
    ]);
    const rows = resultRows(results[1]);
    if (rows.length > 1 || (rows.length === 1 && rows[0]!.part !== part.part)) throw new D1ServiceUnavailableError();
    return rows.length === 1;
  }

  public async retryAfterSeconds(eventValue: string, targetValue: string): Promise<number> {
    const id = requireUuid(eventValue), target = destination(targetValue), now = safeNow(this.now());
    const rows = await query(this.database, `SELECT min(max(p.due_at, d.next_send_at)) AS due
      FROM telegram_delivery_parts p JOIN telegram_destinations d ON d.destination = p.destination
      WHERE p.event_id = ? AND p.destination = ? AND p.state NOT IN ('accepted', 'dead');`, [id, target]);
    if (rows.length !== 1 || rows[0]!.due === null) throw new D1ServiceUnavailableError();
    return Math.max(1, Math.ceil((numberField(rows[0]!.due) - now) / 1000));
  }

  public async status(eventValue: string, targetValue: string): Promise<TelegramEventStatus | undefined> {
    const id = requireUuid(eventValue), target = destination(targetValue), now = safeNow(this.now());
    const rows = await query(this.database, `SELECT CASE WHEN p.state = 'sending' AND p.lease_until <= ?
      THEN CASE WHEN p.attempts = ${POLICY.maxAttempts} THEN 'dead' ELSE 'unknown' END ELSE p.state END AS state,
      count(p.part) AS count, e.part_count FROM telegram_delivery_events e LEFT JOIN telegram_delivery_parts p
      ON p.event_id = e.event_id AND p.destination = e.destination
      WHERE e.event_id = ? AND e.destination = ? GROUP BY 1, e.part_count;`, [now, id, target]);
    if (rows.length === 0) return undefined;
    if (rows.length > 6) throw new D1ServiceUnavailableError();
    const parts = numberField(rows[0]!.part_count), counts = new Map<string, number>();
    for (const row of rows) {
      const state = stringField(row, "state"), count = numberField(row.count);
      if (!["pending", "sending", "accepted", "retry", "unknown", "dead"].includes(state) || counts.has(state)
        || row.part_count !== parts || count < 1) throw new D1ServiceUnavailableError();
      counts.set(state, count);
    }
    if (parts < 1 || parts > POLICY.maxParts || [...counts.values()].reduce((a, b) => a + b, 0) !== parts) throw new D1ServiceUnavailableError();
    const state = (["dead", "sending", "unknown", "retry", "pending"] as const).find((s) => counts.has(s)) ?? "accepted";
    return Object.freeze({ state, parts, accepted: counts.get("accepted") ?? 0 });
  }
}
