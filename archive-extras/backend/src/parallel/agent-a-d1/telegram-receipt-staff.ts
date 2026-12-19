/** One native statement reads a coherent, bounded staff receipt/history projection. Existing SQL guards still authorize mutations. */
import { query, type D1DatabaseLike } from "./binding.js";
import { requireUuid, iso } from "./identity.js";
import { safeNow } from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { P5_ORDER_HISTORY_LIMIT } from "../../workflows/p5-order-policy.js";
import { parseTelegramStaffReceiptSnapshot, type TelegramStaffReceiptSnapshot } from "../../workflows/telegram-receipt-staff-contract.js";

export async function readTelegramStaffReceipt(database: D1DatabaseLike, id: string, destination: string, now: number): Promise<TelegramStaffReceiptSnapshot> {
  requireUuid(id); safeNow(now);
  const rows = await query(database, `SELECT a.id AS attempt_id,o.id AS order_id,o.public_reference AS reference,o.revision,
    o.status AS order_status,a.state AS payment_state,
    r.event_id IS NOT NULL AS receipt_recorded,
    EXISTS(SELECT 1 FROM telegram_complete_manifests c WHERE c.event_id=r.event_id AND c.destination=r.destination) AS delivery_complete,
    EXISTS(SELECT 1 FROM telegram_delivery_parts p WHERE p.event_id=r.event_id AND p.destination=r.destination AND p.state='sending' AND p.lease_until>?) AS delivery_in_flight,
    a.manual_instructions_snapshot IS NOT NULL AND a.capability_expires_at IS NOT NULL
      AND a.capability_version BETWEEN 1 AND 2147483644 AND o.revision<9007199254740991 AS recovery_initialized,
    a.capability_consumed_at IS NULL AS unconsumed,r.state AS receipt_state,
    (SELECT json_group_array(json_object('type',event_type,'note',safe_note,'at',created_at)) FROM (
      SELECT event_type,safe_note,created_at FROM order_events WHERE order_id=o.id ORDER BY created_at DESC,id DESC LIMIT ?
    )) AS history
    FROM payment_attempts a JOIN orders o ON o.id=a.order_id
    LEFT JOIN telegram_current_receipts r ON r.payment_attempt_id=a.id AND r.destination=?
    WHERE a.id=? AND a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'
      AND a.state=o.payment_state AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres
      AND a.currency='EGP' AND a.manual_reference IS NOT NULL;`, [now, P5_ORDER_HISTORY_LIMIT + 1, destination, id]);
  if (!rows.length) throw new D1DomainError("not_found");
  if (rows.length !== 1) throw new D1ServiceUnavailableError();
  try {
    const row = rows[0]!;
    for (const key of ["receipt_recorded", "delivery_complete", "delivery_in_flight", "recovery_initialized", "unconsumed"]) if (row[key] !== 0 && row[key] !== 1) throw new Error();
    if (row.receipt_state !== null && row.receipt_state !== "pending" && row.receipt_state !== "accepted") throw new Error();
    const history: unknown = JSON.parse(String(row.history));
    if (!Array.isArray(history) || history.length > P5_ORDER_HISTORY_LIMIT + 1) throw new Error();
    const recorded = row.receipt_recorded === 1, complete = row.delivery_complete === 1, busy = row.delivery_in_flight === 1;
    // These are advisory display flags, not a second authorization path. Recovery insert/finalize schema guards recheck atomically.
    const canAuthorize = row.recovery_initialized === 1 && !["completed", "cancelled"].includes(String(row.order_status)) && !busy
      && (row.payment_state === "awaiting_proof" && row.unconsumed === 1 && !recorded
        || row.payment_state === "proof_reserved" && row.receipt_state === "pending" && !complete
        || row.payment_state === "rejected" && row.receipt_state === "accepted");
    return parseTelegramStaffReceiptSnapshot({
      attempt_id: row.attempt_id, order_id: row.order_id, reference: row.reference, revision: row.revision,
      order_status: row.order_status, payment_state: row.payment_state, receipt_recorded: recorded, delivery_complete: complete,
      delivery_in_flight: busy, can_reconcile: row.payment_state === "proof_reserved" && complete && typeof row.revision === "number" && row.revision < Number.MAX_SAFE_INTEGER,
      can_authorize: canAuthorize, history_truncated: history.length > P5_ORDER_HISTORY_LIMIT,
      history: history.slice(0, P5_ORDER_HISTORY_LIMIT).map(event => ({ type: event.type, note: event.note, created_at: iso(event.at) })),
    }, id);
  } catch { throw new D1ServiceUnavailableError(); }
}
