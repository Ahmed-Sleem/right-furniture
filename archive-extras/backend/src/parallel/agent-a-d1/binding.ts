import { D1ConstraintError, D1DomainError, D1ServiceUnavailableError, isD1DomainErrorCode, D1_RETRY_CONSTRAINTS, type D1DomainErrorCode } from "./errors.js";

/** Structural native D1 surface; no PostgreSQL executor or transaction shim. */
export interface D1ResultLike<Row = Record<string, unknown>> {
  readonly success: boolean;
  readonly results: readonly Row[] | null;
  readonly meta?: {
    readonly changes?: number;
    readonly rows_read?: number;
    readonly rows_written?: number;
  };
}

export interface D1PreparedStatementLike {
  bind(...values: readonly unknown[]): D1PreparedStatementLike;
  all<Row = Record<string, unknown>>(): Promise<D1ResultLike<Row>>;
  run(): Promise<D1ResultLike>;
}

export interface D1DatabaseLike {
  prepare(statement: string): D1PreparedStatementLike;
  batch(statements: readonly D1PreparedStatementLike[]): Promise<readonly D1ResultLike[]>;
}

export type SqlValue = string | number | null;

export function statement(database: D1DatabaseLike, sql: string, values: readonly SqlValue[] = []): D1PreparedStatementLike {
  return database.prepare(sql).bind(...values);
}

function validMeta(meta: D1ResultLike["meta"]): boolean {
  if (meta === undefined) return true;
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return false;
  return [meta.changes, meta.rows_read, meta.rows_written].every((value) =>
    value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0));
}

function validResult(result: unknown): result is D1ResultLike {
  if (result === null || typeof result !== "object") return false;
  const candidate = result as Partial<D1ResultLike>;
  return candidate.success === true
    && (candidate.results === null || (Array.isArray(candidate.results) && Array.from(candidate.results).every((row) =>
      row !== null && typeof row === "object" && !Array.isArray(row))))
    && validMeta(candidate.meta);
}

/** Execute reads with strict response-shape checks; malformed/empty success is unavailable. */
export async function queryResult<Row extends Record<string, unknown>>(
  database: D1DatabaseLike,
  sql: string,
  values: readonly SqlValue[] = [],
): Promise<D1ResultLike<Row>> {
  try {
    const result = await statement(database, sql, values).all<Row>();
    if (!validResult(result) || !Array.isArray(result.results)) throw new D1ServiceUnavailableError();
    return result;
  } catch (error) {
    if (error instanceof D1ServiceUnavailableError) throw error;
    throw new D1ServiceUnavailableError();
  }
}

export async function query<Row extends Record<string, unknown>>(
  database: D1DatabaseLike,
  sql: string,
  values: readonly SqlValue[] = [],
): Promise<readonly Row[]> {
  return (await queryResult<Row>(database, sql, values)).results ?? [];
}

/** Validate a batch result without trusting an empty successful response. */
export async function batch(
  database: D1DatabaseLike,
  statements: readonly D1PreparedStatementLike[],
): Promise<readonly D1ResultLike[]> {
  try {
    if (!Array.isArray(statements) || statements.length === 0 || Array.from(statements).some((s) => s === null || typeof s !== "object")) throw new D1ServiceUnavailableError();
    const results = await database.batch(statements);
    if (!Array.isArray(results) || results.length !== statements.length || Array.from(results).some((result) => !validResult(result))) {
      throw new D1ServiceUnavailableError();
    }
    return results;
  } catch (error) {
    if (error instanceof D1ServiceUnavailableError) throw new D1ServiceUnavailableError();
    if (error instanceof D1DomainError) {
      if (isD1DomainErrorCode(error.code)) throw new D1DomainError(error.code);
      throw new D1ServiceUnavailableError();
    }
    if (error instanceof D1ConstraintError) {
      if (D1_RETRY_CONSTRAINTS.includes(error.constraint)) throw new D1ConstraintError(error.constraint);
      throw new D1ServiceUnavailableError();
    }
    const text = String(error);
    const match = text.match(/D1_COMMAND_GUARD:([a-z_]+)/u);
    if (isD1DomainErrorCode(match?.[1])) {
      const code = match[1];
      throw new D1DomainError(code);
    }
    const constraint = text.match(/UNIQUE constraint failed: ([A-Za-z0-9_.]+)/u)?.[1];
    if (constraint !== undefined && D1_RETRY_CONSTRAINTS.includes(constraint)) throw new D1ConstraintError(constraint);
    throw new D1ServiceUnavailableError();
  }
}

/**
 * Insert a failing guard row only when `invalidCondition` is true. Parameters
 * are anonymous and ordered; the SELECT code placeholder occurs first, so the
 * allow-listed domain code is bound first.
 */
export function guard(
  database: D1DatabaseLike,
  code: D1DomainErrorCode,
  invalidCondition: string,
  values: readonly SqlValue[] = [],
): D1PreparedStatementLike {
  return statement(
    database,
    `INSERT INTO command_guard(ok, code) SELECT 0, ? WHERE ${invalidCondition}`,
    [code, ...values],
  );
}

/** Assert that the immediately preceding DML changed exactly one row. */
export function guardOneChange(database: D1DatabaseLike, code: D1DomainErrorCode): D1PreparedStatementLike {
  return guard(database, code, "changes() <> 1");
}

/** Validate and narrow rows from a mutation result. */
export function resultRows<Row extends Record<string, unknown>>(result: D1ResultLike | undefined): readonly Row[] {
  if (!validResult(result) || !Array.isArray(result.results)) throw new D1ServiceUnavailableError();
  return result.results as readonly Row[];
}

export function changes(result: D1ResultLike | undefined): number {
  const value = result?.meta?.changes;
  if (!validResult(result) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new D1ServiceUnavailableError();
  return value;
}

export function rowCount(result: D1ResultLike | undefined): number {
  return resultRows(result).length;
}
