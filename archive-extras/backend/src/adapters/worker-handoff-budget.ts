/** Hidden strict downstream request budget: one atomic write on one shared D1 primary, no identity rows or business SQL. */
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION,
  type TelegramHandoffPublicDependencies, type TelegramHandoffStaffDependencies } from "../workflows/telegram-handoff-http.js";
export interface HandoffBudgetDatabase {
  prepare(statement: string): { bind(kind: string): { all(): Promise<{ readonly success: boolean; readonly results: readonly Record<string, unknown>[] }> } };
}
export const HANDOFF_GLOBAL_BUDGET_WAIT_MS = 2000;
// SQLite evaluates all RHS expressions from the original row; RETURNING reports this statement's own result.
const CONSUME = `UPDATE handoff_request_budgets SET
  admitted = CASE WHEN window_end <= unixepoch() OR used < allowance THEN 1 ELSE 0 END,
  used = CASE WHEN window_end <= unixepoch() THEN 1 WHEN used < allowance THEN used + 1 ELSE used END,
  window_end = CASE WHEN window_end <= unixepoch() THEN unixepoch() + period_seconds ELSE window_end END
  WHERE kind = ?1 RETURNING admitted;`;
const unavailable = () => new Error("Handoff request budget is unavailable.");
export function createStrictHandoffAdmission(database: HandoffBudgetDatabase, edge: {
  readonly public: TelegramHandoffPublicDependencies["admission"];
  readonly staff: TelegramHandoffStaffDependencies["admission"];
}): { readonly public: TelegramHandoffPublicDependencies["admission"]; readonly staff: TelegramHandoffStaffDependencies["admission"] } {
  if (typeof database?.prepare !== "function" || typeof edge?.public?.global !== "function" || typeof edge.public.client !== "function"
    || typeof edge.staff?.consume !== "function") throw unavailable();
  const prepare = database.prepare.bind(database);
  const global = edge.public.global.bind(edge.public); const client = edge.public.client.bind(edge.public); const staff = edge.staff.consume.bind(edge.staff);
  async function consume(kind: "create" | "redeem" | "staff", signal: AbortSignal): Promise<boolean> {
    try {
      return await withinReceiptLifetime(signal, async (local) => {
        local.throwIfAborted();
        const value = await prepare(CONSUME).bind(kind).all();
        local.throwIfAborted();
        if (value?.success !== true || !Array.isArray(value.results) || value.results.length !== 1
          || (value.results[0]?.admitted !== 0 && value.results[0]?.admitted !== 1)) throw unavailable();
        return value.results[0].admitted === 1;
      }, HANDOFF_GLOBAL_BUDGET_WAIT_MS);
    } catch { throw unavailable(); }
  }
  return {
    public: {
      global: async (input) => {
        if (input.action !== TELEGRAM_HANDOFF_CREATE_ACTION && input.action !== TELEGRAM_HANDOFF_REDEEM_ACTION) throw unavailable();
        input.signal.throwIfAborted();
        const allowed = await global(input); input.signal.throwIfAborted();
        if (allowed !== true && allowed !== false) throw unavailable();
        return allowed && await consume(input.action === TELEGRAM_HANDOFF_CREATE_ACTION ? "create" : "redeem", input.signal);
      },
      client: async (input) => await client(input),
    },
    staff: { consume: async (input) => {
      input.signal.throwIfAborted();
      const allowed = await staff(input); input.signal.throwIfAborted();
      if (allowed !== true && allowed !== false) throw unavailable();
      return allowed && await consume("staff", input.signal);
    } },
  };
}
