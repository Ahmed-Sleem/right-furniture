/** Database-global safety ceilings and expiry cleanup; not HTTP admission or independent concurrency proof. */
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { TelegramRecoveryHandoff } from "../src/notifications/telegram-recovery-handoff.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6DomainError } from "../src/workflows/p6-repository.js";
import { readMigrations } from "../src/persistence/migrations.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";

const reference = "RF-ORDER-NONEXISTENT";
const unavailable = (error: unknown) => error instanceof P6DomainError && error.code === "service_unavailable";
const admissionError = (error: unknown) => error !== null && typeof error === "object" && "code" in error && error.code === "RFH01";
function handoff(database: PGlite) {
  return new TelegramRecoveryHandoff(pgliteExecutor(database), new P6ProofCapabilityService(new Uint8Array(32).fill(41)));
}
// Privileged fixture population explicitly disables only admission, never the history guard. No production bypass.
async function seed(database: PGlite, total: number, expired = 0) {
  await database.exec("ALTER TABLE telegram_recovery_handoffs DISABLE TRIGGER telegram_handoff_admission;");
  try { await insertRows(database, total, expired); }
  finally { await database.exec("ALTER TABLE telegram_recovery_handoffs ENABLE TRIGGER telegram_handoff_admission;"); }
}
async function insertRows(database: PGlite, total: number, expired = 0) {
  await database.query(`INSERT INTO telegram_recovery_handoffs (support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at)
    SELECT '0000-0000-' || upper(lpad(to_hex(n),4,'0')),lpad(to_hex(n),64,'0'),$2,
      CASE WHEN n <= $3 THEN statement_timestamp() - interval '11 minutes' ELSE statement_timestamp() END,
      CASE WHEN n <= $3 THEN statement_timestamp() - interval '1 minute' ELSE statement_timestamp() + interval '10 minutes' END,
      CASE WHEN n <= $3 THEN statement_timestamp() - interval '11 minutes' ELSE statement_timestamp() END
    FROM generate_series(1,$1::integer) n;`, [total, reference, expired]);
}
async function size(database: PGlite) { return Number((await database.query<{ n: number }>("SELECT count(*)::int n FROM telegram_recovery_handoffs;")).rows[0]!.n); }

test("Handoff admission SQL enforces 120 globally, maps refusal safely, resets only at the database window", async () => {
  const db = await createMigratedSyntheticDatabase(); const service = handoff(db);
  try {
    await db.exec("SET ROLE rf_app;");
    await insertRows(db, 119);
    const last = await service.create(reference);
    assert.equal(await size(db), 120);
    await assert.rejects(() => service.create("RF-ORDER-ANOTHER-UNKNOWN"), unavailable);
    assert.equal(await size(db), 120);
    assert.equal((await service.redeem(reference, last.browserSecret)).state, "pending", "saturation must not block existing challenge polling");
    await assert.rejects(() => db.exec("UPDATE telegram_handoff_admission SET creations = 0;"), /permission denied/u);
    await db.exec("RESET ROLE;");
    const before = (await db.query<{ window_ends_at: Date }>("SELECT window_ends_at FROM telegram_handoff_admission;")).rows[0]!.window_ends_at;
    assert.ok(before.getTime() > Date.now());
    await db.exec("UPDATE telegram_handoff_admission SET window_ends_at = statement_timestamp() - interval '1 second'; SET ROLE rf_app;");
    await service.create(reference); assert.equal(await size(db), 121);
    await db.exec("RESET ROLE;");
    const budget = (await db.query<{ creations: number; window_ends_at: Date }>("SELECT * FROM telegram_handoff_admission;")).rows[0]!;
    assert.equal(budget.creations, 1); assert.ok(budget.window_ends_at.getTime() >= before.getTime());
  } finally { await db.exec("RESET ROLE;"); await db.close(); }
});

test("Handoff duplicate insertion consumes budget; failed statements roll cleanup and counters back", async () => {
  const db = await createMigratedSyntheticDatabase(); const service = handoff(db);
  try {
    await insertRows(db, 1);
    await db.exec("SET ROLE rf_app;");
    await db.exec(`INSERT INTO telegram_recovery_handoffs SELECT * FROM telegram_recovery_handoffs ON CONFLICT DO NOTHING;`);
    await db.exec("RESET ROLE;");
    assert.equal((await db.query<{ creations: number }>("SELECT creations FROM telegram_handoff_admission;")).rows[0]!.creations, 2);
    await db.exec("TRUNCATE telegram_recovery_handoffs;"); await seed(db, 101, 100);
    const snapshot = await db.query("SELECT * FROM telegram_handoff_admission;");
    await db.exec(`CREATE FUNCTION synthetic_admission_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic admission rollback'; END; $$;
      CREATE TRIGGER synthetic_admission_failure AFTER INSERT ON telegram_recovery_handoffs FOR EACH ROW EXECUTE FUNCTION synthetic_admission_failure(); SET ROLE rf_app;`);
    await assert.rejects(() => service.create(reference), /synthetic admission rollback/u);
    await db.exec("RESET ROLE;");
    assert.equal(await size(db), 101); assert.deepEqual(await db.query("SELECT * FROM telegram_handoff_admission;"), snapshot);
    await db.exec("DROP TRIGGER synthetic_admission_failure ON telegram_recovery_handoffs; SET ROLE rf_app;");
    await service.create(reference); assert.equal(await size(db), 2, "successful insertion opportunistically prunes at most 100 expired rows");
    await db.exec("RESET ROLE; DELETE FROM telegram_handoff_admission; SET ROLE rf_app;");
    await assert.rejects(() => service.create(reference), unavailable);
    await assert.rejects(() => service.pruneExpired(), admissionError);
  } finally { await db.exec("RESET ROLE;"); await db.close(); }
});

test("Handoff expiry cleanup is bounded to100, preserves live metadata, and ignores caller namespace", async () => {
  const db = await createMigratedSyntheticDatabase(); const service = handoff(db);
  try {
    await seed(db, 252, 251);
    const live = await db.query("SELECT * FROM telegram_recovery_handoffs WHERE expires_at > statement_timestamp();");
    await db.exec(`SET ROLE rf_app; CREATE TEMP TABLE telegram_recovery_handoffs (support_code text); CREATE TEMP TABLE telegram_handoff_admission (singleton boolean);
      SET search_path = pg_temp, public;`);
    assert.equal(await service.pruneExpired(), 100); assert.equal(await size(db), 0, "caller's shadow table is untouched");
    assert.equal(Number((await db.query<{ n: number }>("SELECT count(*)::int n FROM public.telegram_recovery_handoffs;")).rows[0]!.n), 152);
    assert.equal(await service.pruneExpired(), 100); assert.equal(await service.pruneExpired(), 51); assert.equal(await service.pruneExpired(), 0);
    await db.exec("RESET search_path;");
    assert.deepEqual(await db.query("SELECT * FROM public.telegram_recovery_handoffs;"), live);
    await assert.rejects(() => db.exec("DELETE FROM public.telegram_recovery_handoffs;"), /permission denied/u);
    await assert.rejects(() => db.exec("TRUNCATE public.telegram_recovery_handoffs;"), /permission denied/u);
    await assert.rejects(() => db.exec("DELETE FROM public.telegram_handoff_admission;"), /permission denied/u);
    await assert.rejects(() => db.exec("SELECT public.rf_admit_telegram_handoff();"), /permission denied/u);
    await db.exec("RESET ROLE;");
    await assert.rejects(() => db.exec("DELETE FROM public.telegram_recovery_handoffs;"), /live handoff history is immutable/u);
    await assert.rejects(() => db.exec("UPDATE public.telegram_recovery_handoffs SET expires_at = expires_at + interval '1 minute';"), /history is immutable/u);
    await db.exec("SET ROLE rf_migrator;");
    await assert.rejects(() => db.exec("DELETE FROM public.telegram_recovery_handoffs;"), /live handoff history is immutable/u);
    await db.exec("RESET ROLE; CREATE ROLE synthetic_untrusted NOLOGIN; GRANT USAGE ON SCHEMA public TO synthetic_untrusted; SET ROLE synthetic_untrusted;");
    await assert.rejects(() => db.exec("SELECT public.rf_prune_telegram_handoffs();"), /permission denied/u);
  } finally { await db.exec("RESET ROLE; RESET search_path;"); await db.close(); }
});

test("Handoff capacity rejects1000live rows and bounded pruning makes room without unbounded cleanup", async () => {
  const db = await createMigratedSyntheticDatabase(); const service = handoff(db);
  try {
    await seed(db, 1000); await db.exec("SET ROLE rf_app;");
    await assert.rejects(() => service.create(reference), unavailable); assert.equal(await size(db), 1000);
    await db.exec("RESET ROLE;");
    assert.equal((await db.query<{ creations: number }>("SELECT creations FROM telegram_handoff_admission;")).rows[0]!.creations, 0);
    await db.exec("TRUNCATE telegram_recovery_handoffs;"); await seed(db, 1000, 125); await db.exec("SET ROLE rf_app;");
    await service.create(reference); assert.equal(await size(db), 901);
    assert.equal(await service.pruneExpired(), 25); assert.equal(await size(db), 876);
  } finally { await db.exec("RESET ROLE;"); await db.close(); }
});

test("Handoff0015 upgrade preserves populated metadata and conservatively counts old recent challenges", async () => {
  const db = new PGlite(); const migrations = await readMigrations();
  try {
    for (const m of migrations.filter((m) => m.name < "0015_")) await db.exec(m.sql);
    await insertRows(db, 125);
    const before = await db.query("SELECT * FROM telegram_recovery_handoffs ORDER BY support_code;");
    await db.exec(migrations.find((m) => m.name.startsWith("0015_"))!.sql);
    assert.deepEqual(await db.query("SELECT * FROM telegram_recovery_handoffs ORDER BY support_code;"), before);
    assert.equal((await db.query<{ creations: number }>("SELECT creations FROM telegram_handoff_admission;")).rows[0]!.creations, 120);
    await db.exec("SET ROLE rf_app;"); await assert.rejects(() => handoff(db).create(reference), unavailable);
    await db.exec("RESET ROLE;");
    const idx = await db.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE indexname = 'telegram_handoff_expiry_idx';");
    assert.match(idx.rows[0]!.indexdef, /\(expires_at, support_code\)/u);
  } finally { await db.exec("RESET ROLE;"); await db.close(); }
});


test("Handoff admission wrapper preserves unrelated executor errors and rejects invalid reference before SQL", async () => {
  const fault = Object.assign(new Error("synthetic unrelated SQL failure"), { code: "08006" }); let queries = 0;
  const executor = { exec: async () => {}, query: async () => { queries++; throw fault; } };
  const service = new TelegramRecoveryHandoff(executor, new P6ProofCapabilityService(new Uint8Array(32).fill(41)));
  await assert.rejects(() => service.create("bad"), (error: unknown) => error instanceof P6DomainError && error.code === "invalid_submission");
  assert.equal(queries, 0);
  await assert.rejects(() => service.create(reference), (error: unknown) => error === fault);
  assert.equal(queries, 1);
});
