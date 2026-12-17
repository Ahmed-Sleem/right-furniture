/** Actual unchanged official bundle/native scheduled event/TCP SQL/native private R2; no cloud acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWorkerPackage } from "../scripts/build-worker.js";
import { createWorkerPackageFixture } from "./support/worker-package-fixture.js";
import { createP6SyntheticStore } from "./support/p6-fixtures.js";
import { reserveSyntheticProofs, P6_STALE_MS } from "./support/p6-reconciliation-fixtures.js";
import { createR2PrivateObjectStore } from "../src/adapters/worker-production.js";
const enabled = JSON.stringify({ version: 1, enabled: true, batchLimit: 2, budgetMs: 30000 });
test("unchanged packaged Worker scheduled event repairs matching/missing/corrupt proofs in persisted bounded batches with no public authority or extra side effects", { timeout: 180000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "rf-scheduled-package-"));
  try {
    const built = await buildWorkerPackage(join(directory, "package"));
    const fixture = await createWorkerPackageFixture(built, enabled);
    try {
      const seed = await createP6SyntheticStore({ database: fixture.database, now: Date.now() - P6_STALE_MS - 60000 });
      const { proofs, image } = await reserveSyntheticProofs(seed, 4);
      await fixture.proofs.put(proofs[0]!.objectKey, image.bytes, { httpMetadata: { contentType: image.mediaType } });
      await fixture.proofs.put(proofs[2]!.objectKey, new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: image.mediaType } });
      await fixture.proofs.put(proofs[3]!.objectKey, image.bytes, { httpMetadata: { contentType: image.mediaType } });
      const beforeKeys = (await fixture.database.query("SELECT * FROM idempotency_keys ORDER BY id;")).rows;
      const beforeAudits = (await fixture.database.query("SELECT * FROM audit_events ORDER BY id;")).rows;
      const initialEvents = (await fixture.database.query("SELECT * FROM order_events ORDER BY id;")).rows;
      assert.equal((await fixture.scheduled()).outcome, "ok");
      const states = async () => (await fixture.database.query<{ state: string }>("SELECT state FROM proof_objects ORDER BY id;")).rows.map((row) => row.state);
      assert.deepEqual(await states(), ["accepted", "abandoned", "reserved", "reserved"]);
      assert.equal((await fixture.scheduled()).outcome, "ok");
      assert.deepEqual(await states(), ["accepted", "abandoned", "abandoned", "accepted"]);
      const events = (await fixture.database.query("SELECT * FROM order_events ORDER BY id;")).rows;
      assert.equal(events.length, initialEvents.length + 4);
      const types = (await fixture.database.query<{ event_type: string; count: number }>("SELECT event_type, count(*)::int AS count FROM order_events GROUP BY event_type ORDER BY event_type;")).rows;
      assert.deepEqual(types, [{ event_type: "instapay_proof_abandoned", count: 2 }, { event_type: "instapay_proof_awaiting_manual_check", count: 2 }, { event_type: "instapay_proof_reserved", count: 4 }]);
      assert.deepEqual((await fixture.database.query("SELECT * FROM idempotency_keys ORDER BY id;")).rows, beforeKeys);
      const audits = (await fixture.database.query("SELECT * FROM audit_events ORDER BY id;")).rows;
      assert.equal(audits.length, beforeAudits.length + 4);
      assert.deepEqual((await fixture.database.query("SELECT action, count(*)::int AS count FROM audit_events GROUP BY action ORDER BY action;")).rows,
        [{ action: "instapay_proof_abandoned", count: 2 }, { action: "instapay_proof_accepted", count: 2 }, { action: "instapay_proof_reserved", count: 4 }]);
      assert.equal((await fixture.scheduled()).outcome, "ok");
      assert.deepEqual((await fixture.database.query("SELECT * FROM order_events ORDER BY id;")).rows, events);
      assert.deepEqual((await fixture.database.query("SELECT * FROM audit_events ORDER BY id;")).rows, audits);
      const objectStore = createR2PrivateObjectStore({
        async put(key, bytes, options) { return await fixture.proofs.put(key, bytes, options); },
        async get(key) { const value = await fixture.proofs.get(key); return value === null ? null : { size: value.size, httpMetadata: value.httpMetadata ?? {}, body: value.body as unknown as ReadableStream<Uint8Array> }; },
        async delete(key) { await fixture.proofs.delete(key); },
      });
      await assert.rejects(objectStore.put({ objectKey: proofs[1]!.objectKey, bytes: image.bytes, mediaType: image.mediaType }), /unavailable/);
      assert.equal(await objectStore.get(proofs[1]!.objectKey), undefined);
      const corrupt = await fixture.proofs.get(proofs[2]!.objectKey); assert.deepEqual(new Uint8Array(await corrupt!.arrayBuffer()), new Uint8Array([1, 2, 3]));
      assert.deepEqual(fixture.calls, { jwks: 0, verify: 0 }); assert.deepEqual(fixture.errors, []); assert.deepEqual(fixture.unexpectedOutbound, []);
      // Repeated unchanged native events exercise fast empty-queue session retirement.
      for (let repeat = 0; repeat < 12; repeat++) assert.equal((await fixture.scheduled()).outcome, "ok");
      const reports = fixture.logs.filter((line) => line.includes('proof_reconciliation')).map((line) => JSON.parse(line));
      assert.deepEqual(reports, [
        { event: "proof_reconciliation", status: "batch_limit", examined: 2, finalized: 1, abandoned: 1, deferred: 0 },
        { event: "proof_reconciliation", status: "batch_limit", examined: 2, finalized: 1, abandoned: 1, deferred: 0 },
        ...Array.from({ length: 13 }, () => ({ event: "proof_reconciliation", status: "completed", examined: 0, finalized: 0, abandoned: 0, deferred: 0 })),
      ]);
      assert.doesNotMatch(JSON.stringify(reports), /synthetic|proof\/|object_key|2099|untrusted/);
      for (const route of ["/api/reconcile", "/cdn-cgi/local/scheduled", "/api/scheduled"]) {
        const response = await fixture.fetch(new Request(`https://${fixture.host}${route}`, { method: "POST" })); assert.notEqual(response.status, 200); await response.body?.cancel();
      }
    } finally { await fixture.close(); }
    for (const value of [undefined, "invalid"]) {
      const inactive = await createWorkerPackageFixture(built, value);
      try {
        const outcome = await inactive.scheduled(); assert.equal(outcome.outcome, value === undefined ? "ok" : "exception");
        assert.deepEqual((await inactive.database.query("SELECT * FROM proof_objects;")).rows, []);
        assert.deepEqual(inactive.calls, { jwks: 0, verify: 0 }); assert.deepEqual(inactive.unexpectedOutbound, []);
        assert.ok(inactive.logs.some((line) => line.includes(value === undefined ? '"status":"disabled"' : '"status":"configuration_error"')));
      } finally { await inactive.close(); }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
