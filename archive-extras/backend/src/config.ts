export const FOUNDATION_CONFIG_KEYS = [
  "RUNTIME_ENV",
  "DELIVERY_FEE_PIASTRES",
  "RF_ENABLE_PUBLIC_WRITES",
  "RF_INSTAPAY_MODE",
  "RF_PAYMOB_MODE",
  "RF_PROOF_STORAGE_MODE",
] as const;

export type FoundationConfigKey = (typeof FOUNDATION_CONFIG_KEYS)[number];
export type FoundationConfigSource = Partial<Record<FoundationConfigKey, string | undefined>>;
export type LocalRuntimeEnvironment = "test" | "development";

/** Health/composition need runtime identity only, not a synthetic P1 feature profile. */
export interface ApplicationRuntimeConfig {
  readonly runtimeEnvironment: LocalRuntimeEnvironment | "production";
}

export interface FoundationConfig extends ApplicationRuntimeConfig {
  readonly runtimeEnvironment: LocalRuntimeEnvironment;
  readonly deliveryFeePiastres: 100000;
  readonly publicWritesEnabled: false;
  readonly instaPayMode: "disabled";
  readonly paymobMode: "disabled";
  readonly proofStorageMode: "disabled";
}

export class ConfigurationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

function requireExact(source: FoundationConfigSource, key: FoundationConfigKey, expected: string): void {
  if (source[key] !== expected) {
    throw new ConfigurationError(`${key} must be exactly ${expected} during P1 foundation work.`);
  }
}

/**
 * Validates the only configuration P1 is allowed to use. The intentionally
 * narrow contract makes any accidental production/provider activation fail
 * before a request is handled.
 */
export function validateFoundationConfig(source: FoundationConfigSource): FoundationConfig {
  const runtimeEnvironment = source.RUNTIME_ENV;
  if (runtimeEnvironment !== "test" && runtimeEnvironment !== "development") {
    throw new ConfigurationError("RUNTIME_ENV must be test or development during P1 foundation work.");
  }

  requireExact(source, "DELIVERY_FEE_PIASTRES", "100000");
  requireExact(source, "RF_ENABLE_PUBLIC_WRITES", "false");
  requireExact(source, "RF_INSTAPAY_MODE", "disabled");
  requireExact(source, "RF_PAYMOB_MODE", "disabled");
  requireExact(source, "RF_PROOF_STORAGE_MODE", "disabled");

  return {
    runtimeEnvironment,
    deliveryFeePiastres: 100000,
    publicWritesEnabled: false,
    instaPayMode: "disabled",
    paymobMode: "disabled",
    proofStorageMode: "disabled",
  };
}

export function foundationConfigFromProcessEnvironment(environment: NodeJS.ProcessEnv): FoundationConfigSource {
  return Object.fromEntries(
    FOUNDATION_CONFIG_KEYS.map((key) => [key, environment[key]]),
  ) as FoundationConfigSource;
}

export const TEST_FOUNDATION_CONFIG: FoundationConfigSource = {
  RUNTIME_ENV: "test",
  DELIVERY_FEE_PIASTRES: "100000",
  RF_ENABLE_PUBLIC_WRITES: "false",
  RF_INSTAPAY_MODE: "disabled",
  RF_PAYMOB_MODE: "disabled",
  RF_PROOF_STORAGE_MODE: "disabled",
};
