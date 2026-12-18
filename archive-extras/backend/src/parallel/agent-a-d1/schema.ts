/** Node-only immutable native migration source reader. No application import, automatic schema application or remote operation. */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NATIVE_SCHEMA_MANIFEST } from "./schema-manifest.js";
export { NATIVE_SCHEMA_MANIFEST } from "./schema-manifest.js";
export interface NativeMigration { readonly name: string; readonly sha256: string; readonly schemaSha256: string; readonly statements: readonly string[] }
export async function readNativeBusinessMigrations(profile: "a1" | "telegram" = "telegram"): Promise<readonly NativeMigration[]> {
  if (profile !== "a1" && profile !== "telegram") throw new Error("Unknown native schema profile.");
  const directory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../parallel/agent-a-d1");
  const files = profile === "a1" ? NATIVE_SCHEMA_MANIFEST.slice(0,10) : NATIVE_SCHEMA_MANIFEST;
  return Object.freeze(await Promise.all(files.map(async (file) => {
    const sql = await readFile(resolve(directory, file.name), "utf8");
    return parseNativeMigration(sql,file);
  })));
}
/** Pure checksum/parser seam; callers cannot supply alternate receipts to the fixed registry upgrader. */
export function parseNativeMigration(sql: string, receipt: { readonly name:string;readonly sha256:string;readonly schemaSha256:string }): NativeMigration {
  if (createHash("sha256").update(sql).digest("hex") !== receipt.sha256) throw new Error(`Native migration checksum drift: ${receipt.name}`);
  const statements=Object.freeze(splitSqlStatements(sql));
  if(statements.length===0) throw new Error("Empty native migration.");
  return Object.freeze({...receipt,statements});
}
/** Exact local pinned-engine schema receipt, not a cross-version provider attestation. Callers exclude only their own migration ledger. */
export function nativeSchemaDigest(rows: readonly { readonly type: unknown; readonly name: unknown; readonly tbl_name: unknown; readonly sql: unknown }[]): string {
  return createHash("sha256").update(JSON.stringify(rows.map(({ type,name,tbl_name,sql }) => ({ type,name,tbl_name,sql })))).digest("hex");
}

/**
 * Split SQLite statements without splitting trigger bodies. D1's local exec
 * surface is deliberately not used as a fake transaction/migration adapter.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let lineComment = false;
  let blockComment = false;
  let parentheses = 0;
  let lastWord = "";
  let trigger = false;
  let triggerDepth = 0;
  let triggerBody = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index]!;
    const next = sql[index + 1];
    if (lineComment) {
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") { blockComment = false; index += 1; }
      continue;
    }
    if (quote !== null) {
      if (character === quote) {
        if (next === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (character === "-" && next === "-") { lineComment = true; index += 1; continue; }
    if (character === "/" && next === "*") { blockComment = true; index += 1; continue; }
    if (character === "'" || character === '"' || character === "`") { quote = character; continue; }
    if (character === "(") parentheses += 1;
    if (character === ")") parentheses -= 1;
    if (/[A-Za-z_]/u.test(character)) {
      let end = index + 1;
      while (end < sql.length && /[A-Za-z0-9_]/u.test(sql[end]!)) end += 1;
      lastWord = sql.slice(index, end).toUpperCase();
      if (lastWord === "TRIGGER") trigger = true;
      if (trigger && (lastWord === "BEGIN" || lastWord === "CASE")) { triggerDepth += 1; triggerBody = true; }
      if (trigger && lastWord === "END") triggerDepth -= 1;
      index = end - 1;
      continue;
    }
    if (character === ";" && parentheses === 0 && (!trigger || (triggerBody && triggerDepth === 0 && lastWord === "END"))) {
      statements.push(sql.slice(start, index + 1));
      start = index + 1;
      trigger = false;
      triggerBody = false;
      triggerDepth = 0;
      lastWord = "";
    }
  }
  if (quote !== null || blockComment || parentheses !== 0 || stripLeadingComments(sql.slice(start)).length > 0) throw new Error("Native schema contains an unterminated statement.");
  return statements.map((statement) => stripLeadingComments(statement)).filter((statement) => statement.length > 0);
}

function stripLeadingComments(statement: string): string {
  let value = statement.trim();
  while (value.startsWith("--") || value.startsWith("/*")) {
    if (value.startsWith("--")) {
      const newline = value.indexOf("\n");
      value = newline < 0 ? "" : value.slice(newline + 1).trim();
    } else {
      const end = value.indexOf("*/");
      value = end < 0 ? "" : value.slice(end + 2).trim();
    }
  }
  return value;
}
