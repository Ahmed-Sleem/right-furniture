/** Exhaustive local schema/transition boundaries for the native Agent A slice. */
import assert from "node:assert/strict";
import test from "node:test";

import { createD1Fixture } from "../support/d1.js";
import type { D1DatabaseLike, SqlValue } from "../../src/parallel/agent-a-d1/binding.js";
import { D1InstaPayRepository } from "../../src/parallel/agent-a-d1/instapay.js";

const NOW = Date.parse("2027-06-01T09:00:00.000Z");
const MAX = Number.MAX_SAFE_INTEGER;
type Db = Awaited<ReturnType<typeof createD1Fixture>>["db"];
type Method = "cod" | "instapay" | "card";
type CorrelationField = "manual_reference" | "merchant_reference" | "provider_order_id" | "provider_intention_id" | "provider_transaction_id";

let sequence = 0;
function id(): string {
  sequence += 1;
  return `80000000-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}
function mobile(sequenceValue: number): string {
  const prefixes = ["10", "11", "12", "15"] as const;
  return `+20${prefixes[(sequenceValue - 1) % prefixes.length]}${String(10_000_000 + sequenceValue).padStart(8, "0")}`;
}
async function run(db: Db, sql: string, values: readonly SqlValue[] = []): Promise<void> {
  await db.prepare(sql).bind(...values).run();
}
async function one(db: Db, sql: string, values: readonly SqlValue[] = []): Promise<Record<string, unknown>> {
  return (await db.prepare(sql).bind(...values).first()) as Record<string, unknown>;
}
async function customer(db: Db, mobileValue = mobile(++sequence)): Promise<string> {
  const customerId = id();
  await run(db, `INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
    VALUES (?, ?, 'Boundary Synthetic', ?, ?);`, [customerId, mobileValue, NOW, NOW]);
  return customerId;
}
interface OrderOptions {
  readonly customerId: string;
  readonly method?: Method;
  readonly paymentState?: string;
  readonly status?: string;
  readonly reference?: string;
  readonly createdAt?: number;
}
async function order(db: Db, options: OrderOptions): Promise<string> {
  const orderId = id();
  const method = options.method ?? "instapay";
  await run(db, `INSERT INTO orders(
    id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
    subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
    revision, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'boundary-v1', 0, 100000, 100000, '{}', '{}', 0, ?, ?);`, [
    orderId, options.reference ?? `RF-BOUNDARY-${sequence}`, options.customerId, options.status ?? "new",
    method, options.paymentState ?? (method === "cod" ? "pay_on_delivery" : method === "card" ? "gateway_initializing" : "awaiting_proof"),
    options.createdAt ?? NOW, options.createdAt ?? NOW,
  ]);
  return orderId;
}
interface AttemptOptions {
  readonly orderId: string;
  readonly method?: Method;
  readonly state?: string;
  readonly amount?: number;
  readonly createdAt?: number;
  readonly references?: Partial<Record<CorrelationField, string | null>>;
}
async function attempt(db: Db, options: AttemptOptions): Promise<string> {
  const attemptId = id();
  const method = options.method ?? "instapay";
  const references = options.references ?? {};
  await run(db, `INSERT INTO payment_attempts(
    id, order_id, method, amount_piastres, currency, state, manual_reference, merchant_reference,
    provider_order_id, provider_intention_id, provider_transaction_id, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'EGP', ?, ?, ?, ?, ?, ?, ?, ?);`, [
    attemptId, options.orderId, method, options.amount ?? 100000,
    options.state ?? (method === "cod" ? "pay_on_delivery" : method === "card" ? "gateway_initializing" : "awaiting_proof"),
    references.manual_reference ?? null, references.merchant_reference ?? null,
    references.provider_order_id ?? null, references.provider_intention_id ?? null, references.provider_transaction_id ?? null,
    options.createdAt ?? NOW, options.createdAt ?? NOW,
  ]);
  return attemptId;
}
async function consultation(db: Db, customerId: string, lifecycle: string, withAppointment = false): Promise<string> {
  const consultationId = id();
  await run(db, `INSERT INTO consultation_requests(
    id, public_reference, customer_id, source, product_context, submitted_contact_snapshot, lifecycle, created_at, updated_at
  ) VALUES (?, ?, ?, 'custom_spaces', '{}', '{}', ?, ?, ?);`, [
    consultationId, `RF-CALL-BOUNDARY-${sequence}`, customerId, lifecycle, NOW, NOW,
  ]);
  if (withAppointment) {
    await run(db, `INSERT INTO consultation_appointments(
      id, consultation_request_id, starts_at, ends_at, state, booked_actor_id, created_at
    ) VALUES (?, ?, ?, ?, 'active', 'staff:boundary', ?);`, [id(), consultationId, NOW + 1000, NOW + 2000, NOW]);
  }
  return consultationId;
}
async function proof(db: Db, attemptId: string, state: "reserved" | "accepted" | "abandoned"): Promise<string> {
  const proofId = id();
  await run(db, `INSERT INTO proof_objects(
    id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, created_at, accepted_at
  ) VALUES (?, ?, ?, 'image/png', 58, 2, 2, ?, ?, ?, ?);`, [
    proofId, attemptId, `proof/boundary-${proofId}`, "a".repeat(64), state, NOW,
    state === "accepted" ? NOW + 1 : null,
  ]);
  return proofId;
}
async function rejects(promise: Promise<unknown>): Promise<void> {
  await assert.rejects(promise);
}

const ORDER_STATUSES = ["new", "contacted", "confirmed", "completed", "cancelled"] as const;
const ORDER_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  new: ["contacted", "cancelled"], contacted: ["confirmed", "cancelled"],
  confirmed: ["completed", "cancelled"], completed: [], cancelled: [],
};
const PAYMENT_STATES: Record<Method, readonly string[]> = {
  cod: ["pay_on_delivery", "paid"],
  instapay: ["awaiting_proof", "proof_reserved", "awaiting_manual_check", "paid", "rejected"],
  card: ["gateway_initializing", "awaiting_gateway", "gateway_unknown", "paid", "failed", "expired", "voided", "refunded"],
};
const PAYMENT_TRANSITIONS: Record<Method, Record<string, readonly string[]>> = {
  cod: { pay_on_delivery: ["paid"], paid: [] },
  instapay: {
    awaiting_proof: ["proof_reserved"], proof_reserved: ["awaiting_proof", "awaiting_manual_check"],
    awaiting_manual_check: ["paid", "rejected"], paid: [], rejected: [],
  },
  card: {
    gateway_initializing: ["awaiting_gateway", "gateway_unknown", "failed"],
    awaiting_gateway: ["paid", "failed", "expired", "voided"], gateway_unknown: ["awaiting_gateway", "failed"],
    paid: ["refunded"], failed: [], expired: [], voided: [], refunded: [],
  },
};

test("native mobile CHECK accepts every supported prefix and rejects malformed or unsupported prefixes in both tables", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    for (const prefix of ["10", "11", "12", "15"] as const) {
      const mobileValue = `+20${prefix}12345678`;
      await customer(db, mobileValue);
      await run(db, `INSERT INTO phone_list_subscribers(
        id, primary_mobile_e164, first_submitted_at, last_submitted_at, source, displayed_copy_version
      ) VALUES (?, ?, ?, ?, 'site_newsletter', 'newsletter_v1');`, [id(), mobileValue, NOW, NOW]);
    }
    const invalid = [
      ...["09", "13", "14", "16", "20", "99"].map((prefix) => `+20${prefix}12345678`),
      "+2010123456", "+201012345678900", "+2010123456A8", "20101234567", "+20١012345678",
    ];
    for (const mobileValue of invalid) {
      const customerId = id();
      await rejects(run(db, `INSERT INTO customers(id, primary_mobile_e164, latest_name, first_activity_at, last_activity_at)
        VALUES (?, ?, 'Invalid Synthetic', ?, ?);`, [customerId, mobileValue, NOW, NOW]));
      await rejects(run(db, `INSERT INTO phone_list_subscribers(
        id, primary_mobile_e164, first_submitted_at, last_submitted_at, source, displayed_copy_version
      ) VALUES (?, ?, ?, ?, 'site_newsletter', 'newsletter_v1');`, [id(), mobileValue, NOW, NOW]));
    }
    assert.equal((await one(db, "SELECT count(*) AS n FROM customers")).n, 4);
    assert.equal((await one(db, "SELECT count(*) AS n FROM phone_list_subscribers")).n, 4);
  } finally { await mf.dispose(); }
});

test("native order lines enforce quantity 1–20 and safe-integer unit-price boundaries", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const orderId = await order(db, { customerId });
    for (const [quantity, unitPrice] of [[1, 0], [20, MAX]] as const) {
      await run(db, `INSERT INTO order_lines(
        id, order_id, product_id, variant_id, product_label, variant_label, unit_price_piastres, quantity, catalog_version, created_at
      ) VALUES (?, ?, ?, 'standard', 'Boundary', 'Standard', ?, ?, 'boundary-v1', ?);`, [
        id(), orderId, `product-${quantity}`, unitPrice, quantity, NOW,
      ]);
    }
    for (const quantity of [0, 21, -1, 1.5]) {
      await rejects(run(db, `INSERT INTO order_lines(
        id, order_id, product_id, variant_id, product_label, variant_label, unit_price_piastres, quantity, catalog_version, created_at
      ) VALUES (?, ?, ?, 'standard', 'Boundary', 'Standard', 1, ?, 'boundary-v1', ?);`, [id(), orderId, `bad-q-${quantity}`, quantity, NOW]));
    }
    for (const unitPrice of [-1, 1.5, MAX + 1]) {
      await rejects(run(db, `INSERT INTO order_lines(
        id, order_id, product_id, variant_id, product_label, variant_label, unit_price_piastres, quantity, catalog_version, created_at
      ) VALUES (?, ?, ?, 'standard', 'Boundary', 'Standard', ?, 1, 'boundary-v1', ?);`, [id(), orderId, `bad-p-${unitPrice}`, unitPrice, NOW]));
    }
    assert.equal((await one(db, "SELECT count(*) AS n FROM order_lines")).n, 2);
  } finally { await mf.dispose(); }
});

test("native correlation identifiers are unique when present and remain nullable without false collisions", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const fields: readonly CorrelationField[] = ["manual_reference", "merchant_reference", "provider_order_id", "provider_intention_id", "provider_transaction_id"];
    for (const field of fields) {
      const firstOrder = await order(db, { customerId });
      await attempt(db, { orderId: firstOrder, references: { [field]: `shared-${field}` } });
      const secondOrder = await order(db, { customerId });
      await rejects(attempt(db, { orderId: secondOrder, references: { [field]: `shared-${field}` } }));
    }
    for (let index = 0; index < 2; index += 1) {
      const orderId = await order(db, { customerId });
      await attempt(db, { orderId, references: Object.fromEntries(fields.map((field) => [field, null])) });
    }
    assert.equal((await one(db, "SELECT count(*) AS n FROM payment_attempts")).n, 7);
  } finally { await mf.dispose(); }
});

test("native concurrent active appointments and payment attempts have exactly one database winner", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const consultationId = await consultation(db, customerId, "follow_up");
    const appointmentResults = await Promise.allSettled([1, 2].map(() => run(db, `INSERT INTO consultation_appointments(
      id, consultation_request_id, starts_at, ends_at, state, booked_actor_id, created_at
    ) VALUES (?, ?, ?, ?, 'active', 'staff:boundary', ?);`, [id(), consultationId, NOW + 1000, NOW + 2000, NOW])));
    assert.equal(appointmentResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(appointmentResults.filter((result) => result.status === "rejected").length, 1);
    assert.equal((await one(db, "SELECT count(*) AS n FROM consultation_appointments WHERE state = 'active'")).n, 1);

    const orderId = await order(db, { customerId });
    const attemptResults = await Promise.allSettled([1, 2].map(() => attempt(db, { orderId })));
    assert.equal(attemptResults.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(attemptResults.filter((result) => result.status === "rejected").length, 1);
    assert.equal((await one(db, "SELECT count(*) AS n FROM payment_attempts WHERE order_id = ?", [orderId])).n, 1);
  } finally { await mf.dispose(); }
});

test("native order status and payment state transitions match the complete legal matrices", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    for (const source of ORDER_STATUSES) {
      for (const target of ORDER_STATUSES) {
        const orderId = await order(db, { customerId, status: source });
        const legal = source === target || ORDER_STATUS_TRANSITIONS[source]?.includes(target);
        if (legal) {
          await run(db, "UPDATE orders SET status = ? WHERE id = ?;", [target, orderId]);
          assert.equal((await one(db, "SELECT status FROM orders WHERE id = ?", [orderId])).status, target);
        } else {
          await rejects(run(db, "UPDATE orders SET status = ? WHERE id = ?;", [target, orderId]));
          assert.equal((await one(db, "SELECT status FROM orders WHERE id = ?", [orderId])).status, source);
        }
      }
    }
    for (const method of ["cod", "instapay", "card"] as const) {
      for (const source of PAYMENT_STATES[method]) {
        for (const target of PAYMENT_STATES[method]) {
          const orderId = await order(db, { customerId, method, paymentState: source });
          const attemptId = await attempt(db, { orderId, method, state: source });
          const legal = source === target || PAYMENT_TRANSITIONS[method][source]?.includes(target);
          if (legal) {
            await run(db, "UPDATE orders SET payment_state = ? WHERE id = ?;", [target, orderId]);
            await run(db, "UPDATE payment_attempts SET state = ? WHERE id = ?;", [target, attemptId]);
            assert.equal((await one(db, "SELECT payment_state FROM orders WHERE id = ?", [orderId])).payment_state, target);
            assert.equal((await one(db, "SELECT state FROM payment_attempts WHERE id = ?", [attemptId])).state, target);
          } else {
            await rejects(run(db, "UPDATE orders SET payment_state = ? WHERE id = ?;", [target, orderId]));
            await rejects(run(db, "UPDATE payment_attempts SET state = ? WHERE id = ?;", [target, attemptId]));
            assert.equal((await one(db, "SELECT payment_state FROM orders WHERE id = ?", [orderId])).payment_state, source);
            assert.equal((await one(db, "SELECT state FROM payment_attempts WHERE id = ?", [attemptId])).state, source);
          }
        }
      }
    }
    const allPaymentStates = [...new Set(Object.values(PAYMENT_STATES).flat())];
    for (const method of ["cod", "instapay", "card"] as const) {
      for (const source of PAYMENT_STATES[method]) {
        for (const target of allPaymentStates) {
          if (PAYMENT_STATES[method].includes(target)) continue;
          const orderId = await order(db, { customerId, method, paymentState: source });
          const attemptId = await attempt(db, { orderId, method, state: source });
          await rejects(run(db, "UPDATE orders SET payment_state = ? WHERE id = ?;", [target, orderId]));
          await rejects(run(db, "UPDATE payment_attempts SET state = ? WHERE id = ?;", [target, attemptId]));
          assert.equal((await one(db, "SELECT payment_state FROM orders WHERE id = ?", [orderId])).payment_state, source);
          assert.equal((await one(db, "SELECT state FROM payment_attempts WHERE id = ?", [attemptId])).state, source);
        }
      }
    }
    const immutableOrder = await order(db, { customerId, method: "cod" });
    const immutableAttempt = await attempt(db, { orderId: immutableOrder, method: "cod" });
    await rejects(run(db, "UPDATE payment_attempts SET method = 'card' WHERE id = ?;", [immutableAttempt]));
    await rejects(run(db, "UPDATE orders SET payment_method = 'card' WHERE id = ?;", [immutableOrder]));
  } finally { await mf.dispose(); }
});

test("native consultation lifecycle and proof transitions cover every state pair", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const lifecycles = ["requested", "contacting", "follow_up", "booked", "completed", "closed_won", "closed_lost"] as const;
    const legalConsultation: Record<string, readonly string[]> = {
      requested: ["contacting", "closed_lost"], contacting: ["follow_up", "closed_lost"],
      follow_up: ["contacting", "booked", "closed_lost"], booked: ["follow_up", "completed"],
      completed: ["closed_won", "closed_lost"], closed_won: [], closed_lost: [],
    };
    for (const source of lifecycles) {
      for (const target of lifecycles) {
        const consultationId = await consultation(db, customerId, source, true);
        const legal = source === target || legalConsultation[source]?.includes(target);
        if (legal) {
          await run(db, "UPDATE consultation_requests SET lifecycle = ? WHERE id = ?;", [target, consultationId]);
          assert.equal((await one(db, "SELECT lifecycle FROM consultation_requests WHERE id = ?", [consultationId])).lifecycle, target);
        } else {
          await rejects(run(db, "UPDATE consultation_requests SET lifecycle = ? WHERE id = ?;", [target, consultationId]));
          assert.equal((await one(db, "SELECT lifecycle FROM consultation_requests WHERE id = ?", [consultationId])).lifecycle, source);
        }
      }
    }

    const proofStates = ["reserved", "accepted", "abandoned"] as const;
    for (const source of proofStates) {
      for (const target of proofStates) {
        const orderId = await order(db, { customerId, paymentState: "proof_reserved" });
        const attemptId = await attempt(db, { orderId, state: "proof_reserved" });
        const proofId = await proof(db, attemptId, source);
        const legal = source === "reserved" && (target === "reserved" || target === "accepted" || target === "abandoned")
          || source === "abandoned" && target === "abandoned";
        if (legal) {
          await run(db, "UPDATE proof_objects SET state = ?, accepted_at = ? WHERE id = ?;", [target, target === "accepted" ? NOW + 2 : null, proofId]);
          assert.equal((await one(db, "SELECT state FROM proof_objects WHERE id = ?", [proofId])).state, target);
        } else {
          await rejects(run(db, "UPDATE proof_objects SET state = ?, accepted_at = ? WHERE id = ?;", [target, target === "accepted" ? NOW + 2 : null, proofId]));
          assert.equal((await one(db, "SELECT state FROM proof_objects WHERE id = ?", [proofId])).state, source);
        }
      }
    }
    const acceptedOrder = await order(db, { customerId, paymentState: "proof_reserved" });
    const acceptedAttempt = await attempt(db, { orderId: acceptedOrder, state: "proof_reserved" });
    const acceptedProof = await proof(db, acceptedAttempt, "accepted");
    await rejects(run(db, "UPDATE proof_objects SET byte_size = 59 WHERE id = ?;", [acceptedProof]));
    await rejects(run(db, "DELETE FROM proof_objects WHERE id = ?;", [acceptedProof]));
  } finally { await mf.dispose(); }
});

test("native consultation snapshots, manual instructions, and callback history reject direct drift", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const consultationId = await consultation(db, customerId, "requested");
    for (const column of ["public_reference", "customer_id", "source", "product_context", "submitted_contact_snapshot"]) {
      const value = column === "customer_id" ? id() : column === "source" ? "other_source" : column === "product_context" || column === "submitted_contact_snapshot" ? '{"changed":true}' : "RF-CHANGED";
      await rejects(run(db, `UPDATE consultation_requests SET ${column} = ? WHERE id = ?;`, [value, consultationId]));
    }

    const instructionOrder = await order(db, { customerId });
    const instructionAttempt = await attempt(db, { orderId: instructionOrder });
    await rejects(run(db, "UPDATE payment_attempts SET manual_instructions_snapshot = '{}' WHERE id = ?;", [instructionAttempt]));
    await run(db, `UPDATE payment_attempts SET capability_version = 1, capability_expires_at = ?, manual_instructions_snapshot = '{}'
      WHERE id = ?;`, [NOW + 60_000, instructionAttempt]);
    await rejects(run(db, "UPDATE payment_attempts SET manual_instructions_snapshot = '{\"changed\":true}' WHERE id = ?;", [instructionAttempt]));

    const cardOrder = await order(db, { customerId, method: "card" });
    const cardAttempt = await attempt(db, { orderId: cardOrder, method: "card" });
    const callbackId = id();
    await run(db, `INSERT INTO payment_provider_callbacks(
      id, provider, provider_event_id, payment_attempt_id, payload_digest, hmac_verified, decision_code, created_at
    ) VALUES (?, 'paymob', ?, ?, ?, 1, 'pending', ?);`, [callbackId, `event-${callbackId}`, cardAttempt, "b".repeat(64), NOW]);
    await rejects(run(db, "UPDATE payment_provider_callbacks SET decision_code = 'paid' WHERE id = ?;", [callbackId]));
    await rejects(run(db, "DELETE FROM payment_provider_callbacks WHERE id = ?;", [callbackId]));

    // INSERT reaches the CHECK directly; an UPDATE could instead be stopped by the claim guard.
    for (const [method, snapshot] of [["card", "{}"], ["instapay", "[]"], ["instapay", "not-json"]] as const) {
      const invalidOrder = await order(db, { customerId, method });
      await rejects(run(db, `INSERT INTO payment_attempts(
        id, order_id, method, amount_piastres, state, manual_instructions_snapshot, created_at, updated_at
      ) VALUES (?, ?, ?, 100000, ?, ?, ?, ?);`, [
        id(), invalidOrder, method, method === "card" ? "gateway_initializing" : "awaiting_proof", snapshot, NOW, NOW,
      ]));
    }
  } finally { await mf.dispose(); }
});

test("native P6 review queue uses its indexes and bounded keyset pages without duplicates", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const customerId = await customer(db);
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const orderId = await order(db, { customerId, createdAt: NOW });
      ids.push(await attempt(db, { orderId, createdAt: NOW }));
    }
    const plan = await db.prepare(`EXPLAIN QUERY PLAN
      SELECT a.id FROM payment_attempts a JOIN orders o ON o.id = a.order_id
      WHERE a.method = 'instapay' AND o.payment_method = 'instapay' AND a.state = ?
      ORDER BY a.created_at DESC, a.id DESC LIMIT ?;`).bind("awaiting_proof", 6).all<{ detail: string }>();
    assert.ok(plan.results?.some((row) => row.detail.includes("payment_attempts_instapay_state_queue_idx")), JSON.stringify(plan.results));

    const repo = new D1InstaPayRepository(db, { now: () => NOW });
    const first = await repo.listReviewAttempts({ state: "all", limit: 2 });
    assert.equal(first.items.length, 2);
    assert.ok(first.nextCursor);
    const second = await repo.listReviewAttempts({ state: "all", limit: 2, cursor: first.nextCursor });
    assert.equal(second.items.length, 2);
    assert.ok(second.nextCursor);
    const third = await repo.listReviewAttempts({ state: "all", limit: 2, cursor: second.nextCursor });
    assert.equal(third.items.length, 1);
    assert.equal(third.nextCursor, undefined);
    const allIds = [...first.items, ...second.items, ...third.items].map((item) => item.attemptId);
    assert.equal(new Set(allIds).size, 5);
    assert.deepEqual(new Set(allIds), new Set(ids));
    await rejects(repo.listReviewAttempts({ state: "all", limit: 2, cursor: "not-a-cursor" }));
  } finally { await mf.dispose(); }
});
