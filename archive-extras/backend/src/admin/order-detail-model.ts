/** Bounded display/action envelope, not a second eligibility or payment authority. */
import * as z from "zod";
import { P5_ORDER_ACTIONS, P5_ORDER_HISTORY_LIMIT, type P5OrderAction } from "../workflows/p5-order-policy.js";
import { parseP5ExpectedRevision, P5_CART_LINE_LIMIT } from "../workflows/p5-validation.js";
import type { P8AdminCommand } from "../workspace/p8-contract.js";
import { summarySchema } from "./orders-model.js";

const text = z.string().max(4000);
const amount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const detailSchema = summarySchema.extend({
  allowedActions: z.array(z.enum(P5_ORDER_ACTIONS)).max(P5_ORDER_ACTIONS.length).refine((values) => new Set(values).size === values.length),
  eventHistoryTruncated: z.boolean(),
  subtotalPiastres: amount, deliveryFeePiastres: amount,
  contact: z.object({ name: text, primaryMobile: text, email: text, spareMobiles: z.array(text).max(2) }),
  delivery: z.object({ governorateCity: text, district: text, address: text, notes: text.nullable() }),
  lines: z.array(z.object({ productLabel: text, variantLabel: text, unitPricePiastres: amount, quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) })).max(P5_CART_LINE_LIMIT),
  events: z.array(z.object({ type: text, note: text.nullable(), createdAt: text })).max(P5_ORDER_HISTORY_LIMIT),
});
export type AdminOrderDetail = z.infer<typeof detailSchema>;
export function adminOrderDetail(value: unknown, expectedId: string): AdminOrderDetail {
  const parsed = z.object({ order: detailSchema }).safeParse(value);
  if (!parsed.success || parsed.data.order.id !== expectedId) throw new Error("The protected order detail is not valid.");
  return parsed.data.order;
}

/** Called only after an explicit checked review; reuses server note/reason/revision schema. */
export function adminOrderCommand(order: AdminOrderDetail, kind: P5OrderAction, value: string, confirmed: boolean): P8AdminCommand {
  if (!confirmed || !order.allowedActions.includes(kind)) throw new Error("Review and confirm an available action first.");
  const cancel = kind === "order_cancel";
  const parsed = parseP5ExpectedRevision({ expected_revision: order.revision,
    ...(cancel ? { reason: value } : value.trim() === "" ? {} : { note: value }),
    ...(kind === "cod_confirm_collected" ? { collection_confirmed: true } : {}),
  }, { cancellationReasonRequired: cancel, codConfirmationRequired: kind === "cod_confirm_collected" });
  const base = { orderId: order.id, expectedRevision: parsed.expectedRevision };
  return cancel ? { ...base, kind, reason: parsed.reason! } : { ...base, kind, ...(parsed.note === undefined ? {} : { note: parsed.note }) };
}
