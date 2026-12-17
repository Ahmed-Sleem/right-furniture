/** Real shared provider/session composition, synthetic upstream/PG only. Never sends a provider request. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createTurnstileSiteverifyAdapter, createHyperdrivePgRequestSession, WORKER_UPSTREAM_TIMEOUT_MS, type WorkerFetch, type WorkerPgClientFactory } from "../src/adapters/worker-production.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
const input = { token: "synthetic-turnstile-token", expectedAction: "instapay_handoff_create", expectedHostname: config.expectedTurnstileHostname };
const success = { success: true, action: input.expectedAction, hostname: input.expectedHostname };
const failed = { success: false, action: undefined, hostname: undefined };
const response = () => new Response(JSON.stringify(success), { headers: { "Content-Type": "application/json" } });
const provider = (fetcher: WorkerFetch) => createTurnstileSiteverifyAdapter("synthetic-secret", fetcher);
const realTimer = setTimeout;
async function watchdog<T>(value: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([value, new Promise<never>((_r, reject) => { timer = realTimer(() => reject(new Error("Lifetime did not settle")), 800); })]); }
  finally { clearTimeout(timer); }
}
test("Handoff shared Siteverify parent abort prevents fetch and bounds an ignoring fetch plus late body", async () => {
  let calls = 0; const pre = new AbortController(); pre.abort();
  assert.deepEqual(await provider(async () => { calls++; return response(); }).verify({ ...input, signal: pre.signal }), failed); assert.equal(calls, 0);
  let release!: (response: Response) => void; let child: AbortSignal | null | undefined;
  const parent = new AbortController();
  const pending = provider(async (_url, init) => { calls++; child = init?.signal; return await new Promise<Response>((resolve) => { release = resolve; }); }).verify({ ...input, signal: parent.signal });
  await setImmediate(); parent.abort(); assert.deepEqual(await watchdog(pending), failed); assert.equal(child?.aborted, true); assert.equal(calls, 1);
  let cancelled = 0;
  release(new Response(new ReadableStream({ cancel() { cancelled++; } }, { highWaterMark: 0 }), { headers: { "Content-Type": "application/json" } }));
  await setImmediate(); assert.equal(cancelled, 1);
});
test("Handoff shared Siteverify parent abort cancels an in-progress read and removes parent listeners after completion", async () => {
  const parent = new AbortController(); let added = 0; let removed = 0; let cancelled = 0;
  const add = parent.signal.addEventListener.bind(parent.signal), remove = parent.signal.removeEventListener.bind(parent.signal);
  parent.signal.addEventListener = (...args: Parameters<AbortSignal["addEventListener"]>) => { added++; add(...args); };
  parent.signal.removeEventListener = (...args: Parameters<AbortSignal["removeEventListener"]>) => { removed++; remove(...args); };
  const pending = provider(async () => new Response(new ReadableStream({ cancel() { cancelled++; } }, { highWaterMark: 0 }), { headers: { "Content-Type": "application/json" } })).verify({ ...input, signal: parent.signal });
  await setImmediate(); parent.abort(); assert.deepEqual(await watchdog(pending), failed); await setImmediate(); assert.equal(cancelled, 1); assert.equal(added, removed);
  const healthy = new AbortController(); let child: AbortSignal | null | undefined;
  assert.deepEqual(await provider(async (_url, init) => { child = init?.signal; return response(); }).verify({ ...input, signal: healthy.signal }), success);
  assert.equal(healthy.signal.aborted, false); assert.equal(child?.aborted, true, "completed operation retires child, not parent");
});
test("Handoff shared Siteverify keeps one ten-second total deadline with a parent and legacy callers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const signal of [undefined, new AbortController().signal]) {
    let child: AbortSignal | null | undefined; let calls = 0;
    const pending = provider(async (_url, init) => { calls++; child = init?.signal; return await new Promise<Response>(() => {}); }).verify({ ...input, ...(signal === undefined ? {} : { signal }) });
    await setImmediate(); t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); assert.deepEqual(await watchdog(pending), failed); assert.equal(child?.aborted, true); assert.equal(calls, 1);
  }
});
function request(signal: AbortSignal) {
  return new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff`, { method: "POST", signal, headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin, "Content-Type": "application/json" }, body: JSON.stringify({ turnstile_token: input.token }) });
}
test("Handoff HTTP propagates parent cancellation into shared native provider before acquiring business SQL", async () => {
  let entered!: () => void; const started = new Promise<void>((r) => { entered = r; }); let child: AbortSignal | null | undefined; let sql = 0;
  const verifier = provider(async (_url, init) => { child = init?.signal; entered(); return await new Promise<Response>(() => {}); });
  const handler = createTelegramHandoffPublicRequestHandler(config, { admission: { global: async () => true, client: async () => true }, turnstileVerifier: verifier,
    withWorkflow: async () => { sql++; throw new Error("must not acquire business SQL"); } });
  const parent = new AbortController(); const pending = handler(request(parent.signal)); await watchdog(started); parent.abort();
  const result = await watchdog(pending); await setImmediate(); assert.equal(result.status, 503); assert.equal(child?.aborted, true); assert.equal(sql, 0); assert.equal(result.headers.get("Cache-Control"), "no-store");
});
test("Handoff request-owned PG session refuses late native query and exec outcomes without retrying or claiming rollback", async () => {
  for (const operation of ["query", "exec", "callback"] as const) {
    const parent = new AbortController(); let release!: () => void; let entered!: () => void; const started = new Promise<void>((r) => { entered = r; }); let ended = 0; let queries = 0; let continued = 0;
    const clients: WorkerPgClientFactory = { create: () => ({ connect: async () => {}, end: async () => { ended++; }, query: async <Row extends Record<string, unknown>>() => { queries++; entered(); await new Promise<void>((r) => { release = r; }); return { rows: [] as Row[] }; } }) };
    const session = createHyperdrivePgRequestSession({ connectionString: "postgres://synthetic.invalid/test" }, clients, parent.signal);
    const pending = session(async (sql) => {
      if (operation === "query") { const result = await sql.query("SELECT synthetic"); continued++; return result; }
      if (operation === "exec") { await sql.exec("COMMIT"); continued++; return; }
      entered(); await new Promise<void>((r) => { release = r; }); return "late callback";
    });
    const rejected = assert.rejects(pending, { message: "The database session is unavailable." });
    await watchdog(started); parent.abort(); await setImmediate();
    assert.equal(ended, operation === "callback" ? 0 : 1, "abort retires before native result releases");
    release(); await rejected; assert.equal(continued, 0, "no post-query business continuation");
    assert.equal(ended, operation === "callback" ? 0 : 1); assert.equal(queries, operation === "callback" ? 0 : 1);
  }
});
