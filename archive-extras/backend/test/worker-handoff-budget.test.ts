/** Real local D1 atomic statement tests, not hosted capacity/primary routing/deployment approval. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { createStrictHandoffAdmission, HANDOFF_GLOBAL_BUDGET_WAIT_MS, type HandoffBudgetDatabase } from "../src/adapters/worker-handoff-budget.js";
import { createTelegramHandoffPublicRequestHandler, TELEGRAM_HANDOFF_CREATE_ACTION as action, TELEGRAM_HANDOFF_REDEEM_ACTION as redeem } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
const schema = await readFile(new URL("../d1-admission/0001_handoff_request_budgets.sql", import.meta.url), "utf8");
const signal = () => new AbortController().signal;
const edge = { public: { global: async () => true, client: async () => true }, staff: { consume: async () => true } };
async function fixture() {
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default {fetch(){return new Response('synthetic')}}", compatibilityDate: "2026-11-29", d1Databases: ["BUDGET"] }));
  const db = await mf.getD1Database("BUDGET");
  for (const sql of schema.split(";").filter((s) => s.trim())) await db.prepare(sql).run();
  return { mf, db, a: createStrictHandoffAdmission(db, edge) };
}
test("Strict handoff D1 quota atomically admits exactly120 across interleaved independent adapters and resets on DB time", async () => {
  const { mf, db, a } = await fixture();
  try {
    const second = createStrictHandoffAdmission(await mf.getD1Database("BUDGET"), edge);
    const values: boolean[] = [];
    // Bounded concurrent batches isolate atomic quota correctness from local emulator overload/timeouts.
    for (let batch = 0; batch < 15; batch++) values.push(...await Promise.all(Array.from({ length: 12 }, (_, n) => (n % 2 ? a : second).public.global({ action, signal: signal() }))));
    assert.equal(values.filter(Boolean).length, 120); assert.equal(values.filter((v) => !v).length, 60);
    assert.equal(await createStrictHandoffAdmission(db, edge).public.global({ action, signal: signal() }), false, "recreating adapter never resets quota");
    const row = await db.prepare("SELECT * FROM handoff_request_budgets WHERE kind='create'").first(); assert.equal(row!.used, 120); assert.equal(row!.admitted, 0);
    assert.ok(Number(row!.window_end) > Date.now() / 1000);
    await db.prepare("UPDATE handoff_request_budgets SET window_end=0 WHERE kind='create'").run();
    assert.equal(await second.public.global({ action, signal: signal() }), true);
    assert.equal((await db.prepare("SELECT used FROM handoff_request_budgets WHERE kind='create'").first())!.used, 1);
    assert.equal((await db.prepare("SELECT count(*) n FROM handoff_request_budgets").first())!.n, 3);
  } finally { await mf.dispose(); }
});
test("Strict handoff D1 schema and operation budgets remain separate without client identity rows", async () => {
  const { mf, db, a } = await fixture();
  try {
    await db.prepare("UPDATE handoff_request_budgets SET used=allowance WHERE kind='create'").run();
    // Keep the initial row in its live window so the test doesn't accidentally exercise reset instead of isolation.
    await db.prepare("UPDATE handoff_request_budgets SET window_end=unixepoch()+3600").run();
    assert.equal(await a.public.global({ action, signal: signal() }), false);
    assert.equal(await a.public.global({ action: redeem, signal: signal() }), true);
    assert.equal(await a.staff.consume({ actorId: "synthetic-staff", signal: signal() }), true);
    await assert.rejects(() => db.prepare("UPDATE handoff_request_budgets SET used=allowance+1").run(), /CHECK constraint/u);
    await assert.rejects(() => db.prepare("INSERT INTO handoff_request_budgets(kind,allowance,period_seconds) VALUES ('unbounded',120,3600)").run(), /CHECK constraint/u);
    await assert.rejects(() => a.public.global({ action: "unknown" as typeof action, signal: signal() }), /unavailable/u);
  } finally { await mf.dispose(); }
});
test("Strict handoff budget fails closed on missing state malformed response errors abort and deadline", async (t) => {
  for (const result of [{ success: false, results: [{ admitted: 1 }] }, { success: true, results: [] }, { success: true, results: [{ admitted: true }] }, { success: true, results: [{ admitted: 1 }, { admitted: 1 }] }]) {
    const db: HandoffBudgetDatabase = { prepare: () => ({ bind: () => ({ all: async () => result }) }) };
    await assert.rejects(() => createStrictHandoffAdmission(db, edge).public.global({ action, signal: signal() }), { message: "Handoff request budget is unavailable." });
  }
  let release!: () => void; let calls = 0;
  const db: HandoffBudgetDatabase = { prepare: () => ({ bind: () => ({ all: async () => { calls++; await new Promise<void>((r) => { release = r; }); return { success: true, results: [{ admitted: 1 }] }; } }) }) };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = createStrictHandoffAdmission(db, edge); const pending = a.public.global({ action, signal: signal() }); const rejected = assert.rejects(pending, /unavailable/u);
  await setImmediate(); t.mock.timers.tick(HANDOFF_GLOBAL_BUDGET_WAIT_MS); await rejected; release(); await setImmediate();
  const abort = new AbortController(); abort.abort(); await assert.rejects(() => a.public.global({ action, signal: abort.signal })); assert.equal(calls, 1);
  assert.throws(() => createStrictHandoffAdmission({} as HandoffBudgetDatabase, edge), /unavailable/u);
});
test("Strict handoff quota composes after edge checks but before HTTP Turnstile and business SQL", async () => {
  const { mf, db, a } = await fixture();
  try {
    await db.prepare("UPDATE handoff_request_budgets SET used=allowance,window_end=unixepoch()+3600 WHERE kind='create'").run();
    let verified = 0; let sql = 0;
    const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
    const handler = createTelegramHandoffPublicRequestHandler(config, { admission: a.public, turnstileVerifier: { verify: async () => { verified++; return { success: false, action: undefined, hostname: undefined }; } }, withWorkflow: async () => { sql++; throw new Error("should not open SQL"); } });
    const request = new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff`, { method: "POST", headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin, "Content-Type": "application/json" }, body: '{"turnstile_token":"synthetic-turnstile-token"}' });
    const denied = await handler(request); assert.equal(denied.status, 429); assert.equal(verified, 0); assert.equal(sql, 0); assert.equal(denied.headers.get("Cache-Control"), "no-store");
    await db.prepare("DELETE FROM handoff_request_budgets WHERE kind='create'").run(); await assert.rejects(() => a.public.global({ action, signal: signal() }), /unavailable/u);
    const blocked = createStrictHandoffAdmission({ prepare: () => { throw new Error("D1 must not be touched"); } }, { ...edge, public: { ...edge.public, global: async () => false } });
    assert.equal(await blocked.public.global({ action, signal: signal() }), false);
  } finally { await mf.dispose(); }
});
