/** Test-only native D1 fixture. No PostgreSQL executor or remote binding is used. */
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../../src/parallel/agent-a-d1/binding.js";

const MIGRATIONS = [
  "0001_core.sql", "0002_invariants.sql", "0003_analytics.sql",
  "0004_consultation_workflow_invariants.sql", "0005_p6_proof_invariants.sql",
  "0006_p7_card_gateway_invariants.sql", "0007_l4_transfer_reference_immutable.sql",
  "0008_l4_manual_instructions_snapshot.sql", "0009_l4_instapay_review_queue.sql",
  "0010_p6_reconciliation_admission.sql",
] as const;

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
        if (quote === "'" && next === "'") index += 1;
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
      index = end - 1;
      continue;
    }
    if (character === ";" && parentheses === 0 && (!trigger || lastWord === "END")) {
      statements.push(sql.slice(start, index + 1));
      start = index + 1;
      trigger = false;
      lastWord = "";
    }
  }
  if (sql.slice(start).trim().length > 0) statements.push(sql.slice(start));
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

export async function applyAgentAD1Migrations(database: D1DatabaseLike): Promise<void> {
  for (const name of MIGRATIONS) {
    const sql = await readFile(new URL(`../../parallel/agent-a-d1/migrations/${name}`, import.meta.url), "utf8");
    for (const statement of splitSqlStatements(sql)) await database.prepare(statement).run();
  }
}

/** Test-only malformed-binding double: duplicate every row to prove cardinality checks. */
export function duplicateRows(database: D1DatabaseLike): D1DatabaseLike {
  const wrap = (bound: D1PreparedStatementLike): D1PreparedStatementLike => ({
    bind: (...values) => wrap(bound.bind(...values)),
    async all<Row = Record<string, unknown>>() {
      const result = await bound.all<Row>();
      return { ...result, results: result.results?.flatMap((row) => [row, row]) ?? result.results };
    },
    run: () => bound.run(),
  });
  return {
    prepare: (sql) => wrap(database.prepare(sql)),
    batch: (statements) => database.batch(statements),
  };
}

export async function createD1Fixture(options: { readonly persist?: string; readonly migrate?: boolean } = {}): Promise<{
  readonly mf: Miniflare;
  readonly db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
}> {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default {fetch(){return new Response('synthetic')}}",
    compatibilityDate: "2026-11-29",
    d1Databases: ["BUSINESS"],
    ...(options.persist === undefined ? {} : { resourcePersistencePath: options.persist }),
  }));
  const db = await mf.getD1Database("BUSINESS");
  if (options.migrate !== false) await applyAgentAD1Migrations(db);
  return { mf, db };
}
