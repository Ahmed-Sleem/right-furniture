/** Actual local workerd D1 forward-upgrade receipts; never a remote migration. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createD1Fixture } from "./support/d1.js";
import { upgradeNativeBusinessSchema } from "../src/parallel/agent-a-d1/schema-upgrade.js";
import { readNativeBusinessMigrations, nativeSchemaDigest, parseNativeMigration, splitSqlStatements, NATIVE_SCHEMA_MANIFEST } from "../src/parallel/agent-a-d1/schema.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../src/parallel/agent-a-d1/instapay.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./support/p5-fixtures.js";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../src/parallel/agent-a-d1/binding.js";

const id=(n:number)=>`a0000000-0000-7000-8000-${String(n).padStart(12,"0")}`;
const metadata={mediaType:"image/jpeg" as const,byteSize:5,width:2,height:2,checksumSha256:"a".repeat(64)};
async function snapshot(db:D1DatabaseLike) {
  const tables=["customers","orders","order_lines","payment_attempts","proof_objects","payment_provider_callbacks","order_events","audit_events","idempotency_keys"];
  const rows: Record<string,unknown>={};
  for(const table of tables) rows[table]=(await db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results;
  return rows;
}
async function populated(db:D1DatabaseLike) {
  const repo=new D1OrderRepository(db,validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT),{now:()=>P5_NOW});
  for(const method of ["cod","instapay"] as const) {
    const input=parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:method})), quote=repo.quote(input);
    await repo.createOrder(input,{catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt},`schema-${method}-`.padEnd(40,"x"),"rf_native_schema_request_0001");
  }
  const result=await db.prepare("SELECT a.id,o.public_reference FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE a.method='instapay'").all<{id:string;public_reference:string}>();
  const attempt=result.results![0]!;
  const proofs=new D1InstaPayRepository(db,{now:()=>P5_NOW});
  const claims=await proofs.prepareCapability(attempt.id,attempt.public_reference,new Date(P5_NOW+3600000).toISOString());
  const reservation=await proofs.reserveProof(claims,metadata);await proofs.finalizeProof(reservation.proofId,metadata);
  // A real dormant card history row and its callback child, not a constraint-disabled fixture.
  await db.prepare(`INSERT INTO orders(id,public_reference,customer_id,status,payment_method,payment_state,catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot,revision,created_at,updated_at)
    SELECT ?, 'RF-ORDER-DORMANT-CARD',customer_id,'new','card','gateway_initializing',catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot,0,created_at,updated_at FROM orders LIMIT 1`).bind(id(2)).run();
  await db.prepare(`INSERT INTO payment_attempts(id,order_id,method,amount_piastres,currency,state,created_at,updated_at)
    SELECT ?,?,'card',amount_piastres,'EGP','gateway_initializing',?,? FROM payment_attempts WHERE method='instapay'`).bind(id(1),id(2),P5_NOW,P5_NOW).run();
  await db.prepare(`INSERT INTO payment_provider_callbacks(id,provider,provider_event_id,payment_attempt_id,payload_digest,hmac_verified,decision_code,created_at)
    VALUES(?,'paymob','dormant-event',?,?,1,'synthetic-preserved',?)`).bind(id(3),id(1),"b".repeat(64),P5_NOW).run();
}

test("native schema immutable sources and parser reject checksum drift and truncated SQL",async()=>{
  const migrations=await readNativeBusinessMigrations();assert.equal(migrations.length,15);assert.throws(()=>parseNativeMigration("SELECT 1;",NATIVE_SCHEMA_MANIFEST[0]),/checksum drift/);assert.equal((await readNativeBusinessMigrations("a1")).length,10);
  assert.deepEqual(migrations.map(m=>m.sha256),NATIVE_SCHEMA_MANIFEST.map(m=>m.sha256));
  for(const sql of ["SELECT 'unterminated;","SELECT 1","SELECT (1;","/* unfinished","CREATE TRIGGER t AFTER INSERT ON x BEGIN SELECT 1;"]) assert.throws(()=>splitSqlStatements(sql),/unterminated/);
  assert.equal(splitSqlStatements("-- comment\nSELECT ';'; /* ; */ CREATE TRIGGER t AFTER INSERT ON x BEGIN SELECT CASE WHEN 1 THEN 1 END; SELECT 2; END; -- end").length,2);
  assert.notEqual(nativeSchemaDigest([{type:"table",name:"x",tbl_name:"x",sql:"a"}]),nativeSchemaDigest([{type:"table",name:"x",tbl_name:"x",sql:"b"}]));
});

test("native schema fresh atomic registry, no-op replay and independent disk reopen",async()=>{
  const path=await mkdtemp(join(tmpdir(),"rf-native-schema-"));let f=await createD1Fixture({persist:path,migrate:false});
  try {
    const result=await upgradeNativeBusinessSchema(f.db,{profile:"telegram"});assert.equal(result.applied.length,15);assert.equal(result.adopted,0);assert.equal(result.installed,15);
    assert.deepEqual((await upgradeNativeBusinessSchema(f.db,{profile:"telegram"})).applied,[]);
    assert.equal((await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,0);
    await f.mf.dispose();f=await createD1Fixture({persist:path,migrate:false});
    const reopened=await upgradeNativeBusinessSchema(f.db,{profile:"telegram"});assert.equal(reopened.installed,15);assert.deepEqual(reopened.applied,[]);
    await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,{profile:"a1"}),/downgrade/);
    await assert.rejects(()=>f.db.prepare("UPDATE native_schema_history SET sha256=? WHERE ordinal=1").bind("b".repeat(64)).run(),/immutable/);
    await assert.rejects(()=>f.db.prepare("DELETE FROM native_schema_history WHERE ordinal=1").run(),/immutable/);
  } finally {await f.mf.dispose();await rm(path,{recursive:true,force:true});}
});

test("native schema explicit populated A1 adoption preserves every parent, proof and callback value",async()=>{
  const f=await createD1Fixture();try {
    await populated(f.db);const before=await snapshot(f.db);
    await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,{profile:"telegram"}),/Explicit/);
    assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='native_schema_history'").first(),null);
    const result=await upgradeNativeBusinessSchema(f.db,{profile:"telegram",adoptExisting:"a1"});
    assert.equal(result.adopted,10);assert.equal(result.applied.length,5);assert.deepEqual(await snapshot(f.db),before);
    assert.equal((await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,0);
    assert.equal((await f.db.prepare("SELECT receipt_delivery_mode FROM payment_attempts WHERE method='instapay'").first<{receipt_delivery_mode:string}>())!.receipt_delivery_mode,"private");
    await assert.rejects(()=>f.db.prepare("UPDATE payment_attempts SET receipt_delivery_mode='telegram' WHERE method='instapay'").run(),/SQLITE_CONSTRAINT/);
  } finally {await f.mf.dispose();}
});

test("native schema rejects partial/unknown/schema drift and forged or missing receipt prefixes",async()=>{
  const f=await createD1Fixture();try {
    await f.db.prepare("CREATE TABLE unexpected(value TEXT)").run();await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,{profile:"telegram",adoptExisting:"a1"}),/drift/);
    await f.db.prepare("DROP TABLE unexpected").run();await upgradeNativeBusinessSchema(f.db,{profile:"a1",adoptExisting:"a1"});
    await f.db.prepare("CREATE INDEX unexpected ON orders(status)").run();await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,{profile:"telegram"}));
    await f.db.prepare("DROP INDEX unexpected").run();
    // SQLite owner access is privileged: a forged extra receipt is still detected before any new source.
    await f.db.prepare("INSERT INTO native_schema_history VALUES(11,'fake',?,?)").bind("a".repeat(64),"b".repeat(64)).run();
    await assert.rejects(()=>upgradeNativeBusinessSchema(f.db,{profile:"telegram"}),/receipt drift/);
    assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_receipts'").first(),null);
  } finally {await f.mf.dispose();}
});

test("native schema a mid-rebuild failure rolls back all staged rows/schema and resumes from receipted prefix",async()=>{
  const f=await createD1Fixture();try {
    await populated(f.db);await upgradeNativeBusinessSchema(f.db,{profile:"a1",adoptExisting:"a1"});
    const before=await snapshot(f.db);let injected=false;
    const database:D1DatabaseLike=f.db;
    const wrapped:D1DatabaseLike={prepare:(sql)=>f.db.prepare(sql),batch:async(statements)=>{
      // Insert the failure AFTER table-copy/drop/recreate commands, within the same real native batch.
      const sources=await readNativeBusinessMigrations();const rebuild=sources[11]!;
      if(!injected && statements.length===rebuild.statements.length+7) {
        injected=true;const copied=[...statements];copied.splice(copied.length-4,0,f.db.prepare("INSERT INTO native_schema_guard(ok) VALUES(0)"));return database.batch(copied);
      }
      return database.batch(statements);
    }};
    await assert.rejects(()=>upgradeNativeBusinessSchema(wrapped,{profile:"telegram"}));assert.equal(injected,true);
    const schema=(await f.db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'native_schema_%' ORDER BY type,name").all<{type:string;name:string;tbl_name:string;sql:string}>()).results;
    assert.equal(nativeSchemaDigest(schema),NATIVE_SCHEMA_MANIFEST[10].schemaSha256);
    assert.deepEqual(await snapshot(f.db),before);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM native_schema_history").first<{n:number}>())!.n,11);
    assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_receipts'").first(),null);
    const result=await upgradeNativeBusinessSchema(f.db,{profile:"telegram"});assert.equal(result.applied.length,4);assert.deepEqual(await snapshot(f.db),before);
  } finally {await f.mf.dispose();}
});


test("native schema preflight drift race is fenced inside the actual batch before any own DDL",async()=>{
  const f=await createD1Fixture();try {
    const db:D1DatabaseLike=f.db;let altered=false;
    const race:D1DatabaseLike={prepare:(sql)=>db.prepare(sql),batch:async(statements)=>{
      if(!altered){altered=true;await db.prepare("CREATE TABLE competing_upgrade(value TEXT)").run();}
      return db.batch(statements);
    }};
    await assert.rejects(()=>upgradeNativeBusinessSchema(race,{profile:"telegram",adoptExisting:"a1"}));
    assert.equal(altered,true);assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='native_schema_history'").first(),null);
    assert.ok(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='competing_upgrade'").first());
  } finally {await f.mf.dispose();}
});
