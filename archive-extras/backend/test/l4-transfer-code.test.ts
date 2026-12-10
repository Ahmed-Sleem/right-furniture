import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP5PublicHandler } from "../src/adapters/p5-node.js";
import { withinTransaction } from "../src/database-boundary.js";
import {
  generateL4TransferCode,
  insertL4InstapayAttempt,
  L4_TRANSFER_CODE_MAX_ATTEMPTS,
} from "../src/workflows/l4-transfer-code.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { acceptingTurnstileVerifier } from "./support/p4-fixtures.js";
import {
  P5_NOW, TEST_P5_WORKFLOW_INPUT, createSequenceFactory, createOrderReferenceFactory,
  createSyntheticQuoteTokens, p5PublicRequest, p5QuoteBody, p5OrderBody, p5Key,
} from "./support/p5-fixtures.js";

const CODE_A = "RF-222222222222";
const CODE_B = "RF-333333333333";
const CODE_C = "RF-444444444444";
const ORDER_TABLES = ["customers", "orders", "order_lines", "payment_attempts", "order_events", "audit_events", "idempotency_keys"] as const;

test("L4 candidate generator uses native cryptographic entropy and maps all 256 byte values without biased symbols", (context) => {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const seen: string[] = [];
  let nextByte = 0;
  const entropy = context.mock.method(crypto, "getRandomValues", (bytes: Uint8Array) => {
    assert.equal(bytes.length, 12);
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = nextByte++ % 256;
    return bytes;
  });
  for (let index = 0; index < 64; index += 1) {
    const code = generateL4TransferCode();
    assert.match(code, /^RF-[2-9A-HJ-NP-Z]{12}$/u);
    seen.push(...code.slice(3));
  }
  assert.equal(entropy.mock.callCount(), 64, "each code requires fresh native entropy");
  assert.deepEqual(seen, Array.from({ length: 768 }, (_, index) => alphabet[index % 32]));
});

async function harness(codeFactory: () => string) {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);
  const repository = new P5OrderRepository(executor, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), {
    now: () => P5_NOW,
    idFactory: createSequenceFactory(),
    publicReferenceFactory: createOrderReferenceFactory(),
    transferCodeFactory: codeFactory,
  });
  const handler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
    repository, turnstileVerifier: acceptingTurnstileVerifier, quoteTokens: createSyntheticQuoteTokens(),
  });
  async function submit(key: string, method = "instapay", overrides: Record<string, unknown> = {}) {
    const quote = await handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()));
    assert.equal(quote.status, 200);
    const token = (await quote.json() as { data: { quote_token: string } }).data.quote_token;
    return await handler(p5PublicRequest("/api/v1/public/orders", p5OrderBody(token, {
      payment_method: method, ...overrides,
    }), { headers: { "Idempotency-Key": p5Key(key) } }));
  }
  return { database, executor, repository, handler, submit };
}

async function counts(database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>) {
  const result: Record<string, number> = {};
  for (const table of ORDER_TABLES) {
    const rows = await database.query<{ count: string | number }>(`SELECT count(*) AS count FROM ${table};`);
    result[table] = Number(rows.rows[0]?.count);
  }
  return result;
}

test("L4 retries only code collisions in the order transaction, preserves replay, and does not expose internal references", async () => {
  const queue = [CODE_A, CODE_A, CODE_B];
  let calls = 0;
  const store = await harness(() => { calls += 1; return queue.shift() ?? CODE_A; });
  try {
    const first = await store.submit("l4-first");
    assert.equal(first.status, 201);
    const receipt = await first.text();
    assert.equal(first.headers.get("Cache-Control"), "no-store");
    assert.equal(calls, 1);
    const second = await store.submit("l4-second");
    assert.equal(second.status, 201, "a collision must not abort PostgreSQL's enclosing transaction");
    assert.equal(calls, 3);
    const retry = await store.submit("l4-first");
    assert.equal(retry.status, 200);
    assert.deepEqual((await retry.json() as { data: unknown }).data, (JSON.parse(receipt) as { data: unknown }).data);
    assert.equal(calls, 3, "an exact replay never regenerates the bound code");
    assert.equal((await store.submit("l4-cod", "cod")).status, 201);
    assert.equal((await store.submit("l4-card", "card")).status, 422);
    assert.equal(calls, 3, "COD and disabled card never request a transfer code");
    const attempts = await store.database.query<{ id: string; order_id: string; method: string; state: string; manual_reference: string | null; amount_piastres: number | string }>(
      "SELECT id, order_id, method, state, manual_reference, amount_piastres FROM payment_attempts ORDER BY id;",
    );
    assert.deepEqual(attempts.rows.map((row) => [row.method, row.state, row.manual_reference, Number(row.amount_piastres)]), [
      ["instapay", "awaiting_proof", CODE_A, 3_590_000],
      ["instapay", "awaiting_proof", CODE_B, 3_590_000],
      ["cod", "pay_on_delivery", null, 3_590_000],
    ]);
    const error = await store.submit("l4-first", "instapay", { name: "Changed Synthetic Customer" });
    assert.equal(error.status, 409);
    const projections: unknown[] = [receipt, await second.text(), await error.text()];
    for (const attempt of attempts.rows) projections.push(await store.repository.getOrder(attempt.order_id));
    projections.push(await store.repository.listOrders(10, undefined, undefined, undefined));
    projections.push(await store.repository.listCustomers(10, undefined, undefined));
    const customers = await store.database.query<{ id: string }>("SELECT id FROM customers;");
    for (const customer of customers.rows) projections.push(await store.repository.getCustomer(customer.id));
    projections.push(await store.repository.aggregateOrders(new Date(P5_NOW - 86_400_000), new Date(P5_NOW)));
    // Inspect every persisted non-attempt record, including events/audit/idempotency/contact snapshots.
    for (const table of ORDER_TABLES.filter((table) => table !== "payment_attempts")) {
      projections.push((await store.database.query(`SELECT row_to_json(t) AS record FROM ${table} t;`)).rows);
    }
    for (const projection of projections) {
      assert.equal(JSON.stringify(projection).includes(CODE_A), false, "no code leaks into an unrelated receipt/read/evidence record");
      assert.equal(JSON.stringify(projection).includes(CODE_B), false);
    }
  } finally {
    await store.database.close();
  }
});

test("L4 five-collision exhaustion and invalid or failed generators roll back every new record with generic errors", async () => {
  let generate = () => CODE_A;
  let calls = 0;
  const store = await harness(() => { calls += 1; return generate(); });
  try {
    assert.equal((await store.submit("l4-existing")).status, 201);
    const before = await counts(store.database);
    calls = 0;
    const exhausted = await store.submit("l4-exhausted", "instapay", { name: "Must Roll Back" });
    assert.equal(exhausted.status, 503);
    assert.equal(calls, L4_TRANSFER_CODE_MAX_ATTEMPTS);
    assert.equal(calls, 5);
    assert.equal((await exhausted.text()).includes(CODE_A), false);
    assert.deepEqual(await counts(store.database), before);
    const customer = await store.database.query<{ latest_name: string }>("SELECT latest_name FROM customers;");
    assert.equal(customer.rows[0]?.latest_name, "Synthetic Order Customer", "customer upsert also rolls back");
    for (const invalid of ["RF-000000000000", "rf-222222222222", "RF-IIIIIIIIIIII", "RF-22222222222", "RF-222222222222\n", "private-value"]) {
      calls = 0;
      generate = () => invalid;
      const response = await store.submit("l4-invalid");
      assert.equal(response.status, 503);
      assert.equal(calls, 1);
      assert.equal((await response.text()).includes(invalid), false);
      assert.deepEqual(await counts(store.database), before);
    }
    generate = () => { throw new Error(`secret-shaped synthetic failure ${CODE_A}`); };
    const failed = await store.submit("l4-entropy-failed");
    assert.equal(failed.status, 503);
    assert.equal((await failed.text()).includes(CODE_A), false);
    assert.deepEqual(await counts(store.database), before);
    // The failed idempotency claim rolled back: the same key may now succeed.
    generate = () => CODE_B;
    assert.equal((await store.submit("l4-exhausted", "instapay", { name: "Must Roll Back" })).status, 201);
  } finally {
    await store.database.close();
  }
});

test("L4 binding is database-immutable while capability updates work and unrelated constraint violations are not retried", async () => {
  const store = await harness(() => CODE_A);
  try {
    assert.equal((await store.submit("l4-binding")).status, 201);
    const result = await store.database.query<{ id: string; order_id: string }>("SELECT id, order_id FROM payment_attempts;");
    const attempt = result.rows[0]!;
    for (const reference of [CODE_B, null]) {
      await assert.rejects(() => store.database.query("UPDATE payment_attempts SET manual_reference = $1 WHERE id = $2;", [reference, attempt.id]), /transfer reference is immutable/);
    }
    for (const column of ["order_id", "id"]) {
      await assert.rejects(() => store.database.query(`UPDATE payment_attempts SET ${column} = $1 WHERE id = $2;`, [
        "70000000-0000-7000-8000-000000000099", attempt.id,
      ]), /transfer reference is immutable/, "attempt/order identity cannot move the code binding");
    }
    await store.database.query("UPDATE payment_attempts SET capability_version = capability_version + 1 WHERE id = $1;", [attempt.id]);
    let calls = 0;
    await assert.rejects(() => withinTransaction(store.executor, async () => {
      await insertL4InstapayAttempt(store.executor, {
        attemptId: "70000000-0000-7000-8000-000000000001", orderId: attempt.order_id,
        amountPiastres: 3_590_000, timestamp: new Date(P5_NOW).toISOString(),
      }, () => { calls += 1; return CODE_C; });
    }), /payment_attempts_one_attempt_per_order/);
    assert.equal(calls, 1, "the one-attempt violation must not be swallowed as a code collision");
    const unchanged = await store.database.query<{ manual_reference: string; capability_version: number }>("SELECT manual_reference, capability_version FROM payment_attempts;");
    assert.deepEqual(unchanged.rows, [{ manual_reference: CODE_A, capability_version: 1 }]);
    const cod = await store.submit("l4-null-binding", "cod");
    assert.equal(cod.status, 201);
    await assert.rejects(() => store.database.query("UPDATE payment_attempts SET manual_reference = $1 WHERE method = 'cod';", [CODE_B]), /transfer reference is immutable/);
  } finally {
    await store.database.close();
  }
});

test("L4 concurrent distinct orders resolve a shared first candidate and replay without duplicate attempts", async () => {
  const codes = [CODE_A, CODE_A, CODE_B];
  let calls = 0;
  const store = await harness(() => { calls += 1; return codes.shift() ?? CODE_C; });
  try {
    const responses = await Promise.all([store.submit("l4-concurrent-a"), store.submit("l4-concurrent-b")]);
    assert.deepEqual(responses.map((response) => response.status), [201, 201]);
    const retry = await Promise.all([store.submit("l4-concurrent-a"), store.submit("l4-concurrent-a")]);
    assert.deepEqual(retry.map((response) => response.status), [200, 200]);
    assert.equal(calls, 3);
    const rows = await store.database.query<{ manual_reference: string }>("SELECT manual_reference FROM payment_attempts ORDER BY manual_reference;");
    assert.deepEqual(rows.rows, [{ manual_reference: CODE_A }, { manual_reference: CODE_B }]);
    assert.deepEqual(await counts(store.database), {
      customers: 1, orders: 2, order_lines: 2, payment_attempts: 2, order_events: 2, audit_events: 2, idempotency_keys: 2,
    });
  } finally {
    await store.database.close();
  }
});
