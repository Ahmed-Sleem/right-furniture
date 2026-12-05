/** Test-only PostgreSQL-compatible adapter. It is never imported by backend source. */
import { PGlite } from "@electric-sql/pglite";

import type { SqlExecutor } from "../../src/database-boundary.js";
import { runMigrations } from "../../src/persistence/migrations.js";

/** Adapts PGlite's result shape to the portable migration executor contract. */
export function pgliteExecutor(database: PGlite): SqlExecutor {
  return {
    async query<Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) {
      const result = await database.query<Row>(statement, values === undefined ? undefined : [...values]);
      return { rows: result.rows };
    },
    async exec(script: string) {
      await database.exec(script);
    },
  };
}

/** Creates a fresh synthetic database and applies every checked migration. */
export async function createMigratedSyntheticDatabase(): Promise<PGlite> {
  const database = new PGlite();
  await runMigrations(pgliteExecutor(database));
  return database;
}
