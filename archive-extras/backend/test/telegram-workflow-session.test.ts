/** Shared real domain/HTTP/SQL-session composition with local PGlite; not selected D1/GitHub or hosted provider acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createTelegramWorkflowSession, type TelegramSessionCommands, type TelegramSqlSession, type TelegramWorkflowSessionOptions } from "../src/adapters/telegram-workflow-session.js";
import { createHyperdrivePgRequestSession, createTurnstileSiteverifyAdapter, type WorkerPgClientFactory } from "../src/adapters/worker-production.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { createTelegramReceiptRequestHandler } from "../src/workflows/telegram-receipt-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P5OrderRepository } from "../src/workflows/p5-repository.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";
import { TEST_P5_WORKFLOW_INPUT, createSequenceFactory, createOrderReferenceFactory, p5OrderBody, p5Key } from "./support/p5-fixtures.js";
const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
const target = { destination: "-1001234567890", dashboardOrigin: "https://staff.synthetic-shop.test" };
const capabilities = new P6ProofCapabilityService(new Uint8Array(32).fill(71));
const sender = { destination: target.destination, sendText: async () => ({ kind: "unknown" as const }), sendDocument: async () => ({ kind: "unknown" as const }) };
const signal = () => new AbortController().signal;
const realTimer = setTimeout;
async function watchdog<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = realTimer(() => reject(new Error("Test entry/lifetime stalled")), 1000); })]); }
  finally { clearTimeout(timer); }
}
function options(withSqlSession: TelegramSqlSession): TelegramWorkflowSessionOptions { return { p5: TEST_P5_WORKFLOW_INPUT, target, capabilities, sender, withSqlSession }; }
test("Telegram workflow session validates complete ports and denies preabort without acquisition or raw recovery exposure", async () => {
  let acquired = 0;
  const session: TelegramSqlSession = async (_signal, work) => { acquired++; return await work({ query: async () => ({ rows: [] }), exec: async () => {} }); };
  const run = createTelegramWorkflowSession(options(session));
  assert.equal(acquired, 0);
  for (const bad of [{ ...options(session), sender: { ...sender, destination: "-123456" } }, { ...options(session), withSqlSession: undefined }, { ...options(session), capabilities: undefined }, { ...options(session), capabilities: { verify: async () => ({ kind: "invalid" }), issue: async () => "synthetic" } }]) {
    assert.throws(() => createTelegramWorkflowSession(bad as unknown as TelegramWorkflowSessionOptions));
  }
  const pre = new AbortController(); pre.abort(); await assert.rejects(run(pre.signal, async () => "unreachable")); assert.equal(acquired, 0);
  assert.deepEqual(await run(signal(), async (commands) => Object.keys(commands).sort()), ["authorizeRecoveryHandoff", "check", "createRecoveryHandoff", "reconcileForStaff", "redeemRecoveryHandoff", "submit"]);
  assert.equal(acquired, 1);
});
test("Telegram workflow session fences escaped commands during cleanup and aborts the native session before late acquisition", async () => {
  let escaped!: TelegramSessionCommands; let local!: AbortSignal; let acquired = 0; let cleaned = 0;
  const run = createTelegramWorkflowSession(options(async (sig, work) => {
    acquired++; local = sig;
    try { return await work({ query: async () => { throw new Error("No late SQL"); }, exec: async () => {} }); }
    finally { await assert.rejects(() => escaped.createRecoveryHandoff("RF-ORDER-SYNTHETIC"), /unavailable/u); cleaned++; }
  }));
  assert.equal(await run(signal(), async (commands) => { escaped = commands; return "complete"; }), "complete");
  assert.equal(local.aborted, true); assert.equal(cleaned, 1);
  await assert.rejects(() => escaped.createRecoveryHandoff("RF-ORDER-SYNTHETIC"), /unavailable/u);
  assert.equal(acquired, 1);
  let release!: () => void; let entered!: () => void; const entry = new Promise<void>((r) => { entered = r; }); let workStarted = false;
  const late = createTelegramWorkflowSession(options(async (sig, work) => { local = sig; entered(); await new Promise<void>((r) => { release = r; }); return await work({ query: async () => ({ rows: [] }), exec: async () => {} }); }));
  const parent = new AbortController(); const pending = late(parent.signal, async () => { workStarted = true; }); const rejected = assert.rejects(pending);
  await watchdog(entry); parent.abort(); await watchdog(rejected); assert.equal(local.aborted, true); release(); await setImmediate(); assert.equal(workStarted, false);
});
test("Telegram workflow session snapshots configuration and composes actual HTTP create/pending/replay on one native SQL client per invocation", async () => {
  const database = await createMigratedSyntheticDatabase(); const sql = pgliteExecutor(database); let opened = 0; let ended = 0; let queries = 0;
  const clients: WorkerPgClientFactory = { create: () => { opened++; return { connect: async () => {}, end: async () => { ended++; }, query: async <Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]) => { queries++; return await sql.query<Row>(statement, values); } }; } };
  const p5 = structuredClone(TEST_P5_WORKFLOW_INPUT); const selectedTarget = { ...target }; const selectedSender = { ...sender }; let snapshotSessionSignal!: AbortSignal;
  const selected = { ...options(async <T>(sig: AbortSignal, work: Parameters<ReturnType<typeof createHyperdrivePgRequestSession>>[0]) => { snapshotSessionSignal = sig; return await createHyperdrivePgRequestSession({ connectionString: "synthetic-only" }, clients, sig)(work) as T; }), p5, target: selectedTarget, sender: selectedSender };
  const run = createTelegramWorkflowSession(selected);
  selectedTarget.destination = "-999999"; selectedSender.destination = "-999999"; Object.assign(p5, { expectedPublicHost: "changed.synthetic.test" });
  try {
    const verifier = { verify: async (input: { expectedAction: string; expectedHostname: string }) => ({ success: true, action: input.expectedAction, hostname: input.expectedHostname }) };
    const handler = createTelegramHandoffPublicRequestHandler(config, { admission: { global: async () => true, client: async () => true }, turnstileVerifier: verifier, withWorkflow: run });
    const request = (redeem = false, browserSecret?: string) => new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff${redeem ? "/redeem" : ""}`, { method: "POST", headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin, "Content-Type": "application/json" }, body: JSON.stringify({ turnstile_token: "synthetic-turnstile-token", ...(browserSecret ? { browser_secret: browserSecret } : {}) }) });
    const created = await handler(request()); assert.equal(created.status, 201); const data = (await created.json()).data;
    assert.match(data.browser_secret, /^[a-f0-9]{64}$/u); assert.match(data.support_code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u);
    assert.equal(opened, 1); assert.equal(ended, 1); assert.equal(snapshotSessionSignal.aborted, true);
    for (let n = 0; n < 2; n++) { const pending = await handler(request(true, data.browser_secret)); assert.equal(pending.status, 202); assert.equal((await pending.json()).data.state, "pending"); }
    assert.equal(opened, 3); assert.equal(ended, 3); assert.ok(queries > 3);
    const stored = await sql.query<{ secret_sha256: string }>("SELECT secret_sha256 FROM telegram_recovery_handoffs"); assert.notEqual(stored.rows[0]!.secret_sha256, data.browser_secret);
  } finally { await database.close(); }
});
test("Telegram workflow session submit always passes its owned signal to the shared sender and denies late provider continuation", async () => {
  const database = await createMigratedSyntheticDatabase(); const sql = pgliteExecutor(database);
  try {
    const receipts = new L4InstapayReceiptService({ mode: "synthetic", instructions: { version: "synthetic-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "receipt@synthetic.test" } }, capabilities);
    const orders = new P5OrderRepository(sql, config, { idFactory: createSequenceFactory(), publicReferenceFactory: createOrderReferenceFactory(), telegram: target, instapayReceiptDelivery: "telegram", instapayReceipts: receipts });
    const body = parseP5OrderSubmission(p5OrderBody("q".repeat(40), { payment_method: "instapay" }));
    const order = await orders.createOrder(body, { catalogVersion: config.catalog.version, items: body.items, expiresAt: new Date(Date.now()+300000).toISOString() }, p5Key("session-order"), "synthetic-new");
    assert.equal(order.instapay?.kind, "awaiting_proof"); if (order.instapay?.kind !== "awaiting_proof") throw new Error("Required capability");
    const capability = order.instapay.proofUpload.capability;
    let entered!: () => void; const entry = new Promise<void>((r) => { entered = r; }); let release!: () => void; let transportSignal: AbortSignal | undefined;
    const run = createTelegramWorkflowSession({ ...options(async (sig, work) => await work({ query: async (...args) => { sig.throwIfAborted(); return await sql.query(...args); }, exec: async (script) => { sig.throwIfAborted(); await sql.exec(script); } })), sender: { ...sender, sendText: async (_text, sig) => { transportSignal = sig; entered(); await new Promise<void>((r) => { release = r; }); return { kind: "unknown" }; } } });
    const parent = new AbortController(); const pending = run(parent.signal, async (workflow) => await workflow.submit(capability, order.reference, p5Key("session-submit"), new Uint8Array([0,1,2]))); const rejected = assert.rejects(pending);
    await watchdog(entry); const before = transportSignal?.aborted; parent.abort(); await watchdog(rejected); const after = transportSignal?.aborted; release(); await setImmediate();
    assert.equal(before, false); assert.equal(after, true);
  } finally { await database.close(); }
});
test("Telegram receipt status HTTP passes request abort to the existing native Siteverify adapter before SQL", async () => {
  let entered!: () => void; const entry = new Promise<void>((r) => { entered = r; }); let child: AbortSignal | null | undefined; let acquired = 0;
  const verifier = createTurnstileSiteverifyAdapter("synthetic-secret", async (_url, init) => { child = init?.signal; entered(); return await new Promise<Response>(() => {}); });
  const handler = createTelegramReceiptRequestHandler(config, { rateLimiter: { consume: async () => true }, turnstileVerifier: verifier, withWorkflow: async () => { acquired++; throw new Error("No SQL"); } });
  const form = new FormData(); form.set("turnstile_token", "synthetic-turnstile-token"); form.set("capability", "synthetic-capability");
  const parent = new AbortController(); const pending = handler(new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/RF-ORDER-SYNTHETIC/instapay-receipt/status`, { method: "POST", signal: parent.signal, headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin }, body: form }));
  await watchdog(entry); parent.abort(); const result = await watchdog(pending); await setImmediate(); assert.equal(result.status, 202); assert.equal(child?.aborted, true); assert.equal(acquired, 0); assert.equal((await result.json()).data.delivery.state, "uncertain");
});
