/** Hidden request-owned Telegram command composition. Existing SQL dialect only; NOT a D1 port, auth adapter or runtime mount. */
import type { SqlExecutor } from "../database-boundary.js";
import { telegramOrderTarget, type TelegramOrderTarget } from "../notifications/telegram-events.js";
import { TelegramReceiptWorkflow } from "../notifications/telegram-receipt.js";
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import type { TelegramSender } from "../notifications/telegram-transport.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../workflows/p5-config.js";
import { P5OrderRepository } from "../workflows/p5-repository.js";
import type { P6ProofCapabilityService } from "../workflows/p6-capability.js";

export type TelegramSessionCommands = Pick<TelegramReceiptWorkflow,
  "submit" | "check" | "createRecoveryHandoff" | "redeemRecoveryHandoff" | "authorizeRecoveryHandoff" | "reconcileForStaff">;
export type TelegramSqlSession = <Result>(signal: AbortSignal, work: (sql: SqlExecutor) => Promise<Result>) => Promise<Result>;
export interface TelegramWorkflowSessionOptions {
  readonly p5: P5WorkflowConfigInput;
  readonly target: TelegramOrderTarget;
  readonly sender: TelegramSender;
  readonly capabilities: P6ProofCapabilityService;
  /** MUST provide one isolated transaction-capable executor and native cleanup bound to signal; no per-query clients. */
  readonly withSqlSession: TelegramSqlSession;
}
const unavailable = () => new Error("The receipt workflow session is unavailable.");
export function createTelegramWorkflowSession(options: TelegramWorkflowSessionOptions):
  <Result>(parent: AbortSignal, work: (commands: TelegramSessionCommands) => Promise<Result>) => Promise<Result> {
  const config = validateP5WorkflowConfig(options.p5);
  const target = telegramOrderTarget(options.target);
  const capabilities = options.capabilities;
  if (typeof options.withSqlSession !== "function" || typeof capabilities?.verify !== "function" || typeof capabilities.issue !== "function" || typeof capabilities.expiresAt !== "function"
    || options.sender?.destination !== target.destination || typeof options.sender.sendText !== "function" || typeof options.sender.sendDocument !== "function") throw unavailable();
  const session = options.withSqlSession;
  const sender: TelegramSender = Object.freeze({ destination: target.destination,
    sendText: options.sender.sendText.bind(options.sender), sendDocument: options.sender.sendDocument.bind(options.sender) });
  return async <Result>(parent: AbortSignal, work: (commands: TelegramSessionCommands) => Promise<Result>): Promise<Result> => {
    return await withinReceiptLifetime(parent, async (signal) => {
      let closed = false;
      const active = () => { if (closed || signal.aborted) throw unavailable(); };
      try {
        const result = await session(signal, async (sql) => {
          active();
          const orders = new P5OrderRepository(sql, config);
          const workflow = new TelegramReceiptWorkflow(sql, capabilities, orders, target, sender);
          async function guarded<Args extends unknown[], Value>(operation: (...args: Args) => Promise<Value>, args: Args): Promise<Value> {
            active(); const value = await operation(...args); active(); return value;
          }
          const commands: TelegramSessionCommands = Object.freeze({
            submit: (...args: Parameters<TelegramReceiptWorkflow["submit"]>) => {
              // Even a caller omitting the optional transport signal cannot escape this request lifetime.
              const [capability, reference, key, bytes, caller] = args;
              return guarded(workflow.submit.bind(workflow), [capability, reference, key, bytes, caller === undefined ? signal : AbortSignal.any([signal, caller])]);
            },
            check: (...args: Parameters<TelegramReceiptWorkflow["check"]>) => guarded(workflow.check.bind(workflow), args),
            createRecoveryHandoff: (...args: Parameters<TelegramReceiptWorkflow["createRecoveryHandoff"]>) => guarded(workflow.createRecoveryHandoff.bind(workflow), args),
            redeemRecoveryHandoff: (...args: Parameters<TelegramReceiptWorkflow["redeemRecoveryHandoff"]>) => guarded(workflow.redeemRecoveryHandoff.bind(workflow), args),
            authorizeRecoveryHandoff: (...args: Parameters<TelegramReceiptWorkflow["authorizeRecoveryHandoff"]>) => guarded(workflow.authorizeRecoveryHandoff.bind(workflow), args),
            reconcileForStaff: (...args: Parameters<TelegramReceiptWorkflow["reconcileForStaff"]>) => guarded(workflow.reconcileForStaff.bind(workflow), args),
          });
          try { return await work(commands); }
          finally { closed = true; }
        });
        signal.throwIfAborted(); return result;
      } finally { closed = true; }
    });
  };
}
