/** Node-only reader for the single isolated rf_staff_* D1 schema file. Worker request code must never import this
 * module; no active code applies the schema and no remote migration is performed here. */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STAFF_AUTH_SCHEMA_FILE = "0001_staff_auth.sql";

/** Resolves the package schema in both source (src/parallel/...) and compiled (dist/parallel/...) layouts. */
export function defaultStaffAuthSchemaPath(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../parallel/agent-b-auth", STAFF_AUTH_SCHEMA_FILE);
}

/** Splits checked schema text into statements while treating CREATE TRIGGER ... BEGIN ... END bodies as one
 * unit. Comment markers and semicolons inside quoted values are ignored. */
export function splitStaffAuthSchemaStatements(sql: string): readonly string[] {
  const statements: string[] = [];
  let start = 0;
  let quote: "'" | '"' | undefined;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (quote !== undefined) {
      if (character === quote) {
        if (sql[index + 1] === quote) index += 1;
        else quote = undefined;
      }
      continue;
    }
    if (character === "'" || character === '"') { quote = character; continue; }
    if (character === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") index += 1;
      continue;
    }
    if (character !== ";") continue;
    const candidate = sql.slice(start, index).trim();
    if (candidate.length === 0) { start = index + 1; continue; }
    const isTrigger = /^CREATE\s+TRIGGER\b/iu.test(candidate);
    if (isTrigger && !/\bEND\s*$/iu.test(candidate)) continue;
    statements.push(candidate);
    start = index + 1;
  }
  if (quote !== undefined) throw new Error("Staff auth schema contains an unterminated quote.");
  if (sql.slice(start).trim().length !== 0) throw new Error("Staff auth schema contains an unterminated statement.");
  return Object.freeze(statements);
}

export async function readStaffAuthSchemaStatements(path: string = defaultStaffAuthSchemaPath()): Promise<readonly string[]> {
  const sql = await readFile(path, "utf8");
  if (sql.trim().length === 0) throw new Error("Staff auth schema is empty.");
  const statements = splitStaffAuthSchemaStatements(sql);
  if (statements.length === 0) throw new Error("Staff auth schema has no statements.");
  return statements;
}
