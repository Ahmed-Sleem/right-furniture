/** Explicit provider API binding only. Bootstrap owns script loading/config; CSP/mount remain the public-shell owner's job. */
import { P8_PROOF_VERIFICATION_MAX_BYTES } from "../workspace/p8-instapay.js";
import type { CheckoutVerification } from "./view.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, isTelegramHandoffToken } from "../workflows/telegram-handoff-contract.js";
import { TELEGRAM_RECEIPT_STATUS_ACTION, isTelegramReceiptVerificationToken } from "../workflows/telegram-receipt-contract.js";
import { P6_PROOF_ACTION } from "../workflows/p6-proof-contract.js";

export interface CheckoutTurnstileParameters {
  readonly sitekey: string;
  readonly action: string;
  readonly theme: "light";
  readonly size: "compact";
  readonly "response-field": false;
  readonly retry: "never";
  readonly "refresh-expired": "manual";
  readonly "refresh-timeout": "manual";
  readonly callback: () => void;
  readonly "error-callback": () => void;
  readonly "expired-callback": () => void;
  readonly "timeout-callback": () => void;
  readonly "unsupported-callback": () => void;
}
/** Narrow compatible subset of window.turnstile, never a provider SDK or verifier. */
export interface CheckoutTurnstileApi {
  render(container: HTMLElement, parameters: CheckoutTurnstileParameters): string | undefined;
  getResponse(widgetId: string): string | undefined;
  remove(widgetId: string): void;
}
const owned = new WeakSet<HTMLElement>();
const poisoned = new WeakSet<HTMLElement>();
const TOKEN_LIFETIME_MS = 300_000;

const unavailable = () => new Error("Security verification is unavailable.");

export interface CheckoutVerificationConfig { readonly sitekey: string; readonly orderAction: string }
/** One validator shared by bootstrap (before network) and direct injected API binding. */
export function validateCheckoutVerificationConfig(config: CheckoutVerificationConfig): CheckoutVerificationConfig {
  if (!config || typeof config.sitekey !== "string" || !/^[A-Za-z0-9_-]{3,100}$/u.test(config.sitekey)
    || typeof config.orderAction !== "string" || !/^[A-Za-z0-9_-]{1,32}$/u.test(config.orderAction) || [P6_PROOF_ACTION, TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION, TELEGRAM_RECEIPT_STATUS_ACTION].includes(config.orderAction)) throw unavailable();
  return Object.freeze({ sitekey: config.sitekey, orderAction: config.orderAction });
}

export class TurnstileCheckoutVerification implements CheckoutVerification {
  private readonly sitekey: string;
  private readonly orderAction: string;
  private readonly now: () => number;
  public constructor(private readonly api: CheckoutTurnstileApi, config: CheckoutVerificationConfig & { readonly now?: () => number }) {
    validateCheckoutVerificationConfig(config);
    if (!api || typeof api.render !== "function" || typeof api.getResponse !== "function" || typeof api.remove !== "function") throw unavailable();
    this.sitekey = config.sitekey; this.orderAction = config.orderAction; this.now = config.now ?? (() => performance.now());
  }
  public mount(container: HTMLElement, operation: "order" | "proof"): ReturnType<CheckoutVerification["mount"]> {
    if (operation !== "order" && operation !== "proof") throw unavailable();
    return this.mountAction(container, operation === "order" ? this.orderAction : P6_PROOF_ACTION);
  }
  /** Hidden recovery purposes reuse exactly the same ownership/epoch/expiry lifecycle; no new loader or automatic API request. */
  public mountHandoff(container: HTMLElement, operation: "create" | "redeem"): ReturnType<CheckoutVerification["mount"]> {
    if (operation !== "create" && operation !== "redeem") throw unavailable();
    return this.mountAction(container, operation === "create" ? TELEGRAM_HANDOFF_CREATE_ACTION : TELEGRAM_HANDOFF_REDEEM_ACTION, isTelegramHandoffToken);
  }
  /** Hidden receipt purposes reuse the same single-use lifecycle; status must never use upload/order verification. */
  public mountReceipt(container: HTMLElement, operation: "send" | "status"): ReturnType<CheckoutVerification["mount"]> {
    if (operation !== "send" && operation !== "status") throw unavailable();
    return this.mountAction(container, operation === "send" ? P6_PROOF_ACTION : TELEGRAM_RECEIPT_STATUS_ACTION,
      isTelegramReceiptVerificationToken);
  }
  private mountAction(container: HTMLElement, action: string, accept?: (token: unknown) => boolean): ReturnType<CheckoutVerification["mount"]> {
    if (!container.isConnected || container.ownerDocument.hidden || owned.has(container) || poisoned.has(container)) throw unavailable();
    owned.add(container);
    const api = this.api; const now = this.now;
    let widgetId: string | undefined; let generation = 0; let retired = false;
    let issuedAt: number | undefined; let consumed = false; let failed = false;
    const invalidate = () => { issuedAt = undefined; failed = true; };
    const clear = () => { container.replaceChildren(); };
    const remove = () => {
      generation++; invalidate();
      const id = widgetId; widgetId = undefined;
      try { if (id !== undefined) api.remove(id); }
      catch { poisoned.add(container); throw unavailable(); }
      finally { clear(); }
    };
    const render = () => {
      const epoch = ++generation; issuedAt = undefined; consumed = false; failed = false;
      const active = () => !retired && generation === epoch && !failed && container.isConnected && !container.ownerDocument.hidden;
      const fail = () => { if (!retired && generation === epoch) invalidate(); };
      try {
        widgetId = api.render(container, { sitekey: this.sitekey, action,
          theme: "light", size: "compact", "response-field": false, retry: "never", "refresh-expired": "manual", "refresh-timeout": "manual",
          callback: () => { if (active() && !consumed && issuedAt === undefined) { const time = now(); if (Number.isFinite(time)) issuedAt = time; else invalidate(); } },
          "error-callback": fail, "expired-callback": fail, "timeout-callback": fail, "unsupported-callback": fail });
        if (typeof widgetId !== "string" || widgetId.length === 0 || widgetId.length > 256) throw unavailable();
      } catch { poisoned.add(container); retired = true; generation++; invalidate(); clear(); owned.delete(container); throw unavailable(); }
    };
    const destroy = () => {
      if (retired) return;
      retired = true;
      try { remove(); }
      finally { owned.delete(container); clear(); }
    };
    try { render(); } catch { throw unavailable(); }
    return {
      takeToken(): string | undefined {
        if (retired || consumed || failed || issuedAt === undefined || widgetId === undefined) return undefined;
        const time = now();
        if (!container.isConnected || container.ownerDocument.hidden || !Number.isFinite(time) || time < issuedAt || time - issuedAt >= TOKEN_LIFETIME_MS) { invalidate(); return undefined; }
        consumed = true;
        try {
          const token = api.getResponse(widgetId);
          return typeof token === "string" && token.length > 0 && token.length <= P8_PROOF_VERIFICATION_MAX_BYTES && new TextEncoder().encode(token).byteLength <= P8_PROOF_VERIFICATION_MAX_BYTES && (accept === undefined || accept(token)) ? token : undefined;
        } catch { invalidate(); return undefined; }
      },
      reset(): void {
        if (retired) return;
        if (!container.isConnected || container.ownerDocument.hidden) { destroy(); return; }
        try { remove(); render(); }
        catch { retired = true; generation++; invalidate(); owned.delete(container); clear(); throw unavailable(); }
      },
      destroy,
    };
  }
}
