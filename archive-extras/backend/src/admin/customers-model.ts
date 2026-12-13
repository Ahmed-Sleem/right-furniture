/** Bounded customer display projection; phone identity and immutable history remain server-owned. */
import * as z from "zod";
import { normalizeEgyptianMobile } from "../workflows/p4-validation.js";
import { P5_CUSTOMER_HISTORY_LIMIT } from "../workflows/p5-validation.js";
import { assertP8OffsetTimestamp } from "../workspace/p8-contract.js";
import { adminPageCursor, adminRecordId, ADMIN_RECORD_PAGE_SIZE, summarySchema } from "./orders-model.js";

const text = z.string().max(4000);
const timestamp = z.string().max(64).refine((value) => { try { assertP8OffsetTimestamp(value, "customer timestamp"); return true; } catch { return false; } });
const customerSummary = z.object({
  id: adminRecordId,
  primaryMobile: z.string().max(32).refine((value) => { try { return normalizeEgyptianMobile(value) === value; } catch { return false; } }),
  latestName: text, latestEmail: text.nullable(), lastActivityAt: timestamp,
});
const detailSchema = customerSummary.extend({
  orders: z.array(summarySchema).max(P5_CUSTOMER_HISTORY_LIMIT),
  consultations: z.array(z.object({ id: adminRecordId, reference: text, lifecycle: text, createdAt: timestamp })).max(P5_CUSTOMER_HISTORY_LIMIT),
});
const pageSchema = z.object({ customers: z.array(customerSummary).max(ADMIN_RECORD_PAGE_SIZE), next_cursor: z.string().optional() });
export type AdminCustomerDetail = z.infer<typeof detailSchema>;
export type AdminCustomerSummary = z.infer<typeof customerSummary>;
export interface AdminCustomersPage { readonly customers: readonly AdminCustomerSummary[]; readonly nextCursor?: string }
export function adminCustomersPage(value: unknown): AdminCustomersPage {
  const parsed = pageSchema.safeParse(value);
  if (!parsed.success) throw new Error("The protected customer page is not valid.");
  adminPageCursor(parsed.data.customers.length, parsed.data.next_cursor);
  return { customers: parsed.data.customers, ...(parsed.data.next_cursor === undefined ? {} : { nextCursor: parsed.data.next_cursor }) };
}
export function adminCustomerDetail(value: unknown, expectedId: string): AdminCustomerDetail {
  const parsed = z.object({ customer: detailSchema }).safeParse(value);
  if (!parsed.success || parsed.data.customer.id !== expectedId) throw new Error("The protected customer detail is not valid.");
  return parsed.data.customer;
}
