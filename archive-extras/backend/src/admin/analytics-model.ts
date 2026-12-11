/** Finite read-only aggregate display, never accounting, payment authority or a raw business dataset. */
import * as z from "zod";
import { assertP8CurrentDateRange } from "../workspace/p8-admin-client.js";
import { adminNonnegativeInteger as integer } from "./orders-model.js";

export interface AdminAnalyticsRange { readonly from: string; readonly to: string }
export function adminAnalyticsRange(from: string, to: string): AdminAnalyticsRange {
  assertP8CurrentDateRange(from, to, "order analytics");
  return { from, to };
}
const analyticsSchema = z.object({
  orderCounts: z.object({ new: integer, contacted: integer, confirmed: integer, completed: integer, cancelled: integer }),
  requestedTotalPiastres: integer,
  codCollectedCount: integer,
});
export type AdminOrderAnalytics = z.infer<typeof analyticsSchema>;
export function adminOrderAnalytics(value: unknown): AdminOrderAnalytics {
  const parsed = z.object({ order_aggregates: analyticsSchema }).safeParse(value);
  if (!parsed.success) throw new Error("The protected order analytics are not valid.");
  return parsed.data.order_aggregates;
}
