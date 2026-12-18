/** Node-only, explicitly invoked BUSINESS schema upgrade. Never imported by runtime or run on startup.
 * No remote binding discovery, transaction emulation, constraint disabling or destructive downgrade.
 * Each source + its receipt + exact pre/post schema/FK checks is ONE native atomic D1 batch.
 */
import { batch, query, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "./binding.js";
import { nativeSchemaDigest, readNativeBusinessMigrations, NATIVE_SCHEMA_MANIFEST } from "./schema.js";
import { NATIVE_SCHEMA_DELTAS } from "./schema-checkpoints.js";

interface SchemaRow extends Record<string, unknown> { type: string; name: string; tbl_name: string; sql: string }
interface ReceiptRow extends Record<string, unknown> { ordinal: number; name: string; sha256: string; schema_sha256: string }
const HISTORY = "native_schema_history";
const GUARD = "native_schema_guard";
const INTERNAL = `name IN ('${HISTORY}','${GUARD}','native_schema_history_no_update','native_schema_history_no_delete')`;
const SCHEMA = `SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND NOT (${INTERNAL})`;
const RECEIPTS = `SELECT ordinal,name,sha256,schema_sha256 FROM ${HISTORY} ORDER BY ordinal`;
const BOOTSTRAP = [
  `CREATE TABLE ${HISTORY} (ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND 15), name TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL CHECK(length(sha256)=64), schema_sha256 TEXT NOT NULL CHECK(length(schema_sha256)=64)) STRICT`,
  `CREATE TABLE ${GUARD} (ok INTEGER NOT NULL CHECK(ok=1)) STRICT`,
  `CREATE TRIGGER native_schema_history_no_update BEFORE UPDATE ON ${HISTORY} BEGIN SELECT RAISE(ABORT,'immutable native migration receipt'); END`,
  `CREATE TRIGGER native_schema_history_no_delete BEFORE DELETE ON ${HISTORY} BEGIN SELECT RAISE(ABORT,'immutable native migration receipt'); END`,
] as const;
const INTERNAL_ROWS: SchemaRow[] = [
  {type:"table",name:HISTORY,tbl_name:HISTORY,sql:BOOTSTRAP[0]},
  {type:"table",name:GUARD,tbl_name:GUARD,sql:BOOTSTRAP[1]},
  {type:"trigger",name:"native_schema_history_no_update",tbl_name:HISTORY,sql:BOOTSTRAP[2]},
  {type:"trigger",name:"native_schema_history_no_delete",tbl_name:HISTORY,sql:BOOTSTRAP[3]},
].sort((a,b)=>compare(a.type,b.type)||compare(a.name,b.name));
function compare(a: string,b: string) { return a<b?-1:a>b?1:0; }
function checkpoints(): readonly (readonly SchemaRow[])[] {
  const objects = new Map<string,SchemaRow>();
  return NATIVE_SCHEMA_DELTAS.map((delta,index) => {
    for(const key of delta.remove) objects.delete(key);
    for(const row of delta.put) objects.set(`${row.type}:${row.name}`,{...row});
    const rows=[...objects.values()].sort((a,b)=>compare(a.type,b.type)||compare(a.name,b.name));
    if(nativeSchemaDigest(rows)!==NATIVE_SCHEMA_MANIFEST[index]!.schemaSha256) throw new Error("Native checkpoint drift.");
    return rows;
  });
}
/** Relational equality (both EXCEPT directions), bound JSON avoids per-row variable ceilings. */
function equalRows(database: D1DatabaseLike, actual: string, expected: readonly Record<string,unknown>[], columns: readonly string[]): D1PreparedStatementLike {
  const list=columns.join(","), projected=columns.map((c)=>`json_extract(value,'$.${c}') AS ${c}`).join(",");
  return statement(database, `WITH expected AS (SELECT ${projected} FROM json_each(?)), actual AS (${actual})
    INSERT INTO ${GUARD}(ok) SELECT 0 WHERE EXISTS(SELECT ${list} FROM actual EXCEPT SELECT ${list} FROM expected)
      OR EXISTS(SELECT ${list} FROM expected EXCEPT SELECT ${list} FROM actual);`,[JSON.stringify(expected)]);
}
function schemaGuard(database: D1DatabaseLike, rows: readonly SchemaRow[]): D1PreparedStatementLike {
  return equalRows(database,SCHEMA,rows,["type","name","tbl_name","sql"]);
}
function receiptGuard(database: D1DatabaseLike, count: number): D1PreparedStatementLike {
  return equalRows(database,RECEIPTS,expectedReceipts(count),["ordinal","name","sha256","schema_sha256"]);
}
function expectedReceipts(count:number): ReceiptRow[] {
  return NATIVE_SCHEMA_MANIFEST.slice(0,count).map((m,i)=>({ordinal:i+1,name:m.name,sha256:m.sha256,schema_sha256:m.schemaSha256}));
}
function foreignKeyGuard(database: D1DatabaseLike): D1PreparedStatementLike {
  return statement(database,`INSERT INTO ${GUARD}(ok) SELECT 0 WHERE EXISTS(SELECT 1 FROM pragma_foreign_key_check);`);
}
const same = (a: unknown,b: unknown) => JSON.stringify(a)===JSON.stringify(b);
export interface NativeUpgradeResult { readonly profile: "a1" | "telegram"; readonly adopted: number; readonly applied: readonly string[]; readonly installed: number; readonly schemaSha256: string }
/** Existing unledgered history requires an explicit exact-prefix adoption. Unknown/partial/foreign schema fails closed.
 * A multi-source upgrade can stop at a fully receipted prefix; rerun resumes, never pretends all sources roll back together.
 */
export async function upgradeNativeBusinessSchema(database: D1DatabaseLike, options: {
  readonly profile: "a1" | "telegram";
  readonly adoptExisting?: "a1" | "telegram-ledger";
}): Promise<NativeUpgradeResult> {
  const migrations=await readNativeBusinessMigrations(options.profile), states=checkpoints();
  if(options.adoptExisting!==undefined && options.adoptExisting!=="a1" && options.adoptExisting!=="telegram-ledger") throw new Error("Unknown native adoption profile.");
  const internal=await query<SchemaRow>(database,`SELECT type,name,tbl_name,sql FROM sqlite_master WHERE ${INTERNAL} ORDER BY type,name`);
  let adopted=0, installed=0;
  if(internal.length===0) {
    const schema=await query<SchemaRow>(database,`${SCHEMA} ORDER BY type,name`);
    if(schema.length) {
      if(!options.adoptExisting) throw new Error("Explicit exact-prefix native schema adoption required.");
      adopted=options.adoptExisting==="a1"?10:11;
      if(adopted>migrations.length || nativeSchemaDigest(schema)!==migrations[adopted-1]!.schemaSha256) throw new Error("Native schema adoption drift.");
    }
    const bootstrap=BOOTSTRAP.map((sql)=>statement(database,sql));
    bootstrap.push(schemaGuard(database,adopted?states[adopted-1]!:[]),foreignKeyGuard(database));
    for(const row of expectedReceipts(adopted)) bootstrap.push(statement(database,`INSERT INTO ${HISTORY}(ordinal,name,sha256,schema_sha256) VALUES(?,?,?,?);`,[row.ordinal,row.name,row.sha256,row.schema_sha256]));
    bootstrap.push(receiptGuard(database,adopted));
    await batch(database,bootstrap);
    installed=adopted;
  } else {
    if(!same(internal,INTERNAL_ROWS)) throw new Error("Native migration ledger schema drift.");
    const receipts=await query<ReceiptRow>(database,RECEIPTS);
    installed=receipts.length;
    if(installed>migrations.length || !same(receipts,expectedReceipts(installed))) throw new Error("Native migration receipt drift or downgrade.");
  }
  // Also verify exact schema/FK on a no-op replay, inside a single native batch.
  await batch(database,[schemaGuard(database,installed?states[installed-1]!:[]),receiptGuard(database,installed),foreignKeyGuard(database)]);
  const applied: string[]=[];
  for(let index=installed;index<migrations.length;index++) {
    const migration=migrations[index]!;
    await batch(database,[
      schemaGuard(database,index?states[index-1]!:[]),receiptGuard(database,index),foreignKeyGuard(database),
      ...migration.statements.map((sql)=>statement(database,sql)),
      schemaGuard(database,states[index]!),foreignKeyGuard(database),
      statement(database,`INSERT INTO ${HISTORY}(ordinal,name,sha256,schema_sha256) VALUES(?,?,?,?);`,[index+1,migration.name,migration.sha256,migration.schemaSha256]),
      receiptGuard(database,index+1),
    ]);
    applied.push(migration.name);
  }
  return {profile:options.profile,adopted,applied:Object.freeze(applied),installed:migrations.length,schemaSha256:migrations.at(-1)!.schemaSha256};
}
