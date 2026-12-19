/** Explicit Node-only combined native A+B schema entry point, not active runtime/startup/remote wiring.
 * Never ignore companion tables by prefix: the shared engine guards the exact whole schema and both receipt sets.
 */
import type { D1DatabaseLike } from "../parallel/agent-a-d1/binding.js";
import { readNativeBusinessSchemaPlan, nativeBusinessAdoption, type NativeUpgradeResult } from "../parallel/agent-a-d1/schema-upgrade.js";
import { readStaffAuthSchemaPlan } from "./native-staff-schema-plan.js";
import { upgradeNativeRegistries, type NativeRegistryResult } from "./native-schema-registry.js";
export interface NativeApplicationUpgradeResult {
  readonly business: NativeUpgradeResult; readonly staffAuth: NativeRegistryResult;
  /** Exact union of business + auth objects, excluding only the checked registry metadata. Pinned local engine, not hosted proof. */
  readonly schemaSha256: string;
}
export async function upgradeNativeApplicationSchema(database: D1DatabaseLike, options: {
  readonly profile: "telegram";
  readonly adoptBusiness?: "a1" | "telegram-ledger";
  readonly adoptStaffAuth?: "base" | "row-caps";
}): Promise<NativeApplicationUpgradeResult> {
  if (options?.profile !== "telegram" || Object.keys(options).some(key => !["profile","adoptBusiness","adoptStaffAuth"].includes(key))) throw new Error("Unknown native application schema profile.");
  const businessAdoption = nativeBusinessAdoption(options.adoptBusiness);
  const staffAdoption = options.adoptStaffAuth === undefined ? 0 : options.adoptStaffAuth === "base" ? 1 : options.adoptStaffAuth === "row-caps" ? 2 : -1;
  if (staffAdoption < 0) throw new Error("Unknown staff schema adoption profile.");
  const plans = await Promise.all([readNativeBusinessSchemaPlan("telegram"),readStaffAuthSchemaPlan()]);
  const result = await upgradeNativeRegistries(database,plans,[businessAdoption,staffAdoption]);
  return {business:{profile:"telegram",...result.registries[0]!},staffAuth:result.registries[1]!,schemaSha256:result.schemaSha256};
}
