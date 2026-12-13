/** Shared synthetic composed receipt/proof fixture; no network, provider or real records. */
import assert from "node:assert/strict";
import { createNodeApplicationHandler } from "../../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../../src/config.js";
import type { ApplicationCompositionDependencies } from "../../src/composition.js";
import type { AdminShellOptions } from "../../src/security/admin-shell.js";
import { L4InstapayReceiptService } from "../../src/workflows/l4-instapay-receipt.js";
import { validateP5WorkflowConfig } from "../../src/workflows/p5-config.js";
import { SignedP5QuoteTokens } from "../../src/workflows/p5-signed-quote.js";
import { P5OrderRepository } from "../../src/workflows/p5-repository.js";
import { P6ProofCapabilityService } from "../../src/workflows/p6-capability.js";
import { P6ProofRepository } from "../../src/workflows/p6-repository.js";
import { P6ProofWorkflow } from "../../src/workflows/p6-workflow.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./pglite.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./access-fixtures.js";
import { createP6SequenceFactory, SyntheticPrivateObjectStore } from "./p6-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, createOrderReferenceFactory, createSequenceFactory, p5OrderBody, p5PublicRequest, p5QuoteBody } from "./p5-fixtures.js";

const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
const encoder = new TextEncoder();

export async function createL4HttpFixture(adminOptions?: AdminShellOptions) {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);
  let now = P5_NOW;
  const calls = { put: 0, get: 0, delete: 0, rate: 0, turnstile: 0 };
  const controls = { rate: "allow", turnstile: "allow", put: "allow" };
  const capabilities = new P6ProofCapabilityService(encoder.encode("synthetic-l4-public-proof-key-0001"), { now: () => now, ttlSeconds: 60 });
  const receiptService = new L4InstapayReceiptService({ mode: "synthetic", instructions: {
    version: "synthetic-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "receipt@synthetic.test",
  } }, capabilities);
  const repository = new P5OrderRepository(executor, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), {
    now: () => now, idFactory: createSequenceFactory(), publicReferenceFactory: createOrderReferenceFactory(), instapayReceipts: receiptService,
  });
  const proofRepository = new P6ProofRepository(executor, { now: () => now, idFactory: createP6SequenceFactory() });
  const objects = new SyntheticPrivateObjectStore();
  const workflow = new P6ProofWorkflow(proofRepository, capabilities, {
    async put(input) { calls.put++; if (controls.put === "missing") throw new Error("synthetic private put unavailable"); await objects.put(input); if (controls.put === "lost") throw new Error("synthetic private response lost"); },
    async fenceMissing(objectKey) { return await objects.fenceMissing(objectKey); },
    async get(objectKey) { calls.get++; return await objects.get(objectKey); },
    async delete(objectKey) { calls.delete++; await objects.delete(objectKey); },
  });
  const publicDependencies = {
    repository, quoteTokens: new SignedP5QuoteTokens(encoder.encode("synthetic-quote-signing-key-000001"), TEST_P5_WORKFLOW_INPUT, { now: () => now }),
    turnstileVerifier: { async verify(input: { token: string; expectedAction: string; expectedHostname: string }) {
      calls.turnstile++;
      if (controls.turnstile === "throw") throw new Error("synthetic secret verifier failure");
      return { success: controls.turnstile !== "deny", action: controls.turnstile === "action" ? "wrong_action" : input.expectedAction,
        hostname: controls.turnstile === "host" ? "wrong.synthetic.test" : input.expectedHostname };
    } },
    instapayProof: { mode: "synthetic" as const, workflow, rateLimiter: { async consume(input: unknown) {
      calls.rate++;
      assert.deepEqual(Object.keys(input as object).sort(), ["action", "requestId"]);
      assert.equal((input as { action: string }).action, "instapay_proof");
      if (controls.rate === "throw") throw new Error("synthetic secret rate failure");
      return controls.rate === "allow";
    } } },
  };
  const dependencies: ApplicationCompositionDependencies = {
    admin: { config: TEST_ADMIN_SECURITY_INPUT, ...(adminOptions === undefined ? {} : { options: adminOptions }) },
    p5: { config: TEST_P5_WORKFLOW_INPUT, publicDependencies, adminDependencies: { repository } },
    p6: { adminDependencies: { workflow } },
  };
  const handler = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, dependencies);
  async function order(method = "instapay", idempotencyKey = "synthetic-http-order-key-00000001") {
    const quote = await handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()));
    assert.equal(quote.status, 200);
    const quoteBody = await quote.json() as { data: { quote_token: string } };
    const body = p5OrderBody(quoteBody.data.quote_token, { payment_method: method });
    const response = await handler(p5PublicRequest("/api/v1/public/orders", body, { headers: {
      Host: host, Origin: `https://${host}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey,
    } }));
    return { response, body, receipt: (await response.json() as { data: { reference: string; status: string; payment_state: string; instapay?: {
      kind: string; transfer_code?: string; expected_total_piastres?: number; currency?: string;
      instructions?: { recipient_address: string }; proof_upload?: { capability: string; expires_at: string };
    } } }).data };
  }
  async function state() {
    return (await database.query(`SELECT
      (SELECT jsonb_agg(t ORDER BY id) FROM orders t) AS orders,
      (SELECT jsonb_agg(t ORDER BY id) FROM payment_attempts t) AS attempts,
      (SELECT jsonb_agg(t ORDER BY id) FROM proof_objects t) AS proofs,
      (SELECT jsonb_agg(t ORDER BY id) FROM idempotency_keys t) AS keys,
      (SELECT jsonb_agg(t ORDER BY id) FROM order_events t) AS events,
      (SELECT jsonb_agg(t ORDER BY id) FROM audit_events t) AS audits;`)).rows;
  }
  return { database, executor, repository, workflow, publicDependencies, dependencies, handler, order, calls, controls, state, advance: () => { now += 60_000; } };
}
