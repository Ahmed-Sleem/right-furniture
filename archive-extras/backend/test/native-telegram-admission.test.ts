/** Actual local D1 global handoff admission/concurrency/cleanup. No provider or cloud calls. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "./support/d1.js";
import { readNativeBusinessMigrations } from "../src/parallel/agent-a-d1/schema.js";
import { D1TelegramRecoveryHandoff } from "../src/parallel/agent-a-d1/telegram-recovery-handoff.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { D1DomainError } from "../src/parallel/agent-a-d1/errors.js";
import type { D1DatabaseLike } from "../src/parallel/agent-a-d1/binding.js";
const reference="RF-ORDER-NONEXISTENT";
const unavailable=(e:unknown)=>e instanceof D1DomainError&&e.code==="service_unavailable";
async function setup(beforeAdmission=false) {
  const f=await createD1Fixture({migrate:false});try {
    const migrations=await readNativeBusinessMigrations();for(const m of migrations.slice(0,beforeAdmission?14:15))await f.db.batch(m.statements.map(s=>f.db.prepare(s)));
    const service=()=>new D1TelegramRecoveryHandoff(f.db,new P6ProofCapabilityService(new Uint8Array(32).fill(41)));
    return {...f,service,install:()=>f.db.batch(migrations[14]!.statements.map(s=>f.db.prepare(s)))};
  } catch(e) {await f.mf.dispose();throw e;}
}
async function seed(db:D1DatabaseLike,total:number,expired=0) {
  // Called BEFORE 0015 installation to exercise real forward upgrade; never disable a production guard.
  const rows=Array.from({length:total},(_,i)=>({code:`0000-0000-${(i+1).toString(16).toUpperCase().padStart(4,"0")}`,hash:(i+1).toString(16).padStart(64,"0"),expired:i<expired}));
  await db.prepare(`INSERT INTO telegram_recovery_handoffs(support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at)
    SELECT json_extract(j.value,'$.code'),json_extract(j.value,'$.hash'),?,now_ms-CASE WHEN json_extract(j.value,'$.expired') THEN 660000 ELSE 0 END,
      now_ms+CASE WHEN json_extract(j.value,'$.expired') THEN -60000 ELSE 600000 END,
      now_ms-CASE WHEN json_extract(j.value,'$.expired') THEN 660000 ELSE 0 END FROM json_each(?) j,telegram_database_clock`).bind(reference,JSON.stringify(rows)).run();
}
async function size(db:D1DatabaseLike) {return (await db.prepare("SELECT count(*) AS n FROM telegram_recovery_handoffs").all<{n:number}>()).results![0]!.n;}
async function clock(db:D1DatabaseLike,at:number) {await db.prepare("DROP VIEW telegram_database_clock").run();await db.prepare(`CREATE VIEW telegram_database_clock AS SELECT ${at} AS now_ms`).run();}

test("native handoff independent last-slot race has one winner, exact120 ceiling and DB-only reset",async()=>{
  const f=await setup(true);try {
    await seed(f.db,119);await f.install();
    const results=await Promise.allSettled([f.service().create(reference),f.service().create(reference)]);assert.equal(results.filter(r=>r.status==="fulfilled").length,1);assert.equal(await size(f.db),120);
    await assert.rejects(()=>f.service().create("RF-ORDER-ANOTHER-UNKNOWN"),unavailable);
    const winner=results.find(r=>r.status==="fulfilled")!;assert.equal(winner.status,"fulfilled");if(winner.status==="fulfilled")assert.equal((await f.service().redeem(reference,winner.value.browserSecret)).state,"pending");
    await assert.rejects(()=>f.db.prepare("UPDATE telegram_handoff_admission SET creations=0").run(),/invalid/);await assert.rejects(()=>f.db.prepare("DELETE FROM telegram_handoff_admission").run(),/immutable/);
    await clock(f.db,Date.now()+3600001);await f.service().create(reference);const budget=await f.db.prepare("SELECT creations,window_ends_at FROM telegram_handoff_admission").first<{creations:number;window_ends_at:number}>();assert.equal(budget!.creations,1);assert.ok(budget!.window_ends_at>Date.now()+3600000);
  } finally {await f.mf.dispose();}
});

test("native handoff raw saturation and upgrade conservatively count recent historical challenges",async()=>{
  const f=await setup(true);try {
    await seed(f.db,125);const before=(await f.db.prepare("SELECT * FROM telegram_recovery_handoffs ORDER BY support_code").all()).results;await f.install();
    assert.deepEqual((await f.db.prepare("SELECT * FROM telegram_recovery_handoffs ORDER BY support_code").all()).results,before);
    assert.equal((await f.db.prepare("SELECT creations FROM telegram_handoff_admission").first<{creations:number}>())!.creations,120);
    await assert.rejects(()=>f.service().create(reference),unavailable);
    await assert.rejects(()=>f.db.prepare(`INSERT INTO telegram_recovery_handoffs(support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at)
      SELECT 'ZZZZ-ZZZZ-ZZZZ',?, ?,now_ms,now_ms+600000,now_ms FROM telegram_database_clock`).bind("f".repeat(64),reference).run(),/service_unavailable/);
    assert.equal(await size(f.db),125);
  } finally {await f.mf.dispose();}
});

test("native handoff fixed100 cleanup preserves live rows and failed insertion rolls cleanup/budget back",async()=>{
  const f=await setup(true);try {
    await seed(f.db,252,251);await f.install();const before=(await f.db.prepare("SELECT * FROM telegram_handoff_admission").all()).results;
    const live=(await f.db.prepare("SELECT * FROM telegram_recovery_handoffs WHERE expires_at>(SELECT now_ms FROM telegram_database_clock)").all()).results;
    await f.db.prepare("CREATE TRIGGER admission_fault AFTER INSERT ON telegram_recovery_handoffs BEGIN SELECT RAISE(ABORT,'injected'); END").run();
    await assert.rejects(()=>f.service().create(reference),unavailable);assert.equal(await size(f.db),252);assert.deepEqual((await f.db.prepare("SELECT * FROM telegram_handoff_admission").all()).results,before);
    await f.db.prepare("DROP TRIGGER admission_fault").run();
    assert.equal(await f.service().pruneExpired(),100);assert.equal(await f.service().pruneExpired(),100);assert.equal(await f.service().pruneExpired(),51);assert.equal(await f.service().pruneExpired(),0);
    assert.deepEqual((await f.db.prepare("SELECT * FROM telegram_recovery_handoffs").all()).results,live);
    await assert.rejects(()=>f.db.prepare("DELETE FROM telegram_recovery_handoffs").run(),/live/);await assert.rejects(()=>f.db.prepare("UPDATE telegram_recovery_handoffs SET expires_at=expires_at+1").run(),/immutable/);
  } finally {await f.mf.dispose();}
});

test("native handoff1000 capacity refuses then opportunistically prunes at most100 expired rows",async()=>{
  const f=await setup(true);try {
    await seed(f.db,1000);await f.install();await clock(f.db,Date.now()+3600001);
    // Shift fixture clock backwards only for metadata? No: retain all1000 live through a new admission window by defining clock at initial time
    // and install a pre-0015 admission snapshot separately in second fixture below. Here expire/prune is real DB-time behavior.
    await f.service().create(reference);assert.equal(await size(f.db),901);
  } finally {await f.mf.dispose();}
  const g=await setup(true);try {
    // Old challenge rows can be future-dated by a privileged pre-upgrade importer. Capacity still applies independently of recent-budget count.
    await clock(g.db,Date.now()+7200000);await seed(g.db,1000);await clock(g.db,Date.now());await g.install();
    // Conservative source also counts future rows: reset by a normal DB-time window advance shorter than their expiry.
    await clock(g.db,Date.now()+3600001);await assert.rejects(()=>g.service().create(reference),unavailable);assert.equal(await size(g.db),1000);
  } finally {await g.mf.dispose();}
});
