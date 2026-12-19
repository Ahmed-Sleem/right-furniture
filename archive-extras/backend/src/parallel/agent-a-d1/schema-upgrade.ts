/** Node-only business schema plan/upgrade. Explicit invocation only; no runtime or remote migration.
 * Shared registry owner preserves the existing ledger and full native atomic pre/post/FK checks.
 */
import type { D1DatabaseLike } from "./binding.js";
import { readNativeBusinessMigrations } from "./schema.js";
import { NATIVE_SCHEMA_DELTAS } from "./schema-checkpoints.js";
import { nativeRegistryMetadata, sortNativeSchemaRows, upgradeNativeRegistries, type NativeRegistryPlan, type NativeRegistryResult, type NativeSchemaRow as SchemaRow } from "../../persistence/native-schema-registry.js";
function checkpoints(): readonly (readonly SchemaRow[])[] {
  const objects = new Map<string,SchemaRow>();
  return NATIVE_SCHEMA_DELTAS.map(delta => {
    for(const key of delta.remove) objects.delete(key);
    for(const row of delta.put) objects.set(`${row.type}:${row.name}`,{...row});
    return sortNativeSchemaRows([...objects.values()]);
  });
}

export async function readNativeBusinessSchemaPlan(profile: "a1" | "telegram"): Promise<NativeRegistryPlan> {
  const migrations = await readNativeBusinessMigrations(profile);
  return {...nativeRegistryMetadata("native_schema",15),migrations,states:checkpoints().slice(0,migrations.length)};
}
export interface NativeUpgradeResult extends NativeRegistryResult { readonly profile: "a1" | "telegram" }
export function nativeBusinessAdoption(value: unknown): number {
  if (value === undefined) return 0;
  if (value === "a1") return 10;
  if (value === "telegram-ledger") return 11;
  throw new Error("Unknown native adoption profile.");
}
/** Business-only entry point deliberately still refuses every unknown/co-resident schema. */
export async function upgradeNativeBusinessSchema(database: D1DatabaseLike, options: {
  readonly profile: "a1" | "telegram";
  readonly adoptExisting?: "a1" | "telegram-ledger";
}): Promise<NativeUpgradeResult> {
  const plan = await readNativeBusinessSchemaPlan(options.profile);
  const result = await upgradeNativeRegistries(database,[plan],[nativeBusinessAdoption(options.adoptExisting)]);
  return {profile:options.profile,...result.registries[0]!};
}
