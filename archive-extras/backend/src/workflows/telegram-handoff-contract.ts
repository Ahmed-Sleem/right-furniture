/** Browser-safe handoff wire vocabulary only. Phone code is not recovery authority; no SQL/provider/config imports. */
export const TELEGRAM_HANDOFF_CODE_LENGTH = 14;
export const TELEGRAM_HANDOFF_TTL_MS = 600_000;
export const TELEGRAM_HANDOFF_POLL_MS = 5000;
export const TELEGRAM_HANDOFF_CREATE_ACTION = "instapay_handoff_create";
export const TELEGRAM_HANDOFF_REDEEM_ACTION = "instapay_handoff_redeem";
export const TELEGRAM_HANDOFF_PATH = "/api/v1/public/orders/:publicReference/instapay-recovery-handoff";
export const TELEGRAM_HANDOFF_REDEEM_PATH = `${TELEGRAM_HANDOFF_PATH}/redeem`;
export const TELEGRAM_HANDOFF_APPROVAL_PATH = "/api/v1/admin/instapay/attempts/:attemptId/authorize-recovery-handoff";
export function isTelegramHandoffCode(value: unknown): value is string {
  return typeof value === "string" && /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u.test(value);
}
export function isTelegramHandoffToken(value: unknown): value is string {
  return typeof value === "string" && value.length >= 20 && value.length <= 2048 && /^[!-~]+$/u.test(value);
}
export function isTelegramHandoffSecret(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}
