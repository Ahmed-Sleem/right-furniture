/** Combined A+B installed-schema proof on actual local workerd. No runtime selection, remote/provider or owner acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createD1Fixture } from "./support/d1.js";
import { upgradeNativeApplicationSchema } from "../src/persistence/native-application-schema.js";
import { upgradeNativeBusinessSchema } from "../src/parallel/agent-a-d1/schema-upgrade.js";
import { nativeSchemaDigest } from "../src/parallel/agent-a-d1/schema.js";
import { readStaffAuthSchemaPlan, parseStaffAuthSchemaMigration } from "../src/persistence/native-staff-schema-plan.js";
import { STAFF_AUTH_SCHEMA_MANIFEST } from "../src/persistence/native-staff-schema-manifest.js";
import { createD1StaffAuthStore } from "../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./support/p5-fixtures.js";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../src/parallel/agent-a-d1/binding.js";
const options = {profile:"telegram"} as const;
const hash = (n: number) => n.toString(16).padStart(64,"0");
async function count(db: D1DatabaseLike, table: string) { return (await db.prepare(`SELECT count(*) n FROM ${table}`).all<{n:number}>()).results![0]!.n; }
async function schema(db: D1DatabaseLike) { return (await db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name").all()).results; }
async function authRows(db: D1DatabaseLike) { return await Promise.all(["rf_staff_actors","rf_staff_sessions","rf_staff_login_attempts","rf_staff_auth_budgets"].map(async t => (await db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()).results)); }
async function businessRows(db: D1DatabaseLike) { return await Promise.all(["customers","orders","order_lines","payment_attempts","order_events","audit_events","idempotency_keys"].map(async t => (await db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()).results)); }
async function populateBusiness(db: D1DatabaseLike) {
  const repo = new D1OrderRepository(db,validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT),{now:()=>P5_NOW});
  const input = parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:"instapay"})), quote=repo.quote(input);
  return await repo.createOrder(input,{catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt},"combined-schema-order-key-".padEnd(40,"x"),"rf_combined_schema_request_0001");
}
async function applyStaff(db: D1DatabaseLike, count: 1 | 2) { const plan=await readStaffAuthSchemaPlan(); for(const m of plan.migrations.slice(0,count)) await db.batch(m.statements.map(sql=>db.prepare(sql))); }
async function populateAuth(db: Parameters<typeof createD1StaffAuthStore>[0]) {
  const store=createD1StaffAuthStore(db);
  await store.createSession({sessionHash:hash(1),githubAccountId:1234567,sessionVersion:1,lifetimeSeconds:3600});
  await store.createLoginAttempt({stateHash:hash(2),bindingHash:hash(3),codeVerifier:"v".repeat(43),ttlSeconds:600});
  assert.equal(await store.claimLoginAttempt(hash(2),hash(3)),"v".repeat(43)); assert.equal(await store.consumeBudget("login_start"),true);
  return store;
}
/** SQL-aware fault bridge unwraps to actual native statements; never emulates a transaction. */
function intercept(db:D1DatabaseLike, before:(sql:readonly string[], statements:readonly D1PreparedStatementLike[])=>Promise<readonly D1PreparedStatementLike[]>):D1DatabaseLike {
  const raw=new WeakMap<D1PreparedStatementLike,D1PreparedStatementLike>(), sqls=new WeakMap<D1PreparedStatementLike,string>();
  function wrap(s:D1PreparedStatementLike,sql:string):D1PreparedStatementLike {
    const w:D1PreparedStatementLike={bind:(...args)=>wrap(s.bind(...args),sql),all:()=>s.all(),run:()=>s.run()};raw.set(w,s);sqls.set(w,sql);return w;
  }
  return {prepare:sql=>wrap(db.prepare(sql),sql),batch:async statements=>db.batch(await before(statements.map(s=>sqls.get(s)!),statements.map(s=>raw.get(s)!)))};
}

test("combined schema fresh pinned A+B installation and no-op replay keep separate immutable receipts",async()=>{
  const f=await createD1Fixture({migrate:false});try {
    const result=await upgradeNativeApplicationSchema(f.db,options);
    assert.equal(result.business.installed,15);assert.equal(result.business.applied.length,15);assert.equal(result.staffAuth.installed,2);assert.equal(result.staffAuth.applied.length,2);assert.equal(result.staffAuth.adopted,0);assert.match(result.schemaSha256,/^[a-f0-9]{64}$/u);
    const union=(await f.db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT IN ('native_schema_history','native_schema_guard','native_schema_history_no_update','native_schema_history_no_delete','staff_schema_history','staff_schema_guard','staff_schema_history_no_update','staff_schema_history_no_delete') ORDER BY type,name").all<{type:string;name:string;tbl_name:string;sql:string}>()).results;
    assert.equal(result.schemaSha256,nativeSchemaDigest(union));
    assert.equal(await count(f.db,"native_schema_history"),15);assert.equal(await count(f.db,"staff_schema_history"),2);assert.equal(await count(f.db,"rf_staff_auth_budgets"),3);
    const before=await schema(f.db),auth=await authRows(f.db);const replay=await upgradeNativeApplicationSchema(f.db,options);
    assert.deepEqual(replay.business.applied,[]);assert.deepEqual(replay.staffAuth.applied,[]);assert.equal(replay.schemaSha256,result.schemaSha256);assert.deepEqual(await schema(f.db),before);assert.deepEqual(await authRows(f.db),auth);
    for(const table of ["native_schema_history","staff_schema_history"]) {await assert.rejects(()=>f.db.prepare(`UPDATE ${table} SET sha256=? WHERE ordinal=1`).bind(hash(9)).run(),/immutable/u);await assert.rejects(()=>f.db.prepare(`DELETE FROM ${table} WHERE ordinal=1`).run(),/immutable/u);}
    await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,options));assert.equal((await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,0);
  }finally{await f.mf.dispose();}
});

test("combined schema explicit populated A1 plus B-base adoption preserves business and auth values without reseeding",async()=>{
  const f=await createD1Fixture();try {
    await populateBusiness(f.db);await applyStaff(f.db,1);await populateAuth(f.db);
    const a=await businessRows(f.db),b=await authRows(f.db),before=await schema(f.db);
    for(const adopt of [{},{adoptBusiness:"a1"},{adoptStaffAuth:"base"}] as const) await assert.rejects(()=>upgradeNativeApplicationSchema(f.db,{...options,...adopt}),/Explicit|drift/u);
    assert.deepEqual(await schema(f.db),before);
    const result=await upgradeNativeApplicationSchema(f.db,{...options,adoptBusiness:"a1",adoptStaffAuth:"base"});
    assert.equal(result.business.adopted,10);assert.equal(result.business.applied.length,5);assert.equal(result.staffAuth.adopted,1);assert.equal(result.staffAuth.applied.length,1);assert.deepEqual(await authRows(f.db),b);
    // Forward receipt-mode column has a new default; every preexisting business field remains byte/value exact.
    const after=await businessRows(f.db);assert.deepEqual(after.map((rows,i)=>rows!.map((row,j)=>Object.fromEntries(Object.keys(a[i]![j]!).map(k=>[k,row[k]])))),a);
    assert.equal((await f.db.prepare("SELECT receipt_delivery_mode FROM payment_attempts").first<{receipt_delivery_mode:string}>())!.receipt_delivery_mode,"private");
  }finally{await f.mf.dispose();}
});

test("combined schema adopts complete staff-only history and upgrades existing business receipts without an auth prefix bypass",async()=>{
  for(const business of [false,true]) {
    const f=await createD1Fixture({migrate:false});try {
      if(business) await upgradeNativeBusinessSchema(f.db,{profile:"a1"});await applyStaff(f.db,2);await populateAuth(f.db);const before=await authRows(f.db);
      const result=await upgradeNativeApplicationSchema(f.db,{...options,adoptStaffAuth:"row-caps"});assert.equal(result.business.applied.length,business?5:15);assert.equal(result.staffAuth.applied.length,0);assert.equal(result.staffAuth.adopted,2);assert.deepEqual(await authRows(f.db),before);
    }finally{await f.mf.dispose();}
  }
});

test("combined schema refuses unknown or partial companions and both ledger/schema drift before writing",async()=>{
  const f=await createD1Fixture({migrate:false});try {
    await upgradeNativeBusinessSchema(f.db,options);
    for(const sql of ["CREATE TABLE rf_staff_surprise(value TEXT)","CREATE TABLE rf_staff_actors(value TEXT)","CREATE TABLE staff_schema_history(value TEXT)","CREATE VIEW rf_staff_auth_budgets AS SELECT 1 value"]) {
      await f.db.prepare(sql).run();const before=await schema(f.db);await assert.rejects(()=>upgradeNativeApplicationSchema(f.db,options));assert.deepEqual(await schema(f.db),before);
      const name=sql.split(" ")[2]!.split("(")[0]!;await f.db.prepare(`DROP ${sql.includes("VIEW")?"VIEW":"TABLE"} ${name}`).run();
    }
    await upgradeNativeApplicationSchema(f.db,options);
    for(const sql of ["CREATE INDEX extra_auth_index ON rf_staff_sessions(expires_at)","CREATE TRIGGER extra_business_trigger AFTER INSERT ON orders BEGIN SELECT 1; END"]) {
      await f.db.prepare(sql).run();const before=await schema(f.db);await assert.rejects(()=>upgradeNativeApplicationSchema(f.db,options),/drift/u);assert.deepEqual(await schema(f.db),before);await f.db.prepare(`DROP ${sql.includes("INDEX")?"INDEX extra_auth_index":"TRIGGER extra_business_trigger"}`).run();
    }
    await f.db.prepare("DROP TRIGGER rf_staff_sessions_row_cap").run();await assert.rejects(()=>upgradeNativeApplicationSchema(f.db,options),/drift/u);
  }finally{await f.mf.dispose();}
});

test("combined schema forged companion receipts cannot be blessed by replay or bootstrap",async()=>{
  const f=await createD1Fixture({migrate:false});try {
    await upgradeNativeApplicationSchema(f.db,options);
    // Privileged tampering is not normal app authority; restore the exact trigger after forging data.
    const trigger=(await f.db.prepare("SELECT sql FROM sqlite_master WHERE name='staff_schema_history_no_update'").first<{sql:string}>())!.sql;
    await f.db.prepare("DROP TRIGGER staff_schema_history_no_update").run();await f.db.prepare("UPDATE staff_schema_history SET sha256=? WHERE ordinal=1").bind(hash(8)).run();await f.db.prepare(trigger).run();
    const before=await schema(f.db);await assert.rejects(()=>upgradeNativeApplicationSchema(f.db,options),/receipt drift/u);assert.deepEqual(await schema(f.db),before);assert.equal(await count(f.db,"staff_schema_history"),2);
  }finally{await f.mf.dispose();}
});

test("combined schema mid-business rebuild rolls back with auth evidence preserved and resumes both registries",async()=>{
  const f=await createD1Fixture();try {
    await populateBusiness(f.db);await upgradeNativeBusinessSchema(f.db,{profile:"a1",adoptExisting:"a1"});await applyStaff(f.db,1);await populateAuth(f.db);const before=await authRows(f.db),business=await businessRows(f.db),paymentSchema=await f.db.prepare("SELECT sql FROM sqlite_master WHERE name='payment_attempts'").first();let injected=false;
    const bad=intercept(f.db,async(sql,statements)=>{
      if(!injected&&sql.some(s=>s.includes("CREATE TABLE rf_receipt_stage_payment_attempts"))){injected=true;const copy=[...statements];copy.splice(copy.length-4,0,f.db.prepare("INSERT INTO native_schema_guard VALUES(0)"));return copy;}return statements;
    });
    await assert.rejects(()=>upgradeNativeApplicationSchema(bad,{...options,adoptStaffAuth:"base"}));assert.equal(injected,true);assert.deepEqual(await authRows(f.db),before);assert.deepEqual(await businessRows(f.db),business);assert.deepEqual(await f.db.prepare("SELECT sql FROM sqlite_master WHERE name='payment_attempts'").first(),paymentSchema);assert.equal(await count(f.db,"native_schema_history"),11);assert.equal(await count(f.db,"staff_schema_history"),1);assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_receipts'").first(),null);
    const result=await upgradeNativeApplicationSchema(f.db,options);assert.equal(result.business.applied.length,4);assert.equal(result.staffAuth.applied.length,1);assert.deepEqual(await authRows(f.db),before);
  }finally{await f.mf.dispose();}
});

test("combined schema failed auth source atomically rolls back seed or caps and replays from last receipt",async()=>{
  for(const stage of ["seed","caps"]) {
    const f=await createD1Fixture({migrate:false});try {
      await upgradeNativeBusinessSchema(f.db,options);await populateBusiness(f.db);const a=await businessRows(f.db);let injected=false;
      const bad=intercept(f.db,async(sql,statements)=>{
        if(!injected&&sql.some(s=>s.includes(stage==="seed"?"CREATE TABLE rf_staff_actors":"CREATE TRIGGER rf_staff_actors_row_cap"))){injected=true;const copy=[...statements];copy.splice(copy.length-4,0,f.db.prepare("INSERT INTO native_schema_guard VALUES(0)"));return copy;}return statements;
      });
      await assert.rejects(()=>upgradeNativeApplicationSchema(bad,options));assert.equal(injected,true);assert.deepEqual(await businessRows(f.db),a);assert.equal(await count(f.db,"staff_schema_history"),stage==="seed"?0:1);
      assert.equal(await f.db.prepare(`SELECT name FROM sqlite_master WHERE name='${stage==="seed"?"rf_staff_actors":"rf_staff_actors_row_cap"}'`).first(),null);
      const result=await upgradeNativeApplicationSchema(f.db,options);assert.equal(result.staffAuth.applied.length,stage==="seed"?2:1);assert.equal(await count(f.db,"rf_staff_auth_budgets"),3);assert.deepEqual(await businessRows(f.db),a);
    }finally{await f.mf.dispose();}
  }
});

test("combined schema races recheck the other registry schema and receipts inside native batches",async()=>{
  for(const stage of ["bootstrap","source-schema","source-receipt"]) {
    const f=await createD1Fixture({migrate:false});try {
      await upgradeNativeBusinessSchema(f.db,{profile:"a1"});let changed=false;
      const raced=intercept(f.db,async(sql,statements)=>{
        const target=stage==="bootstrap"?sql.some(s=>s.startsWith("CREATE TABLE staff_schema_history")):sql.some(s=>s.includes("CREATE TABLE telegram_delivery_parts"));
        if(!changed&&target){changed=true;
          if(stage==="source-receipt") await f.db.prepare("INSERT INTO staff_schema_history VALUES(1,'forged',?,?)").bind(hash(1),hash(2)).run();
          else await f.db.prepare("CREATE INDEX competing_auth_index ON orders(status)").run();
        }return statements;
      });
      await assert.rejects(()=>upgradeNativeApplicationSchema(raced,options));assert.equal(changed,true);assert.equal(await count(f.db,"native_schema_history"),10);assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_delivery_parts'").first(),null);
      if(stage==="bootstrap") assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='staff_schema_history'").first(),null);else assert.equal(await count(f.db,"staff_schema_history"),stage==="source-receipt"?1:0);
    }finally{await f.mf.dispose();}
  }
});

test("combined schema independently reopened database preserves sessions claims budgets revocation and business history",async()=>{
  const path=await mkdtemp(join(tmpdir(),"rf-combined-schema-"));let f=await createD1Fixture({migrate:false,persist:path});try {
    const initial=await upgradeNativeApplicationSchema(f.db,options);await populateBusiness(f.db);const store=await populateAuth(f.db);await store.revokeSession(hash(1));const a=await businessRows(f.db),b=await authRows(f.db);
    await f.mf.dispose();f=await createD1Fixture({migrate:false,persist:path});const result=await upgradeNativeApplicationSchema(f.db,options);
    assert.equal(result.schemaSha256,initial.schemaSha256);assert.deepEqual(result.staffAuth.applied,[]);assert.deepEqual(await businessRows(f.db),a);assert.deepEqual(await authRows(f.db),b);
    const reopened=createD1StaffAuthStore(f.db);assert.notEqual((await reopened.readSession(hash(1)))!.revokedAt,null);assert.equal(await reopened.claimLoginAttempt(hash(2),hash(3)),undefined);assert.equal((await f.db.prepare("SELECT used FROM rf_staff_auth_budgets WHERE kind='login_start'").first<{used:number}>())!.used,1);
  }finally{await f.mf.dispose();await rm(path,{recursive:true,force:true});}
});

test("combined schema fixed source/checkpoint receipts and invalid selection never create runtime activation",async()=>{
  const plan=await readStaffAuthSchemaPlan();assert.equal(plan.migrations.length,2);assert.deepEqual(plan.migrations.map(m=>m.sha256),["ef748dfce6c227af63e929c8dae277593fa47965028b58230902477918623bcf","e19a35515a16d3b0823b9b6784f0c6e13d182f5e71f0ee2b20c86a0729bd145c"]);
  for(const m of STAFF_AUTH_SCHEMA_MANIFEST) assert.equal(createHash("sha256").update(await readFile(new URL(`../parallel/agent-b-auth/${m.name}`,import.meta.url))).digest("hex"),m.sha256);
  assert.throws(()=>parseStaffAuthSchemaMigration("SELECT 1;",STAFF_AUTH_SCHEMA_MANIFEST[0]!),/checksum drift/u);
  const truncated="SELECT 'unfinished;";assert.throws(()=>parseStaffAuthSchemaMigration(truncated,{...STAFF_AUTH_SCHEMA_MANIFEST[0]!,sha256:createHash("sha256").update(truncated).digest("hex")}),/unterminated/u);
  let calls=0;const db={prepare(){calls++;throw Error();},batch(){calls++;throw Error();}};
  for(const input of [{profile:"a1"},{...options,adoptStaffAuth:"anything"},{...options,adoptBusiness:"anything"},{...options,exclude:["rf_staff_*"]}]) await assert.rejects(()=>upgradeNativeApplicationSchema(db,input as typeof options));assert.equal(calls,0);
  for(const path of ["composition.ts","adapters/worker.ts","adapters/worker-application.ts","adapters/worker-package.ts"]) assert.doesNotMatch(await readFile(new URL(`../src/${path}`,import.meta.url),"utf8"),/native-application-schema|native-schema-registry|schema-plan|upgradeNativeApplicationSchema/u);
});
