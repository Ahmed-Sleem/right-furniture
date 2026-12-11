/** Display-only allowlist. Domain authorization/lifecycle remains in P5/P6. */
import * as z from "zod";
import { parseP5OrderStatus } from "../workflows/p5-validation.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { P8_READ_ONLY_PAYMENT_STATES, assertP8Pagination, assertP8Uuid, assertP8ExpectedRevision } from "../workspace/p8-contract.js";

export const ADMIN_RECORD_PAGE_SIZE = 20;
export const adminRecordId = z.string().refine((value) => { try { assertP8Uuid(value, "record ID"); return true; } catch { return false; } });
export const adminNonnegativeInteger = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const revision = z.number().refine((value) => { try { assertP8ExpectedRevision(value); return true; } catch { return false; } });
export const summarySchema = z.object({
  id: adminRecordId, revision,
  reference: z.string().refine(isP6OrderReference),
  status: z.string().refine((value) => { try { return parseP5OrderStatus(value) !== undefined; } catch { return false; } }),
  paymentState: z.enum(P8_READ_ONLY_PAYMENT_STATES),
  totalPiastres: adminNonnegativeInteger,
});
const pageSchema = z.object({ orders: z.array(summarySchema).max(ADMIN_RECORD_PAGE_SIZE), next_cursor: z.string().optional() });
export type AdminOrderSummary = z.infer<typeof summarySchema>;
export interface AdminOrdersPage { readonly orders: readonly AdminOrderSummary[]; readonly nextCursor?: string }

export function adminOrdersPage(value: unknown): AdminOrdersPage {
  const parsed = pageSchema.safeParse(value);
  if (!parsed.success) throw new Error("The protected order response is not valid.");
  adminPageCursor(parsed.data.orders.length, parsed.data.next_cursor);
  return { orders: parsed.data.orders, ...(parsed.data.next_cursor === undefined ? {} : { nextCursor: parsed.data.next_cursor }) };
}

/** Integer-only display conversion; never a quote/payment authority or float calculation. */
export function adminEgp(piastres: number): string {
  if (!Number.isSafeInteger(piastres) || piastres < 0) throw new Error("The amount is not displayable.");
  return `EGP ${Math.floor(piastres / 100)}.${String(piastres % 100).padStart(2, "0")}`;
}

/** One continuation rule for finite staff list pages; no empty-page cursors. */
export function adminPageCursor(length: number, cursor: string | undefined): void {
  assertP8Pagination(ADMIN_RECORD_PAGE_SIZE, cursor, 100);
  if (length === 0 && cursor !== undefined) throw new Error("An empty page cannot have a continuation.");
}
