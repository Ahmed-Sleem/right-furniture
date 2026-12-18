import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP5PublicHandler } from "../src/adapters/p5-node.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P5OrderRepository, type P5OrderReceipt } from "../src/workflows/p5-repository.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6ProofRepository } from "../src/workflows/p6-repository.js";
import { P6ProofWorkflow } from "../src/workflows/p6-workflow.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { acceptingTurnstileVerifier } from "./support/p4-fixtures.js";
import {
  P5_NOW, TEST_P5_WORKFLOW_INPUT, createSequenceFactory, createOrderReferenceFactory,
  createSyntheticQuoteTokens, p5Key, p5OrderBody, p5PublicRequest, p5QuoteBody,
} from "./support/p5-fixtures.js";
import { createP6SequenceFactory, p6Png, SyntheticPrivateObjectStore } from "./support/p6-fixtures.js";

const CONFIG = {
  mode: "synthetic",
  instructions: { version: "synthetic-instructions-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "receipt@synthetic.test" },
};
const TABLES = ["customers", "orders", "order_lines", "payment_attempts", "order_events", "audit_events", "idempotency_keys"];

async function fixture(ttlSeconds = 60) {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);
  let now = P5_NOW;
  let codeCalls = 0;
  const ids = createSequenceFactory();
  const references = createOrderReferenceFactory();
  const capabilities = new P6ProofCapabilityService(new TextEncoder().encode("synthetic-l4-receipt-key-material-0001"), {
    now: () => now, ttlSeconds,
  });
  const receipts = new L4InstapayReceiptService(CONFIG, capabilities);
  const repositoryWith = (service?: L4InstapayReceiptService) => new P5OrderRepository(executor, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), {
    now: () => now, idFactory: ids, publicReferenceFactory: references,
    transferCodeFactory: () => `RF-${String(++codeCalls + 1).repeat(12)}`,
    ...(service === undefined ? {} : { instapayReceipts: service }),
  });
  const repository = repositoryWith(receipts);
  const proofRepository = new P6ProofRepository(executor, { now: () => now, idFactory: createP6SequenceFactory() });
  const objects = new SyntheticPrivateObjectStore();
  const workflow = new P6ProofWorkflow(proofRepository, capabilities, objects);
  async function submit(key = "l4-receipt", method = "instapay", repo = repository, overrides: Record<string, unknown> = {}) {
    const submission = parseP5OrderSubmission(p5OrderBody("q".repeat(40), { payment_method: method, ...overrides }));
    return await repo.createOrder(submission, {
      catalogVersion: TEST_P5_WORKFLOW_INPUT.catalog.version, items: submission.items,
      expiresAt: new Date(now + 300_000).toISOString(),
    }, p5Key(key), "rf_l4_receipt_test");
  }
  return { database, executor, repository, repositoryWith, capabilities, receipts, proofRepository, workflow, objects, submit,
    advance: (ms: number) => { now += ms; }, codeCalls: () => codeCalls };
}

function continuation(receipt: P5OrderReceipt) {
  assert.equal(receipt.instapay?.kind, "awaiting_proof");
  if (receipt.instapay?.kind !== "awaiting_proof") throw new Error("synthetic continuation required");
  return receipt.instapay;
}

async function persisted(database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>) {
  const result: Record<string, unknown> = {};
  for (const table of TABLES) result[table] = (await database.query(`SELECT row_to_json(t) AS record FROM ${table} t ORDER BY id;`)).rows;
  return result;
}

test("L4 receipt service accepts only explicit synthetic bounded instructions and snapshots a defensive copy", async () => {
  const store = await fixture();
  try {
    for (const config of [undefined, {}, { ...CONFIG, mode: "production" }, { ...CONFIG, mode: "disabled" },
      { ...CONFIG, extra: true }, { ...CONFIG, instructions: { ...CONFIG.instructions, recipientAddress: "real@example.com" } },
      { ...CONFIG, instructions: { ...CONFIG.instructions, recipientLabel: "<script>" } },
      { ...CONFIG, instructions: { ...CONFIG.instructions, version: "bad version" } },
      { ...CONFIG, instructions: { ...CONFIG.instructions, recipientAddress: "https://synthetic.test" } }]) {
      assert.throws(() => new L4InstapayReceiptService(config, store.capabilities));
    }
    const config = structuredClone(CONFIG);
    const service = new L4InstapayReceiptService(config, store.capabilities);
    config.instructions.recipientLabel = "Changed outside service";
    const receipt = continuation(await store.submit("defensive", "instapay", store.repositoryWith(service)));
    assert.deepEqual(receipt.instructions, CONFIG.instructions);
    const reread = continuation(await store.submit("defensive", "instapay", store.repositoryWith(service)));
    assert.notStrictEqual(receipt.instructions, reread.instructions);
  } finally { await store.database.close(); }
});

test("L4 initial receipt has exact code/amount/claims, retries identically across instruction changes, and persists no token", async () => {
  const store = await fixture();
  try {
    const receipt = await store.submit();
    const initial = continuation(receipt);
    assert.equal(receipt.paymentState, "awaiting_proof");
    assert.equal(initial.transferCode, "RF-222222222222");
    assert.equal(initial.expectedTotalPiastres, 3_590_000);
    assert.equal(initial.currency, "EGP");
    assert.deepEqual(Object.keys(initial).sort(), ["currency", "expectedTotalPiastres", "instructions", "kind", "proofUpload", "transferCode"]);
    assert.equal(new Date(initial.proofUpload.expiresAt).getTime(), P5_NOW + 60_000);
    const verification = await store.capabilities.verify(initial.proofUpload.capability, { orderReference: receipt.reference });
    assert.equal(verification.kind, "valid");
    if (verification.kind !== "valid") throw new Error("expected valid claims");
    assert.equal(verification.claims.capabilityVersion, 1);
    const orderId = (await store.database.query<{ id: string }>("SELECT id FROM orders;")).rows[0]!.id;
    await assert.rejects(() => store.receipts.initialize(store.executor, orderId, receipt.reference, P5_NOW), /continuation is unavailable/);
    const attempts = await store.database.query<{ id: string; capability_version: number; capability_expires_at: Date; manual_instructions_snapshot: unknown }>(
      "SELECT id, capability_version, capability_expires_at, manual_instructions_snapshot FROM payment_attempts;",
    );
    assert.equal(attempts.rows[0]?.id, verification.claims.attemptId);
    assert.equal(attempts.rows[0]?.capability_version, 1);
    assert.deepEqual(attempts.rows[0]?.manual_instructions_snapshot, CONFIG.instructions);
    const before = await persisted(store.database);
    assert.equal(JSON.stringify(before).includes(initial.proofUpload.capability), false);
    assert.equal(JSON.stringify(before).includes("synthetic-l4-receipt-key-material"), false);
    const newService = new L4InstapayReceiptService({ ...CONFIG, instructions: {
      version: "synthetic-instructions-v2", recipientLabel: "Another Synthetic Recipient", recipientAddress: "another@synthetic.test",
    } }, store.capabilities);
    store.advance(1000);
    const retry = await store.submit("l4-receipt", "instapay", store.repositoryWith(newService));
    assert.equal(retry.replayed, true);
    assert.deepEqual(retry.instapay, initial, "replay must use the persisted original snapshot and claims");
    const concurrent = await Promise.all([store.submit(), store.submit()]);
    assert.deepEqual(concurrent.map((result) => result.instapay), [initial, initial]);
    assert.equal(store.codeCalls(), 1);
    assert.deepEqual(await persisted(store.database), before, "replay writes no version/expiry/instructions/evidence changes");
    const id = attempts.rows[0]!.id;
    await assert.rejects(() => store.database.query("UPDATE payment_attempts SET manual_instructions_snapshot = '{}'::jsonb WHERE id = $1;", [id]), /snapshot is immutable/);
    await assert.rejects(() => store.database.query("UPDATE payment_attempts SET manual_instructions_snapshot = NULL WHERE id = $1;", [id]), /snapshot is immutable/);
    await assert.rejects(() => store.workflow.issueUploadCapability(id, receipt.reference), /revision_conflict/);
    assert.deepEqual(await persisted(store.database), before);
  } finally { await store.database.close(); }
});

test("L4 expires initial claims exactly without renewal and rejects changed fingerprints or expired idempotency", async () => {
  const store = await fixture();
  try {
    const first = continuation(await store.submit());
    store.advance(59_999);
    assert.deepEqual((await store.submit()).instapay, first);
    const before = await persisted(store.database);
    store.advance(1);
    assert.deepEqual((await store.submit()).instapay, { kind: "support_required" });
    assert.equal((await store.capabilities.verify(first.proofUpload.capability)).kind, "expired");
    await assert.rejects(() => store.submit("l4-receipt", "instapay", store.repository, { name: "Changed Customer" }), /idempotency_conflict/);
    await assert.rejects(() => store.submit("l4-receipt", "cod"), /idempotency_conflict/);
    assert.deepEqual(await persisted(store.database), before);
    store.advance(86_400_000);
    await assert.rejects(() => store.submit(), /idempotency_conflict/);
    assert.deepEqual(await persisted(store.database), before);
  } finally { await store.database.close(); }
});

test("L4 generated continuation feeds the existing P6 private workflow once and cannot trigger receipt-managed reissue", async () => {
  const store = await fixture();
  try {
    const receipt = await store.submit();
    const initial = continuation(receipt);
    const verified = await store.capabilities.verify(initial.proofUpload.capability);
    if (verified.kind !== "valid") throw new Error("expected valid claims");
    await assert.rejects(() => store.workflow.submitProof(`${initial.proofUpload.capability}x`, [p6Png()]), /capability_invalid/);
    const wrongAttempt = await store.capabilities.issue({ ...verified.claims, attemptId: "70000000-0000-7000-8000-000000000099" });
    await assert.rejects(() => store.workflow.submitProof(wrongAttempt.capability, [p6Png()]));
    const submission = { orderReference: receipt.reference, idempotencyKey: "synthetic-managed-proof-key-0001" };
    assert.deepEqual(await store.workflow.submitProof(initial.proofUpload.capability, [p6Png()], submission), { paymentState: "awaiting_manual_check" });
    const before = await persisted(store.database);
    assert.deepEqual(await store.workflow.submitProof(initial.proofUpload.capability, [p6Png()], submission), { paymentState: "awaiting_manual_check" });
    assert.deepEqual((await store.submit()).instapay, { kind: "support_required" });
    await assert.rejects(() => store.workflow.submitProof(initial.proofUpload.capability, [p6Png()]), /capability_used/);
    await assert.rejects(() => store.workflow.issueUploadCapability(verified.claims.attemptId, receipt.reference), /invalid_transition/);
    assert.deepEqual(await persisted(store.database), before);
    const order = await store.database.query<{ status: string; payment_state: string }>("SELECT status, payment_state FROM orders;");
    assert.deepEqual(order.rows, [{ status: "new", payment_state: "awaiting_manual_check" }], "upload does not pay or advance the order");
  } finally { await store.database.close(); }
});

test("L4 signing failure rolls back the complete order and same-key retry succeeds without a partial attempt", async (context) => {
  const store = await fixture();
  try {
    const before = await persisted(store.database);
    const signing = context.mock.method(store.capabilities, "issue", async () => { throw new Error("synthetic signer failure must not escape"); });
    await assert.rejects(() => store.submit(), /service_unavailable/);
    assert.equal(signing.mock.callCount(), 1, "failure is reached after allocating and initializing the attempt");
    assert.deepEqual(await persisted(store.database), before);
    signing.mock.restore();
    const retry = await store.submit();
    assert.equal(retry.replayed, false);
    assert.equal(continuation(retry).transferCode, "RF-333333333333");
  } finally { await store.database.close(); }
});

test("L4 stays opt-in/library-only: COD/default receipts and existing HTTP serialization expose no continuation", async () => {
  const store = await fixture();
  try {
    assert.equal((await store.submit("cod", "cod")).instapay, undefined);
    await assert.rejects(() => store.submit("card", "card"), /payment_method_unavailable/);
    const defaultReceipt = await store.submit("disabled", "instapay", store.repositoryWith());
    assert.equal(defaultReceipt.instapay, undefined);
    const legacyOrder = (await store.database.query<{ id: string }>("SELECT id FROM orders WHERE public_reference = $1;", [defaultReceipt.reference])).rows[0]!.id;
    const beforeWrongBinding = await persisted(store.database);
    await assert.rejects(() => store.receipts.initialize(store.executor, legacyOrder, "RF-NONMATCHING-REFERENCE", P5_NOW), /continuation is unavailable/);
    assert.deepEqual(await persisted(store.database), beforeWrongBinding, "wrong reference cannot initialize another order's claims");
    await assert.rejects(() => store.database.query(`
      UPDATE payment_attempts SET manual_instructions_snapshot = $1::jsonb
      WHERE manual_reference IS NOT NULL;
    `, [JSON.stringify(CONFIG.instructions)]), /manual instructions require initial claims/);
    const lateOptIn = await store.submit("disabled");
    assert.deepEqual(lateOptIn.instapay, { kind: "support_required" }, "a legacy attempt is never initialized on retry");
    const handler = createNodeP5PublicHandler(TEST_P5_WORKFLOW_INPUT, {
      repository: store.repository, quoteTokens: createSyntheticQuoteTokens(), turnstileVerifier: acceptingTurnstileVerifier,
    });
    const quote = await handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()));
    const token = (await quote.json() as { data: { quote_token: string } }).data.quote_token;
    const response = await handler(p5PublicRequest("/api/v1/public/orders", p5OrderBody(token, { payment_method: "instapay" }), {
      headers: { "Idempotency-Key": p5Key("http-omits") },
    }));
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const data = (await response.json() as { data: Record<string, unknown> }).data;
    assert.deepEqual(Object.keys(data).sort(), ["payment_state", "reference", "status"]);
    for (const path of ["/api/v1/public/instapay/receipt", "/api/v1/public/orders/" + defaultReceipt.reference]) {
      const missing = await handler(new Request(`https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}${path}`));
      assert.equal(missing.status, 404);
    }
  } finally { await store.database.close(); }
});


test("L4 interrupted private-store recovery remains support-only and cannot reissue the managed initial capability", async (context) => {
  const store = await fixture();
  try {
    const receipt = await store.submit();
    const initial = continuation(receipt);
    const verified = await store.capabilities.verify(initial.proofUpload.capability);
    if (verified.kind !== "valid") throw new Error("expected valid claims");
    const put = context.mock.method(store.objects, "put", async () => { throw new Error("synthetic private-store interruption"); });
    await assert.rejects(() => store.workflow.submitProof(initial.proofUpload.capability, [p6Png()]), /private-store interruption/);
    put.mock.restore();
    assert.deepEqual((await store.submit()).instapay, { kind: "support_required" });
    store.advance(60_000 + 15 * 60_000);
    assert.deepEqual(await store.workflow.reconcileReservations(1), { finalized: 0, abandoned: 1, deferred: 0 });
    const before = await persisted(store.database);
    assert.deepEqual((await store.submit()).instapay, { kind: "support_required" });
    await assert.rejects(() => store.workflow.issueUploadCapability(verified.claims.attemptId, receipt.reference), /revision_conflict/);
    await assert.rejects(() => store.workflow.submitProof(initial.proofUpload.capability, [p6Png()]), /capability_expired/);
    assert.deepEqual(await persisted(store.database), before, "neither replay nor recovery mints newer claims");
  } finally { await store.database.close(); }
});
