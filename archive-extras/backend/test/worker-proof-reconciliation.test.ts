/** Scheduled policy/lifetime/observability boundaries; synthetic dependencies stay inside tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { parseProofReconciliationOptions, runProofReconciliation, logProofReconciliationReport, type ProofReconciliationReport } from "../src/adapters/worker-proof-reconciliation.js";
import { createHyperdrivePgRequestSession, createR2PrivateObjectStore, WORKER_RECONCILIATION_PG_TIMEOUTS } from "../src/adapters/worker-production.js";
import { createPackagedWorker } from "../src/adapters/worker-package.js";
import { input } from "./support/worker-bound-fixtures.js";
const options = { version: 1 as const, enabled: true as const, batchLimit: 2, budgetMs: 1000 };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const realTimeout = setTimeout; const realClearTimeout = clearTimeout;
async function watchdog<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = realTimeout(() => reject(new assert.AssertionError({ message: "Scheduled lifetime failed to settle." })), 500); })]); }
  finally { realClearTimeout(timer); }
}
test("scheduled configuration is exact, bounded, opt-in and validated before work", async () => {
  assert.equal(parseProofReconciliationOptions(undefined), undefined);
  assert.equal(parseProofReconciliationOptions("disabled"), undefined);
  assert.deepEqual(parseProofReconciliationOptions(JSON.stringify(options)), options);
  for (const batchLimit of [1, 20]) for (const budgetMs of [1000, 30000]) assert.ok(parseProofReconciliationOptions(JSON.stringify({ ...options, batchLimit, budgetMs })));
  const bad: unknown[] = [null, false, {}, "", " ", "enabled", "{}", "[]", "null", "{" , "a".repeat(257)];
  for (const value of [0, 21, 1.5, "2", null, false]) bad.push(JSON.stringify({ ...options, batchLimit: value }));
  for (const value of [999, 30001, 1000.5, "1000", null]) bad.push(JSON.stringify({ ...options, budgetMs: value }));
  for (const key of Object.keys(options)) { const partial = { ...options } as Record<string, unknown>; delete partial[key]; bad.push(JSON.stringify(partial)); }
  bad.push(JSON.stringify({ ...options, version: 2 }), JSON.stringify({ ...options, enabled: false }), JSON.stringify({ ...options, extra: true }));
  for (const value of bad) assert.throws(() => parseProofReconciliationOptions(value));
  let opened = false;
  await assert.rejects(runProofReconciliation({ ...options, batchLimit: 21 }, async () => { opened = true; })); assert.equal(opened, false);
});
test("bounded runner reports completed observations only, stops at batch limit and redacts database failure", async () => {
  for (const outcomes of [["finalized", "abandoned", "deferred"], ["deferred", undefined]] as const) {
    let calls = 0;
    const report = await runProofReconciliation(options, async (_signal, work) => work({ async reconcileNextReservation() { return outcomes[calls++]; } }));
    assert.equal(calls, 2);
    assert.deepEqual(report, { event: "proof_reconciliation", status: outcomes[1] === undefined ? "completed" : "batch_limit", examined: outcomes[1] === undefined ? 1 : 2,
      finalized: outcomes[0] === "finalized" ? 1 : 0, abandoned: outcomes[1] === "abandoned" ? 1 : 0, deferred: outcomes[0] === "deferred" ? 1 : 0 });
    assert.equal(Object.isFrozen(report), true);
  }
  const report = await runProofReconciliation(options, async () => { throw new Error("private database/customer/object diagnostic"); });
  assert.deepEqual(report, { event: "proof_reconciliation", status: "unavailable", examined: 0, finalized: 0, abandoned: 0, deferred: 0 });
});
test("total budget covers late object work and cleanup; late callbacks cannot start next work or change the frozen report", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const target of ["work", "cleanup"] as const) {
    let release!: () => void; let calls = 0; let signal!: AbortSignal;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const running = runProofReconciliation({ ...options, batchLimit: 20 }, async (abort, work) => {
      signal = abort;
      await work({ async reconcileNextReservation() { calls++; if (target === "work") await pending; return target === "work" ? "finalized" : undefined; } });
      if (target === "cleanup") await pending;
    });
    await turn(); t.mock.timers.tick(1000);
    const report = await watchdog(running);
    assert.equal(signal.aborted, true); assert.equal(report.status, "budget_exhausted"); assert.equal(report.examined, 0);
    const before = JSON.stringify(report); release(); await turn();
    assert.equal(calls, 1); assert.equal(JSON.stringify(report), before);
  }
});
test("aborted SQL session retires lazy connect and active query, rejects escaped/late operations and passes bounded native pg policy", async () => {
  for (const target of ["connect", "query"] as const) {
    const abort = new AbortController(); let release!: () => void; let calls = 0; let ends = 0;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const session = createHyperdrivePgRequestSession({ connectionString: "synthetic" }, { create(_connection, timeouts) {
      assert.deepEqual(timeouts, WORKER_RECONCILIATION_PG_TIMEOUTS);
      return { async connect() { if (target === "connect") await pending; }, async query() { calls++; if (target === "query") await pending; return { rows: [] }; }, async end() { ends++; } };
    } }, abort.signal);
    const running = session(async (sql) => { await sql.query("first"); await sql.query("must never run"); });
    const rejected = assert.rejects(running, /database session is unavailable/);
    await turn(); abort.abort(); release(); await watchdog(rejected);
    assert.equal(calls, target === "connect" ? 0 : 1); assert.equal(ends, 1);
  }
});
test("invocation abort prevents native R2 follow-up/fence/delete operations and cancels a pending proof stream", async () => {
  let cancelled = false; let puts = 0; let deletes = 0;
  const abort = new AbortController();
  const store = createR2PrivateObjectStore({ async put() { puts++; return {}; }, async get() { return { size: 2, httpMetadata: { contentType: "image/png" }, body: new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } }, { highWaterMark: 0 }) }; }, async delete() { deletes++; } }, abort.signal);
  const reading = assert.rejects(store.get("private"), /unavailable/); await turn(); abort.abort(); await watchdog(reading);
  await assert.rejects(store.fenceMissing("private"), /unavailable/);
  await assert.rejects(store.put({ objectKey: "private", bytes: new Uint8Array([1]), mediaType: "image/png" }), /unavailable/);
  await assert.rejects(store.delete("private")); assert.equal(puts, 0); assert.equal(deletes, 0); assert.equal(cancelled, true);
});
test("packaged scheduled disabled/malformed settings fail before application input or binding I/O and log one safe aggregate", async (t) => {
  const value = await input();
  const artifacts = { workspace: value.workspace, document: "", checkoutPath: "", publicCsp: "" };
  const worker = createPackagedWorker(artifacts); const logs: string[] = []; let inputReads = 0;
  t.mock.method(console, "info", (text: string) => { logs.push(text); });
  for (const RF_PROOF_RECONCILIATION of [undefined, "disabled"]) await worker.scheduled({ scheduledTime: 9999999999999, cron: "private-untrusted-controller" }, { ...(RF_PROOF_RECONCILIATION === undefined ? {} : { RF_PROOF_RECONCILIATION }), get RF_APPLICATION_INPUT(): string { inputReads++; return "invalid"; } });
  // Preserve getter laziness rather than spreading it into the test environment.
  assert.equal(logs.length, 2); assert.equal(inputReads, 0);
  for (const text of logs) assert.deepEqual(JSON.parse(text), { event: "proof_reconciliation", status: "disabled", examined: 0, finalized: 0, abandoned: 0, deferred: 0 });
  logs.length = 0;
  await assert.rejects(worker.scheduled({}, { RF_PROOF_RECONCILIATION: "invalid", get RF_APPLICATION_INPUT(): string { inputReads++; return "invalid"; } }), { message: "Proof reconciliation is unavailable." });
  assert.deepEqual(JSON.parse(logs[0]!), { event: "proof_reconciliation", status: "configuration_error", examined: 0, finalized: 0, abandoned: 0, deferred: 0 });
  assert.equal(inputReads, 0);
  const report = { event: "proof_reconciliation", status: "completed", examined: 0, finalized: 0, abandoned: 0, deferred: 0, private: "must-not-log" };
  logProofReconciliationReport(report as ProofReconciliationReport); assert.doesNotMatch(logs.at(-1)!, /private|must-not-log/);
  for (const deferred of [-1, 21, NaN, Infinity, 0.5]) assert.throws(() => logProofReconciliationReport({ ...report, examined: deferred, deferred } as ProofReconciliationReport));
});

test("aborted schedule never constructs a late SQL client, and pending lazy connect is inside the total budget", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let created = 0; let queried = 0; let ended = 0; let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const running = runProofReconciliation(options, async (signal, work) => {
    const session = createHyperdrivePgRequestSession({ connectionString: "synthetic" }, { create() {
      created++; return { async connect() { await pending; }, async query() { queried++; return { rows: [] }; }, async end() { ended++; } };
    } }, signal);
    await session(async (sql) => work({ async reconcileNextReservation() { await sql.query("must not escape late connect"); return undefined; } }));
  });
  await turn(); assert.equal(created, 1); t.mock.timers.tick(1000);
  const report = await watchdog(running); assert.equal(report.status, "budget_exhausted"); assert.equal(ended, 1);
  release(); await turn(); assert.equal(queried, 0);
  const abort = new AbortController(); abort.abort();
  await assert.rejects(createHyperdrivePgRequestSession({ connectionString: "synthetic" }, { create() { created++; throw new Error("Must not construct."); } }, abort.signal)(async (sql) => sql.query("never")), /database session is unavailable/);
  assert.equal(created, 1);
});
