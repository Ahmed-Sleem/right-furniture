/**
 * These are type-only seams, not a database implementation. P2 owns the
 * PostgreSQL migrations/roles/transaction adapter. Keeping the future choices
 * here prevents a Worker-specific database API from leaking into domain code.
 */
export type FutureDatabaseTransport = "worker-hyperdrive-pg" | "node-pg";

export interface FutureSqlClient {
  query<Row extends Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[],
  ): Promise<readonly Row[]>;
}

export interface FutureDatabaseAdapter {
  readonly transport: FutureDatabaseTransport;
  withTransaction<Result>(work: (client: FutureSqlClient) => Promise<Result>): Promise<Result>;
}

export const P1_DATABASE_ACTIVATION = "disabled" as const;

/** P1 must not instantiate a client or accept a database connection setting. */
export function assertP1DatabaseIsDisabled(): typeof P1_DATABASE_ACTIVATION {
  return P1_DATABASE_ACTIVATION;
}
