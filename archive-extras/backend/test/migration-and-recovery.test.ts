import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

import { readMigrations, runMigrations, withinTransaction } from "../src/persistence/migrations.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import {
  createEncryptedSyntheticBackup,
  restoreEncryptedSyntheticBackup,
} from "./support/synthetic-backup.js";

test("P2 applies checked SQL migrations once and rejects an edited migration history", async () => {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);

  try {
    const migrations = await executor.query<{ name: string }>(
      "SELECT name FROM schema_migrations ORDER BY name;",
    );
    assert.deepEqual(migrations.rows.map((row) => row.name), [
      "0001_core_schema.sql",
      "0002_invariants.sql",
      "0003_roles.sql",
      "0004_consultation_workflow_invariants.sql",
      "0005_p6_proof_invariants.sql",
      "0006_p7_card_gateway_invariants.sql",
      "0007_l4_transfer_reference_immutable.sql",
      "0008_l4_manual_instructions_snapshot.sql",
      "0009_l4_instapay_review_queue.sql",
      "0010_p6_reconciliation_admission.sql",
      "0011_telegram_delivery_ledger.sql",
      "0012_telegram_receipt_workflow.sql",
      "0013_telegram_receipt_recovery.sql",
      "0014_telegram_recovery_handoff.sql",
      "0015_telegram_handoff_admission.sql",
    ]);
    const tables = await executor.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' ORDER BY table_name;
    `);
    assert.deepEqual(tables.rows.map((row) => row.table_name), [
      "audit_events",
      "consultation_activities",
      "consultation_appointments",
      "consultation_requests",
      "customers",
      "idempotency_keys",
      "order_events",
      "order_lines",
      "orders",
      "payment_attempts",
      "payment_provider_callbacks",
      "phone_list_subscribers",
      "proof_objects",
      "schema_migrations",
      "telegram_delivery_events",
      "telegram_delivery_parts",
      "telegram_destinations",
      "telegram_handoff_admission",
      "telegram_receipt_recoveries",
      "telegram_receipts",
      "telegram_recovery_handoffs",
    ]);
    const roles = await executor.query<{ rolname: string }>(`
      SELECT rolname FROM pg_roles WHERE rolname IN ('rf_app', 'rf_migrator') ORDER BY rolname;
    `);
    assert.deepEqual(roles.rows.map((row) => row.rolname), ["rf_app", "rf_migrator"]);

    await runMigrations(executor);
    await executor.exec("UPDATE schema_migrations SET checksum = 'edited' WHERE name = '0001_core_schema.sql';");
    await assert.rejects(() => runMigrations(executor), /Migration checksum mismatch: 0001_core_schema.sql/);
  } finally {
    await database.close();
  }
});

test("P2 rejects an unexpected applied migration instead of silently accepting a divergent database history", async () => {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);
  try {
    await executor.exec(`
      INSERT INTO schema_migrations (name, checksum)
      VALUES ('9999_unexpected_history.sql', 'synthetic-unexpected-checksum');
    `);
    await assert.rejects(() => runMigrations(executor), /Unexpected applied migration: 9999_unexpected_history\.sql/);
  } finally {
    await database.close();
  }
});

test("P2 rejects a misnamed SQL migration instead of silently skipping it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "right-furniture-p2-migrations-"));
  try {
    await writeFile(join(directory, "not-a-migration.sql"), "SELECT 1;\n", "utf8");
    await assert.rejects(() => readMigrations(directory), /Invalid migration filename: not-a-migration\.sql/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("P2 rolls back a failed synthetic transaction and restores an encrypted isolated backup", async () => {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);

  try {
    await assert.rejects(
      () => withinTransaction(executor, async () => {
        await executor.exec(`
          INSERT INTO customers (id, primary_mobile_e164, latest_name)
          VALUES ('00000000-0000-0000-0000-000000000001', '+201012345678', 'Synthetic rollback');
        `);
        throw new Error("force rollback");
      }),
      /force rollback/,
    );
    const rolledBack = await executor.query<{ count: string }>("SELECT count(*)::text AS count FROM customers;");
    assert.equal(rolledBack.rows[0]?.count, "0");

    await executor.exec(`
      INSERT INTO customers (id, primary_mobile_e164, latest_name)
      VALUES ('00000000-0000-0000-0000-000000000002', '+201112345678', 'Synthetic restore');
      INSERT INTO orders (
        id, public_reference, customer_id, payment_method, payment_state,
        catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres,
        contact_snapshot, delivery_snapshot
      ) VALUES (
        '00000000-0000-0000-0000-000000000003', 'RF-RESTORE-ORDER',
        '00000000-0000-0000-0000-000000000002', 'instapay', 'awaiting_manual_check',
        'synthetic-v1', 100000, 100000, 200000, '{"name":"Synthetic restore"}'::jsonb, '{"city":"Cairo"}'::jsonb
      );
      INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference)
      VALUES ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', 'instapay', 200000, 'awaiting_manual_check', 'RF-RESTORE-PROOF');
      INSERT INTO proof_objects (
        id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, accepted_at
      ) VALUES (
        '00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000004', 'proof/restore-mapping',
        'image/png', 32, 2, 2, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', 'accepted', CURRENT_TIMESTAMP
      );
    `);
    const key = randomBytes(32);
    const backup = await createEncryptedSyntheticBackup(database, key);
    assert.equal(backup.ciphertext.includes(Buffer.from("Synthetic restore")), false);

    const restored = await restoreEncryptedSyntheticBackup(backup, key);
    try {
      const restoredRows = await restored.query<{ latest_name: string }>(
        "SELECT latest_name FROM customers WHERE primary_mobile_e164 = '+201112345678';",
      );
      assert.deepEqual(restoredRows.rows, [{ latest_name: "Synthetic restore" }]);
      const restoredProof = await restored.query<{ object_key: string; checksum_sha256: string }>(
        "SELECT object_key, checksum_sha256 FROM proof_objects WHERE object_key = 'proof/restore-mapping';",
      );
      assert.deepEqual(restoredProof.rows, [{
        object_key: "proof/restore-mapping",
        checksum_sha256: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      }]);
    } finally {
      await restored.close();
    }
  } finally {
    await database.close();
  }
});

test("L4 forward migration preserves historical references and freezes binding without blocking capability updates", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rf-l4-upgrade-"));
  const database = new PGlite();
  const executor = pgliteExecutor(database);
  try {
    const migrations = await readMigrations();
    for (const migration of migrations.filter((entry) => entry.name < "0007")) {
      await writeFile(join(directory, migration.name), migration.sql);
    }
    await runMigrations(executor, directory);
    await database.exec(`
      INSERT INTO customers (id, primary_mobile_e164, latest_name)
      VALUES ('10000000-0000-7000-8000-000000000001', '+201012345678', 'Synthetic historical customer');
      INSERT INTO orders (
        id, public_reference, customer_id, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot
      ) VALUES (
        '20000000-0000-7000-8000-000000000001', 'RF-HISTORICAL-ORDER', '10000000-0000-7000-8000-000000000001',
        'instapay', 'awaiting_proof', 'synthetic-v1', 250000, 100000, 350000, '{}'::jsonb, '{}'::jsonb
      );
      INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference)
      VALUES ('30000000-0000-7000-8000-000000000001', '20000000-0000-7000-8000-000000000001',
        'instapay', 350000, 'awaiting_proof', 'RF-HISTORICAL-TRANSFER-0001');
    `);
    await runMigrations(executor);
    await runMigrations(executor);
    const references = await database.query<{ manual_reference: string; manual_instructions_snapshot: unknown }>("SELECT manual_reference, manual_instructions_snapshot FROM payment_attempts;");
    assert.deepEqual(references.rows, [{ manual_reference: "RF-HISTORICAL-TRANSFER-0001", manual_instructions_snapshot: null }]);
    await database.exec("UPDATE payment_attempts SET capability_version = 1;");
    await assert.rejects(() => database.exec("UPDATE payment_attempts SET manual_reference = 'RF-CHANGED';"), /transfer reference is immutable/);
    const applied = await database.query<{ count: number | string }>("SELECT count(*) AS count FROM schema_migrations;");
    assert.equal(Number(applied.rows[0]?.count), 15);
  } finally {
    await database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
