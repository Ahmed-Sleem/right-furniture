/** Controlled storage interleavings with real SQL owners; not PostgreSQL parallel-session evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { P6ProofWorkflow } from "../src/workflows/p6-workflow.js";
import { P6_RECONCILIATION_GRACE_MS } from "../src/workflows/p6-repository.js";
import { validateSingleP6ProofImage } from "../src/workflows/p6-image.js";
import { createP6SyntheticStore, P6_ATTEMPT_ID, P6_ORDER_REFERENCE, P6_NOW, p6Png } from "./support/p6-fixtures.js";

const empty = { finalized: 0, abandoned: 0, deferred: 0 };
const abandoned = { finalized: 0, abandoned: 1, deferred: 0 };
const finalized = { finalized: 1, abandoned: 0, deferred: 0 };
const deferred = { finalized: 0, abandoned: 0, deferred: 1 };
const stale = 86_400_000 + P6_RECONCILIATION_GRACE_MS;
async function reservation(store: Awaited<ReturnType<typeof createP6SyntheticStore>>) {
  const issued = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
  const verified = await store.capabilities.verify(issued.capability);
  if (verified.kind !== "valid") throw new Error("Expected synthetic claims.");
  const image = await validateSingleP6ProofImage([p6Png()]);
  const proof = await store.repository.reserveProof(verified.claims, image, { orderReference: P6_ORDER_REFERENCE, idempotencyKey: "synthetic-fenced-original-key-001" });
  const put = () => store.objects.put({ objectKey: proof.objectKey, bytes: image.bytes, mediaType: image.mediaType });
  return { proof, image, put };
}
async function snapshot(store: Awaited<ReturnType<typeof createP6SyntheticStore>>) {
  return (await store.database.query<Record<string, unknown>>(`SELECT
    (SELECT jsonb_agg(t ORDER BY id) FROM orders t) AS orders,
    (SELECT jsonb_agg(t ORDER BY id) FROM payment_attempts t) AS attempts,
    (SELECT jsonb_agg(t ORDER BY id) FROM proof_objects t) AS proofs,
    (SELECT jsonb_agg(t ORDER BY id) FROM idempotency_keys t) AS keys,
    (SELECT jsonb_agg(t ORDER BY id) FROM order_events t) AS events,
    (SELECT jsonb_agg(t ORDER BY id) FROM audit_events t) AS audits;`)).rows;
}

test("repair eligibility excludes fresh/unexpired reservations; exact expiry-plus-grace and bounded limits precede object I/O", async () => {
  const store = await createP6SyntheticStore();
  try {
    assert.equal(P6_RECONCILIATION_GRACE_MS, 15 * 60_000);
    const { put } = await reservation(store); await put();
    let reads = 0;
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      put: store.objects.put.bind(store.objects), delete: store.objects.delete.bind(store.objects), fenceMissing: store.objects.fenceMissing.bind(store.objects),
      async get(key) { reads++; return await store.objects.get(key); },
    });
    for (const limit of [0, -1, 1.5, 101, NaN, Infinity]) await assert.rejects(workflow.reconcileReservations(limit));
    assert.deepEqual(await workflow.reconcileReservations(100), empty);
    store.advance(stale - 1);
    assert.deepEqual(await workflow.reconcileReservations(1), empty); assert.equal(reads, 0);
    store.advance(1);
    assert.deepEqual(await workflow.reconcileReservations(1), finalized); assert.equal(reads, 1);
    const rows = await store.database.query<{ payment_state: string; status: string }>("SELECT payment_state, status FROM orders;");
    assert.deepEqual(rows.rows, [{ payment_state: "awaiting_manual_check", status: "new" }]);
  } finally { await store.database.close(); }
});

test("repair also excludes a newly-created reservation even with an old expired capability timestamp", async () => {
  const store = await createP6SyntheticStore();
  try {
    await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    store.advance(stale);
    // Simulate legacy persisted expiry; scan must require BOTH clocks, not age or expiry alone.
    await store.database.exec(`INSERT INTO proof_objects (id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, created_at)
      VALUES ('90000000-0000-7000-8000-000000000090', '${P6_ATTEMPT_ID}', 'proof/synthetic-new-reservation', 'image/png', 58, 2, 2, '${"a".repeat(64)}', 'reserved', '${new Date(P6_NOW + stale).toISOString()}');`);
    // Existing legal transitions only; no trigger bypass.
    await store.database.exec(`UPDATE payment_attempts SET state = 'proof_reserved', capability_consumed_at = '${new Date(P6_NOW).toISOString()}', capability_version = capability_version + 1 WHERE id = '${P6_ATTEMPT_ID}';
      UPDATE orders SET payment_state = 'proof_reserved', revision = revision + 1;`);
    assert.deepEqual(await store.repository.listReservedProofs(100), []);
  } finally { await store.database.close(); }
});

test("missing repair fences a paused original before SQL abandonment; arbitrarily late put cannot recreate the key", async () => {
  const store = await createP6SyntheticStore(); let release!: () => void; let original: Promise<unknown> | undefined;
  try {
    const issued = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    let started!: () => void;
    const starting = new Promise<void>((resolve) => { started = resolve; });
    const paused = new Promise<void>((resolve) => { release = resolve; });
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      put: async (input) => { started(); await paused; await store.objects.put(input); },
      get: store.objects.get.bind(store.objects), delete: store.objects.delete.bind(store.objects), fenceMissing: store.objects.fenceMissing.bind(store.objects),
    });
    original = workflow.submitProof(issued.capability, [p6Png()], { orderReference: P6_ORDER_REFERENCE, idempotencyKey: "synthetic-paused-original-key-001" });
    const refused = assert.rejects(original, /create-once conflict/);
    await starting;
    const before = await snapshot(store);
    assert.deepEqual(await workflow.reconcileReservations(1), empty);
    assert.deepEqual(await snapshot(store), before);
    store.advance(stale);
    assert.deepEqual(await workflow.reconcileReservations(1), abandoned);
    const after = await snapshot(store);
    release(); await refused;
    assert.deepEqual(await snapshot(store), after);
    assert.deepEqual(await workflow.reconcileReservations(1), empty);
    assert.deepEqual(await snapshot(store), after, "late completion/repeated repair appends no duplicate evidence");
    const state = await store.database.query<{ state: string }>("SELECT state FROM proof_objects;");
    assert.deepEqual(state.rows, [{ state: "abandoned" }]);
  } finally { release?.(); await original?.catch(() => {}); await store.database.close(); }
});

test("original commit between negative read and fence wins; repair defers without abandonment and later finalizes exactly once", async () => {
  const store = await createP6SyntheticStore();
  try {
    const { proof, put } = await reservation(store); store.advance(stale);
    const keysBefore = (await snapshot(store))[0]!.keys;
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      put: store.objects.put.bind(store.objects), get: store.objects.get.bind(store.objects), delete: store.objects.delete.bind(store.objects),
      async fenceMissing(key) { await put(); return await store.objects.fenceMissing(key); },
    });
    assert.deepEqual(await workflow.reconcileReservations(1), deferred);
    assert.deepEqual(await store.workflow.reconcileReservations(1), finalized);
    const after = await snapshot(store);
    assert.deepEqual(after[0]!.keys, keysBefore, "recovery never creates/renews an idempotency key");
    assert.deepEqual(await store.workflow.reconcileReservations(1), empty);
    assert.deepEqual(await snapshot(store), after);
    assert.equal((await store.repository.getPrivateProof(P6_ATTEMPT_ID)).objectKey, proof.objectKey);
    await assert.rejects(put(), /create-once conflict/);
    const counts = await store.database.query<{ count: number }>("SELECT count(*)::int AS count FROM order_events WHERE event_type = 'instapay_proof_awaiting_manual_check';");
    assert.deepEqual(counts.rows, [{ count: 1 }]);
  } finally { await store.database.close(); }
});

test("lost fence response and crash before SQL abandonment leave a recoverable durable fence, not a writable orphan", async (t) => {
  for (const failure of ["fence-response", "sql"] as const) await t.test(failure, async (context) => {
    const store = await createP6SyntheticStore();
    try {
      const { put } = await reservation(store); store.advance(stale);
      const before = await snapshot(store);
      let once = true;
      const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
        put: store.objects.put.bind(store.objects), get: store.objects.get.bind(store.objects), delete: store.objects.delete.bind(store.objects),
        async fenceMissing(key) { const fenced = await store.objects.fenceMissing(key); if (failure === "fence-response" && once) { once = false; throw new Error("Synthetic lost fence response."); } return fenced; },
      });
      if (failure === "sql") context.mock.method(store.repository, "abandonProof", async () => { throw new Error("Synthetic database outage."); });
      assert.deepEqual(await workflow.reconcileReservations(1), deferred);
      assert.deepEqual(await snapshot(store), before, "unknown fence/SQL result must not guess a transition");
      await assert.rejects(put(), /create-once conflict/);
      context.mock.restoreAll();
      assert.deepEqual(await store.workflow.reconcileReservations(1), abandoned);
      await assert.rejects(put(), /create-once conflict/);
    } finally { await store.database.close(); }
  });
});

test("stale overlapping repair snapshots cannot purge an accepted object or duplicate events/audit", async (t) => {
  const store = await createP6SyntheticStore();
  try {
    const { put } = await reservation(store); await put(); store.advance(stale);
    const staleRows = await store.repository.listReservedProofs(1);
    assert.equal(staleRows.length, 1);
    assert.deepEqual(await store.workflow.reconcileReservations(1), finalized);
    const after = await snapshot(store);
    t.mock.method(store.repository, "listReservedProofs", async () => staleRows);
    assert.deepEqual(await store.workflow.reconcileReservations(1), finalized, "idempotent accepted acknowledgement, not another mutation");
    assert.deepEqual(await snapshot(store), after);
    assert.equal((await store.workflow.readPrivateProof(P6_ATTEMPT_ID)).bytes.byteLength, p6Png().byteLength);
  } finally { await store.database.close(); }
});

test("fresh mismatch never purges/abandons an original; stale corrupt image is retained privately and unavailability defers", async () => {
  const store = await createP6SyntheticStore();
  try {
    const issued = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      async put(input) { await store.objects.put({ ...input, bytes: p6Png(3) }); },
      get: store.objects.get.bind(store.objects), fenceMissing: store.objects.fenceMissing.bind(store.objects),
      async delete() { assert.fail("No proof path may purge from an observation."); },
    });
    await assert.rejects(workflow.submitProof(issued.capability, [p6Png()]), /object_mismatch/);
    const rows = await store.repository.listReservedProofs(1); assert.deepEqual(rows, [], "fresh mismatch awaits eligibility");
    store.advance(stale);
    const before = await snapshot(store);
    const unavailable = new P6ProofWorkflow(store.repository, store.capabilities, { put: store.objects.put.bind(store.objects), delete: store.objects.delete.bind(store.objects),
      async get() { throw new Error("Synthetic private error."); }, async fenceMissing() { assert.fail("No fence when object read is unavailable."); } });
    assert.deepEqual(await unavailable.reconcileReservations(1), deferred);
    assert.deepEqual(await snapshot(store), before);
    const [reserved] = await store.repository.listReservedProofs(1);
    assert.deepEqual(await workflow.reconcileReservations(1), abandoned);
    assert.ok(store.objects.has(reserved!.objectKey));
    await assert.rejects(store.workflow.readPrivateProof(P6_ATTEMPT_ID), /not_found/);
  } finally { await store.database.close(); }
});


test("validation service failure defers a matching reserved object instead of treating it as corrupt", async (t) => {
  const store = await createP6SyntheticStore();
  try {
    const { put } = await reservation(store); await put(); store.advance(stale);
    const before = await snapshot(store);
    const digest = t.mock.method(crypto.subtle, "digest", async () => { throw new Error("Synthetic digest service failure."); });
    assert.deepEqual(await store.workflow.reconcileReservations(1), deferred);
    assert.deepEqual(await snapshot(store), before);
    digest.mock.restore();
    assert.deepEqual(await store.workflow.reconcileReservations(1), finalized);
  } finally { t.mock.restoreAll(); await store.database.close(); }
});
