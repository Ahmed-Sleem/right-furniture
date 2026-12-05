import assert from "node:assert/strict";
import test from "node:test";

import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";

const customerId = "10000000-0000-0000-0000-000000000001";
const orderId = "20000000-0000-0000-0000-000000000001";
const paymentId = "30000000-0000-0000-0000-000000000001";
const consultationId = "40000000-0000-0000-0000-000000000001";

async function seedOrder(database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>): Promise<void> {
  await database.exec(`
    INSERT INTO customers (id, primary_mobile_e164, latest_name)
    VALUES ('${customerId}', '+201212345678', 'Synthetic customer');

    INSERT INTO orders (
      id, public_reference, customer_id, payment_method, payment_state,
      catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres,
      contact_snapshot, delivery_snapshot
    ) VALUES (
      '${orderId}', 'RF-SYNTHETIC-ORDER', '${customerId}', 'instapay', 'awaiting_proof',
      'synthetic-v1', 250000, 100000, 350000,
      '{"name":"Synthetic customer"}'::jsonb, '{"city":"Cairo"}'::jsonb
    );

    INSERT INTO order_lines (
      id, order_id, product_id, variant_id, product_label, variant_label,
      unit_price_piastres, quantity, catalog_version
    ) VALUES (
      '50000000-0000-0000-0000-000000000001', '${orderId}', 'synthetic-product',
      'synthetic-variant', 'Synthetic product', 'Synthetic variant', 250000, 1, 'synthetic-v1'
    );

    INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference)
    VALUES ('${paymentId}', '${orderId}', 'instapay', 350000, 'awaiting_manual_check', 'RF-PROOF-1');
  `);
}

test("P2 constraints protect immutable history, legal transitions, duplicate references, and revision conflicts", async () => {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);

  try {
    await seedOrder(database);

    await assert.rejects(
      () => database.exec(`UPDATE orders SET total_piastres = 450000 WHERE id = '${orderId}';`),
      /order snapshots are immutable/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE order_lines SET quantity = 2 WHERE order_id = '${orderId}';`),
      /order_lines is append-only/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE orders SET status = 'confirmed' WHERE id = '${orderId}';`),
      /illegal order transition/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE orders SET payment_state = 'forged' WHERE id = '${orderId}';`),
      /violates check constraint/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE payment_attempts SET state = 'awaiting_proof' WHERE id = '${paymentId}';`),
      /illegal payment transition/,
    );

    const firstRevision = await executor.query<{ revision: number }>(`
      UPDATE orders SET status = 'contacted', revision = revision + 1
      WHERE id = '${orderId}' AND revision = 0
      RETURNING revision;
    `);
    assert.deepEqual(firstRevision.rows, [{ revision: 1 }]);
    const staleRevision = await executor.query<{ revision: number }>(`
      UPDATE orders SET status = 'confirmed', revision = revision + 1
      WHERE id = '${orderId}' AND revision = 0
      RETURNING revision;
    `);
    assert.deepEqual(staleRevision.rows, []);

    await executor.exec(`
      INSERT INTO idempotency_keys (id, scope, route, idempotency_key, request_fingerprint, expires_at)
      VALUES ('60000000-0000-0000-0000-000000000001', 'public', '/synthetic', 'idem-1', 'fingerprint-1', CURRENT_TIMESTAMP + interval '1 day');
    `);
    await assert.rejects(
      () => executor.exec(`
        INSERT INTO idempotency_keys (id, scope, route, idempotency_key, request_fingerprint, expires_at)
        VALUES ('60000000-0000-0000-0000-000000000002', 'public', '/synthetic', 'idem-1', 'fingerprint-2', CURRENT_TIMESTAMP + interval '1 day');
      `),
      /duplicate key value violates unique constraint/,
    );
  } finally {
    await database.close();
  }
});

test("P2 constraints allow one accepted proof and one active booked appointment only", async () => {
  const database = await createMigratedSyntheticDatabase();

  try {
    await seedOrder(database);
    await database.exec(`
      INSERT INTO proof_objects (
        id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, accepted_at
      ) VALUES (
        '70000000-0000-0000-0000-000000000001', '${paymentId}', 'proof/synthetic-1', 'image/png', 32, 2, 2,
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'accepted', CURRENT_TIMESTAMP
      );
    `);
    await assert.rejects(
      () => database.exec(`UPDATE proof_objects SET byte_size = 33 WHERE payment_attempt_id = '${paymentId}';`),
      /accepted proof is immutable/,
    );
    await assert.rejects(
      () => database.exec(`
        INSERT INTO proof_objects (
          id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, accepted_at
        ) VALUES (
          '70000000-0000-0000-0000-000000000002', '${paymentId}', 'proof/synthetic-2', 'image/png', 32, 2, 2,
          'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'accepted', CURRENT_TIMESTAMP
        );
      `),
      /duplicate key value violates unique constraint/,
    );

    await database.exec(`
      INSERT INTO consultation_requests (id, public_reference, source, submitted_contact_snapshot)
      VALUES ('${consultationId}', 'RF-SYNTHETIC-CALL', 'synthetic', '{"name":"Synthetic"}'::jsonb);
    `);
    await assert.rejects(
      () => database.exec(`UPDATE consultation_requests SET lifecycle = 'booked' WHERE id = '${consultationId}';`),
      /booked consultation requires an active appointment/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE consultation_requests SET lifecycle = 'follow_up' WHERE id = '${consultationId}';`),
      /illegal consultation transition/,
    );
    await database.exec(`
      UPDATE consultation_requests SET lifecycle = 'contacting', revision = revision + 1 WHERE id = '${consultationId}';
      UPDATE consultation_requests SET lifecycle = 'follow_up', revision = revision + 1 WHERE id = '${consultationId}';
      INSERT INTO consultation_appointments (id, consultation_request_id, starts_at, state, booked_actor_id)
      VALUES ('80000000-0000-0000-0000-000000000001', '${consultationId}', CURRENT_TIMESTAMP + interval '1 day', 'active', 'synthetic-staff');
      UPDATE consultation_requests SET lifecycle = 'booked', revision = revision + 1 WHERE id = '${consultationId}';
    `);
    await assert.rejects(
      () => database.exec(`
        INSERT INTO consultation_appointments (id, consultation_request_id, starts_at, state, booked_actor_id)
        VALUES ('80000000-0000-0000-0000-000000000002', '${consultationId}', CURRENT_TIMESTAMP + interval '2 day', 'active', 'synthetic-staff');
      `),
      /duplicate key value violates unique constraint/,
    );
  } finally {
    await database.close();
  }
});

test("P2 role baseline limits application writes and permits reviewed migration maintenance", async () => {
  const database = await createMigratedSyntheticDatabase();

  try {
    await seedOrder(database);
    await database.exec(`
      INSERT INTO customers (id, primary_mobile_e164, latest_name)
      VALUES ('90000000-0000-0000-0000-000000000001', '+201298765432', 'Role baseline only');
    `);
    await database.exec("SET ROLE rf_app;");
    await assert.rejects(
      () => database.exec("DELETE FROM customers WHERE id = '90000000-0000-0000-0000-000000000001';"),
      /permission denied/,
    );
    await assert.rejects(
      () => database.exec(`DELETE FROM order_lines WHERE order_id = '${orderId}';`),
      /permission denied|append-only/,
    );
    await assert.rejects(
      () => database.exec(`UPDATE audit_events SET action = 'changed';`),
      /permission denied|append-only/,
    );
    await database.exec("RESET ROLE; SET ROLE rf_migrator;");
    await database.exec("DELETE FROM customers WHERE id = '90000000-0000-0000-0000-000000000001';");
    await database.exec("RESET ROLE;");
  } finally {
    await database.close();
  }
});
