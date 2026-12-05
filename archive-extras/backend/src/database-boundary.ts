/**
 * Shared persistence contracts. P2 keeps SQL portable between future
 * Hyperdrive/pg and Node/pg adapters; PGlite is test-only and never imports
 * from this production source directory.
 */
export type FutureDatabaseTransport = "worker-hyperdrive-pg" | "node-pg";

export interface SqlQueryResult<Row extends Record<string, unknown>> {
  readonly rows: readonly Row[];
}

export interface SqlExecutor {
  query<Row extends Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[],
  ): Promise<SqlQueryResult<Row>>;
  exec(script: string): Promise<void>;
}

export interface FutureDatabaseAdapter extends SqlExecutor {
  readonly transport: FutureDatabaseTransport;
  withTransaction<Result>(work: (client: SqlExecutor) => Promise<Result>): Promise<Result>;
}

/** Executes one portable unit of work atomically through an injected executor. */
export async function withinTransaction<Result>(executor: SqlExecutor, work: () => Promise<Result>): Promise<Result> {
  await executor.exec("BEGIN;");
  try {
    const result = await work();
    await executor.exec("COMMIT;");
    return result;
  } catch (error) {
    await executor.exec("ROLLBACK;");
    throw error;
  }
}

export const P1_DATABASE_ACTIVATION = "disabled" as const;

/** P1 must not instantiate a client or accept a database connection setting. */
export function assertP1DatabaseIsDisabled(): typeof P1_DATABASE_ACTIVATION {
  return P1_DATABASE_ACTIVATION;
}
