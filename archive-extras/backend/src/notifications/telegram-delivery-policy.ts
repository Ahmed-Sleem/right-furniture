/** Shared finite delivery policy and acknowledgement validation; persistence and transport remain separate owners. */
import type { TelegramOutcome } from "./telegram-transport.js";

export const TELEGRAM_GROUP_SPACING_MS = 3100;
export const TELEGRAM_DELIVERY_POLICY = Object.freeze({ maxAttempts: 5, leaseMs: 60_000,
  retryFloorMs: 10_000, maxParts: 64, maxTextParts: 63 });

export interface TelegramDeliveryDecision {
  readonly state: "accepted" | "retry" | "unknown" | "dead";
  readonly messageId: number | null;
  readonly fileId: string | null;
  readonly retrySeconds: number | undefined;
}

/** Runtime callers are not assumed to obey TypeScript. Never persist malformed provider acknowledgements. */
export function telegramDeliveryDecision(kind: "text" | "document", outcome: TelegramOutcome): TelegramDeliveryDecision {
  if ((kind !== "text" && kind !== "document") || outcome === null || typeof outcome !== "object" || Array.isArray(outcome)) throw new Error("Invalid acknowledgement.");
  if (outcome.kind === "accepted") {
    if (!Number.isSafeInteger(outcome.messageId) || outcome.messageId <= 0
      || (kind === "document" && (typeof outcome.fileId !== "string" || !/^[A-Za-z0-9_-]{1,512}$/u.test(outcome.fileId)))) throw new Error("Invalid acknowledgement.");
    return { state: "accepted", messageId: outcome.messageId, fileId: kind === "document" ? outcome.fileId! : null, retrySeconds: undefined };
  }
  if (outcome.kind === "unknown") return { state: "unknown", messageId: null, fileId: null, retrySeconds: undefined };
  if (outcome.kind !== "rejected" || !["permission", "request", "migration", "rate_limit"].includes(outcome.reason)) throw new Error("Invalid acknowledgement.");
  const retry = outcome.reason === "rate_limit" ? outcome.retryAfterSeconds : undefined;
  if (outcome.reason === "rate_limit" && (typeof retry !== "number" || !Number.isSafeInteger(retry) || retry < 1 || retry > 86_400)) throw new Error("Invalid retry delay.");
  return { state: outcome.reason === "rate_limit" ? "retry" : "dead", messageId: null, fileId: null, retrySeconds: retry };
}
