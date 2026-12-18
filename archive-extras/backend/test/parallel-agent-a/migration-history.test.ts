/** Real pinned Wrangler/local-D1 fresh migration, ledger, replay, and independent drift proof. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execute = promisify(execFile);
const WRANGLER = fileURLToPath(new URL("../../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const SOURCE_ROOT = new URL("../../parallel/agent-a-d1/", import.meta.url);
const EXPECTED_MIGRATIONS = [
  ["0001_core.sql", "bdd6ab836d6972e71e2ca2ca47e1a68a7c5c59e52bbe01a0122194ec720e3186"],
  ["0002_invariants.sql", "7ca85f5b24ad550fa4a107841e514bcff082fb993f57ffbb484967da3b25b14b"],
  ["0003_analytics.sql", "e7a4f0fad26bc5de42dd0faebb0ad2a2a757a0402d73d3638c426a62238344ef"],
  ["0004_consultation_workflow_invariants.sql", "8acf63fdbde55c1254e7b5fa0df2e8c69c8f2990a04696543c2351f284862b17"],
  ["0005_p6_proof_invariants.sql", "5e6399c9a584ee11b69d04e1b4dce582a98c4c525bdb65285a8086e7ee40971d"],
  ["0006_p7_card_gateway_invariants.sql", "12ef00ffe0fc53e315cc3166879661617e1e35c017e802022b179791042e62d2"],
  ["0007_l4_transfer_reference_immutable.sql", "3e7732853d4a8c9de5807d66fcf34a058f2e4747c8131cb78035a9bb08c7784b"],
  ["0008_l4_manual_instructions_snapshot.sql", "9495a14a8071916135d12cbb8ca2937fad3d1f082a361abb0bfcbff9c4ddddce"],
  ["0009_l4_instapay_review_queue.sql", "e521fc2f2a41960948bde8753857f26d1f2ee879b39da075c082e117257f68de"],
  ["0010_p6_reconciliation_admission.sql", "6aed142cd640ae6abea7fb55fb09f39e4e301d46f9c910f634b8fc6829eb39d4"],
] as const;
const EXPECTED_SCHEMA_OBJECTS = 67;
const EXPECTED_SCHEMA_SHA256 = "13846569f90f6aa5133140de6d402e59be3498f30a30e4e4237d10f6edfec6a7";
const SCHEMA_QUERY = `SELECT type, name, tbl_name, sql FROM sqlite_master
  WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name;`;

async function verifyMigrationFiles(directory: URL): Promise<void> {
  const actualNames = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
  assert.deepEqual(actualNames, [...EXPECTED_MIGRATIONS.map(([name]) => name)].sort());
  for (const [name, expected] of EXPECTED_MIGRATIONS) {
    const sql = await readFile(new URL(name, directory));
    const digest = createHash("sha256").update(sql).digest("hex");
    assert.equal(digest, expected, `Agent A migration checksum drift: ${name}`);
  }
}

async function wrangler(root: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execute(process.execPath, [WRANGLER, ...args], {
    cwd: root,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false", NO_UPDATE_NOTIFIER: "1" },
    timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

async function query(root: string, persist: string, sql: string): Promise<Record<string, unknown>[]> {
  const output = await wrangler(root, [
    "d1", "execute", "BUSINESS", "--local", "--config", "wrangler.json", "--persist-to", persist,
    "--command", sql, "--json",
  ]);
  const envelopes = JSON.parse(output) as { success: boolean; results: Record<string, unknown>[] }[];
  assert.equal(envelopes.length, 1);
  assert.equal(envelopes[0]?.success, true);
  return envelopes[0]?.results ?? [];
}

function schemaDigest(rows: readonly Record<string, unknown>[]): string {
  const canonical = JSON.stringify(rows.map((row) => ({
    type: row.type, name: row.name, tbl_name: row.tbl_name, sql: row.sql,
  })));
  return createHash("sha256").update(canonical).digest("hex");
}

test("native migrations have a fresh Wrangler ledger, exact schema, replay safety, and independent drift detection", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-a-migration-history-"));
  try {
    await verifyMigrationFiles(new URL("migrations/", SOURCE_ROOT));
    const targetRoot = join(root, "parallel/agent-a-d1");
    const migrations = join(targetRoot, "migrations");
    await cp(fileURLToPath(new URL("migrations/", SOURCE_ROOT)), migrations, { recursive: true });
    const persist = join(root, "persist");
    await writeFile(join(root, "wrangler.json"), `${JSON.stringify({
      name: "agent-a-migration-history",
      compatibility_date: "2026-11-29",
      d1_databases: [{
        binding: "BUSINESS", database_name: "agent-a-migration-history",
        database_id: "00000000-0000-0000-0000-000000000001", migrations_dir: "./parallel/agent-a-d1/migrations",
      }],
    }, null, 2)}\n`);
    const common = ["--local", "--config", "wrangler.json", "--persist-to", persist] as const;

    await wrangler(root, ["d1", "migrations", "apply", "BUSINESS", ...common, "--force"]);
    const ledger = await query(root, persist, "SELECT name FROM d1_migrations ORDER BY name;");
    assert.deepEqual(ledger.map((row) => row.name), [...EXPECTED_MIGRATIONS.map(([name]) => name)].sort());

    const schema = await query(root, persist, SCHEMA_QUERY);
    assert.equal(schema.length, EXPECTED_SCHEMA_OBJECTS);
    assert.equal(schemaDigest(schema), EXPECTED_SCHEMA_SHA256);

    const replay = await wrangler(root, ["d1", "migrations", "apply", "BUSINESS", ...common, "--force"]);
    assert.match(replay, /No migrations to apply!/u);
    const replayLedger = await query(root, persist, "SELECT count(*) AS n FROM d1_migrations;");
    assert.equal(replayLedger[0]?.n, EXPECTED_MIGRATIONS.length);

    const firstMigration = join(migrations, EXPECTED_MIGRATIONS[0][0]);
    const original = await readFile(firstMigration, "utf8");
    await writeFile(firstMigration, `${original}\n-- synthetic drift probe\n`);
    await assert.rejects(verifyMigrationFiles(pathToFileURL(`${migrations}/`)), /checksum drift/u);
    await writeFile(firstMigration, original);
    await verifyMigrationFiles(pathToFileURL(`${migrations}/`));

    await query(root, persist, "CREATE TABLE agent_a_unexpected_schema_drift(id INTEGER);");
    const drifted = await query(root, persist, SCHEMA_QUERY);
    assert.notEqual(schemaDigest(drifted), EXPECTED_SCHEMA_SHA256);

    const restoredPersist = join(root, "restored-persist");
    const restoredCommon = ["--local", "--config", "wrangler.json", "--persist-to", restoredPersist] as const;
    await wrangler(root, ["d1", "migrations", "apply", "BUSINESS", ...restoredCommon, "--force"]);
    const restoredSchema = await query(root, restoredPersist, SCHEMA_QUERY);
    assert.equal(restoredSchema.length, EXPECTED_SCHEMA_OBJECTS);
    assert.equal(schemaDigest(restoredSchema), EXPECTED_SCHEMA_SHA256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
