import assert from "node:assert/strict";
import test from "node:test";

import { createR2PrivateObjectStore } from "../src/adapters/worker-production.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6DomainError, P6ProofRepository } from "../src/workflows/p6-repository.js";
import { P6ProofWorkflow } from "../src/workflows/p6-workflow.js";
import type { P6PrivateObjectStore } from "../src/workflows/p6-store.js";
import { validateSingleP6ProofImage } from "../src/workflows/p6-image.js";
import { pgliteExecutor } from "./support/pglite.js";
import { createP6SequenceFactory, createP6SyntheticStore, P6_ATTEMPT_ID, P6_NOW, P6_ORDER_REFERENCE, p6Png } from "./support/p6-fixtures.js";

const context = { orderReference: P6_ORDER_REFERENCE, idempotencyKey: "synthetic-proof-submission-key-0001" };
const ack = { paymentState: "awaiting_manual_check" };
const domain = (code: string) => (error: unknown) => error instanceof P6DomainError && error.code === code;

async function snapshot(store: Awaited<ReturnType<typeof createP6SyntheticStore>>): Promise<unknown> {
  return (await store.database.query(`
    SELECT row_to_json(o) AS order_row, row_to_json(a) AS attempt_row,
      (SELECT jsonb_agg(p ORDER BY id) FROM proof_objects p) AS proofs,
      (SELECT jsonb_agg(k ORDER BY id) FROM idempotency_keys k) AS keys,
      (SELECT jsonb_agg(e ORDER BY id) FROM order_events e) AS events,
      (SELECT jsonb_agg(e ORDER BY id) FROM audit_events e) AS audit
    FROM orders o JOIN payment_attempts a ON a.order_id = o.id;
  `)).rows;
}

function trackedObjects(store: Awaited<ReturnType<typeof createP6SyntheticStore>>) {
  const calls = { put: 0, get: 0, delete: 0 };
  const objects: P6PrivateObjectStore = {
    async put(input) { calls.put++; await store.objects.put(input); },
    async fenceMissing(key) { return await store.objects.fenceMissing(key); },
    async get(key) { calls.get++; return await store.objects.get(key); },
    async delete(key) { calls.delete++; await store.objects.delete(key); },
  };
  return { calls, objects };
}

async function capability(store: Awaited<ReturnType<typeof createP6SyntheticStore>>) {
  return (await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE)).capability;
}

test("L4 proof submission: exact accepted retry is write/object-free and acknowledges the original submission, never live paid status", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, objects);
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
    const before = await snapshot(store);
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(await snapshot(store), before);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
    const revision = (await store.database.query<{ revision: number }>("SELECT revision FROM orders;")).rows[0]!.revision;
    await workflow.confirmInstapay(P6_ATTEMPT_ID, revision, { actorId: "synthetic-reviewer", requestId: "synthetic-reconcile" },{externalMatchConfirmed:true,transferCode:"RF-SYNTHETIC-TRANSFER-0001",amountPiastres:350000});
    const paid = await snapshot(store);
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(await snapshot(store), paid);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
    const keys = await store.database.query<{ safe_response_reference: string; request_fingerprint: string }>("SELECT safe_response_reference, request_fingerprint FROM idempotency_keys;");
    assert.equal(keys.rows.length, 1);
    assert.match(keys.rows[0]!.safe_response_reference, /^[a-f0-9-]{36}$/u);
    assert.ok(!JSON.stringify(keys.rows).includes(token));
    assert.ok(!JSON.stringify(keys.rows).includes("object_key"));
    assert.ok(!JSON.stringify(keys.rows).includes("manual_reference"));
  } finally { await store.database.close(); }
});

test("L4 proof submission: reference, key, image and HMAC guards fail before writes; conflicts and new keys cannot bypass a consumed capability", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, objects);
    const before = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], { ...context, orderReference: "RF-WRONG-REFERENCE-0001" }), domain("capability_invalid"));
    for (const key of ["short", "x".repeat(129), "bad key!".repeat(4)]) {
      await assert.rejects(() => workflow.submitProof(token, [p6Png()], { ...context, idempotencyKey: key }), domain("invalid_submission"));
    }
    await assert.rejects(() => workflow.submitProof(`${token}x`, [p6Png()], context), domain("capability_invalid"));
    await assert.rejects(() => workflow.submitProof(token, [p6Png(), p6Png()], context));
    assert.deepEqual(await snapshot(store), before);
    assert.deepEqual(calls, { put: 0, get: 0, delete: 0 });
    await workflow.submitProof(token, [p6Png()], context);
    const accepted = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png(3)], context), domain("idempotency_conflict"));
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], { ...context, idempotencyKey: `${context.idempotencyKey}-new` }), domain("capability_used"));
    await assert.rejects(() => workflow.submitProof(token, [p6Png()]), domain("capability_used"));
    assert.deepEqual(await snapshot(store), accepted);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
  } finally { await store.database.close(); }
});

test("L4 proof submission: retry recovers an object put whose response was lost without another put or duplicate evidence", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      ...objects, async put(input) { await objects.put(input); throw new Error("synthetic response lost"); },
    });
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), /synthetic response lost/u);
    assert.equal((await store.database.query<{ state: string }>("SELECT state FROM proof_objects;")).rows[0]!.state, "reserved");
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
    const counts = (await store.database.query<{ proofs: number; keys: number; events: number; audits: number }>(`
      SELECT (SELECT count(*)::int FROM proof_objects) AS proofs, (SELECT count(*)::int FROM idempotency_keys) AS keys,
        (SELECT count(*)::int FROM order_events) AS events, (SELECT count(*)::int FROM audit_events) AS audits;
    `)).rows[0];
    assert.deepEqual(counts, { proofs: 1, keys: 1, events: 2, audits: 2 });
  } finally { await store.database.close(); }
});

test("L4 proof submission: overlapping retry while original put is in flight never overwrites, purges or abandons it", async () => {
  const store = await createP6SyntheticStore();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const reachedPut = new Promise<void>((resolve) => { started = resolve; });
  let first: Promise<unknown> | undefined;
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      ...objects, async put(input) { started(); await pending; await objects.put(input); },
    });
    first = workflow.submitProof(token, [p6Png()], context);
    await reachedPut;
    const reserved = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), domain("object_mismatch"));
    assert.deepEqual(await snapshot(store), reserved);
    assert.deepEqual(calls, { put: 0, get: 1, delete: 0 });
    release();
    assert.deepEqual(await first, ack);
    const accepted = await snapshot(store);
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(await snapshot(store), accepted);
    assert.deepEqual(calls, { put: 1, get: 2, delete: 0 });
  } finally { release(); await first?.catch(() => {}); await store.database.close(); }
});

test("L4 proof submission: corrupt reserved retry defers abandonment to the bounded reconciler; abandoned key never replaces or renews", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      ...objects, async put(input) { await objects.put(input); throw new Error("synthetic interruption"); },
    });
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context));
    const key = (await store.database.query<{ object_key: string }>("SELECT object_key FROM proof_objects;")).rows[0]!.object_key;
    store.objects.tamper(key, p6Png(5));
    const reserved = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), domain("object_mismatch"));
    assert.deepEqual(await snapshot(store), reserved);
    assert.ok(store.objects.has(key));
    assert.equal(calls.delete, 0);
    store.advance(86_400_000 + 15 * 60_000);
    assert.deepEqual(await workflow.reconcileReservations(1), { finalized: 0, abandoned: 1, deferred: 0 });
    assert.ok(store.objects.has(key), "corrupt private bytes are retained, never purged from a stale snapshot");
    const abandoned = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), domain("capability_expired"));
    assert.deepEqual(await snapshot(store), abandoned);
    assert.equal(calls.put, 1);
    assert.equal(calls.delete, 0);
  } finally { await store.database.close(); }
});

test("L4 proof submission: unavailable private read leaves exact reserved retry recoverable", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    let unavailable = true;
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, {
      ...objects,
      async put(input) { await objects.put(input); throw new Error("synthetic interruption"); },
      async get(key) { if (unavailable) throw new Error("synthetic unavailable"); return await objects.get(key); },
    });
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context));
    const reserved = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), /synthetic unavailable/u);
    assert.deepEqual(await snapshot(store), reserved);
    unavailable = false;
    assert.deepEqual(await workflow.submitProof(token, [p6Png()], context), ack);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
  } finally { await store.database.close(); }
});

test("L4 proof submission: expired capability and altered claims cannot revive an accepted submission", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, objects);
    await workflow.submitProof(token, [p6Png()], context);
    const before = await snapshot(store);
    const expiredCapabilities = new P6ProofCapabilityService(new TextEncoder().encode("synthetic-p6-capability-key-material-0001"), { now: () => P6_NOW + 86_400_000 });
    const expired = new P6ProofWorkflow(store.repository, expiredCapabilities, objects);
    await assert.rejects(() => expired.submitProof(token, [p6Png()], context), domain("capability_expired"));
    const verified = await store.capabilities.verify(token);
    assert.equal(verified.kind, "valid");
    if (verified.kind !== "valid") throw new Error("synthetic capability expected");
    const image = await validateSingleP6ProofImage([p6Png()]);
    await assert.rejects(() => store.repository.reserveProof({ ...verified.claims, capabilityVersion: 2 }, image, context), domain("idempotency_conflict"));
    const repository = new P6ProofRepository(pgliteExecutor(store.database), {
      now: () => P6_NOW + 86_400_000, idFactory: createP6SequenceFactory(),
    });
    await assert.rejects(() => repository.reserveProof(verified.claims, image, context), domain("capability_expired"));
    assert.deepEqual(await snapshot(store), before);
    assert.deepEqual(calls, { put: 1, get: 1, delete: 0 });
  } finally { await store.database.close(); }
});

test("L4 proof submission: database failure rolls back claim, capability consumption, reservation and evidence together", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    const executor = pgliteExecutor(store.database);
    const repository = new P6ProofRepository({
      ...executor,
      async query(statement, values) {
        if (statement.includes("INSERT INTO proof_objects")) throw new Error("synthetic database failure");
        return await executor.query(statement, values);
      },
    }, { now: () => P6_NOW, idFactory: createP6SequenceFactory() });
    const { objects, calls } = trackedObjects(store);
    const workflow = new P6ProofWorkflow(repository, store.capabilities, objects);
    const before = await snapshot(store);
    await assert.rejects(() => workflow.submitProof(token, [p6Png()], context), /synthetic database failure/u);
    assert.deepEqual(await snapshot(store), before);
    assert.deepEqual(calls, { put: 0, get: 0, delete: 0 });
    assert.deepEqual(await store.workflow.submitProof(token, [p6Png()], context), ack);
  } finally { await store.database.close(); }
});


test("Bound R2 oversized original defers reconciliation without abandoning, deleting, or replacing a reservation", async () => {
  const store = await createP6SyntheticStore();
  try {
    const token = await capability(store);
    let puts = 0; let deletes = 0; let cancelled = 0;
    const objects = createR2PrivateObjectStore({
      async put() { puts++; throw new Error("synthetic interrupted handoff"); },
      async get() { return { size: P6_MAX_PROOF_BYTES + 1, httpMetadata: { contentType: "image/png" }, body: new ReadableStream<Uint8Array>({ cancel() { cancelled++; } }) }; },
      async delete() { deletes++; },
    });
    const workflow = new P6ProofWorkflow(store.repository, store.capabilities, objects);
    await assert.rejects(workflow.submitProof(token, [p6Png()], context));
    const reserved = await snapshot(store);
    await assert.rejects(workflow.submitProof(token, [p6Png()], context), { message: "The private object is unavailable." });
    store.advance(86_400_000 + 15 * 60_000);
    assert.deepEqual(await workflow.reconcileReservations(1), { finalized: 0, abandoned: 0, deferred: 1 });
    assert.deepEqual(await snapshot(store), reserved);
    assert.equal(puts, 1); assert.equal(deletes, 0); assert.equal(cancelled, 2);
  } finally { await store.database.close(); }
});
