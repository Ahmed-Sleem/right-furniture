/** Node-only SQL migration runner; Worker request code must never import this module. */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { SqlExecutor } from "../database-boundary.js";

const MIGRATION_FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;

export interface SqlMigration {
  readonly name: string;
  readonly sql: string;
  readonly checksum: string;
}

/** Escapes a migration-controlled text value for the runner's internal SQL metadata write. */
function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Returns the package migration directory in source and compiled Node layouts. */
export function defaultMigrationDirectory(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../migrations");
}

/** Reads the versioned migration files in deterministic order and rejects stray names. */
export async function readMigrations(directory = defaultMigrationDirectory()): Promise<readonly SqlMigration[]> {
  // This directory is repository-controlled; strict filename filtering keeps history deterministic.
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();

  const invalidName = names.find((name) => !MIGRATION_FILE_PATTERN.test(name));
  if (invalidName !== undefined) {
    throw new Error(`Invalid migration filename: ${invalidName}.`);
  }

  if (names.length === 0) {
    throw new Error(`No SQL migrations found in ${directory}.`);
  }

  return Promise.all(names.map(async (name) => {
    const sql = await readFile(resolve(directory, name), "utf8");
    if (sql.trim().length === 0) {
      throw new Error(`Migration ${name} is empty.`);
    }
    return {
      name,
      sql,
      checksum: createHash("sha256").update(sql).digest("hex"),
    };
  }));
}

/** Executes one unit of work atomically and rolls back its complete effect on failure. */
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

/** Applies each checked migration once and rejects an edited migration history. */
export async function runMigrations(executor: SqlExecutor, directory = defaultMigrationDirectory()): Promise<void> {
  await executor.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const migrations = await readMigrations(directory);
  const existing = await executor.query<{ name: string; checksum: string }>(
    "SELECT name, checksum FROM schema_migrations ORDER BY name;",
  );
  const applied = new Map(existing.rows.map((row) => [row.name, row.checksum]));

  for (const migration of migrations) {
    const recordedChecksum = applied.get(migration.name);
    if (recordedChecksum !== undefined) {
      if (recordedChecksum !== migration.checksum) {
        throw new Error(`Migration checksum mismatch: ${migration.name}.`);
      }
      continue;
    }

    await withinTransaction(executor, async () => {
      await executor.exec(migration.sql);
      await executor.exec(
        `INSERT INTO schema_migrations (name, checksum) VALUES (${sqlLiteral(migration.name)}, ${sqlLiteral(migration.checksum)});`,
      );
    });
  }
}
