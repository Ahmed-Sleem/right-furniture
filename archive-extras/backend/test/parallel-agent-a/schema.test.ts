/** Direct real-D1 schema, invariant, and migration-boundary tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import type { SqlValue } from "../../src/parallel/agent-a-d1/binding.js";

const NOW = Date.parse("2027-06-01T09:00:00.000Z");
type Db = Awaited<ReturnType<typeof createD1Fixture>>["db"];

async function run(db: Db, sql: string, values: readonly SqlValue[] = []): Promise<void> {
  await db.prepare(sql).bind(...values).run();
}
function id(sequence: number): string {
  return `80000000-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}
async function scalar(db: Db, sql: string, values: readonly SqlValue[] = []): Promise<Record<string, unknown>> {
  return (await db.prepare(sql).bind(...values).first()) as Record<string, unknown>;
}

interface CoreSeed {
  readonly customerId: string;
  readonly orderId: string;
  readonly attemptId: string;
  readonly lineId: string;
  readonly eventId: string;
  readonly auditId: string;
  readonly claimId: string;
  readonly reference: string;
}
async function seedCore(db: Db, proofReserved = false): Promise<CoreSeed> {
  const customerId = id(1), orderId = id(2), attemptId = id(3), lineId = id(4), eventId = id(5), auditId = id(6), claimId = id(7);
  const reference = "RF-ORDER-SCHEMA00000001";
  await run(db, `INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
    VALUES (?, '+201012345678', 'Schema Synthetic', ?, ?);`, [customerId, NOW, NOW]);
  await run(db, `INSERT INTO orders(
    id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
    subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
    revision, created_at, updated_at
  ) VALUES (?, ?, ?, 'new', 'instapay', ?, 'schema-v1', 3490000, 100000, 3590000, '{}', '{}', ?, ?, ?);`,
  [orderId, reference, customerId, proofReserved ? "proof_reserved" : "awaiting_proof", proofReserved ? 1 : 0, NOW, NOW]);
  await run(db, `INSERT INTO order_lines(
    id, order_id, product_id, variant_id, product_label, variant_label, unit_price_piastres, quantity, catalog_version, created_at
  ) VALUES (?, ?, 'sofa', 'standard', 'Sofa', 'Standard', 3490000, 1, 'schema-v1', ?);`, [lineId, orderId, NOW]);
  await run(db, `INSERT INTO payment_attempts(
    id, order_id, method, amount_piastres, currency, state, manual_reference, capability_version,
    capability_expires_at, capability_consumed_at, created_at, updated_at
  ) VALUES (?, ?, 'instapay', 3590000, 'EGP', ?, 'RF-SCHEMA-CODE1', ?, ?, ?, ?, ?);`,
  [attemptId, orderId, proofReserved ? "proof_reserved" : "awaiting_proof", proofReserved ? 1 : 0,
    proofReserved ? NOW + 60_000 : null, proofReserved ? NOW : null, NOW, NOW]);
  await run(db, `INSERT INTO order_events(id, order_id, event_type, request_id, created_at)
    VALUES (?, ?, 'order_requested', 'rf_schema_request_0001', ?);`, [eventId, orderId, NOW]);
  await run(db, `INSERT INTO audit_events(id, action, entity_type, entity_id, request_id, created_at)
    VALUES (?, 'order_requested', 'order', ?, 'rf_schema_request_0001', ?);`, [auditId, orderId, NOW]);
  await run(db, `INSERT INTO idempotency_keys(
    id, scope, route, idempotency_key, request_fingerprint, safe_response_reference, expires_at, created_at
  ) VALUES (?, 'schema', 'schema', 'schema-key-0000000000000000000000000000', 'schema-fingerprint', ?, ?, ?);`,
  [claimId, reference, NOW + 60_000, NOW]);
  return { customerId, orderId, attemptId, lineId, eventId, auditId, claimId, reference };
}

test("native migrations enforce core identities, money, state, uniqueness, and A1-only storage", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedCore(db);
    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
    assert.equal(tables.results?.some((row) => row.name.startsWith("telegram")), false);
    const proofColumns = await db.prepare("PRAGMA table_info(proof_objects)").all<{ name: string }>();
    assert.equal(proofColumns.results?.some((row) => ["bytes", "data", "content", "filename", "original_filename"].includes(row.name)), false);
    const callbackColumns = await db.prepare("PRAGMA table_info(payment_provider_callbacks)").all<{ name: string }>();
    assert.equal(callbackColumns.results?.some((row) => row.name === "raw_payload" || row.name === "source_data"), false);
    const indexes = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all<{ name: string }>();
    for (const name of ["payment_attempts_one_attempt_per_order", "payment_attempts_instapay_state_queue_idx",
      "payment_attempts_instapay_queue_idx", "proof_objects_reconciliation_due_idx", "orders_analytics_created_at_covering_idx"]) {
      assert.ok(indexes.results?.some((row) => row.name === name), name);
    }
    await assert.rejects(run(db, `INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
      VALUES (?, 'not-a-mobile', 'Bad', ?, ?);`, [id(100), NOW, NOW]));
    await assert.rejects(run(db, `INSERT INTO orders(
      id, public_reference, customer_id, payment_method, payment_state, catalog_version, subtotal_piastres,
      delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, created_at, updated_at
    ) VALUES (?, 'RF-ORDER-BADTOTAL1', ?, 'cod', 'pay_on_delivery', 'schema-v1', 1, 100000, 1, '{}', '{}', ?, ?);`,
    [id(101), seed.customerId, NOW, NOW]));
    await assert.rejects(run(db, `INSERT INTO orders(
      id, public_reference, customer_id, payment_method, payment_state, catalog_version, subtotal_piastres,
      delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot, created_at, updated_at
    ) VALUES (?, 'RF-ORDER-BADSTATE1', ?, 'card', 'awaiting_proof', 'schema-v1', 1, 100000, 100001, '{}', '{}', ?, ?);`,
    [id(102), seed.customerId, NOW, NOW]));
    await assert.rejects(run(db, `INSERT INTO payment_attempts(
      id, order_id, method, amount_piastres, state, created_at, updated_at
    ) VALUES (?, ?, 'instapay', 3590000, 'awaiting_proof', ?, ?);`, [id(103), seed.orderId, NOW, NOW]));
    await assert.rejects(run(db, `INSERT INTO proof_objects(
      id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, created_at
    ) VALUES (?, ?, 'proof/bad-metadata-0001', 'image/png', 0, 2, 2, ?, 'reserved', ?);`,
    [id(104), seed.attemptId, "a".repeat(64), NOW]));
    await assert.rejects(run(db, `INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
      VALUES (?, '+201512345678', 'Bad Integer', 9007199254740992, ?);`, [id(105), NOW]));
    await assert.rejects(run(db, "UPDATE orders SET created_at = -1 WHERE id = ?;", [seed.orderId]));
  } finally { await mf.dispose(); }
});

test("native triggers preserve append-only history, immutable snapshots, and legal transitions", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedCore(db);
    await assert.rejects(run(db, "UPDATE orders SET contact_snapshot = '{\"changed\":true}' WHERE id = ?;", [seed.orderId]));
    await assert.rejects(run(db, "UPDATE orders SET status = 'confirmed' WHERE id = ?;", [seed.orderId]));
    await assert.rejects(run(db, "UPDATE order_lines SET quantity = 2 WHERE id = ?;", [seed.lineId]));
    await assert.rejects(run(db, "DELETE FROM order_lines WHERE id = ?;", [seed.lineId]));
    await assert.rejects(run(db, "UPDATE order_events SET safe_note = 'changed' WHERE id = ?;", [seed.eventId]));
    await assert.rejects(run(db, "DELETE FROM order_events WHERE id = ?;", [seed.eventId]));
    await assert.rejects(run(db, "UPDATE audit_events SET action = 'changed' WHERE id = ?;", [seed.auditId]));
    await assert.rejects(run(db, "DELETE FROM audit_events WHERE id = ?;", [seed.auditId]));
    await assert.rejects(run(db, "UPDATE idempotency_keys SET safe_response_reference = NULL WHERE id = ?;", [seed.claimId]));
    await assert.rejects(run(db, "DELETE FROM idempotency_keys WHERE id = ?;", [seed.claimId]));
    await assert.rejects(run(db, "UPDATE payment_attempts SET manual_reference = NULL WHERE id = ?;", [seed.attemptId]));
    await assert.rejects(run(db, "UPDATE payment_attempts SET receipt_delivery_mode = 'telegram' WHERE id = ?;", [seed.attemptId]));
    await run(db, "UPDATE payment_attempts SET provider_order_id = 'provider-schema-1' WHERE id = ?;", [seed.attemptId]);
    await assert.rejects(run(db, "UPDATE payment_attempts SET provider_order_id = 'provider-schema-2' WHERE id = ?;", [seed.attemptId]));

    await run(db, `INSERT INTO consultation_requests(
      id, public_reference, customer_id, source, product_context, submitted_contact_snapshot, created_at, updated_at
    ) VALUES (?, 'RF-CALL-SCHEMA00000001', ?, 'custom_spaces', '{}', '{}', ?, ?);`,
    [id(20), seed.customerId, NOW, NOW]);
    await assert.rejects(run(db, "UPDATE consultation_requests SET revision = 9007199254740992 WHERE id = ?;", [id(20)]));
    await assert.rejects(run(db, "UPDATE consultation_requests SET lifecycle = 'booked' WHERE id = ?;", [id(20)]));
    await run(db, "UPDATE consultation_requests SET lifecycle = 'contacting' WHERE id = ?;", [id(20)]);
    await assert.rejects(run(db, "UPDATE consultation_requests SET lifecycle = 'booked' WHERE id = ?;", [id(20)]));
    await run(db, "UPDATE consultation_requests SET lifecycle = 'follow_up' WHERE id = ?;", [id(20)]);
    await run(db, `INSERT INTO consultation_appointments(
      id, consultation_request_id, starts_at, ends_at, booked_actor_id, created_at
    ) VALUES (?, ?, ?, ?, 'staff:schema', ?);`, [id(21), id(20), NOW + 1000, NOW + 2000, NOW]);
    await run(db, "UPDATE consultation_requests SET lifecycle = 'booked' WHERE id = ?;", [id(20)]);
    await assert.rejects(run(db, `INSERT INTO consultation_appointments(
      id, consultation_request_id, starts_at, booked_actor_id, created_at
    ) VALUES (?, ?, ?, 'staff:schema', ?);`, [id(22), id(20), NOW + 3000, NOW]));
    await assert.rejects(run(db, "UPDATE consultation_requests SET lifecycle = 'requested' WHERE id = ?;", [id(20)]));

    await run(db, `INSERT INTO phone_list_subscribers(
      id, primary_mobile_e164, first_submitted_at, last_submitted_at, source, displayed_copy_version
    ) VALUES (?, '+201112345678', ?, ?, 'site_newsletter', 'newsletter_v1');`, [id(30), NOW, NOW]);
    await assert.rejects(run(db, "UPDATE phone_list_subscribers SET submit_count = 3 WHERE id = ?;", [id(30)]));
    await assert.rejects(run(db, "UPDATE phone_list_subscribers SET primary_mobile_e164 = '+201212345678' WHERE id = ?;", [id(30)]));
  } finally { await mf.dispose(); }
});

test("native proof reconciliation admission is bounded, monotonic, and metadata-only", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedCore(db, true);
    const proofId = id(40);
    await run(db, `INSERT INTO proof_objects(
      id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, created_at
    ) VALUES (?, ?, 'proof/schema-reserved-0001', 'image/png', 58, 2, 2, ?, 'reserved', ?);`,
    [proofId, seed.attemptId, "a".repeat(64), NOW]);
    await run(db, "UPDATE proof_objects SET reconciliation_after = ? WHERE id = ?;", [NOW + 1000, proofId]);
    await assert.rejects(run(db, "UPDATE proof_objects SET reconciliation_after = ? WHERE id = ?;", [NOW + 500, proofId]));
    await assert.rejects(run(db, "UPDATE proof_objects SET reconciliation_after = NULL WHERE id = ?;", [proofId]));
    await assert.rejects(run(db, "UPDATE proof_objects SET byte_size = 59 WHERE id = ?;", [proofId]));
    await assert.rejects(run(db, `INSERT INTO proof_objects(
      id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state,
      reconciliation_after, created_at
    ) VALUES (?, ?, 'proof/schema-negative-0001', 'image/png', 58, 2, 2, ?, 'reserved', -1, ?);`,
    [id(41), seed.attemptId, "b".repeat(64), NOW]));
    await run(db, "UPDATE proof_objects SET state = 'accepted', accepted_at = ? WHERE id = ?;", [NOW + 2000, proofId]);
    await assert.rejects(run(db, "UPDATE proof_objects SET state = 'abandoned' WHERE id = ?;", [proofId]));
    await assert.rejects(run(db, "DELETE FROM proof_objects WHERE id = ?;", [proofId]));
    assert.equal((await scalar(db, "SELECT state FROM proof_objects WHERE id = ?;", [proofId])).state, "accepted");
  } finally { await mf.dispose(); }
});
