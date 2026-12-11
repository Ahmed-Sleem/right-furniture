import assert from "node:assert/strict";
import test from "node:test";
import { createNodeApplicationHandler } from "../src/adapters/node.js";
import { handleWorkerApplicationRequest, handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { isExactHttpsHostRequest } from "../src/http-host.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import type { ApplicationCompositionDependencies } from "../src/composition.js";
import { applicationRouteOwnerForRequest } from "../src/routes.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { createP5PublicRequestHandler } from "../src/workflows/p5-public.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6_MULTIPART_BODY_LIMIT } from "../src/workflows/p6-public.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { P6ProofRepository } from "../src/workflows/p6-repository.js";
import { P6ProofWorkflow } from "../src/workflows/p6-workflow.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createP6SequenceFactory, p6Png, SyntheticPrivateObjectStore } from "./support/p6-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, createOrderReferenceFactory, createSequenceFactory, createSyntheticQuoteTokens, p5OrderBody, p5PublicRequest, p5QuoteBody } from "./support/p5-fixtures.js";

const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
const key = "synthetic-http-proof-key-00000001";
const boundary = "synthetic-proof-boundary";
const pathFor = (reference: string) => `/api/v1/public/orders/${reference}/instapay-proof`;
const encoder = new TextEncoder();

interface Part { name: string; value: string | Uint8Array; filename?: string; type?: string; extraHeader?: string }
function formParts(token: string): Part[] {
  return [{ name: "capability", value: token }, { name: "turnstile_token", value: "synthetic-fresh-proof-token" },
    { name: "proof", value: p6Png(), filename: "ignored-original-name.pdf", type: "application/pdf" }];
}
function multipart(parts: Part[], suffix = "--\r\n"): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const part of parts) {
    chunks.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${part.filename === undefined ? "" : `; filename="${part.filename}"`}\r\n${part.type === undefined ? "" : `Content-Type: ${part.type}\r\n`}${part.extraHeader ?? ""}\r\n`));
    chunks.push(typeof part.value === "string" ? encoder.encode(part.value) : part.value, encoder.encode("\r\n"));
  }
  chunks.push(encoder.encode(`--${boundary}${suffix}`));
  const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
function proofRequest(reference: string, token: string, options: { parts?: Part[]; raw?: Uint8Array; headers?: Record<string, string>; url?: string } = {}): Request {
  const body = options.raw ?? multipart(options.parts ?? formParts(token));
  return new Request(options.url ?? `https://${host}${pathFor(reference)}`, {
    method: "POST", body: new Uint8Array(body).buffer,
    headers: { Host: host, Origin: `https://${host}`, "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Idempotency-Key": key, "X-Request-ID": "rf_syntheticproof0001", ...options.headers },
  });
}
function safeHeaders(response: Response) {
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
}
async function rejected(response: Response, status: number, forbidden: string[] = []) {
  assert.equal(response.status, status);
  safeHeaders(response);
  const text = await response.text();
  for (const value of forbidden) assert.ok(!text.includes(value), value);
  const body = JSON.parse(text);
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.deepEqual(Object.keys(body.error).sort(), ["code", "message", "request_id"]);
}

async function fixture() {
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
    async get(objectKey) { calls.get++; return await objects.get(objectKey); },
    async delete(objectKey) { calls.delete++; await objects.delete(objectKey); },
  });
  const publicDependencies = {
    repository, quoteTokens: createSyntheticQuoteTokens(),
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
    admin: { config: TEST_ADMIN_SECURITY_INPUT },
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

test("L4 HTTP bundle: original receipt, browser FormData upload and Worker exact retry use one private workflow and never say paid", async () => {
  const store = await fixture();
  try {
    const { response, receipt, body } = await store.order();
    assert.equal(response.status, 201); safeHeaders(response);
    assert.equal(receipt.payment_state, "awaiting_proof");
    assert.deepEqual(Object.keys(receipt).sort(), ["instapay", "payment_state", "reference", "status"]);
    assert.deepEqual(Object.keys(receipt.instapay!).sort(), ["currency", "expected_total_piastres", "instructions", "kind", "proof_upload", "transfer_code"]);
    assert.match(receipt.instapay!.transfer_code!, /^RF-[A-Z2-9]{12}$/u);
    assert.equal(receipt.instapay!.currency, "EGP");
    assert.equal(receipt.instapay!.expected_total_piastres, 3_590_000);
    assert.equal(receipt.instapay!.instructions!.recipient_address, "receipt@synthetic.test");
    assert.deepEqual(Object.keys(receipt.instapay!.instructions!).sort(), ["recipient_address", "recipient_label", "version"]);
    assert.deepEqual(Object.keys(receipt.instapay!.proof_upload!).sort(), ["capability", "expires_at"]);
    const initial = await store.state();
    const initialReplay = await store.handler(p5PublicRequest("/api/v1/public/orders", body, { headers: {
      Host: host, Origin: `https://${host}`, "Content-Type": "application/json", "Idempotency-Key": "synthetic-http-order-key-00000001",
    } }));
    assert.equal(initialReplay.status, 200);
    assert.deepEqual((await initialReplay.json() as { data: unknown }).data, receipt);
    assert.deepEqual(await store.state(), initial);
    const token = receipt.instapay!.proof_upload!.capability;
    const form = new FormData();
    form.set("capability", token); form.set("turnstile_token", "synthetic-fresh-proof-token");
    form.set("proof", new Blob([new Uint8Array(p6Png()).buffer], { type: "application/pdf" }), "ignored-original-name.pdf");
    const upload = await store.handler(new Request(`https://${host}${pathFor(receipt.reference)}`, {
      method: "POST", body: form, headers: { Host: host, Origin: `https://${host}`, "Idempotency-Key": key },
    }));
    assert.equal(upload.status, 200); safeHeaders(upload);
    const ack = { reference: receipt.reference, payment_state: "awaiting_manual_check" };
    assert.deepEqual((await upload.json() as { data: unknown }).data, ack);
    const before = await store.state();
    const retry = await handleWorkerApplicationRequest(proofRequest(receipt.reference, token), TEST_FOUNDATION_CONFIG, store.dependencies);
    assert.equal(retry.status, 200); safeHeaders(retry);
    assert.deepEqual((await retry.json() as { data: unknown }).data, ack);
    assert.deepEqual(await store.state(), before);
    assert.equal(store.calls.put, 1); assert.equal(store.calls.get, 1); assert.equal(store.calls.delete, 0);
    assert.equal(store.calls.rate, 2); assert.equal(store.calls.turnstile, 4);
    const replay = await store.handler(p5PublicRequest("/api/v1/public/orders", body, { headers: {
      Host: host, Origin: `https://${host}`, "Content-Type": "application/json", "Idempotency-Key": "synthetic-http-order-key-00000001",
    } }));
    assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json() as { data: { instapay: unknown } }).data.instapay, { kind: "support_required" });
    const unauthenticated = await store.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/30000000-0000-7000-8000-000000000001/proof`, { headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost } }));
    assert.equal(unauthenticated.status, 401);
    assert.equal(applicationRouteOwnerForRequest("POST", pathFor(receipt.reference)), "p5-public");
  } finally { await store.database.close(); }
});

test("L4 HTTP bundle: incomplete/malformed/unpaired opt-ins fail closed as a whole; default and non-opted receipts stay hidden", async () => {
  const store = await fixture();
  try {
    const pd = store.publicDependencies;
    const p5 = store.dependencies.p5!;
    const cases: unknown[] = [
      { ...store.dependencies, admin: undefined }, { ...store.dependencies, p6: undefined },
      { ...store.dependencies, p6: { adminDependencies: { workflow: { ...store.workflow } } } },
      // All protected methods exist, but this is not the workflow receiving uploads.
      { ...store.dependencies, p6: { adminDependencies: { workflow: Object.create(Object.getPrototypeOf(store.workflow)) } } },
      ...[null, {}, { ...pd.instapayProof, mode: "production" }, { ...pd.instapayProof, rateLimiter: {} }, { ...pd.instapayProof, workflow: {} }].map((proof) => ({ ...store.dependencies, p5: { ...p5, publicDependencies: { ...pd, instapayProof: proof } } })),
      { ...store.dependencies, p5: { ...p5, publicDependencies: { ...pd, repository: new P5OrderRepository(store.executor, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT)) } } },
    ];
    const before = await store.state();
    for (const value of cases) {
      const handler = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, value as ApplicationCompositionDependencies);
      assert.equal((await handler(proofRequest("RF-SYNTHETIC-ORDER-0001", "needle"))).status, 503);
      assert.equal((await handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()))).status, 503);
    }
    assert.deepEqual(await store.state(), before);
    assert.deepEqual(store.calls, { put: 0, get: 0, delete: 0, rate: 0, turnstile: 0 });
    const defaultResponse = await handleWorkerFoundationRequest(proofRequest("RF-SYNTHETIC-ORDER-0001", "needle"), TEST_FOUNDATION_CONFIG);
    assert.equal(defaultResponse.status, 503);
    const withoutProof = { repository: pd.repository, quoteTokens: pd.quoteTokens, turnstileVerifier: pd.turnstileVerifier };
    const hidden = createP5PublicRequestHandler(TEST_P5_WORKFLOW_INPUT, withoutProof);
    assert.equal((await hidden(proofRequest("RF-SYNTHETIC-ORDER-0001", "needle"))).status, 503);
    const { body } = await store.order();
    const hiddenReceipt = await hidden(p5PublicRequest("/api/v1/public/orders", body, { headers: {
      Host: host, Origin: `https://${host}`, "Content-Type": "application/json", "Idempotency-Key": "synthetic-http-order-key-00000001",
    } }));
    assert.equal((await hiddenReceipt.json() as { data: { instapay?: unknown } }).data.instapay, undefined);
    assert.equal((await store.order("cod", "synthetic-http-cod-key-000000001")).receipt.instapay, undefined);
    const card = await store.order("card", "synthetic-http-card-key-00000001");
    assert.equal(card.response.status, 422);
    assert.throws(() => createP5PublicRequestHandler({ ...TEST_P5_WORKFLOW_INPUT, expectedPublicHost: "shop.example.com", expectedTurnstileHostname: "shop.example.com" }, pd));
  } finally { await store.database.close(); }
});

test("L4 HTTP admission: exact HTTPS host/origin, no credentials/query, reference/key/type are checked before rate/body", async () => {
  const store = await fixture();
  try {
    const ref = "RF-SYNTHETIC-ORDER-0001";
    // Fetch itself rejects credential-bearing URLs; exercise the shared authority directly too.
    assert.equal(isExactHttpsHostRequest({ url: `https://name:password@${host}${pathFor(ref)}`, headers: new Headers({ Host: host }) } as Request, host), false);
    const urls: [string, number][] = [[`http://${host}${pathFor(ref)}`, 404], [`https://${host}:444${pathFor(ref)}`, 404],
      [`https://other.test${pathFor(ref)}`, 404],
      [`https://${host}${pathFor(ref)}?capability=needle`, 400], [`https://${host}${pathFor("invalid")}`, 400]];
    for (const [url, status] of urls) await rejected(await store.handler(proofRequest(ref, "needle", { url })), status, ["needle", "password"]);
    for (const headers of [{ Host: "wrong.test" }, { Origin: "https://wrong.test" }, { Origin: "null" }, { "Idempotency-Key": "short" }, { "Content-Type": "application/json" }, { "Content-Type": `multipart/form-data; boundary=${boundary}; boundary=other` }]) {
      await rejected(await store.handler(proofRequest(ref, "needle", { headers })), "Host" in headers || "Origin" in headers ? 404 : 400, ["needle"]);
    }
    assert.equal(store.calls.rate, 0); assert.equal(store.calls.turnstile, 0); assert.equal(store.calls.put, 0);
  } finally { await store.database.close(); }
});

test("L4 HTTP abuse: denied/unavailable rate control never reads the stream or invokes verification/storage", async () => {
  const store = await fixture();
  try {
    for (const [mode, status] of [["deny", 429], ["throw", 503]] as const) {
      store.controls.rate = mode;
      let reads = 0;
      const request = proofRequest("RF-SYNTHETIC-ORDER-0001", "needle");
      const body = new ReadableStream<Uint8Array>({ pull(controller) { reads++; controller.enqueue(encoder.encode("needle")); controller.close(); } }, { highWaterMark: 0 });
      const streaming = new Request(request.url, { method: "POST", headers: request.headers, body, duplex: "half" } as RequestInit);
      await rejected(await store.handler(streaming), status, ["needle", "synthetic secret"]);
      assert.equal(reads, 0);
    }
    assert.equal(store.calls.turnstile, 0); assert.equal(store.calls.put, 0);
  } finally { await store.database.close(); }
});

test("L4 HTTP Turnstile: wrong action/hostname/failed/unavailable checks reject before reservation and rerun on accepted retry", async () => {
  const store = await fixture();
  try {
    const { receipt } = await store.order();
    const token = receipt.instapay!.proof_upload!.capability;
    const before = await store.state();
    for (const mode of ["action", "host", "deny", "throw"]) {
      store.controls.turnstile = mode;
      await rejected(await store.handler(proofRequest(receipt.reference, token)), mode === "throw" ? 503 : 422, [token, receipt.instapay!.transfer_code!, "synthetic secret"]);
      assert.deepEqual(await store.state(), before);
    }
    store.controls.turnstile = "allow";
    assert.equal((await store.handler(proofRequest(receipt.reference, token))).status, 200);
    const accepted = await store.state();
    store.controls.turnstile = "deny";
    await rejected(await store.handler(proofRequest(receipt.reference, token)), 422, [token]);
    assert.deepEqual(await store.state(), accepted);
    assert.equal(store.calls.turnstile, 7); assert.equal(store.calls.put, 1);
  } finally { await store.database.close(); }
});

test("L4 HTTP multipart: malformed/duplicate/unknown/missing/oversized/truncated parts and closing suffix never reach reservation", async () => {
  const store = await fixture();
  try {
    const { receipt } = await store.order();
    const token = receipt.instapay!.proof_upload!.capability;
    const parts = formParts(token);
    const before = await store.state();
    const malformed = [multipart(parts, "--x"), multipart(parts, "--\r"), multipart(parts).slice(0, -8), multipart(parts.slice(0, 2)),
      multipart([...parts, parts[0]!]), multipart([parts[0]!, parts[2]!, parts[2]!]), multipart([...parts.slice(0, 2), { ...parts[2]!, name: "arbitrary" }]),
      multipart([parts[0]!, { ...parts[1]!, filename: "token.txt" }, parts[2]!]),
      multipart([parts[0]!, parts[1]!, { name: "proof", value: p6Png() }]),
      multipart([{ name: "capability", value: "x".repeat(4097) }, ...parts.slice(1)]),
      multipart([parts[0]!, { name: "turnstile_token", value: "x".repeat(2049) }, parts[2]!]),
      multipart([parts[0]!, parts[1]!, { ...parts[2]!, filename: "x".repeat(1100) }]),
      multipart([parts[0]!, parts[1]!, { ...parts[2]!, value: new Uint8Array(P6_MAX_PROOF_BYTES + 1) }]),
      multipart([parts[0]!, parts[1]!, { ...parts[2]!, extraHeader: "Content-Transfer-Encoding: base64\r\n" }]),
    ];
    for (const raw of malformed) {
      await rejected(await store.handler(proofRequest(receipt.reference, token, { raw })), 400, [token, "ignored-original-name.pdf"]);
      assert.deepEqual(await store.state(), before);
    }
    for (const length of ["-1", "1.2", "abc", String(P6_MULTIPART_BODY_LIMIT + 1), "999999999999"]) {
      await rejected(await store.handler(proofRequest(receipt.reference, token, { headers: { "Content-Length": length } })), 413, [token]);
    }
    await rejected(await store.handler(proofRequest(receipt.reference, token, { headers: { "Content-Length": "1" } })), 400, [token]);
    assert.equal(store.calls.put, 0); assert.equal(store.calls.turnstile, 1);
  } finally { await store.database.close(); }
});

test("L4 HTTP streaming: byte-by-byte boundaries parse, raw overhead is bounded and overflow cancels before any proof write", async () => {
  const store = await fixture();
  try {
    const { receipt } = await store.order();
    const token = receipt.instapay!.proof_upload!.capability;
    const base = proofRequest(receipt.reference, token);
    let canceled = false;
    let reads = 0;
    const overflow = new ReadableStream<Uint8Array>({ pull(controller) { reads++; if (reads > 1) controller.close(); else controller.enqueue(new Uint8Array(P6_MULTIPART_BODY_LIMIT + 1)); }, cancel() { canceled = true; } }, { highWaterMark: 0 });
    await rejected(await store.handler(new Request(base.url, { method: "POST", headers: base.headers, body: overflow, duplex: "half" } as RequestInit)), 413, [token]);
    assert.ok(canceled); assert.equal(reads, 1); assert.equal(store.calls.put, 0);
    // A structurally valid synthetic PNG with a large zero-filled IDAT spans
    // multiple coalesced parser blocks even when transport fragments are one byte.
    const image = new Uint8Array(p6Png().length + 32 * 1024);
    image.set(p6Png().subarray(0, 46));
    new DataView(image.buffer).setUint32(33, 1 + 32 * 1024);
    image.set(p6Png().subarray(46), 46 + 32 * 1024);
    const parts = formParts(token); parts[2]!.value = image;
    const raw = multipart(parts); let offset = 0;
    const split = new ReadableStream<Uint8Array>({ pull(controller) {
      if (offset === raw.length) controller.close(); else controller.enqueue(raw.slice(offset, ++offset));
    } }, { highWaterMark: 0 });
    const response = await store.handler(new Request(base.url, { method: "POST", headers: { ...Object.fromEntries(base.headers), "Content-Length": String(raw.length) }, body: split, duplex: "half" } as RequestInit));
    assert.equal(response.status, 200); assert.equal(store.calls.put, 1);
  } finally { await store.database.close(); }
});

test("L4 HTTP authority: detected image, HMAC/reference/key/expiry govern writes; no public reads/lookup or replacement", async () => {
  const store = await fixture();
  try {
    const { receipt } = await store.order();
    const token = receipt.instapay!.proof_upload!.capability;
    const before = await store.state();
    for (const bytes of [encoder.encode("<svg></svg>"), encoder.encode("%PDF-not-an-image"), p6Png().slice(0, 30), p6Png(4097)]) {
      const parts = formParts(token); parts[2]!.value = bytes;
      await rejected(await store.handler(proofRequest(receipt.reference, token, { parts })), 422, [token]);
    }
    await rejected(await store.handler(proofRequest("RF-WRONG-REFERENCE-0001", token)), 422, [token]);
    await rejected(await store.handler(proofRequest(receipt.reference, `${token}x`)), 422, [token]);
    assert.deepEqual(await store.state(), before);
    assert.equal((await store.handler(proofRequest(receipt.reference, token))).status, 200);
    const accepted = await store.state();
    const changed = formParts(token); changed[2]!.value = p6Png(3);
    await rejected(await store.handler(proofRequest(receipt.reference, token, { parts: changed })), 409, [token]);
    await rejected(await store.handler(proofRequest(receipt.reference, token, { headers: { "Idempotency-Key": `${key}-new` } })), 422, [token]);
    store.advance();
    await rejected(await store.handler(proofRequest(receipt.reference, token)), 422, [token]);
    assert.deepEqual(await store.state(), accepted);
    for (const path of [pathFor(receipt.reference), `/api/v1/public/orders/${receipt.reference}`, "/api/v1/public/instapay/proofs"]) {
      assert.equal((await store.handler(new Request(`https://${host}${path}`, { headers: { Host: host } }))).status, 404);
    }
    assert.equal(store.calls.put, 1); assert.equal(store.calls.delete, 0);
  } finally { await store.database.close(); }
});

test("L4 HTTP interruption: lost private put response is safely finalized by identical upload retry without re-put", async () => {
  const store = await fixture();
  try {
    const { receipt } = await store.order(); const token = receipt.instapay!.proof_upload!.capability;
    store.controls.put = "lost";
    await rejected(await store.handler(proofRequest(receipt.reference, token)), 503, [token, "synthetic private"]);
    store.controls.put = "allow";
    const response = await store.handler(proofRequest(receipt.reference, token));
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { data: { payment_state: string } }).data.payment_state, "awaiting_manual_check");
    assert.equal(store.calls.put, 1); assert.equal(store.calls.get, 1); assert.equal(store.calls.delete, 0);
    const state = (await store.database.query<{ status: string; payment_state: string }>("SELECT status, payment_state FROM orders;")).rows;
    assert.deepEqual(state, [{ status: "new", payment_state: "awaiting_manual_check" }]);
  } finally { await store.database.close(); }
});
