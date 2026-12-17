/** Strict opt-in policy, total lifetime and aggregate-only observations for internal proof repair. */
import type { P6ProofWorkflow } from "../workflows/p6-workflow.js";

export interface ProofReconciliationOptions {
  readonly version: 1;
  readonly enabled: true;
  readonly batchLimit: number;
  readonly budgetMs: number;
}
export interface ProofReconciliationReport {
  readonly event: "proof_reconciliation";
  readonly status: "disabled" | "configuration_error" | "completed" | "batch_limit" | "budget_exhausted" | "unavailable";
  readonly examined: number;
  readonly finalized: number;
  readonly abandoned: number;
  readonly deferred: number;
}
const unavailable = () => new Error("Proof reconciliation configuration is unavailable.");
export function validateProofReconciliationOptions(value: unknown): ProofReconciliationOptions {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== "batchLimit,budgetMs,enabled,version") throw unavailable();
  const options = value as Record<string, unknown>;
  if (options.version !== 1 || options.enabled !== true
    || typeof options.batchLimit !== "number" || !Number.isInteger(options.batchLimit) || options.batchLimit < 1 || options.batchLimit > 20
    || typeof options.budgetMs !== "number" || !Number.isInteger(options.budgetMs) || options.budgetMs < 1000 || options.budgetMs > 30000) throw unavailable();
  return Object.freeze({ version: 1, enabled: true, batchLimit: options.batchLimit, budgetMs: options.budgetMs });
}
export function parseProofReconciliationOptions(raw: unknown): ProofReconciliationOptions | undefined {
  if (raw === undefined || raw === "disabled") return undefined;
  if (typeof raw !== "string" || raw.length > 256 || new TextEncoder().encode(raw).byteLength > 256) throw unavailable();
  try { return validateProofReconciliationOptions(JSON.parse(raw)); } catch { throw unavailable(); }
}
export function emptyProofReconciliationReport(status: "disabled" | "configuration_error"): ProofReconciliationReport {
  return Object.freeze({ event: "proof_reconciliation", status, examined: 0, finalized: 0, abandoned: 0, deferred: 0 });
}
/** The only log projection: never serialize controller/env/errors/IDs/keys or private data. */
export function logProofReconciliationReport(report: ProofReconciliationReport): void {
  if (!["disabled", "configuration_error", "completed", "batch_limit", "budget_exhausted", "unavailable"].includes(report.status)
    || [report.examined, report.finalized, report.abandoned, report.deferred].some((n) => !Number.isInteger(n) || n < 0 || n > 20)
    || report.examined !== report.finalized + report.abandoned + report.deferred) throw unavailable();
  console.info(JSON.stringify({ event: "proof_reconciliation", status: report.status,
    examined: report.examined, finalized: report.finalized, abandoned: report.abandoned, deferred: report.deferred }));
}

/** Caller owns the real invocation-scoped session; the callback cannot outlive the abort capability. */
export async function runProofReconciliation(
  input: unknown,
  withWorkflow: (signal: AbortSignal, work: (workflow: Pick<P6ProofWorkflow, "reconcileNextReservation">) => Promise<void>) => Promise<void>,
): Promise<ProofReconciliationReport> {
  const options = validateProofReconciliationOptions(input);
  const controller = new AbortController();
  let status: ProofReconciliationReport["status"] = "completed";
  const counts = { examined: 0, finalized: 0, abandoned: 0, deferred: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>((resolve) => { timer = setTimeout(() => {
    status = "budget_exhausted"; controller.abort(); resolve();
  }, options.budgetMs); });
  try {
    const running = withWorkflow(controller.signal, async (workflow) => {
      for (let count = 0; count < options.batchLimit; count++) {
        controller.signal.throwIfAborted();
        const outcome = await workflow.reconcileNextReservation();
        controller.signal.throwIfAborted();
        if (outcome === undefined) return;
        counts.examined++; counts[outcome]++;
      }
      status = "batch_limit";
    }).catch(() => { if (!controller.signal.aborted) status = "unavailable"; });
    await Promise.race([running, expired]);
    // Copy completed observations, not guesses about in-flight commits; late callbacks cannot mutate the report.
    return Object.freeze({ event: "proof_reconciliation", status, ...counts });
  } finally { clearTimeout(timer); controller.abort(); }
}
