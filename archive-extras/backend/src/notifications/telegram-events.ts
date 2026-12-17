/** Shared transaction participant for server-owned business events. It never sends to Telegram. */
import type { SqlExecutor } from "../database-boundary.js";
import type { P5OrderDetail } from "../workflows/p5-repository.js";
import { formatTelegramOrder, TELEGRAM_ORDER_EVENTS, telegramDashboardOrigin, type TelegramOrderEvent } from "./telegram-order.js";
import { TelegramDeliveryLedger } from "./telegram-ledger.js";
import { telegramDestination } from "./telegram-transport.js";

export interface TelegramOrderTarget { readonly destination: string; readonly dashboardOrigin: string }
export function telegramOrderTarget(input: TelegramOrderTarget): TelegramOrderTarget {
  return Object.freeze({ destination: telegramDestination(input.destination), dashboardOrigin: telegramDashboardOrigin(input.dashboardOrigin) });
}
export function isTelegramOrderEvent(value: string): value is TelegramOrderEvent {
  return (TELEGRAM_ORDER_EVENTS as readonly string[]).includes(value);
}
export async function recordTelegramOrderEvent(database: SqlExecutor, target: TelegramOrderTarget, event: {
  readonly id: string; readonly type: TelegramOrderEvent; readonly at: string;
}, order: P5OrderDetail): Promise<void> {
  const attempts = order.paymentMethod === "instapay" ? await database.query<{ manual_reference: string | null }>(
    "SELECT manual_reference FROM payment_attempts WHERE order_id = $1 AND method = 'instapay';", [order.id]) : undefined;
  const transferCode = attempts?.rows[0]?.manual_reference ?? null;
  if (order.paymentMethod === "instapay" && (attempts?.rows.length !== 1 || !transferCode)) throw new Error("Missing transfer reference.");
  const texts = formatTelegramOrder({ eventId: event.id, event: event.type, occurredAt: event.at,
    transferCode, dashboardOrigin: target.dashboardOrigin, order });
  await new TelegramDeliveryLedger(database, () => new Date(event.at).getTime()).enqueue(event.id, target.destination, texts);
}
