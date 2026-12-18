import {
  validateAdminSecurityConfig,
  type AdminSecurityConfig,
} from "./security/admin-security.js";
import { normalizeExpectedDnsHost } from "./http-host.js";

const CATALOG_VERSION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const TURNSTILE_ACTION_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;
const TEST_HOST_SUFFIX = ".test";

/**
 * This deliberately separate source describes the explicit one-Worker
 * application configuration. It does not replace the narrow P1 FoundationConfig
 * used by the default Worker adapter, and it never reads ambient runtime configuration itself.
 */
export const WORKER_APPLICATION_CONFIG_KEYS = [
  "RUNTIME_ENV",
  "RF_PUBLIC_HOST",
  "RF_ADMIN_HOST",
  "RF_CATALOG_VERSION",
  "DELIVERY_FEE_PIASTRES",
  "RF_TURNSTILE_HOST",
  "RF_TURNSTILE_CONSULTATION_ACTION",
  "RF_TURNSTILE_NEWSLETTER_ACTION",
  "RF_TURNSTILE_ORDER_ACTION",
  "RF_ACCESS_ISSUER",
  "RF_ACCESS_AUDIENCE",
  "RF_ACCESS_JWKS_URL",
  "RF_APPROVED_STAFF_EMAILS",
  "RF_ACCESS_SESSION_SECONDS",
  "RF_ENABLE_PUBLIC_WRITES",
  "RF_INSTAPAY_MODE",
  "RF_PAYMOB_MODE",
  "RF_PROOF_STORAGE_MODE",
  "RF_DATABASE_TRANSPORT",
  "RF_STATIC_ASSETS_MODE",
] as const;

export type WorkerApplicationConfigKey = (typeof WORKER_APPLICATION_CONFIG_KEYS)[number];
export type WorkerApplicationConfigSource = Partial<Record<WorkerApplicationConfigKey, string | undefined>>;
export type WorkerApplicationEnvironment = "test" | "development" | "production";

export interface WorkerHyperdriveBinding {
  readonly connectionString: string;
}

/**
 * Intentionally narrow private R2 shape. There is no list, public URL, or
 * direct object-delivery operation in the application-owned proof-storage contract.
 */
export interface WorkerPrivateObjectBinding {
  put(key: string, value: Uint8Array, options?: { readonly httpMetadata?: { readonly contentType?: string }; readonly onlyIf?: { readonly etagDoesNotMatch: string } }): Promise<unknown>;
  get(key: string): Promise<{
    readonly httpMetadata?: { readonly contentType?: string };
    readonly size: number;
    readonly body: ReadableStream<Uint8Array>;
  } | null | undefined>;
  delete(key: string): Promise<void>;
}

/** The only static-assets capability a later one-Worker adapter may receive. */
export interface WorkerAssetsBinding {
  fetch(request: Request | URL | string): Promise<Response>;
}

/**
 * Explicit Worker binding seam. It stays unconsumed while all feature modes are
 * disabled; tests use tiny fakes to prove accidental binding injection fails.
 */
export interface WorkerRateLimitBinding {
  limit(input: { readonly key: string }): Promise<{ readonly success: boolean }>;
}

export interface WorkerApplicationBindings {
  readonly HYPERDRIVE?: WorkerHyperdriveBinding;
  readonly RF_PRIVATE_PROOFS?: WorkerPrivateObjectBinding;
  readonly ASSETS?: WorkerAssetsBinding;
  readonly RF_TURNSTILE_SECRET?: string;
  readonly RF_QUOTE_SIGNING_KEY?: string;
  readonly RF_PROOF_SIGNING_KEY?: string;
  readonly RF_WRITE_RATE_LIMIT?: WorkerRateLimitBinding;
}

export interface DisabledWorkerFeatureModes {
  readonly publicWritesEnabled: false;
  readonly instaPayMode: "disabled";
  readonly paymobMode: "disabled";
  readonly proofStorageMode: "disabled";
  readonly databaseTransport: "disabled";
  readonly staticAssetsMode: "disabled";
}

export interface WorkerApplicationConfig {
  readonly runtimeEnvironment: WorkerApplicationEnvironment;
  readonly publicHost: string;
  readonly catalogVersion: string;
  readonly deliveryFeePiastres: 100000;
  readonly turnstileHostname: string;
  readonly consultationTurnstileAction: string;
  readonly newsletterTurnstileAction: string;
  readonly orderTurnstileAction: string;
  readonly adminSecurity: AdminSecurityConfig;
  readonly features: DisabledWorkerFeatureModes;
}

/** The only complete enabled profile; never selected by the default validator/Worker. */
export interface EnabledWorkerApplicationConfig extends Omit<WorkerApplicationConfig, "features"> {
  readonly features: {
    readonly publicWritesEnabled: true;
    readonly instaPayMode: "manual";
    readonly paymobMode: "disabled";
    readonly proofStorageMode: "private-r2";
    readonly databaseTransport: "worker-hyperdrive-pg";
    readonly staticAssetsMode: "worker-assets";
  };
}

export class WorkerApplicationConfigurationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "WorkerApplicationConfigurationError";
  }
}

function required(source: WorkerApplicationConfigSource, key: WorkerApplicationConfigKey): string {
  const value = source[key];
  if (value === undefined || value.length === 0) {
    throw new WorkerApplicationConfigurationError(`${key} is required for the explicit Worker application configuration.`);
  }
  return value;
}

function requireExact(source: WorkerApplicationConfigSource, key: WorkerApplicationConfigKey, expected: string): void {
  if (source[key] !== expected) {
    throw new WorkerApplicationConfigurationError(`${key} must be exactly ${expected} for the selected Worker profile.`);
  }
}

function validateRuntimeEnvironment(value: string): WorkerApplicationEnvironment {
  if (value === "test" || value === "development" || value === "production") {
    return value;
  }
  throw new WorkerApplicationConfigurationError("RUNTIME_ENV must be test, development, or production.");
}

function validateCatalogVersion(value: string): string {
  const normalized = value.trim();
  if (!CATALOG_VERSION_PATTERN.test(normalized)) {
    throw new WorkerApplicationConfigurationError("RF_CATALOG_VERSION must be a bounded safe catalog version.");
  }
  return normalized;
}

function validateDnsHost(value: string, key: WorkerApplicationConfigKey): string {
  try {
    return normalizeExpectedDnsHost(value, key);
  } catch {
    throw new WorkerApplicationConfigurationError(`${key} must be one lower-case DNS hostname without a port.`);
  }
}

function validateTurnstileAction(value: string, key: WorkerApplicationConfigKey): string {
  const normalized = value.trim();
  if (!TURNSTILE_ACTION_PATTERN.test(normalized)) {
    throw new WorkerApplicationConfigurationError(`${key} must be a bounded lower-case Turnstile action.`);
  }
  return normalized;
}

function parseApprovedEmails(value: string): readonly string[] {
  const emails = value.split(",").map((item) => item.trim());
  if (emails.length !== 3 || emails.some((item) => item.length === 0)) {
    throw new WorkerApplicationConfigurationError("RF_APPROVED_STAFF_EMAILS must contain exactly three comma-separated addresses.");
  }
  return emails;
}

function parseSessionSeconds(value: string): number {
  if (!/^[0-9]+$/u.test(value)) {
    throw new WorkerApplicationConfigurationError("RF_ACCESS_SESSION_SECONDS must be a base-10 integer.");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new WorkerApplicationConfigurationError("RF_ACCESS_SESSION_SECONDS must be a safe integer.");
  }
  return parsed;
}

function assertEnvironmentHostPair(
  runtimeEnvironment: WorkerApplicationEnvironment,
  publicHost: string,
  adminHost: string,
): void {
  const usesTestHost = publicHost.endsWith(TEST_HOST_SUFFIX) && adminHost.endsWith(TEST_HOST_SUFFIX);
  if (runtimeEnvironment === "test" && !usesTestHost) {
    throw new WorkerApplicationConfigurationError("RUNTIME_ENV=test requires synthetic .test public and admin hosts.");
  }
  if (runtimeEnvironment === "production" && [publicHost, adminHost].some((host) => host.endsWith(TEST_HOST_SUFFIX))) {
    throw new WorkerApplicationConfigurationError("RUNTIME_ENV=production rejects synthetic .test public and admin hosts.");
  }
}

function assertEnvironmentAccessEndpoints(
  runtimeEnvironment: WorkerApplicationEnvironment,
  adminSecurity: AdminSecurityConfig,
): void {
  const usesTestEndpoints = [new URL(adminSecurity.accessIssuer).hostname, adminSecurity.accessJwksUrl.hostname]
    .every((host) => host.endsWith(TEST_HOST_SUFFIX));
  if (runtimeEnvironment === "test" && !usesTestEndpoints) {
    throw new WorkerApplicationConfigurationError("RUNTIME_ENV=test requires synthetic .test Access issuer and JWKS hosts.");
  }
  if (runtimeEnvironment === "production" && [new URL(adminSecurity.accessIssuer).hostname, adminSecurity.accessJwksUrl.hostname].some((host) => host.endsWith(TEST_HOST_SUFFIX))) {
    throw new WorkerApplicationConfigurationError("RUNTIME_ENV=production rejects synthetic .test Access issuer and JWKS hosts.");
  }
}

/**
 * Shared metadata normalization. Profile and actual binding validation must
 * complete before any handler is exposed. This function is deliberately private.
 */
function validateWorkerApplicationMetadata(source: WorkerApplicationConfigSource): Omit<WorkerApplicationConfig, "features"> {
  const runtimeEnvironment = validateRuntimeEnvironment(required(source, "RUNTIME_ENV"));
  const publicHost = validateDnsHost(required(source, "RF_PUBLIC_HOST"), "RF_PUBLIC_HOST");
  const adminHost = validateDnsHost(required(source, "RF_ADMIN_HOST"), "RF_ADMIN_HOST");
  if (publicHost === adminHost) {
    throw new WorkerApplicationConfigurationError("RF_PUBLIC_HOST and RF_ADMIN_HOST must be distinct exact hosts.");
  }
  assertEnvironmentHostPair(runtimeEnvironment, publicHost, adminHost);

  const turnstileHostname = validateDnsHost(required(source, "RF_TURNSTILE_HOST"), "RF_TURNSTILE_HOST");
  if (turnstileHostname !== publicHost) {
    throw new WorkerApplicationConfigurationError("RF_TURNSTILE_HOST must exactly match RF_PUBLIC_HOST.");
  }
  const consultationTurnstileAction = validateTurnstileAction(
    required(source, "RF_TURNSTILE_CONSULTATION_ACTION"),
    "RF_TURNSTILE_CONSULTATION_ACTION",
  );
  const newsletterTurnstileAction = validateTurnstileAction(
    required(source, "RF_TURNSTILE_NEWSLETTER_ACTION"),
    "RF_TURNSTILE_NEWSLETTER_ACTION",
  );
  const orderTurnstileAction = validateTurnstileAction(
    required(source, "RF_TURNSTILE_ORDER_ACTION"),
    "RF_TURNSTILE_ORDER_ACTION",
  );
  if (new Set([consultationTurnstileAction, newsletterTurnstileAction, orderTurnstileAction]).size !== 3) {
    throw new WorkerApplicationConfigurationError("Worker Turnstile actions must be distinct across public workflows.");
  }

  const deliveryFee = required(source, "DELIVERY_FEE_PIASTRES");
  if (deliveryFee !== "100000") {
    throw new WorkerApplicationConfigurationError("DELIVERY_FEE_PIASTRES must be exactly 100000.");
  }

  let adminSecurity: AdminSecurityConfig;
  try {
    adminSecurity = validateAdminSecurityConfig({
      expectedAdminHost: adminHost,
      accessIssuer: required(source, "RF_ACCESS_ISSUER"),
      accessAudience: required(source, "RF_ACCESS_AUDIENCE"),
      accessJwksUrl: required(source, "RF_ACCESS_JWKS_URL"),
      approvedEmails: parseApprovedEmails(required(source, "RF_APPROVED_STAFF_EMAILS")),
      maxAccessSessionSeconds: parseSessionSeconds(required(source, "RF_ACCESS_SESSION_SECONDS")),
    });
  } catch (error) {
    if (error instanceof WorkerApplicationConfigurationError) throw error;
    throw new WorkerApplicationConfigurationError("Worker Access configuration is invalid.");
  }
  assertEnvironmentAccessEndpoints(runtimeEnvironment, adminSecurity);

  return {
    runtimeEnvironment,
    publicHost,
    catalogVersion: validateCatalogVersion(required(source, "RF_CATALOG_VERSION")),
    deliveryFeePiastres: 100000,
    turnstileHostname,
    consultationTurnstileAction,
    newsletterTurnstileAction,
    orderTurnstileAction,
    adminSecurity,
  };
}

/** Default metadata/configuration path stays strictly disabled. */
export function validateWorkerApplicationConfig(source: WorkerApplicationConfigSource): WorkerApplicationConfig {
  const metadata = validateWorkerApplicationMetadata(source);
  requireExact(source, "RF_ENABLE_PUBLIC_WRITES", "false");
  requireExact(source, "RF_INSTAPAY_MODE", "disabled");
  requireExact(source, "RF_PAYMOB_MODE", "disabled");
  requireExact(source, "RF_PROOF_STORAGE_MODE", "disabled");
  requireExact(source, "RF_DATABASE_TRANSPORT", "disabled");
  requireExact(source, "RF_STATIC_ASSETS_MODE", "disabled");

  return { ...metadata,
    features: {
      publicWritesEnabled: false,
      instaPayMode: "disabled",
      paymobMode: "disabled",
      proofStorageMode: "disabled",
      databaseTransport: "disabled",
      staticAssetsMode: "disabled",
    },
  };
}

/** Explicit mode validation only; the bound application factory must also validate every dependency before use. */
export function validateEnabledWorkerApplicationConfig(source: WorkerApplicationConfigSource): EnabledWorkerApplicationConfig {
  const metadata = validateWorkerApplicationMetadata(source);
  requireExact(source, "RF_ENABLE_PUBLIC_WRITES", "true");
  requireExact(source, "RF_INSTAPAY_MODE", "manual");
  requireExact(source, "RF_PAYMOB_MODE", "disabled");
  requireExact(source, "RF_PROOF_STORAGE_MODE", "private-r2");
  requireExact(source, "RF_DATABASE_TRANSPORT", "worker-hyperdrive-pg");
  requireExact(source, "RF_STATIC_ASSETS_MODE", "worker-assets");
  return { ...metadata, features: { publicWritesEnabled: true, instaPayMode: "manual", paymobMode: "disabled",
    proofStorageMode: "private-r2", databaseTransport: "worker-hyperdrive-pg", staticAssetsMode: "worker-assets" } };
}

function rejectDisabledBinding(binding: string, present: boolean): void {
  if (present) {
    throw new WorkerApplicationConfigurationError(`${binding} must be absent while its Worker feature mode is disabled.`);
  }
}

/**
 * Fails before a handler can be composed if a privileged binding was injected
 * into the disabled profile. The separate explicit bound factory validates the
 * complete enabled profile instead; neither path implicitly enables the other.
 */
export function assertWorkerApplicationBindingsAreDisabled(
  config: WorkerApplicationConfig,
  bindings: WorkerApplicationBindings,
): void {
  rejectDisabledBinding("RF_QUOTE_SIGNING_KEY", bindings.RF_QUOTE_SIGNING_KEY !== undefined);
  rejectDisabledBinding("RF_PROOF_SIGNING_KEY", bindings.RF_PROOF_SIGNING_KEY !== undefined);
  rejectDisabledBinding("RF_WRITE_RATE_LIMIT", bindings.RF_WRITE_RATE_LIMIT !== undefined);
  rejectDisabledBinding("HYPERDRIVE", config.features.databaseTransport === "disabled" && bindings.HYPERDRIVE !== undefined);
  rejectDisabledBinding("RF_PRIVATE_PROOFS", config.features.proofStorageMode === "disabled" && bindings.RF_PRIVATE_PROOFS !== undefined);
  rejectDisabledBinding("ASSETS", config.features.staticAssetsMode === "disabled" && bindings.ASSETS !== undefined);
  rejectDisabledBinding("RF_TURNSTILE_SECRET", !config.features.publicWritesEnabled && bindings.RF_TURNSTILE_SECRET !== undefined);
}

/**
 * Single construction seam for configuration plus binding validation. It is
 * deliberately not called by the L1 default Worker adapter yet, so default
 * health/unavailable behavior cannot become a business activation path.
 */
export function createDisabledWorkerApplicationConfiguration(
  source: WorkerApplicationConfigSource,
  bindings: WorkerApplicationBindings = {},
): WorkerApplicationConfig {
  const config = validateWorkerApplicationConfig(source);
  assertWorkerApplicationBindingsAreDisabled(config, bindings);
  return config;
}

export const TEST_DISABLED_WORKER_APPLICATION_CONFIG: WorkerApplicationConfigSource = {
  RUNTIME_ENV: "test",
  RF_PUBLIC_HOST: "www.synthetic-shop.test",
  RF_ADMIN_HOST: "admin.synthetic-shop.test",
  RF_CATALOG_VERSION: "synthetic-2026-11-29",
  DELIVERY_FEE_PIASTRES: "100000",
  RF_TURNSTILE_HOST: "www.synthetic-shop.test",
  RF_TURNSTILE_CONSULTATION_ACTION: "consultation_request",
  RF_TURNSTILE_NEWSLETTER_ACTION: "newsletter_subscribe",
  RF_TURNSTILE_ORDER_ACTION: "checkout_order",
  RF_ACCESS_ISSUER: "https://access.synthetic-shop.test",
  RF_ACCESS_AUDIENCE: "synthetic-access-audience",
  RF_ACCESS_JWKS_URL: "https://access.synthetic-shop.test/cdn-cgi/access/certs",
  RF_APPROVED_STAFF_EMAILS: "owner@synthetic-shop.test,staff-one@synthetic-shop.test,staff-two@synthetic-shop.test",
  RF_ACCESS_SESSION_SECONDS: "3600",
  RF_ENABLE_PUBLIC_WRITES: "false",
  RF_INSTAPAY_MODE: "disabled",
  RF_PAYMOB_MODE: "disabled",
  RF_PROOF_STORAGE_MODE: "disabled",
  RF_DATABASE_TRANSPORT: "disabled",
  RF_STATIC_ASSETS_MODE: "disabled",
};
