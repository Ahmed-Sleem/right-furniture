import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { TelegramReceiptClient, RECEIPT_CLIENT_LIMITS } from "../src/checkout/telegram-receipt.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { createTelegramReceiptRequestHandler } from "../src/workflows/telegram-receipt-http.js";
import { TELEGRAM_RECEIPT_PATH, TELEGRAM_RECEIPT_STATUS_PATH, TELEGRAM_RECEIPT_STATUS_ACTION } from "../src/workflows/telegram-receipt-contract.js";
import { P6_PROOF_ACTION } from "../src/workflows/p6-proof-contract.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import type { HttpFetch } from "../src/browser/http.js";
const reference = "RF-ORDER-SYNTHETIC", token = "synthetic-fresh-token", key = "synthetic-receipt-key-" + "x".repeat(32);
const base = Date.parse("2026-11-29T12:00:00Z");
const continuation = () => ({ reference, capability: "synthetic.scoped-capability", expiresAt: new Date(base + 3600000).toISOString() });
const proof = () => new Blob([new Uint8Array([0, 255, 7])], { type: "text/plain" });
function response(state = "pending", accepted = 0, total = 2, extra = {}, status = state === "sent" ? 200 : 202) {
  return raw({ reference, delivery: { state, accepted_parts: accepted, total_parts: total, ...extra } }, status);
}
function raw(data: unknown, status = 202) { return new Response(JSON.stringify({ data, request_id: "rf_11111111111111111111111111111111" }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function setup(fetcher: HttpFetch = async () => response(), timeoutMs = 1000) {
  let wall = base, clock = 0, calls = 0;
  const client = new TelegramReceiptClient(continuation(), { now: () => wall, clock: () => clock, idempotencyKey: () => key, timeoutMs,
    fetcher: async (...args) => { calls++; return await fetcher(...args); } });
  return { client, calls: () => calls, tick: (n = 5000) => { wall += n; clock += n; }, wall: (n: number) => { wall = n; }, clock: (n: number) => { clock = n; } };
}

test("customer receipt native HTTP matches real multipart submit/status contract without leaking original filename/type", async () => {
  const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT); const actions: string[] = []; let submits = 0, checks = 0;
  const handler = createTelegramReceiptRequestHandler(config, { rateLimiter: { consume: async () => true },
    turnstileVerifier: { verify: async (input) => { assert.equal(input.token, token); actions.push(input.expectedAction); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } },
    withWorkflow: async (_signal, work) => await work({ submit: async (capability, ref, idempotencyKey, bytes) => {
      assert.equal(capability, continuation().capability); assert.equal(ref, reference); assert.equal(idempotencyKey, key); assert.deepEqual([...bytes], [0, 255, 7]); submits++;
      return { state: "uncertain", acceptedParts: 1, totalParts: 2 };
    }, check: async (capability, ref) => { assert.equal(capability, continuation().capability); assert.equal(ref, reference); checks++; return { state: "sent", acceptedParts: 2, totalParts: 2 }; } }) });
  const paths: string[] = [];
  const s = setup(async (path, init) => {
    paths.push(path); assert.equal(init.mode, "same-origin"); assert.equal(init.credentials, "same-origin"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(init.referrerPolicy, "no-referrer");
    const headers = new Headers(init.headers); assert.equal(headers.has("Content-Type"), false);
    const body = init.body as FormData; assert.ok(body instanceof FormData);
    assert.deepEqual([...body.keys()], paths.length === 1 ? ["capability", "turnstile_token", "proof"] : ["capability", "turnstile_token"]);
    if (paths.length === 1) { const file = body.get("proof") as File; assert.equal(file.name, "proof"); assert.equal(file.type, "application/octet-stream"); }
    else assert.equal(headers.has("Idempotency-Key"), false);
    headers.set("Host", config.expectedPublicHost); headers.set("Origin", config.expectedPublicOrigin);
    return await handler(new Request(config.expectedPublicOrigin + path, { ...init, headers }));
  });
  s.client.selectFile(new File([new Uint8Array([0, 255, 7])], "private-customer-name.exe", { type: "application/x-msdownload" }));
  assert.equal((await s.client.send(token)).phase, "uncertain"); s.tick();
  assert.equal((await s.client.check(token)).phase, "sent");
  assert.deepEqual(paths, [TELEGRAM_RECEIPT_PATH, TELEGRAM_RECEIPT_STATUS_PATH].map((p) => p.replace(":publicReference", reference)));
  assert.deepEqual(actions, [P6_PROOF_ACTION, TELEGRAM_RECEIPT_STATUS_ACTION]); assert.equal(submits, 1); assert.equal(checks, 1);
  assert.equal(s.client.snapshot().hasFile, false); assert.equal(s.client.snapshot().canSend, false); assert.equal(s.client.snapshot().canCheck, false);
  assert.doesNotMatch(JSON.stringify(s.client), /synthetic\.scoped-capability|private-customer|synthetic-receipt-key/u);
});

test("customer receipt validates continuation lifetime, scope syntax and opaque bounded file selections", () => {
  for (const change of [{ reference: "../bad" }, { capability: "bad/token" }, { expiresAt: "2026-02-30T00:00:00Z" }, { expiresAt: new Date(base).toISOString() }, { expiresAt: new Date(base + 86400001).toISOString() }]) {
    assert.throws(() => new TelegramReceiptClient({ ...continuation(), ...change }, { now: () => base, clock: () => 0 }));
  }
  const s = setup(); assert.throws(() => s.client.selectFile(new Blob())); assert.throws(() => s.client.selectFile(new Blob([new Uint8Array(P6_MAX_PROOF_BYTES + 1)])));
  assert.equal(s.client.selectFile(new Blob([new Uint8Array(P6_MAX_PROOF_BYTES)])).canSend, true);
  assert.equal(s.client.clearFile().canSend, false); assert.equal(s.calls(), 0);
});

test("customer receipt rejects malformed, mismatched, leaked and incomplete sent acknowledgments", async () => {
  for (const state of ["pending", "sending", "retry", "uncertain"] as const) {
    const s = setup(async () => response(state, 1, 2, state === "retry" ? { retry_after_seconds: 5 } : {})); s.client.selectFile(proof());
    const snapshot = await s.client.send(token); assert.equal(snapshot.phase, state === "sending" ? "pending" : state); assert.equal(snapshot.acceptedParts, 1); assert.equal(snapshot.totalParts, 2); s.client.close();
  }
  const cases = [
    () => response("failed", 2, 2), () => response("retry", 0, 2), () => response("sent", 1, 2), () => response("sent", 0, 0), () => response("sent", 1, 1), () => response("sent", 65, 65),
    () => response("sent", 2, 2, {}, 202), () => response("pending", 0, 2, {}, 200), () => response("pending", -1, 2),
    () => response("sent", 2, 2, { file_id: "forbidden" }), () => raw({ reference: "RF-OTHER-SYNTHETIC", delivery: { state: "sent", accepted_parts: 2, total_parts: 2 } }, 200),
    () => response("unknown"), () => response("retry", 0, 2, { retry_after_seconds: 86401 }), () => response("pending", 0, 2, { retry_after_seconds: 5 }),
  ];
  for (const result of cases) { const s = setup(async () => result()); s.client.selectFile(proof()); assert.equal((await s.client.send(token)).phase, "uncertain"); assert.equal(s.client.snapshot().canSend, false); s.client.close(); }
});

test("customer receipt interrupted, network, malformed envelope and HTTP failures remain uncertain not failed", async () => {
  for (const fetcher of [async () => raw({ delivery: { state: "uncertain" } }), async () => { throw new Error("private-provider-url"); }, async () => new Response("bad", { status: 503 }), async () => response("sent", 2, 2, {}, 503)]) {
    const s = setup(fetcher); s.client.selectFile(proof()); const snapshot = await s.client.send(token);
    assert.equal(snapshot.phase, "uncertain"); assert.equal(snapshot.hasFile, true); assert.equal(snapshot.canSend, false); assert.equal(snapshot.acceptedParts, undefined);
    s.tick(); assert.equal(s.client.snapshot().canCheck, true); assert.doesNotMatch(JSON.stringify(snapshot), /private-provider-url/); s.client.close();
  }
});

test("customer receipt requires status-first deliberate retry, retains replay key and supports explicit reselection", async () => {
  const keys: (string | null)[] = []; const files: number[][] = [];
  const s = setup(async (_path, init) => { const body = init.body as FormData; if (body.has("proof")) { keys.push(new Headers(init.headers).get("Idempotency-Key")); files.push([...new Uint8Array(await (body.get("proof") as Blob).arrayBuffer())]); } return response("uncertain", 1, 2); });
  s.client.selectFile(proof()); await s.client.send(token); s.tick(); await assert.rejects(s.client.send(token, true));
  await s.client.check(token); s.tick(); await assert.rejects(s.client.send(token));
  s.client.clearFile(); await assert.rejects(s.client.send(token, true)); s.client.selectFile(proof());
  await s.client.send(token, true); assert.deepEqual(keys, [key, key]); assert.deepEqual(files, [[0, 255, 7], [0, 255, 7]]); assert.equal(s.calls(), 3);
  assert.equal(s.client.snapshot().retryRequiresAcknowledgment, true); s.client.close();
});

test("customer receipt honors retry delay and has no automatic polling or resend", async () => {
  const s = setup(async () => response("retry", 0, 2, { retry_after_seconds: 30 })); s.client.selectFile(proof());
  assert.equal((await s.client.send(token)).actionAfterMs, 30000); s.tick(29999); assert.equal(s.client.snapshot().canCheck, false); await assert.rejects(s.client.check(token));
  s.tick(1); assert.equal(s.client.snapshot().canCheck, true); await setImmediate(); assert.equal(s.calls(), 1); s.client.close();
});

test("customer receipt bounds explicit sends and checks independently", async () => {
  const s = setup(); s.client.selectFile(proof());
  for (let i = 0; i < RECEIPT_CLIENT_LIMITS.sends; i++) { await s.client.send(token, i > 0); s.tick(); if (i + 1 < RECEIPT_CLIENT_LIMITS.sends) { await s.client.check(token); s.tick(); } }
  await s.client.check(token); s.tick();
  assert.equal(s.client.snapshot().canSend, false); await assert.rejects(s.client.send(token, true));
  let state = s.client.snapshot(); for (let i = RECEIPT_CLIENT_LIMITS.sends; i < RECEIPT_CLIENT_LIMITS.checks; i++) { state = await s.client.check(token); s.tick(); }
  assert.equal(state.phase, "support_required"); assert.equal(state.hasFile, false); assert.equal(state.canCheck, false); assert.equal(s.calls(), RECEIPT_CLIENT_LIMITS.sends + RECEIPT_CLIENT_LIMITS.checks);
});

test("customer receipt expiry uses wall and monotonic clocks, rejects rollback and drops authority/file", () => {
  for (const action of [(s: ReturnType<typeof setup>) => s.wall(base + 3600000), (s: ReturnType<typeof setup>) => { s.wall(base - 1); s.clock(3600000); }, (s: ReturnType<typeof setup>) => s.clock(-1), (s: ReturnType<typeof setup>) => s.wall(NaN)]) {
    const s = setup(); s.client.selectFile(proof()); action(s); assert.equal(s.client.snapshot().phase, "expired"); assert.equal(s.client.snapshot().hasFile, false); assert.equal(s.client.snapshot().canCheck, false); assert.throws(() => s.client.selectFile(proof())); assert.equal(s.calls(), 0);
  }
});

test("customer receipt rejects concurrent actions and retires late success on close or expiry", async () => {
  for (const close of [true, false]) {
    let release!: (response: Response) => void; let signal: AbortSignal | null | undefined;
    const s = setup(async (_path, init) => { signal = init.signal; return await new Promise<Response>((resolve) => { release = resolve; }); });
    s.client.selectFile(proof()); const pending = s.client.send(token); assert.equal(s.client.snapshot().phase, "sending");
    await assert.rejects(s.client.send(token)); await assert.rejects(s.client.check(token)); assert.throws(() => s.client.selectFile(proof())); assert.throws(() => s.client.clearFile());
    if (close) { s.client.close(); assert.equal(signal!.aborted, true); } else s.tick(3600000);
    release(response("sent", 2, 2)); assert.equal((await pending).phase, close ? "closed" : "expired"); assert.equal(s.client.snapshot().hasFile, false); assert.equal(s.calls(), 1);
  }
});

test("customer receipt timeout is bounded and late transport success cannot become sent", async () => {
  let release!: (response: Response) => void; let signal: AbortSignal | null | undefined;
  const s = setup(async (_path, init) => { signal = init.signal; return await new Promise<Response>((resolve) => { release = resolve; }); }, 10);
  s.client.selectFile(proof()); assert.equal((await s.client.send(token)).phase, "uncertain"); assert.equal(signal!.aborted, true);
  release(response("sent", 2, 2)); await setImmediate(); assert.equal(s.client.snapshot().phase, "uncertain"); assert.equal(s.calls(), 1); s.client.close();
});

test("customer receipt terminal denial/conflict/failure clears bytes and never offers another transfer or implicit retry", async () => {
  for (const fetcher of [async () => new Response("gateway", { status: 403 }), async () => new Response(JSON.stringify({ error: { code: "conflict", request_id: "rf_11111111111111111111111111111111" } }), { status: 409, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }), async () => response("failed", 0, 2)]) {
    const s = setup(fetcher); s.client.selectFile(proof()); const result = await s.client.send(token);
    assert.ok(["failed", "support_required"].includes(result.phase)); assert.equal(result.hasFile, false); assert.equal(result.canCheck, false); assert.equal(result.canSend, false); assert.equal(s.calls(), 1);
  }
});

test("customer receipt rejects invalid verification and replay keys before any HTTP dispatch", async () => {
  const s = setup(); s.client.selectFile(proof());
  for (const bad of ["", "a b", "x".repeat(2049)]) { await assert.rejects(s.client.send(bad)); await assert.rejects(s.client.check(bad)); }
  assert.equal(s.calls(), 0); assert.equal(s.client.snapshot().phase, "ready");
  const client = new TelegramReceiptClient(continuation(), { now: () => base, clock: () => 0, idempotencyKey: () => "short", fetcher: async () => { assert.fail("invalid key dispatched"); } });
  client.selectFile(proof()); await assert.rejects(client.send(token)); assert.equal(client.snapshot().phase, "ready"); client.close();
});
