/** Browser-safe receipt endpoint/action vocabulary only; no SQL, parser or provider imports. */
export const TELEGRAM_RECEIPT_STATUS_ACTION = "instapay_receipt_status" as const;
// Deliberately library-only, not entries in the active application route manifest.
export const TELEGRAM_RECEIPT_PATH = "/api/v1/public/orders/:publicReference/instapay-receipt";
export const TELEGRAM_RECEIPT_STATUS_PATH = `${TELEGRAM_RECEIPT_PATH}/status`;

/** Matches existing receipt multipart verification framing; never a server verification decision. */
export function isTelegramReceiptVerificationToken(value: unknown): value is string {
  return typeof value === "string" && /^[!-~]{1,2048}$/u.test(value);
}
