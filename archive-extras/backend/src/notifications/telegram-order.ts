/** Business allowlist only. Never serialize a repository/HTTP object wholesale into Telegram. */
import type { P5OrderDetail } from "../workflows/p5-repository.js";
import { splitTelegramText } from "./telegram-transport.js";

export const TELEGRAM_ORDER_EVENTS = ["order_requested", "order_contacted", "order_confirmed", "order_completed", "order_cancelled",
  "cod_collected", "instapay_manually_confirmed", "instapay_manually_rejected", "instapay_proof_awaiting_manual_check", "instapay_receipt_forwarding_requested", "instapay_receipt_recovery_authorized"] as const;
export type TelegramOrderEvent = typeof TELEGRAM_ORDER_EVENTS[number];
export interface TelegramOrderNotification {
  readonly eventId: string;
  readonly event: TelegramOrderEvent;
  readonly occurredAt: string;
  readonly transferCode: string | null;
  readonly dashboardOrigin: string;
  readonly order: P5OrderDetail;
}
function text(value: string, max = 1024): string {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new Error("Invalid notification field.");
  // Quote user text; no Telegram parse_mode, HTML, links/entities or secret-bearing markup.
  return JSON.stringify(value);
}
function money(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid notification amount.");
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")} EGP`;
}
export function telegramDashboardOrigin(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Invalid staff origin."); }
  if (url.protocol !== "https:" || url.origin !== value || url.username || url.password || url.port
    || url.hostname === "localhost" || /^[\d.]+$/u.test(url.hostname) || url.hostname.startsWith("[")) throw new Error("Invalid staff origin.");
  return url.origin;
}

/** Uses historic server snapshot prices, not current catalogue prices or browser-supplied totals. */
export function formatTelegramOrder(input: TelegramOrderNotification): readonly string[] {
  const { order } = input;
  const origin = telegramDashboardOrigin(input.dashboardOrigin);
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(input.eventId) || !TELEGRAM_ORDER_EVENTS.includes(input.event)
    || !/^RF-ORDER-[A-Z0-9]{1,64}$/u.test(order.reference) || !Number.isSafeInteger(order.revision) || order.revision < 0
    || new Date(input.occurredAt).toISOString() !== input.occurredAt || new Date(order.createdAt).toISOString() !== order.createdAt
    || !["cod", "instapay"].includes(order.paymentMethod) || !order.lines.length || order.lines.length > 30
    || order.contact.spareMobiles.length > 2) throw new Error("Invalid notification snapshot.");
  let subtotal = 0;
  const lines = order.lines.map((line, index) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20) throw new Error("Invalid notification quantity.");
    const total = line.unitPricePiastres * line.quantity;
    subtotal += total;
    return `${index + 1}. ${text(line.productLabel)} (${text(line.productId, 64)}) / ${text(line.variantLabel)} (${text(line.variantId, 64)})\nQuantity: ${line.quantity}; unit: ${money(line.unitPricePiastres)}; line total: ${money(total)}`;
  });
  if (!Number.isSafeInteger(subtotal) || subtotal !== order.subtotalPiastres || order.deliveryFeePiastres !== 100000
    || subtotal + order.deliveryFeePiastres !== order.totalPiastres) throw new Error("Inconsistent notification totals.");
  const content = [
    `Event: ${input.event}; event time (UTC): ${input.occurredAt}`,
    `Created (UTC): ${order.createdAt}; revision: ${order.revision}`,
    `Transfer code: ${input.transferCode === null ? "not applicable" : text(input.transferCode, 128)}`,
    `Name: ${text(order.contact.name, 120)}`,
    `Phone: ${text(order.contact.primaryMobile, 32)}; spare phones: ${order.contact.spareMobiles.map((phone) => text(phone, 32)).join(", ") || "none"}`,
    `Email: ${text(order.contact.email, 254)}`,
    `City: ${text(order.delivery.governorateCity, 120)}; district: ${text(order.delivery.district, 120)}`,
    `Address: ${text(order.delivery.address, 500)}`,
    `Delivery notes: ${order.delivery.notes === null ? "none" : text(order.delivery.notes, 500)}`,
    `Catalogue snapshot: ${text(order.catalogVersion, 64)}`,
    ...lines,
    `Subtotal: ${money(order.subtotalPiastres)}; delivery: ${money(order.deliveryFeePiastres)}; total: ${money(order.totalPiastres)} (tax included)`,
    `Payment: ${text(order.paymentMethod, 32)} / ${text(order.paymentState, 64)}; order: ${text(order.status, 32)}`,
    `Staff dashboard (login required): ${origin}/dashboard.html`,
    "Receipt delivery is not payment confirmation. Verify actual received funds before marking paid.",
  ].join("\n");
  // Reserve ample header space, including for the total part count. No silent truncation.
  const parts = splitTelegramText(content, 3800);
  return parts.map((part, index) => `Order ${order.reference} | event ${input.eventId} | part ${index + 1}/${parts.length}\n${part}`);
}
