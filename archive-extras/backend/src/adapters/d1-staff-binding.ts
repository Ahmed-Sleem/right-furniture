/** Structural bridge between reviewed A/B binding result types, not a SQL/executor adapter.
 * Preserve native statements/batches and reject null/malformed results; B remains owner of auth commands. */
import type { D1DatabaseLike, D1PreparedStatementLike, D1ResultLike } from "../parallel/agent-a-d1/binding.js";
import type { StaffD1Database, StaffD1PreparedStatement, StaffD1Result } from "../parallel/agent-b-auth/d1-staff-auth-store.js";
import { StaffAuthStoreError } from "../parallel/agent-b-auth/store.js";
export function staffD1Binding(database: D1DatabaseLike): StaffD1Database {
  const owned = new WeakMap<StaffD1PreparedStatement, D1PreparedStatementLike>();
  const prepare = database.prepare.bind(database), batch = database.batch.bind(database);
  function result(value: D1ResultLike): StaffD1Result {
    if (value?.success !== true || !Array.isArray(value.results)
      || value.results.some(row => row === null || typeof row !== "object" || Array.isArray(row))) throw new StaffAuthStoreError();
    return { ...value, results: value.results };
  }
  function wrap(native: D1PreparedStatementLike): StaffD1PreparedStatement {
    const wrapped: StaffD1PreparedStatement = Object.freeze({
      bind: (...values: readonly unknown[]) => wrap(native.bind(...values)),
      all: async () => result(await native.all()), run: async () => result(await native.run()),
    });
    owned.set(wrapped, native); return wrapped;
  }
  return Object.freeze({ prepare: (sql: string) => wrap(prepare(sql)),
    batch: async (statements: readonly StaffD1PreparedStatement[]) => {
      const native = statements.map(statement => {
        const value = owned.get(statement); if (!value) throw new StaffAuthStoreError(); return value;
      });
      const values = await batch(native);
      if (!Array.isArray(values) || values.length !== native.length) throw new StaffAuthStoreError();
      return values.map(result);
    },
  });
}
