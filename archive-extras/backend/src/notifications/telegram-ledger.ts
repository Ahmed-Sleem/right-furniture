/** SQL metadata-only delivery ledger. Methods use one request-scoped executor, never await Telegram in a transaction. */
import type { SqlExecutor } from "../database-boundary.js";
import { TELEGRAM_LIMITS, splitTelegramText, telegramDestination, type TelegramOutcome, type TelegramSender } from "./telegram-transport.js";

export const TELEGRAM_GROUP_SPACING_MS = 3100;

export interface TelegramPart {
  readonly eventId: string; readonly destination: string; readonly part: number;
  readonly kind: "text" | "document"; readonly content: string; readonly leaseId: string;
}
export interface TelegramEventStatus { readonly state: "pending" | "sending" | "accepted" | "retry" | "unknown" | "dead"; readonly parts: number; readonly accepted: number }
const uuid = (value: string) => {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(value)) throw new Error("Invalid delivery identity.");
  return value;
};
export class TelegramDeliveryLedger {
  public constructor(private readonly database: SqlExecutor, private readonly now: () => number = Date.now) {}

  /** Called INSIDE the order-event transaction. No nested BEGIN, network or bytes parameter. */
  public async enqueue(eventId: string, destination: string, texts: readonly string[], documentCaption?: string): Promise<void> {
    uuid(eventId); telegramDestination(destination);
    if (!texts.length || texts.length > 63) throw new Error("Invalid delivery parts.");
    const parts = texts.map((content) => ({ kind: "text" as "text" | "document", content }));
    if (documentCaption !== undefined) parts.push({ kind: "document", content: documentCaption });
    for (const part of parts) {
      if (splitTelegramText(part.content).length !== 1 || (part.kind === "document" && part.content.length > TELEGRAM_LIMITS.caption)) throw new Error("Invalid delivery content.");
    }
    const timestamp = new Date(this.now()).toISOString();
    await this.database.query(`INSERT INTO telegram_destinations (destination, next_send_at) VALUES ($1, $2)
      ON CONFLICT (destination) DO NOTHING;`, [destination, timestamp]);
    await this.database.query(`INSERT INTO telegram_delivery_events (event_id, destination, part_count) VALUES ($1, $2, $3)
      ON CONFLICT (event_id, destination) DO NOTHING;`, [eventId, destination, parts.length]);
    const manifest = await this.database.query<{ part_count: number }>(`SELECT part_count FROM telegram_delivery_events
      WHERE event_id = $1 AND destination = $2;`, [eventId, destination]);
    if (manifest.rows[0]?.part_count !== parts.length) throw new Error("Delivery payload conflict.");
    for (const [index, part] of parts.entries()) {
      await this.database.query(`INSERT INTO telegram_delivery_parts (event_id, destination, part, kind, content, due_at)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (event_id, destination, part) DO NOTHING;`,
      [eventId, destination, index, part.kind, part.content, timestamp]);
    }
    const existing = await this.database.query<{ kind: string; content: string }>(`SELECT kind, content FROM telegram_delivery_parts
      WHERE event_id = $1 AND destination = $2 ORDER BY part;`, [eventId, destination]);
    if (existing.rows.length !== parts.length || existing.rows.some((row, index) => row.kind !== parts[index]!.kind || row.content !== parts[index]!.content)) {
      throw new Error("Delivery payload conflict.");
    }
  }

  /** Atomic row+destination admission, even across independent application invocations. Never background-send documents. */
  public async claim(destination: string, eventId?: string, withDocument = false): Promise<TelegramPart | undefined> {
    telegramDestination(destination); if (eventId !== undefined) uuid(eventId);
    const now = this.now(); const timestamp = new Date(now).toISOString();
    // A fifth attempt whose sender died becomes a visible terminal failure, not an endless spinner.
    await this.database.query(`UPDATE telegram_delivery_parts SET state = 'dead', lease_id = NULL, lease_until = NULL
      WHERE destination = $1 AND attempts = 5 AND state NOT IN ('accepted', 'dead')
      AND rf_telegram_event_sendable(event_id)
      AND (lease_until IS NULL OR lease_until <= $2) AND ($3::uuid IS NULL OR event_id = $3);`, [destination, timestamp, eventId ?? null]);
    const leaseId = crypto.randomUUID();
    const result = await this.database.query<{ event_id: string; destination: string; part: number; kind: "text" | "document"; content: string }>(`
      WITH candidate AS (
        SELECT event_id, destination, part FROM telegram_delivery_parts
        WHERE destination = $1 AND ($2::uuid IS NULL OR event_id = $2) AND attempts < 5
          AND rf_telegram_event_sendable(event_id)
          AND (kind = 'text' OR ($3 AND $2::uuid IS NOT NULL))
          AND ((state IN ('pending', 'retry', 'unknown') AND due_at <= $4) OR (state = 'sending' AND lease_until <= $4))
        ORDER BY due_at, event_id, part LIMIT 1 FOR UPDATE SKIP LOCKED
      ), slot AS (
        UPDATE telegram_destinations d SET next_send_at = $5 FROM candidate c
        WHERE d.destination = c.destination AND d.next_send_at <= $4 RETURNING d.destination
      )
      UPDATE telegram_delivery_parts p SET state = 'sending', attempts = p.attempts + 1,
        lease_id = $6, lease_until = $7, due_at = $7
      FROM candidate c, slot s WHERE p.event_id = c.event_id AND p.destination = c.destination AND p.part = c.part
        AND s.destination = p.destination
      RETURNING p.event_id, p.destination, p.part, p.kind, p.content;
    `, [destination, eventId ?? null, withDocument, timestamp, new Date(now + TELEGRAM_GROUP_SPACING_MS).toISOString(), leaseId, new Date(now + 60_000).toISOString()]);
    const row = result.rows[0];
    return row === undefined ? undefined : { eventId: row.event_id, destination: row.destination, part: row.part, kind: row.kind, content: row.content, leaseId };
  }

  /** Fenced acknowledgement: an old sender cannot overwrite a newer lease or accepted result. */
  public async finish(part: TelegramPart, outcome: TelegramOutcome): Promise<boolean> {
    if (outcome.kind === "accepted" && (!Number.isSafeInteger(outcome.messageId) || outcome.messageId <= 0
      || (part.kind === "document" && (typeof outcome.fileId !== "string" || !/^[A-Za-z0-9_-]{1,512}$/u.test(outcome.fileId))))) throw new Error("Invalid acknowledgement.");
    const now = this.now();
    const retry = outcome.kind === "rejected" && outcome.reason === "rate_limit" ? outcome.retryAfterSeconds : undefined;
    if (retry !== undefined && (!Number.isSafeInteger(retry) || retry < 1 || retry > 86_400)) throw new Error("Invalid retry delay.");
    const state = outcome.kind === "accepted" ? "accepted" : outcome.kind === "unknown" ? "unknown"
      : outcome.reason === "rate_limit" ? "retry" : "dead";
    const due = new Date(now + Math.max(10_000, (retry ?? 0) * 1000)).toISOString();
    const result = await this.database.query<{ part: number }>(`WITH finished AS (
      UPDATE telegram_delivery_parts
      SET state = CASE WHEN attempts = 5 AND $1 IN ('retry', 'unknown') THEN 'dead' ELSE $1 END,
        due_at = $2, lease_id = NULL, lease_until = NULL, message_id = $3, file_id = $4
      WHERE event_id = $5 AND destination = $6 AND part = $7 AND state = 'sending' AND lease_id = $8
      RETURNING part, destination
    ), cooldown AS (
      UPDATE telegram_destinations d SET next_send_at = GREATEST(d.next_send_at, $9)
      FROM finished f WHERE d.destination = f.destination AND $10 RETURNING d.destination
    ) SELECT part FROM finished;`, [state, due, outcome.kind === "accepted" ? outcome.messageId : null,
      outcome.kind === "accepted" && part.kind === "document" ? outcome.fileId : null, part.eventId, part.destination, part.part, part.leaseId,
      new Date(now + (retry ?? 0) * 1000).toISOString(), retry !== undefined]);
    return result.rows.length === 1;
  }

  /** Relative scheduling metadata only; uses persisted provider cooldown/part due times, not a second retry policy. */
  public async retryAfterSeconds(eventId: string, destination: string): Promise<number> {
    uuid(eventId); telegramDestination(destination);
    const result = await this.database.query<{ due: Date | string | null }>(`SELECT min(GREATEST(p.due_at, d.next_send_at)) AS due
      FROM telegram_delivery_parts p JOIN telegram_destinations d ON d.destination = p.destination
      WHERE p.event_id = $1 AND p.destination = $2 AND p.state NOT IN ('accepted', 'dead');`, [eventId, destination]);
    const due = result.rows[0]?.due;
    if (due == null) throw new Error("Delivery retry schedule is unavailable.");
    return Math.max(1, Math.ceil((new Date(due).getTime() - this.now()) / 1000));
  }

  /** Internal projection only. A later HTTP status route must enforce scoped upload authority. */
  public async status(eventId: string, destination: string): Promise<TelegramEventStatus | undefined> {
    uuid(eventId); telegramDestination(destination);
    const result = await this.database.query<{ state: TelegramEventStatus["state"] | null; count: string; part_count: number }>(`
      SELECT CASE WHEN p.state = 'sending' AND p.lease_until <= $3
        THEN CASE WHEN p.attempts = 5 THEN 'dead' ELSE 'unknown' END ELSE p.state END AS state,
        count(p.part)::text AS count, e.part_count FROM telegram_delivery_events e
      LEFT JOIN telegram_delivery_parts p ON p.event_id = e.event_id AND p.destination = e.destination
      WHERE e.event_id = $1 AND e.destination = $2 GROUP BY 1, e.part_count;`, [eventId, destination, new Date(this.now()).toISOString()]);
    if (!result.rows.length) return undefined;
    const counts = new Map(result.rows.map((row) => [row.state, Number(row.count)]));
    const parts = result.rows[0]!.part_count;
    if (result.rows.reduce((sum, row) => sum + Number(row.count), 0) !== parts) throw new Error("Incomplete delivery ledger.");
    const accepted = counts.get("accepted") ?? 0;
    const state = (["dead", "sending", "unknown", "retry", "pending"] as const).find((value) => counts.has(value)) ?? "accepted";
    return { state, parts, accepted };
  }
}

/** One admitted part per call. Caller supplies transient bytes only during the customer's live upload. */
export async function deliverTelegramPart(ledger: TelegramDeliveryLedger, sender: TelegramSender, destination: string,
  options: { readonly eventId?: string; readonly bytes?: Uint8Array; readonly signal?: AbortSignal } = {}): Promise<"idle" | "accepted" | "incomplete"> {
  if (sender.destination !== destination) throw new Error("Delivery destination mismatch.");
  if (options.bytes !== undefined && (!options.eventId || !options.bytes.length || options.bytes.length > TELEGRAM_LIMITS.fileBytes)) throw new Error("Invalid transient document.");
  if (options.signal?.aborted) return "idle";
  const part = await ledger.claim(destination, options.eventId, options.bytes !== undefined);
  if (!part) return "idle";
  let outcome: TelegramOutcome;
  try {
    outcome = part.kind === "text" ? await sender.sendText(part.content, options.signal)
      : await sender.sendDocument(options.bytes!, part.content, options.signal);
  } catch { outcome = { kind: "unknown" }; }
  // If this commit fails, do not report success: provider may have accepted, DB did not confirm it.
  const recorded = await ledger.finish(part, outcome);
  return recorded && outcome.kind === "accepted" ? "accepted" : "incomplete";
}
