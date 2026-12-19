/** Hidden native staff receipt session: safe P6 errors AFTER native retirement, no SQL translation or independent mutation rules. */
import { d1P6Operation } from "./d1-p6-review-port.js";
import type { D1TelegramReceiptWorkflow } from "../parallel/agent-a-d1/telegram-receipt.js";
import type { TelegramStaffReceiptDependencies, TelegramStaffReceiptWorkflow } from "../workflows/telegram-receipt-staff-http.js";
type NativeStaffWorkflow = Pick<D1TelegramReceiptWorkflow, keyof TelegramStaffReceiptWorkflow>;
export function createD1TelegramStaffSession(withNativeWorkflow: <Value>(signal: AbortSignal, work: (workflow: NativeStaffWorkflow) => Promise<Value>) => Promise<Value>): TelegramStaffReceiptDependencies["withWorkflow"] {
  if (typeof withNativeWorkflow !== "function") throw new Error("Incomplete native staff receipt session.");
  // Translate only outside the native scope. Mapping inside it would lose P6 errors to native fail-closed retirement.
  return async (signal, work) => await d1P6Operation(() => withNativeWorkflow(signal, work));
}
