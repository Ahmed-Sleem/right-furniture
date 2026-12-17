/** Finite live receipt operation; no background work, HTTP activation, image inspection or payment authority. */
import { TELEGRAM_GROUP_SPACING_MS } from "./telegram-ledger.js";
import type { TelegramReceiptProgress, TelegramReceiptWorkflow } from "./telegram-receipt.js";

export const TELEGRAM_RECEIPT_BUDGET_MS = 30_000;
const MAX_RELAY_STEPS = 64;
export class ReceiptOperationInterruptedError extends Error {
  public constructor() { super("Receipt delivery is not confirmed."); this.name = "ReceiptOperationInterruptedError"; }
}

/** Includes admission, body/provider reads, database work and session cleanup in ONE deadline.
 * The callback MUST bind SQL/session retirement to signal (existing request-session adapter supports it).
 * Racing the return cannot undo a committed DB write or an external provider acceptance.
 */
export async function withinReceiptLifetime<Result>(parent: AbortSignal, work: (signal: AbortSignal) => Promise<Result>,
  budgetMs: number = TELEGRAM_RECEIPT_BUDGET_MS): Promise<Result> {
  if (!Number.isInteger(budgetMs) || budgetMs < 1 || budgetMs > TELEGRAM_RECEIPT_BUDGET_MS) throw new Error("Invalid receipt budget.");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let interrupt: () => void = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => {
    interrupt = () => { controller.abort(); reject(new ReceiptOperationInterruptedError()); };
  });
  parent.addEventListener("abort", interrupt, { once: true });
  try {
    if (parent.aborted) throw new ReceiptOperationInterruptedError();
    timer = setTimeout(interrupt, budgetMs);
    const result = await Promise.race([Promise.resolve().then(() => {
      controller.signal.throwIfAborted(); return work(controller.signal);
    }), interrupted]);
    if (controller.signal.aborted) throw new ReceiptOperationInterruptedError();
    return result;
  } finally {
    clearTimeout(timer); parent.removeEventListener("abort", interrupt); controller.abort();
  }
}

async function waitForGroup(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new ReceiptOperationInterruptedError()); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, TELEGRAM_GROUP_SPACING_MS);
    signal.addEventListener("abort", abort, { once: true });
  });
  signal.throwIfAborted();
}

/** Caller supplies live bytes and an abort-owned workflow. Never retry an uncertain/refused send automatically. */
export async function relayTelegramReceipt(workflow: Pick<TelegramReceiptWorkflow, "submit">, input: {
  readonly capability: string; readonly reference: string; readonly idempotencyKey: string; readonly bytes: Uint8Array;
}, signal: AbortSignal): Promise<TelegramReceiptProgress> {
  // A separate iteration ceiling also bounds work if a clock stalls or policy pacing is accidentally removed.
  for (let step = 0; step < MAX_RELAY_STEPS; step++) {
    signal.throwIfAborted();
    const progress = await workflow.submit(input.capability, input.reference, input.idempotencyKey, input.bytes, signal);
    signal.throwIfAborted();
    if (progress.state !== "pending") return progress;
    if (step === MAX_RELAY_STEPS - 1) return progress;
    await waitForGroup(signal);
  }
  throw new Error("Receipt operation is unavailable.");
}
