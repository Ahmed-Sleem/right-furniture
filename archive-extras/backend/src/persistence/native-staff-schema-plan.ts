/** Node-only fixed B registry plan. Reuses the reviewed source order/parser; no automatic or remote application. */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { defaultStaffAuthSchemaPath, STAFF_AUTH_SCHEMA_FILES, splitStaffAuthSchemaStatements } from "../parallel/agent-b-auth/schema.js";
import { STAFF_AUTH_SCHEMA_MANIFEST } from "./native-staff-schema-manifest.js";
import { STAFF_AUTH_SCHEMA_DELTAS } from "./native-staff-schema-checkpoints.js";
import { nativeRegistryMetadata, sortNativeSchemaRows, type NativeRegistryPlan, type NativeSchemaRow } from "./native-schema-registry.js";
/** Pure checksum/parser seam only; the application runner never accepts alternate source receipts. */
export function parseStaffAuthSchemaMigration(sql: string, receipt: {readonly name:string;readonly sha256:string;readonly schemaSha256:string}) {
  if (createHash("sha256").update(sql).digest("hex") !== receipt.sha256) throw new Error("Staff schema source checksum drift.");
  return {...receipt,statements:splitStaffAuthSchemaStatements(sql)};
}
export async function readStaffAuthSchemaPlan(): Promise<NativeRegistryPlan> {
  if (JSON.stringify(STAFF_AUTH_SCHEMA_FILES) !== JSON.stringify(STAFF_AUTH_SCHEMA_MANIFEST.map(m => m.name))) throw new Error("Staff schema source order drift.");
  const migrations = await Promise.all(STAFF_AUTH_SCHEMA_MANIFEST.map(async receipt => {
    const sql = await readFile(resolve(dirname(defaultStaffAuthSchemaPath()),receipt.name),"utf8");
    return parseStaffAuthSchemaMigration(sql,receipt);
  }));
  const objects = new Map<string,NativeSchemaRow>();
  const states = STAFF_AUTH_SCHEMA_DELTAS.map(delta => {
    for (const key of delta.remove) objects.delete(key);
    for (const row of delta.put) objects.set(`${row.type}:${row.name}`,{...row});
    return sortNativeSchemaRows([...objects.values()]);
  });
  return {...nativeRegistryMetadata("staff_schema",2),migrations,states};
}
