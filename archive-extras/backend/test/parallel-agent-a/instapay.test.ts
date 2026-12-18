/** Real local Miniflare/D1 tests for native Agent A P6 metadata commands. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { D1InstaPayRepository } from "../../src/parallel/agent-a-d1/instapay.js";
import type { D1DatabaseLike } from "../../src/parallel/agent-a-d1/binding.js";
import type { P6ProofMetadata } from "../../src/workflows/p6-image.js";

const NOW = Date.parse("2027-04-15T09:00:00.000Z");
const TOTAL = 3_590_000;
const CODE = "RF-23456789ABCD";
const CONTEXT = { actorId: "staff:synthetic", requestId: `rf_${"r".repeat(32)}` };
const METADATA: P6ProofMetadata = {
  mediaType: "image/png", byteSize: 58, width: 2, height: 2, checksumSha256: "a".repeat(64),
};

function uuid(sequence: number): string {
  return `30000000-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
}
function mobile(sequence: number): string {
  const prefixes = ["10", "11", "12", "15"] as const;
  return `+20${prefixes[(sequence - 1) % prefixes.length]}${String(10_000_000 + sequence).padStart(8, "0")}`;
}
function reference(sequence: number): string {
  return `RF-ORDER-${String(sequence).padStart(20, "0")}`;
}
function key(seed: string): string {
  return `p6-native-${seed}-${"k".repeat(32)}`;
}
function sequenceFactory(): () => string {
  let sequence = 1_000;
  return () => `40000000-0000-7000-8000-${String(++sequence).padStart(12, "0")}`;
}
function objectKeyFactory(): () => string {
  let sequence = 0;
  return () => `proof/${String(++sequence).padStart(64, "0")}`;
}
function repository(db: D1DatabaseLike, now: () => number = () => NOW) {
  return new D1InstaPayRepository(db, { now, idFactory: sequenceFactory(), objectKeyFactory: objectKeyFactory() });
}

async function seedAttempt(
  db: D1DatabaseLike,
  sequence: number,
  options: { readonly code?: string | null; readonly createdAt?: number } = {},
): Promise<{ attemptId: string; orderId: string; reference: string; code: string | null }> {
  const attemptId = uuid(100 + sequence);
  const orderId = uuid(200 + sequence);
  const customerId = uuid(300 + sequence);
  const orderReference = reference(sequence);
  const code = options.code === undefined ? CODE : options.code;
  const createdAt = options.createdAt ?? NOW;
  await db.prepare(`INSERT INTO customers(
    id, primary_mobile_e164, latest_name, latest_email, first_activity_at, last_activity_at
  ) VALUES (?, ?, 'Synthetic Customer', NULL, ?, ?);`).bind(customerId, mobile(sequence), createdAt, createdAt).run();
  await db.prepare(`INSERT INTO orders(
    id, public_reference, customer_id, status, payment_method, payment_state, catalog_version,
    subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot,
    revision, created_at, updated_at
  ) VALUES (?, ?, ?, 'new', 'instapay', 'awaiting_proof', 'native-catalog-v1',
    3490000, 100000, ?, '{}', '{}', 0, ?, ?);`).bind(
    orderId, orderReference, customerId, TOTAL, createdAt, createdAt,
  ).run();
  await db.prepare(`INSERT INTO payment_attempts(
    id, order_id, method, amount_piastres, currency, state, manual_reference, created_at, updated_at
  ) VALUES (?, ?, 'instapay', ?, 'EGP', 'awaiting_proof', ?, ?, ?);`).bind(
    attemptId, orderId, TOTAL, code, createdAt, createdAt,
  ).run();
  return { attemptId, orderId, reference: orderReference, code };
}

async function counts(db: D1DatabaseLike): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of ["orders", "payment_attempts", "proof_objects", "order_events", "audit_events", "idempotency_keys"]) {
    const rows = await db.prepare(`SELECT count(*) AS n FROM ${table}`).all<{ n: number }>();
    result[table] = Number(rows.results?.[0]?.n);
  }
  return result;
}

test("native D1 P6 reservation replay, accepted metadata, and exact staff confirmation are atomic", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 1);
    const repo = repository(db);
    const expiresAt = new Date(NOW + 3_600_000).toISOString();
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, expiresAt);
    assert.equal(claims.capabilityVersion, 1);
    await assert.rejects(() => repo.reserveProof(claims, METADATA, null as never), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    const submission = { orderReference: seed.reference, idempotencyKey: key("reserve-one") };
    const first = await repo.reserveProof(claims, METADATA, submission);
    assert.equal(first.submission, "fresh");
    assert.equal(first.attemptId, seed.attemptId);
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(seed.orderId).first())!.revision, 1);
    assert.equal((await db.prepare("SELECT capability_version FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.capability_version, 2);
    const replay = await repo.reserveProof(claims, METADATA, submission);
    assert.equal(replay.submission, "reserved");
    assert.equal(replay.proofId, first.proofId);
    assert.equal(replay.objectKey, first.objectKey);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM proof_objects").first())!.n, 1);
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(seed.orderId).first())!.revision, 1);
    await assert.rejects(
      () => repo.reserveProof(claims, { ...METADATA, byteSize: 59 }, submission),
      (error: unknown) => (error as { code?: string }).code === "idempotency_conflict",
    );
    await assert.rejects(
      () => repo.finalizeProof(first.proofId, { ...METADATA, width: 3 }),
      (error: unknown) => (error as { code?: string }).code === "object_mismatch",
    );
    await repo.finalizeProof(first.proofId, METADATA);
    const acceptanceAudit = await db.prepare(`SELECT safe_metadata FROM audit_events
      WHERE entity_type = 'payment_attempt' AND entity_id = ? AND action = 'instapay_proof_accepted'`).bind(seed.attemptId).first<{ safe_metadata: string }>();
    assert.ok(acceptanceAudit);
    assert.deepEqual(JSON.parse(acceptanceAudit.safe_metadata), {
      proof_state: "accepted", payment_state: "awaiting_manual_check",
    });
    let review = await repo.getReviewAttempt(seed.attemptId);
    assert.equal(review.paymentState, "awaiting_manual_check");
    assert.equal(review.hasProof, true);
    assert.equal(review.canConfirm, true);
    assert.equal(review.revision, 2);
    const acceptedReplay = await repo.reserveProof(claims, METADATA, submission);
    assert.equal(acceptedReplay.submission, "accepted");
    assert.equal(acceptedReplay.proofId, first.proofId);
    assert.equal((await repo.getReviewAttempt(seed.attemptId)).revision, 2);
    for (const body of [
      { externalMatchConfirmed: false, transferCode: CODE, amountPiastres: TOTAL },
      { externalMatchConfirmed: true, transferCode: "RF-99999999ZZZZ", amountPiastres: TOTAL },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: TOTAL - 1 },
    ]) {
      await assert.rejects(
        () => repo.confirmInstapay(seed.attemptId, review.revision, body, CONTEXT),
        (error: unknown) => ["invalid_submission", "invalid_transition"].includes((error as { code?: string }).code ?? ""),
      );
    }
    await assert.rejects(() => repo.confirmInstapay(seed.attemptId, review.revision, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    const confirmed = await repo.confirmInstapay(seed.attemptId, review.revision, {
      externalMatchConfirmed: true, transferCode: CODE, amountPiastres: TOTAL,
    }, CONTEXT);
    assert.deepEqual(confirmed, { paymentState: "paid", revision: 3 });
    review = await repo.getReviewAttempt(seed.attemptId);
    assert.equal(review.paymentState, "paid");
    assert.equal(review.orderStatus, "new");
    assert.equal(review.hasProof, true);
    assert.equal(review.canConfirm, false);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "paid");
    const privateMetadata = await repo.getPrivateProof(seed.attemptId);
    assert.equal(privateMetadata.attemptId, seed.attemptId);
    assert.equal("bytes" in privateMetadata, false);
    assert.equal("objectKey" in privateMetadata, false);
    assert.equal("url" in privateMetadata, false);
    assert.equal("capability" in privateMetadata, false);
    const paidPage = await repo.listReviewAttempts({ state: "paid", code: CODE, limit: 20 });
    assert.equal(paidPage.items.length, 1);
    assert.equal(paidPage.items[0]!.attemptId, seed.attemptId);
    assert.equal((await repo.listReviewAttempts({ state: "awaiting_manual_check", limit: 20 })).items.length, 0);
    const beforePaidReplay = await counts(db);
    const paidReplay = await repo.reserveProof(claims, METADATA, submission);
    assert.equal(paidReplay.submission, "accepted");
    assert.equal(paidReplay.proofId, first.proofId);
    assert.deepEqual(await counts(db), beforePaidReplay);
    assert.equal((await counts(db)).proof_objects, 1);
  } finally {
    await mf.dispose();
  }
});

test("native D1 P6 rejection retains accepted evidence and abandonment is replay-safe", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const rejectedSeed = await seedAttempt(db, 2, { code: "RF-REJECT+CODE/1" });
    const repo = repository(db);
    const rejectedClaims = await repo.prepareCapability(rejectedSeed.attemptId, rejectedSeed.reference, new Date(NOW + 60_000).toISOString());
    const rejectedReservation = await repo.reserveProof(rejectedClaims, METADATA);
    await repo.finalizeProof(rejectedReservation.proofId, METADATA);
    const beforeReject = await repo.getReviewAttempt(rejectedSeed.attemptId);
    const rejected = await repo.rejectInstapay(rejectedSeed.attemptId, beforeReject.revision, "Synthetic unmatched transfer", CONTEXT);
    assert.equal(rejected.paymentState, "rejected");
    const rejectedReview = await repo.getReviewAttempt(rejectedSeed.attemptId);
    assert.equal(rejectedReview.paymentState, "rejected");
    assert.equal(rejectedReview.orderStatus, "new");
    assert.equal(rejectedReview.hasProof, true);
    assert.equal((await repo.getPrivateProof(rejectedSeed.attemptId)).attemptId, rejectedSeed.attemptId);

    const abandonedSeed = await seedAttempt(db, 3);
    const abandonedClaims = await repo.prepareCapability(abandonedSeed.attemptId, abandonedSeed.reference, new Date(NOW + 60_000).toISOString());
    const abandonedSubmission = { orderReference: abandonedSeed.reference, idempotencyKey: key("abandon") };
    const abandonedReservation = await repo.reserveProof(abandonedClaims, METADATA, abandonedSubmission);
    await repo.abandonProof(abandonedReservation.proofId);
    assert.equal((await repo.getReviewAttempt(abandonedSeed.attemptId)).paymentState, "awaiting_proof");
    assert.equal((await db.prepare("SELECT state FROM proof_objects WHERE id = ?").bind(abandonedReservation.proofId).first())!.state, "abandoned");
    await assert.rejects(
      () => repo.reserveProof(abandonedClaims, METADATA, abandonedSubmission),
      (error: unknown) => (error as { code?: string }).code === "capability_used",
    );
  } finally {
    await mf.dispose();
  }
});

test("native D1 P6 induced mid-batch failure rolls back every reservation write", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 4);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    await db.prepare(`CREATE TRIGGER injected_proof_event_failure
      BEFORE INSERT ON order_events FOR EACH ROW WHEN NEW.event_type = 'instapay_proof_reserved'
      BEGIN SELECT RAISE(ABORT, 'injected proof event failure'); END;`).run();
    const before = await counts(db);
    await assert.rejects(() => repo.reserveProof(claims, METADATA, {
      orderReference: seed.reference, idempotencyKey: key("fault"),
    }));
    assert.deepEqual(await counts(db), before);
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(seed.orderId).first())!.revision, 0);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "awaiting_proof");
    await db.prepare("DROP TRIGGER injected_proof_event_failure").run();
  } finally {
    await mf.dispose();
  }
});

test("native D1 P6 retry admission is bounded and does not mutate payment state", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 5);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 1_000).toISOString());
    await repo.reserveProof(claims, METADATA);
    const later = NOW + 1_000_000;
    const laterRepo = repository(db, () => later);
    const claimed = await laterRepo.claimReservedProof();
    assert.equal(claimed?.attemptId, seed.attemptId);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "proof_reserved");
    assert.equal((await db.prepare("SELECT reconciliation_after FROM proof_objects WHERE payment_attempt_id = ?").bind(seed.attemptId).first())!.reconciliation_after, later + 900_000);
    assert.equal(await laterRepo.claimReservedProof(), undefined);
    assert.equal((await laterRepo.listReservedProofs(10)).length, 1);
    assert.equal((await laterRepo.getReviewAttempt(seed.attemptId)).paymentState, "proof_reserved");
  } finally {
    await mf.dispose();
  }
});


test("native D1 P6 revision predicates roll back stale reservation and proof transitions", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 7);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    await db.prepare("UPDATE orders SET revision = ? WHERE id = ?").bind(Number.MAX_SAFE_INTEGER, seed.orderId).run();
    await assert.rejects(() => repo.reserveProof(claims, METADATA), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "awaiting_proof");
    assert.equal((await db.prepare("SELECT count(*) AS n FROM proof_objects").first())!.n, 0);
    await db.prepare("UPDATE orders SET revision = 0 WHERE id = ?").bind(seed.orderId).run();
    let armRace = false;
    let sequence = 5000;
    const nativeDb = db as unknown as D1DatabaseLike;
    const racingDb: D1DatabaseLike = {
      prepare: (sql) => db.prepare(sql),
      batch: async (statements) => {
        if (armRace) {
          armRace = false;
          await db.prepare("UPDATE orders SET revision = revision + 1 WHERE id = ?").bind(seed.orderId).run();
        }
        return await nativeDb.batch(statements);
      },
    };
    const racingRepo = new D1InstaPayRepository(racingDb, {
      now: () => NOW,
      idFactory: () => `40000000-0000-7000-8000-${String(++sequence).padStart(12, "0")}`,
      objectKeyFactory: () => `proof/${String(++sequence).padStart(64, "0")}`,
    });
    armRace = true;
    await assert.rejects(() => racingRepo.reserveProof(claims, METADATA), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "awaiting_proof");
    assert.equal((await db.prepare("SELECT count(*) AS n FROM proof_objects").first())!.n, 0);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM idempotency_keys").first())!.n, 0);

    const reservation = await repo.reserveProof(claims, METADATA);
    armRace = true;
    await assert.rejects(() => racingRepo.finalizeProof(reservation.proofId, METADATA), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT state FROM proof_objects WHERE id = ?").bind(reservation.proofId).first())!.state, "reserved");
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.state, "proof_reserved");

    armRace = true;
    await assert.rejects(() => racingRepo.abandonProof(reservation.proofId), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT state FROM proof_objects WHERE id = ?").bind(reservation.proofId).first())!.state, "reserved");
    assert.equal((await db.prepare("SELECT payment_state FROM orders WHERE id = ?").bind(seed.orderId).first())!.payment_state, "proof_reserved");

    await db.prepare("UPDATE orders SET revision = ? WHERE id = ?").bind(Number.MAX_SAFE_INTEGER, seed.orderId).run();
    await assert.rejects(() => repo.finalizeProof(reservation.proofId, METADATA), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    await assert.rejects(() => repo.abandonProof(reservation.proofId), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(seed.orderId).first())!.revision, Number.MAX_SAFE_INTEGER);
    assert.equal((await db.prepare("SELECT state FROM proof_objects WHERE id = ?").bind(reservation.proofId).first())!.state, "reserved");
  } finally { await mf.dispose(); }
});

test("native D1 P6 capability version overflow fails before another increment", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 8);
    const repo = repository(db);
    await db.prepare("UPDATE payment_attempts SET capability_version = ? WHERE id = ?").bind(Number.MAX_SAFE_INTEGER, seed.attemptId).run();
    await assert.rejects(() => repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString()), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    await db.prepare("UPDATE payment_attempts SET capability_expires_at = ? WHERE id = ?").bind(NOW - 1, seed.attemptId).run();
    await assert.rejects(() => repo.reserveProof({
      attemptId: seed.attemptId, orderReference: seed.reference, capabilityVersion: Number.MAX_SAFE_INTEGER,
      expiresAt: new Date(NOW + 60_000).toISOString(),
    }, METADATA), (error: unknown) => (error as { code?: string }).code === "capability_invalid");
    assert.equal((await db.prepare("SELECT capability_version FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.capability_version, Number.MAX_SAFE_INTEGER);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM proof_objects").first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P6 concurrent reservations have exactly one durable winner", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 6);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    const results = await Promise.allSettled([
      repo.reserveProof(claims, METADATA, { orderReference: seed.reference, idempotencyKey: key("concurrent-a") }),
      repo.reserveProof(claims, METADATA, { orderReference: seed.reference, idempotencyKey: key("concurrent-b") }),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(["capability_used", "capability_invalid"].includes((rejected[0]!.reason as { code?: string }).code ?? ""));
    assert.equal((await db.prepare("SELECT count(*) AS n FROM proof_objects").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM idempotency_keys").first())!.n, 1);
    assert.equal((await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(seed.orderId).first())!.revision, 1);
    assert.equal((await db.prepare("SELECT capability_version FROM payment_attempts WHERE id = ?").bind(seed.attemptId).first())!.capability_version, 2);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM order_events").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 1);
  } finally { await mf.dispose(); }
});

test("native D1 P6 malformed and stale exact matches cannot change payment or proof state", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 20);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    const reservation = await repo.reserveProof(claims, METADATA);
    await repo.finalizeProof(reservation.proofId, METADATA);
    const review = await repo.getReviewAttempt(seed.attemptId);
    const before = await counts(db);
    const malformed: unknown[] = [
      null, [], {},
      { externalMatchConfirmed: true, transferCode: CODE },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: 0 },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: -1 },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: Number.MAX_SAFE_INTEGER + 1 },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: Number.NaN },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: Number.POSITIVE_INFINITY },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: String(TOTAL) },
      { externalMatchConfirmed: true, transferCode: "bad code", amountPiastres: TOTAL },
      { externalMatchConfirmed: false, transferCode: CODE, amountPiastres: TOTAL },
      { externalMatchConfirmed: true, external_match_confirmed: false, transferCode: CODE, amountPiastres: TOTAL },
      { externalMatchConfirmed: true, transferCode: CODE, transfer_code: "RF-99999999ZZZZ", amountPiastres: TOTAL },
    ];
    for (const body of malformed) {
      await assert.rejects(() => repo.confirmInstapay(seed.attemptId, review.revision, body, CONTEXT), (error: unknown) =>
        (error as { code?: string }).code === "invalid_submission");
      assert.deepEqual(await counts(db), before);
    }
    for (const body of [
      { externalMatchConfirmed: true, transferCode: "RF-99999999ZZZZ", amountPiastres: TOTAL },
      { externalMatchConfirmed: true, transferCode: CODE, amountPiastres: TOTAL - 1 },
    ]) {
      await assert.rejects(() => repo.confirmInstapay(seed.attemptId, review.revision, body, CONTEXT), (error: unknown) =>
        (error as { code?: string }).code === "invalid_transition");
      assert.deepEqual(await counts(db), before);
    }
    await assert.rejects(() => repo.confirmInstapay(seed.attemptId, review.revision + 1, {
      externalMatchConfirmed: true, transferCode: CODE, amountPiastres: TOTAL,
    }, CONTEXT), (error: unknown) => (error as { code?: string }).code === "revision_conflict");
    assert.deepEqual(await counts(db), before);
    assert.equal((await repo.getReviewAttempt(seed.attemptId)).paymentState, "awaiting_manual_check");
  } finally { await mf.dispose(); }
});

test("native D1 P6 review filters and cursors reject hostile or mismatched inputs", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    await seedAttempt(db, 30, { code: CODE, createdAt: NOW });
    await seedAttempt(db, 31, { code: "RF-23456789ABCE", createdAt: NOW + 1_000 });
    await seedAttempt(db, 32, { code: null, createdAt: NOW + 2_000 });
    const repo = repository(db);
    const first = await repo.listReviewAttempts({ state: "all", limit: 1 });
    assert.equal(first.items.length, 1);
    assert.ok(first.nextCursor);
    const second = await repo.listReviewAttempts({ state: "all", limit: 1, cursor: first.nextCursor });
    const third = await repo.listReviewAttempts({ state: "all", limit: 1, cursor: second.nextCursor });
    assert.equal(third.items.length, 1);
    assert.equal(third.nextCursor, undefined);
    assert.equal(new Set([...first.items, ...second.items, ...third.items].map((item) => item.attemptId)).size, 3);
    assert.equal((await repo.listReviewAttempts({ state: "all", code: CODE, limit: 10 })).items.length, 1);
    assert.equal((await repo.listReviewAttempts({ state: "awaiting_proof", limit: 10 })).items.length, 3);
    for (const input of [
      null, [], { state: "all", limit: 0 }, { state: "all", limit: 51 },
      { state: "all", code: "bad code" }, { state: "all", cursor: "bad" },
      { state: "paid", cursor: first.nextCursor },
    ]) {
      await assert.rejects(() => repo.listReviewAttempts(input as never), (error: unknown) =>
        (error as { code?: string }).code === "invalid_submission");
    }
  } finally { await mf.dispose(); }
});

test("native D1 P6 expired and altered capability claims cannot revive accepted or fresh metadata", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 40);
    const repo = repository(db);
    const beforeIssuance = await counts(db);
    await assert.rejects(() => repo.prepareCapability(seed.attemptId, "RF-ORDER-99999999999999999999", new Date(NOW + 60_000).toISOString()),
      (error: unknown) => (error as { code?: string }).code === "invalid_transition");
    await assert.rejects(() => repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW).toISOString()),
      (error: unknown) => (error as { code?: string }).code === "capability_expired");
    await assert.rejects(() => repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 86_400_001).toISOString()),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    assert.deepEqual(await counts(db), beforeIssuance);

    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    const submission = { orderReference: seed.reference, idempotencyKey: key("accepted-expiry") };
    const reservation = await repo.reserveProof(claims, METADATA, submission);
    await repo.finalizeProof(reservation.proofId, METADATA);
    const before = await counts(db);
    const laterRepo = repository(db, () => NOW + 60_001);
    await assert.rejects(() => laterRepo.reserveProof(claims, METADATA, submission),
      (error: unknown) => (error as { code?: string }).code === "capability_expired");
    assert.deepEqual(await counts(db), before);
    await assert.rejects(() => repo.reserveProof({ ...claims, capabilityVersion: claims.capabilityVersion + 1 }, METADATA, submission),
      (error: unknown) => (error as { code?: string }).code === "idempotency_conflict");
    assert.deepEqual(await counts(db), before);
    await assert.rejects(() => repo.reserveProof(claims, METADATA, { ...submission, idempotencyKey: key("accepted-new-key") }),
      (error: unknown) => (error as { code?: string }).code === "capability_used");
    assert.deepEqual(await counts(db), before);

    const fresh = await seedAttempt(db, 41, { code: "RF-23456789ABCE" });
    const freshRepo = repository(db);
    const freshClaims = await freshRepo.prepareCapability(fresh.attemptId, fresh.reference, new Date(NOW + 60_000).toISOString());
    const afterFreshIssuance = await counts(db);
    await assert.rejects(() => laterRepo.reserveProof(freshClaims, METADATA),
      (error: unknown) => (error as { code?: string }).code === "capability_expired");
    assert.deepEqual(await counts(db), afterFreshIssuance);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(fresh.attemptId).first())!.state, "awaiting_proof");
  } finally { await mf.dispose(); }
});

test("native D1 P6 rejection reasons are bounded and leave accepted evidence unchanged on failure", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const seed = await seedAttempt(db, 42);
    const repo = repository(db);
    const claims = await repo.prepareCapability(seed.attemptId, seed.reference, new Date(NOW + 60_000).toISOString());
    const reservation = await repo.reserveProof(claims, METADATA);
    await repo.finalizeProof(reservation.proofId, METADATA);
    const review = await repo.getReviewAttempt(seed.attemptId);
    const before = await counts(db);
    for (const reason of ["", "x".repeat(501), null, []]) {
      await assert.rejects(() => repo.rejectInstapay(seed.attemptId, review.revision, reason as string, CONTEXT),
        (error: unknown) => (error as { code?: string }).code === "invalid_submission");
      assert.deepEqual(await counts(db), before);
    }
    const rejected = await repo.rejectInstapay(seed.attemptId, review.revision, "  Synthetic unmatched transfer  ", CONTEXT);
    assert.deepEqual(rejected, { paymentState: "rejected", revision: review.revision + 1 });
    assert.equal((await repo.getReviewAttempt(seed.attemptId)).hasProof, true);
  } finally { await mf.dispose(); }
});

test("native D1 P6 reserved-proof admission honors exact capability and creation grace boundaries", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const grace = 15 * 60 * 1_000;
    const first = await seedAttempt(db, 43);
    const repo = repository(db);
    const claims = await repo.prepareCapability(first.attemptId, first.reference, new Date(NOW + 60_000).toISOString());
    await repo.reserveProof(claims, METADATA);
    assert.equal(await repository(db, () => NOW + 60_000 + grace - 1).claimReservedProof(), undefined);
    const due = await repository(db, () => NOW + 60_000 + grace).claimReservedProof();
    assert.equal(due?.attemptId, first.attemptId);
    assert.equal(await repository(db, () => NOW + 60_000 + grace).claimReservedProof(), undefined);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(first.attemptId).first())!.state, "proof_reserved");

    const fresh = await seedAttempt(db, 44, { code: "RF-23456789ABCE" });
    const freshClaims = await repo.prepareCapability(fresh.attemptId, fresh.reference, new Date(NOW + 60_000).toISOString());
    await repo.reserveProof(freshClaims, METADATA);
    await db.prepare("UPDATE payment_attempts SET capability_expires_at = ? WHERE id = ?").bind(NOW - 1, fresh.attemptId).run();
    assert.equal(await repository(db, () => NOW + grace - 1).claimReservedProof(), undefined);
    const createdDue = await repository(db, () => NOW + grace).claimReservedProof();
    assert.equal(createdDue?.attemptId, fresh.attemptId);
    assert.equal((await db.prepare("SELECT state FROM payment_attempts WHERE id = ?").bind(fresh.attemptId).first())!.state, "proof_reserved");
  } finally { await mf.dispose(); }
});
