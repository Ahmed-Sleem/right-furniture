/** Real SQL admission/interleavings; PGlite is not multi-connection PostgreSQL lock acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { P6_RECONCILIATION_RETRY_MS } from "../src/workflows/p6-repository.js";
import { createP6SyntheticStore } from "./support/p6-fixtures.js";
import { reserveSyntheticProofs, P6_STALE_MS } from "./support/p6-reconciliation-fixtures.js";
async function business(store: Awaited<ReturnType<typeof createP6SyntheticStore>>) {
  return (await store.database.query(`SELECT
    (SELECT jsonb_agg(to_jsonb(t) - 'reconciliation_after' ORDER BY id) FROM proof_objects t) AS proofs,
    (SELECT jsonb_agg(t ORDER BY id) FROM orders t) AS orders,
    (SELECT jsonb_agg(t ORDER BY id) FROM payment_attempts t) AS attempts,
    (SELECT jsonb_agg(t ORDER BY id) FROM order_events t) AS events,
    (SELECT jsonb_agg(t ORDER BY id) FROM audit_events t) AS audits,
    (SELECT jsonb_agg(t ORDER BY id) FROM idempotency_keys t) AS keys;`)).rows;
}
test("durable fair admission moves unavailable oldest behind due proofs and retries at the exact backoff boundary", async (t) => {
  const store = await createP6SyntheticStore();
  try {
    assert.equal(P6_RECONCILIATION_RETRY_MS, 15 * 60_000);
    const { proofs, image } = await reserveSyntheticProofs(store, 3);
    for (const proof of proofs) await store.objects.put({ objectKey: proof.objectKey, bytes: image.bytes, mediaType: image.mediaType });
    const originalGet = store.objects.get.bind(store.objects);
    const get = t.mock.method(store.objects, "get", async (key: string) => { if (key === proofs[0]!.objectKey) throw new Error("Synthetic private outage."); return originalGet(key); });
    const before = await business(store);
    assert.equal(await store.workflow.reconcileNextReservation(), undefined);
    store.advance(P6_STALE_MS);
    assert.equal(await store.workflow.reconcileNextReservation(), "deferred");
    assert.deepEqual(await business(store), before, "claim does not change business state/evidence/keys");
    assert.equal(await store.workflow.reconcileNextReservation(), "finalized");
    assert.equal(await store.workflow.reconcileNextReservation(), "finalized");
    assert.equal(await store.workflow.reconcileNextReservation(), undefined);
    store.advance(P6_RECONCILIATION_RETRY_MS - 1);
    assert.equal(await store.workflow.reconcileNextReservation(), undefined);
    store.advance(1); get.mock.restore();
    assert.equal(await store.workflow.reconcileNextReservation(), "finalized");
    const after = await business(store);
    assert.equal(await store.workflow.reconcileNextReservation(), undefined);
    assert.deepEqual(await business(store), after);
    const events = await store.database.query<{ count: number }>("SELECT count(*)::int AS count FROM order_events WHERE event_type = 'instapay_proof_awaiting_manual_check';");
    assert.deepEqual(events.rows, [{ count: 3 }]);
  } finally { await store.database.close(); }
});
test("committed claims survive crashes, interleaved claimers take distinct rows, and backoff updates are metadata-only and monotonic", async () => {
  const store = await createP6SyntheticStore();
  try {
    const { proofs } = await reserveSyntheticProofs(store, 2); store.advance(P6_STALE_MS);
    const before = await business(store);
    const [first, second] = await Promise.all([store.repository.claimReservedProof(), store.repository.claimReservedProof()]);
    assert.deepEqual(new Set([first!.proofId, second!.proofId]), new Set(proofs.map((p) => p.proofId)));
    await assert.doesNotReject(async () => { assert.equal(await store.repository.claimReservedProof(), undefined); });
    assert.deepEqual(await business(store), before);
    await assert.rejects(store.database.query("UPDATE proof_objects SET id = '90000000-0000-7000-8000-000000000099', reconciliation_after = reconciliation_after + interval '1 minute' WHERE id = $1;", [first!.proofId]), /metadata is immutable/);
    await assert.rejects(store.database.query("UPDATE proof_objects SET reconciliation_after = reconciliation_after - interval '1 second' WHERE id = $1;", [first!.proofId]), /illegal proof reconciliation/);
    await assert.rejects(store.database.query("UPDATE proof_objects SET reconciliation_after = NULL WHERE id = $1;", [first!.proofId]), /illegal proof reconciliation/);
    await assert.rejects(store.database.query("UPDATE proof_objects SET object_key = 'proof/changed', reconciliation_after = reconciliation_after + interval '1 minute' WHERE id = $1;", [first!.proofId]), /metadata is immutable/);
    await assert.rejects(store.database.query("UPDATE proof_objects SET state = 'accepted', accepted_at = CURRENT_TIMESTAMP, reconciliation_after = reconciliation_after + interval '1 minute' WHERE id = $1;", [first!.proofId]), /illegal proof reconciliation/);
    store.advance(P6_RECONCILIATION_RETRY_MS);
    const retried = await store.repository.claimReservedProof(); assert.equal(retried!.proofId, first!.proofId);
    assert.equal(await store.objects.fenceMissing(first!.objectKey), true);
    await store.repository.abandonProof(first!.proofId);
    assert.equal(await store.workflow.reconcileNextReservation(), "abandoned");
    assert.equal(await store.workflow.reconcileNextReservation(), undefined);
  } finally { await store.database.close(); }
});
test("accepted proof immutability and expiry exclusions remain enforced with the admission column", async () => {
  const store = await createP6SyntheticStore();
  try {
    const { proofs, image } = await reserveSyntheticProofs(store, 1);
    assert.equal(await store.repository.claimReservedProof(), undefined);
    await store.objects.put({ objectKey: proofs[0]!.objectKey, bytes: image.bytes, mediaType: image.mediaType });
    await store.repository.finalizeProof(proofs[0]!.proofId, image);
    store.advance(P6_STALE_MS);
    assert.equal(await store.repository.claimReservedProof(), undefined);
    await assert.rejects(store.database.query("UPDATE proof_objects SET reconciliation_after = CURRENT_TIMESTAMP;"), /accepted proof/);
  } finally { await store.database.close(); }
});

test("due-order fairness prefers never-tried stale work over an expired older retry lease", async () => {
  const store = await createP6SyntheticStore();
  try {
    const { proofs } = await reserveSyntheticProofs(store, 3); store.advance(P6_STALE_MS);
    assert.equal((await store.repository.claimReservedProof())!.proofId, proofs[0]!.proofId);
    await assert.doesNotReject(async () => { assert.equal((await store.repository.claimReservedProof())!.proofId, proofs[1]!.proofId); });
    store.advance(P6_RECONCILIATION_RETRY_MS);
    assert.equal((await store.repository.claimReservedProof())!.proofId, proofs[2]!.proofId,
      "A deferred oldest row must not jump ahead of never-tried work just because its lease expired.");
  } finally { await store.database.close(); }
});
