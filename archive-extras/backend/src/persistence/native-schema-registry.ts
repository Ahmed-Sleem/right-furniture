/** Node-only fixed-plan orchestration shared by explicit native schema entry points. Never runtime/startup migration.
 * Every source, its receipt and full co-resident schema/receipt/FK guards commit in one real D1 batch.
 */
import { batch, query, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "../parallel/agent-a-d1/binding.js";
import { nativeSchemaDigest, type NativeMigration } from "../parallel/agent-a-d1/schema.js";
export interface NativeSchemaRow extends Record<string, unknown> { type: string; name: string; tbl_name: string; sql: string }
export interface NativeRegistryPlan {
  readonly history: string; readonly guard: string;
  readonly bootstrap: readonly string[]; readonly internal: readonly NativeSchemaRow[];
  readonly migrations: readonly NativeMigration[]; readonly states: readonly (readonly NativeSchemaRow[])[];
}
/** One ledger/immutability definition; native_schema bytes remain compatible with existing installations. */
export function nativeRegistryMetadata(prefix: "native_schema" | "staff_schema", maximum: number) {
  const history = `${prefix}_history`, guard = `${prefix}_guard`;
  const bootstrap = [
    `CREATE TABLE ${history} (ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND ${maximum}), name TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL CHECK(length(sha256)=64), schema_sha256 TEXT NOT NULL CHECK(length(schema_sha256)=64)) STRICT`,
    `CREATE TABLE ${guard} (ok INTEGER NOT NULL CHECK(ok=1)) STRICT`,
    `CREATE TRIGGER ${history}_no_update BEFORE UPDATE ON ${history} BEGIN SELECT RAISE(ABORT,'immutable native migration receipt'); END`,
    `CREATE TRIGGER ${history}_no_delete BEFORE DELETE ON ${history} BEGIN SELECT RAISE(ABORT,'immutable native migration receipt'); END`,
  ];
  const internal: NativeSchemaRow[] = [
    {type:"table",name:history,tbl_name:history,sql:bootstrap[0]!},
    {type:"table",name:guard,tbl_name:guard,sql:bootstrap[1]!},
    {type:"trigger",name:`${history}_no_update`,tbl_name:history,sql:bootstrap[2]!},
    {type:"trigger",name:`${history}_no_delete`,tbl_name:history,sql:bootstrap[3]!},
  ];
  return {history,guard,bootstrap,internal};
}
export interface NativeRegistryResult { readonly adopted: number; readonly applied: readonly string[]; readonly installed: number; readonly schemaSha256: string }
const SCHEMA = "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL";
export const sortNativeSchemaRows = (rows: readonly NativeSchemaRow[]): NativeSchemaRow[] => [...rows].sort((a,b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Internal trusted-plan seam. Application entry points own fixed plans/adoption vocabulary, never user-supplied SQL/exclusions. */
export async function upgradeNativeRegistries(database: D1DatabaseLike, plans: readonly NativeRegistryPlan[], adoption: readonly number[]): Promise<{ readonly registries: readonly NativeRegistryResult[]; readonly schemaSha256: string }> {
  if (!plans.length || plans.length !== adoption.length) throw new Error("Incomplete native schema plan.");
  const names = new Set<string>();
  for (const [index, plan] of plans.entries()) {
    if (!/^[a-z_]+$/u.test(plan.history) || !/^[a-z_]+$/u.test(plan.guard) || !Number.isSafeInteger(adoption[index]) || adoption[index]! < 0 || adoption[index]! > plan.migrations.length
      || !plan.migrations.length || plan.states.length !== plan.migrations.length) throw new Error("Invalid native schema plan.");
    for (const row of plan.internal) { if (names.has(row.name)) throw new Error("Overlapping native registry."); names.add(row.name); }
    plan.states.forEach((rows,i) => { if (nativeSchemaDigest(sortNativeSchemaRows(rows)) !== plan.migrations[i]!.schemaSha256) throw new Error("Native checkpoint drift."); });
  }
  const schema = await query<NativeSchemaRow>(database, `${SCHEMA} ORDER BY type,name`);
  const installed: number[] = [], adopted: number[] = [], pending: number[] = [];
  const receipts = (plan: NativeRegistryPlan, count: number) => plan.migrations.slice(0,count).map((m,i) => ({ registry: plan.history, ordinal: i+1, name: m.name, sha256: m.sha256, schema_sha256: m.schemaSha256 }));
  const receiptQuery = plans.map(plan => `SELECT '${plan.history}' AS registry,ordinal,name,sha256,schema_sha256 FROM ${plan.history}`).join(" UNION ALL ");
  for (const [index, plan] of plans.entries()) {
    const internal = schema.filter(row => plan.internal.some(expected => expected.name === row.name));
    if (internal.length) {
      if (!same(internal, sortNativeSchemaRows(plan.internal))) throw new Error("Native migration ledger schema drift.");
      const actual = await query(database, `SELECT '${plan.history}' AS registry,ordinal,name,sha256,schema_sha256 FROM ${plan.history} ORDER BY ordinal`);
      if (actual.length > plan.migrations.length || !same(actual, receipts(plan,actual.length))) throw new Error("Native migration receipt drift or downgrade.");
      installed.push(actual.length); adopted.push(0);
    } else { const count = schema.length ? adoption[index]! : 0; installed.push(count); adopted.push(count); pending.push(index); }
  }
  const objects = (counts: readonly number[]) => sortNativeSchemaRows(plans.flatMap((plan,i) => counts[i] ? [...plan.states[counts[i]!-1]!] : []));
  const expected = (counts: readonly number[]) => sortNativeSchemaRows([...objects(counts), ...plans.flatMap(plan => [...plan.internal])]);
  const existing = sortNativeSchemaRows([...objects(installed), ...plans.flatMap((plan,i) => pending.includes(i) ? [] : [...plan.internal])]);
  if (!same(schema,existing)) {
    if (pending.some(i => adoption[i] === 0) && schema.length) throw new Error("Explicit exact-prefix native schema adoption required; schema drift.");
    throw new Error("Native schema adoption drift.");
  }
  // Distinct objects may not shadow each other or any ledger object, including across companion plans.
  const allNames = expected(plans.map(p => p.migrations.length)).map(r => r.name);
  if (new Set(allNames).size !== allNames.length) throw new Error("Overlapping native schema plans.");
  const guard = plans[0]!.guard;
  function equalRows(actual: string, rows: readonly Record<string,unknown>[], columns: readonly string[]): D1PreparedStatementLike {
    const list = columns.join(","), projection = columns.map(c => `json_extract(value,'$.${c}') AS ${c}`).join(",");
    return statement(database, `WITH expected AS (SELECT ${projection} FROM json_each(?)), actual AS (${actual})
      INSERT INTO ${guard}(ok) SELECT 0 WHERE EXISTS(SELECT ${list} FROM actual EXCEPT SELECT ${list} FROM expected)
        OR EXISTS(SELECT ${list} FROM expected EXCEPT SELECT ${list} FROM actual);`, [JSON.stringify(rows)]);
  }
  const schemaGuard = (counts: readonly number[]) => equalRows(SCHEMA, expected(counts), ["type","name","tbl_name","sql"]);
  const receiptGuard = (counts: readonly number[]) => equalRows(receiptQuery, plans.flatMap((plan,i) => receipts(plan,counts[i]!)), ["registry","ordinal","name","sha256","schema_sha256"]);
  const foreignKeyGuard = () => statement(database, `INSERT INTO ${guard}(ok) SELECT 0 WHERE EXISTS(SELECT 1 FROM pragma_foreign_key_check);`);
  const insertReceipt = (plan: NativeRegistryPlan, index: number) => {
    const m = plan.migrations[index]!;
    return statement(database, `INSERT INTO ${plan.history}(ordinal,name,sha256,schema_sha256) VALUES(?,?,?,?);`, [index+1,m.name,m.sha256,m.schemaSha256]);
  };
  if (pending.length) {
    await batch(database, [
      ...pending.flatMap(i => plans[i]!.bootstrap.map(sql => statement(database,sql))),
      schemaGuard(installed), foreignKeyGuard(),
      ...pending.flatMap(i => Array.from({length:installed[i]!},(_,j) => insertReceipt(plans[i]!,j))),
      receiptGuard(installed),
    ]);
  }
  // A no-op replay still verifies every co-resident object, both receipt sets and foreign keys atomically.
  await batch(database, [schemaGuard(installed),receiptGuard(installed),foreignKeyGuard()]);
  const results: NativeRegistryResult[] = [];
  for (const [i,plan] of plans.entries()) {
    const applied: string[] = [];
    for (let index = installed[i]!; index < plan.migrations.length; index++) {
      const next = [...installed]; next[i] = index+1;
      await batch(database, [
        schemaGuard(installed),receiptGuard(installed),foreignKeyGuard(),
        ...plan.migrations[index]!.statements.map(sql => statement(database,sql)),
        schemaGuard(next),foreignKeyGuard(),insertReceipt(plan,index),receiptGuard(next),
      ]);
      installed[i] = index+1; applied.push(plan.migrations[index]!.name);
    }
    results.push(Object.freeze({adopted:adopted[i]!,applied:Object.freeze(applied),installed:installed[i]!,schemaSha256:plan.migrations.at(-1)!.schemaSha256}));
  }
  return Object.freeze({registries:Object.freeze(results),schemaSha256:nativeSchemaDigest(objects(installed))});
}
