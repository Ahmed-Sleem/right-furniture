import assert from "node:assert/strict";
import test from "node:test";
import { createHyperdrivePgRequestSession, createR2PrivateObjectStore, type WorkerPgClientFactory } from "../src/adapters/worker-production.js";
import { withinTransaction, type SqlExecutor } from "../src/database-boundary.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { SignedP5QuoteTokens } from "../src/workflows/p5-signed-quote.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6ProofRepository } from "../src/workflows/p6-repository.js";
import { P6ProofWorkflow } from "../src/workflows/p6-workflow.js";
import { createP5PublicRequestHandler } from "../src/workflows/p5-public.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT as config, createSequenceFactory, createOrderReferenceFactory, p5PublicRequest, p5OrderBody, p5QuoteBody } from "./support/p5-fixtures.js";
import { SyntheticPrivateObjectStore, p6Png } from "./support/p6-fixtures.js";

function recording() {
  const events: string[] = []; let count = 0;
  const controls = { connect: false, query: false, end: false };
  const clients: WorkerPgClientFactory = { create(value) {
    assert.equal(value, "synthetic-session-only"); const id = ++count; events.push(`${id}:create`);
    return {
      async connect() { events.push(`${id}:connect`); if (controls.connect) throw new Error("synthetic-connect-private"); },
      async query<Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) {
        events.push(`${id}:${statement}:${JSON.stringify(values)}`); if (controls.query) throw new Error("synthetic-query-private");
        return { rows: [{ id }] as unknown as readonly Row[] };
      },
      async end() { events.push(`${id}:end`); if (controls.end) throw new Error("synthetic-end-private"); },
    };
  } };
  const binding = { connectionString: "synthetic-session-only" };
  return { run: createHyperdrivePgRequestSession(binding, clients), binding, events, controls };
}

test("Worker request SQL session is lazy, snapshots binding, shares one transaction client and retires escaped executors", async () => {
  const { run, binding, events } = recording();
  assert.deepEqual(events, []); assert.equal(await run(async () => "no SQL"), "no SQL"); assert.deepEqual(events, []);
  binding.connectionString = "must-not-be-read";
  let escaped: SqlExecutor | undefined;
  const result = await run(async (sql) => {
    escaped = sql;
    return withinTransaction(sql, async () => {
      assert.equal((await sql.query<{ id: number }>("SELECT one", [1, "safe"])).rows[0]!.id, 1);
      await sql.exec("INSERT two"); return "known receipt";
    });
  });
  assert.equal(result, "known receipt");
  assert.deepEqual(events, ["1:create", "1:connect", "1:BEGIN;:undefined", '1:SELECT one:[1,"safe"]', "1:INSERT two:undefined", "1:COMMIT;:undefined", "1:end"]);
  const before = [...events]; await assert.rejects(escaped!.query("too late"), /^Error: The database session is unavailable\.$/u);
  assert.deepEqual(events, before);
});

test("Worker request SQL session isolates interleaved requests and coalesces concurrent lazy first-use connections", async () => {
  const { run, events } = recording(); let release!: () => void; const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = run(async (sql) => {
    const values = await Promise.all([sql.query<{ id: number }>("first-a"), sql.query<{ id: number }>("first-b")]);
    await gate; assert.equal((await sql.query<{ id: number }>("first-after")).rows[0]!.id, values[0]!.rows[0]!.id);
    return values.map((value) => value.rows[0]!.id);
  });
  const second = await run(async (sql) => (await sql.query<{ id: number }>("second")).rows[0]!.id);
  release(); const ids = await first; assert.deepEqual(ids, [1, 1]); assert.equal(second, 2);
  assert.equal(events.filter((value) => value.endsWith(":create")).length, 2);
  assert.equal(events.filter((value) => value.endsWith(":connect")).length, 2);
  assert.equal(events.filter((value) => value.endsWith(":end")).length, 2);
});

test("Worker request SQL session rolls back on same client; connect/query/cleanup failures preserve original outcome", async () => {
  const { run, events, controls } = recording();
  controls.end = true;
  let accepted: string | undefined;
  await assert.doesNotReject(async () => { accepted = await run(async (sql) => withinTransaction(sql, async () => { await sql.exec("INSERT accepted"); return "committed receipt"; })); });
  assert.equal(accepted, "committed receipt");
  const failure = new Error("original-domain-error");
  await assert.rejects(run(async (sql) => withinTransaction(sql, async () => { await sql.query("SELECT locked"); throw failure; })), (error) => error === failure);
  assert.ok(events.includes("2:ROLLBACK;:undefined")); assert.ok(!events.includes("2:COMMIT;:undefined"));
  controls.connect = true;
  await assert.rejects(run(async (sql) => { await Promise.all([sql.query("no-a"), sql.query("no-b")]); }), /synthetic-connect-private/u);
  assert.equal(events.filter((value) => value === "3:create").length, 1); assert.ok(events.includes("3:end"));
  assert.ok(!events.some((value) => value.includes(":no-")));
  controls.connect = false; controls.query = true;
  await assert.rejects(run(async (sql) => { await sql.exec("query failure"); }), /synthetic-query-private/u);
  assert.ok(events.includes("4:end"));
  const before = [...events]; await assert.rejects(run(async () => { throw failure; }), (error) => error === failure); assert.deepEqual(events, before);
  const createFailure = createHyperdrivePgRequestSession({ connectionString: "synthetic" }, { create() { throw failure; } });
  await assert.rejects(createFailure(async (sql) => { await sql.query("SELECT never"); }), (error) => error === failure);
});

test("Worker request R2 get normalizes real null and synthetic undefined misses without object-body reads", async () => {
  for (const miss of [null, undefined]) {
    const store = createR2PrivateObjectStore({ async put() {}, async get() { return miss; }, async delete() {} });
    await assert.doesNotReject(async () => { assert.equal(await store.get("synthetic-missing-private-object"), undefined); });
  }
});

test("Worker request SQL session executes actual signed P5 order/replay/rollback and P6 proof transactions on one client per request", async () => {
  const database = await createMigratedSyntheticDatabase(); const executor = pgliteExecutor(database);
  const sessions: string[][] = [];
  const run = createHyperdrivePgRequestSession({ connectionString: "synthetic-session-only" }, { create() {
    const events: string[] = []; sessions.push(events);
    return { async connect() { events.push("connect"); }, async end() { events.push("end"); },
      async query<Row extends Record<string, unknown>>(sql: string, values?: readonly unknown[]) {
        events.push(sql.trim().split(/\s/u)[0]!); return executor.query<Row>(sql, values);
      },
    };
  } });
  const capabilities = new P6ProofCapabilityService(new TextEncoder().encode("synthetic-session-proof-key-00001"), { now: () => P5_NOW });
  const receipts = new L4InstapayReceiptService({ mode: "synthetic", instructions: { version: "v1", recipientLabel: "Synthetic Recipient", recipientAddress: "synthetic@recipient.test" } }, capabilities);
  const quoteTokens = new SignedP5QuoteTokens(new TextEncoder().encode("synthetic-session-quote-key-00001"), config, { now: () => P5_NOW });
  const ids = createSequenceFactory(); const references = createOrderReferenceFactory();
  const objects = new SyntheticPrivateObjectStore(); let fail = false;
  const workflow = (sql: SqlExecutor) => new P6ProofWorkflow(new P6ProofRepository(sql, { now: () => P5_NOW }), capabilities, objects);
  const handler = (sql: SqlExecutor) => {
    const repository = new P5OrderRepository(sql, validateP5WorkflowConfig(config), {
      now: () => P5_NOW, idFactory: ids, publicReferenceFactory: references,
      instapayReceipts: fail ? { initialize: async () => { throw new Error("synthetic receipt failure"); } } as unknown as L4InstapayReceiptService : receipts,
    });
    return createP5PublicRequestHandler(config, { repository, quoteTokens, turnstileVerifier: { async verify(input) { return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } },
      instapayProof: { mode: "synthetic", workflow: workflow(sql), rateLimiter: { async consume() { return true; } } },
    });
  };
  const request = (body: unknown, key = "synthetic-session-order-key-00000001") => p5PublicRequest("/api/v1/public/orders", body, { headers: { "Idempotency-Key": key } });
  try {
    const response = await run(async (sql) => handler(sql)(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody())));
    assert.equal(response.status, 200); assert.equal(sessions.length, 0, "quote is entirely server-authoritative memory, no client");
    const token = (await response.json() as { data: { quote_token: string } }).data.quote_token;
    const body = p5OrderBody(token, { payment_method: "instapay" });
    const created = await run(async (sql) => handler(sql)(request(body))); assert.equal(created.status, 201);
    const receipt = (await created.json() as { data: { reference: string; payment_state: string; instapay: { proof_upload: { capability: string } } } }).data;
    assert.equal(receipt.payment_state, "awaiting_proof");
    const replay = await run(async (sql) => handler(sql)(request(body))); assert.equal(replay.status, 200); assert.deepEqual((await replay.json() as { data: unknown }).data, receipt);
    fail = true;
    const rejected = await run(async (sql) => handler(sql)(request(body, "synthetic-session-rollback-key-000001"))); assert.equal(rejected.status, 500); assert.ok(!(await rejected.text()).includes("synthetic receipt failure"));
    assert.equal((await database.query<{ count: number }>("SELECT count(*)::int AS count FROM orders")).rows[0]!.count, 1);
    assert.ok(sessions[2]!.includes("ROLLBACK;")); assert.ok(!sessions[2]!.includes("COMMIT;"));
    fail = false;
    const proofContext = { orderReference: receipt.reference, idempotencyKey: "synthetic-session-upload-key-0000001" };
    await run(async (sql) => workflow(sql).submitProof(receipt.instapay.proof_upload.capability, [p6Png()], proofContext));
    const after = await database.query("SELECT * FROM proof_objects");
    await run(async (sql) => workflow(sql).submitProof(receipt.instapay.proof_upload.capability, [p6Png()], proofContext));
    assert.deepEqual((await database.query("SELECT * FROM proof_objects")).rows, after.rows);
    assert.equal((await database.query<{ payment_state: string }>("SELECT payment_state FROM orders")).rows[0]!.payment_state, "awaiting_manual_check");
    assert.equal(sessions.length, 5);
    for (const events of sessions) { assert.equal(events[0], "connect"); assert.equal(events.at(-1), "end"); assert.equal(events.filter((value) => value === "connect").length, 1); }
  } finally { await database.close(); }
});
