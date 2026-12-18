/** Hidden native D1 callback lifetime. No SQL translation, fake PG transaction, route or active profile selection. */
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../parallel/agent-a-d1/binding.js";
import { D1ConstraintError, D1DomainError, D1_RETRY_CONSTRAINTS, D1ServiceUnavailableError, isD1DomainErrorCode } from "../parallel/agent-a-d1/errors.js";

/** Existing shared 30s lifetime includes callback/read/write work. An entered native batch can still commit
 * after interruption: this fences continuations/results, not physical SQL cancellation or rollback. */
export async function withD1BusinessRequest<Result>(database: D1DatabaseLike, parent: AbortSignal,
  work: (database: D1DatabaseLike, signal: AbortSignal) => Promise<Result>): Promise<Result> {
  try {
    if (database === null || typeof database !== "object" || typeof database.prepare !== "function" || typeof database.batch !== "function"
      || typeof work !== "function") throw new D1ServiceUnavailableError();
    const prepare = database.prepare.bind(database), batch = database.batch.bind(database);
    return await withinReceiptLifetime(parent, async (signal) => {
      const owned = new WeakMap<D1PreparedStatementLike, D1PreparedStatementLike>();
      const check = () => signal.throwIfAborted();
      async function step<Value>(action: () => Promise<Value>): Promise<Value> {
        check(); const result = await action(); check(); return result;
      }
      function wrap(native: D1PreparedStatementLike): D1PreparedStatementLike {
        check();
        if (native === null || typeof native !== "object" || typeof native.bind !== "function" || typeof native.all !== "function" || typeof native.run !== "function") throw new D1ServiceUnavailableError();
        const bind = native.bind.bind(native), all = native.all.bind(native), run = native.run.bind(native);
        const wrapped: D1PreparedStatementLike = Object.freeze({
          bind(...values: readonly unknown[]) { check(); return wrap(bind(...values)); },
          all<Row = Record<string, unknown>>() { return step(() => all<Row>()); },
          run() { return step(() => run()); },
        });
        owned.set(wrapped, native); return wrapped;
      }
      const scoped: D1DatabaseLike = Object.freeze({
        prepare(sql: string) { check(); return wrap(prepare(sql)); },
        batch(statements: readonly D1PreparedStatementLike[]) {
          return step(() => {
            if (!Array.isArray(statements) || statements.length === 0) throw new D1ServiceUnavailableError();
            const natives = Array.from(statements, (statement) => {
              const native = statement !== null && typeof statement === "object" ? owned.get(statement) : undefined;
              if (native === undefined) throw new D1ServiceUnavailableError();
              return native;
            });
            return batch(natives);
          });
        },
      });
      return await work(scoped, signal);
    });
  } catch (error) {
    if ((error instanceof D1DomainError && isD1DomainErrorCode(error.code))
      || (error instanceof D1ConstraintError && D1_RETRY_CONSTRAINTS.includes(error.constraint))) throw error;
    throw new D1ServiceUnavailableError();
  }
}
