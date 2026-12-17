import assert from "node:assert/strict";
import test from "node:test";

import {
  TEST_DISABLED_WORKER_APPLICATION_CONFIG,
  WORKER_APPLICATION_CONFIG_KEYS,
  WorkerApplicationConfigurationError,
  assertWorkerApplicationBindingsAreDisabled,
  createDisabledWorkerApplicationConfiguration,
  validateWorkerApplicationConfig,
  validateEnabledWorkerApplicationConfig,
  type WorkerApplicationConfigSource,
} from "../src/worker-configuration.js";

function sourceWith(overrides: Partial<WorkerApplicationConfigSource>): WorkerApplicationConfigSource {
  return { ...TEST_DISABLED_WORKER_APPLICATION_CONFIG, ...overrides };
}

test("L2 Worker application configuration accepts only a complete non-secret disabled bundle", () => {
  const configuration = createDisabledWorkerApplicationConfiguration(TEST_DISABLED_WORKER_APPLICATION_CONFIG);

  assert.equal(configuration.runtimeEnvironment, "test");
  assert.equal(configuration.publicHost, "www.synthetic-shop.test");
  assert.equal(configuration.catalogVersion, "synthetic-2026-11-29");
  assert.equal(configuration.deliveryFeePiastres, 100000);
  assert.equal(configuration.turnstileHostname, configuration.publicHost);
  assert.deepEqual(
    [
      configuration.consultationTurnstileAction,
      configuration.newsletterTurnstileAction,
      configuration.orderTurnstileAction,
    ],
    ["consultation_request", "newsletter_subscribe", "checkout_order"],
  );
  assert.equal(configuration.adminSecurity.expectedAdminHost, "admin.synthetic-shop.test");
  assert.equal(configuration.adminSecurity.approvedEmails.size, 3);
  assert.deepEqual(configuration.features, {
    publicWritesEnabled: false,
    instaPayMode: "disabled",
    paymobMode: "disabled",
    proofStorageMode: "disabled",
    databaseTransport: "disabled",
    staticAssetsMode: "disabled",
  });
});

test("L2 Worker application configuration rejects every missing required key without disclosing values", () => {
  for (const key of WORKER_APPLICATION_CONFIG_KEYS) {
    const source = sourceWith({ [key]: undefined });
    assert.throws(
      () => createDisabledWorkerApplicationConfiguration(source),
      WorkerApplicationConfigurationError,
      `${key} must fail closed when omitted`,
    );
  }

  const secretLookingValue = "do-not-echo-this-test-value";
  assert.throws(
    () => createDisabledWorkerApplicationConfiguration(sourceWith({ RUNTIME_ENV: secretLookingValue })),
    (error: unknown) => error instanceof WorkerApplicationConfigurationError && !error.message.includes(secretLookingValue),
  );
});

test("L2 Worker application configuration rejects malformed, mixed-environment, or wrong-host contracts before composition", () => {
  const cases = [
    {
      overrides: { RUNTIME_ENV: "preview" },
      message: /RUNTIME_ENV must be test, development, or production/,
    },
    {
      overrides: { RF_PUBLIC_HOST: "https://www.synthetic-shop.test" },
      message: /RF_PUBLIC_HOST must be one lower-case DNS hostname without a port/,
    },
    {
      overrides: { RF_ADMIN_HOST: "www.synthetic-shop.test" },
      message: /must be distinct exact hosts/,
    },
    {
      overrides: { RUNTIME_ENV: "production" },
      message: /rejects synthetic \.test public and admin hosts/,
    },
    {
      overrides: {
        RUNTIME_ENV: "production",
        RF_PUBLIC_HOST: "www.right-furniture.example",
        RF_ADMIN_HOST: "admin.right-furniture.example",
        RF_TURNSTILE_HOST: "www.right-furniture.example",
      },
      message: /rejects synthetic \.test Access issuer and JWKS hosts/,
    },
    {
      overrides: { RF_PUBLIC_HOST: "www.right-furniture.example", RF_ADMIN_HOST: "admin.right-furniture.example" },
      message: /RUNTIME_ENV=test requires synthetic \.test public and admin hosts/,
    },
    {
      overrides: { RF_ACCESS_ISSUER: "https://access.right-furniture.example", RF_ACCESS_JWKS_URL: "https://access.right-furniture.example/jwks" },
      message: /RUNTIME_ENV=test requires synthetic \.test Access issuer and JWKS hosts/,
    },
    {
      overrides: { RF_TURNSTILE_HOST: "other.synthetic-shop.test" },
      message: /must exactly match RF_PUBLIC_HOST/,
    },
    {
      overrides: { RF_TURNSTILE_ORDER_ACTION: "newsletter_subscribe" },
      message: /Turnstile actions must be distinct/,
    },
    {
      overrides: { RF_CATALOG_VERSION: "not a version" },
      message: /RF_CATALOG_VERSION must be a bounded safe catalog version/,
    },
    {
      overrides: { DELIVERY_FEE_PIASTRES: "100001" },
      message: /DELIVERY_FEE_PIASTRES must be exactly 100000/,
    },
    {
      overrides: { RF_APPROVED_STAFF_EMAILS: "one@synthetic-shop.test,two@synthetic-shop.test" },
      message: /RF_APPROVED_STAFF_EMAILS must contain exactly three comma-separated addresses/,
    },
    {
      overrides: { RF_ACCESS_ISSUER: "http://access.synthetic-shop.test" },
      message: /Worker Access configuration is invalid/,
    },
    {
      overrides: { RF_ACCESS_SESSION_SECONDS: "invalid" },
      message: /RF_ACCESS_SESSION_SECONDS must be a base-10 integer/,
    },
  ] as const;

  for (const { overrides, message } of cases) {
    assert.throws(
      () => validateWorkerApplicationConfig(sourceWith(overrides)),
      { name: WorkerApplicationConfigurationError.name, message },
    );
  }
});

test("L2 Worker application configuration rejects every enabled feature mode and every injected privileged binding", () => {
  const modeCases = [
    { key: "RF_ENABLE_PUBLIC_WRITES", value: "true" },
    { key: "RF_INSTAPAY_MODE", value: "manual" },
    { key: "RF_PAYMOB_MODE", value: "test" },
    { key: "RF_PROOF_STORAGE_MODE", value: "r2" },
    { key: "RF_DATABASE_TRANSPORT", value: "hyperdrive-pg" },
    { key: "RF_STATIC_ASSETS_MODE", value: "worker-assets" },
  ] as const;

  for (const { key, value } of modeCases) {
    assert.throws(
      () => createDisabledWorkerApplicationConfiguration(sourceWith({ [key]: value })),
      WorkerApplicationConfigurationError,
      `${key} must not permit partial activation`,
    );
  }

  const config = validateWorkerApplicationConfig(TEST_DISABLED_WORKER_APPLICATION_CONFIG);
  const bindings = [
    { HYPERDRIVE: { connectionString: "synthetic-only" } },
    {
      RF_PRIVATE_PROOFS: {
        async put(): Promise<void> {},
        async get(): Promise<undefined> { return undefined; },
        async delete(): Promise<void> {},
      },
    },
    { ASSETS: { async fetch(): Promise<Response> { return new Response("synthetic-only"); } } },
    { RF_TURNSTILE_SECRET: "synthetic-only" },
  ] as const;

  for (const binding of bindings) {
    assert.throws(
      () => assertWorkerApplicationBindingsAreDisabled(config, binding),
      WorkerApplicationConfigurationError,
      "a privileged binding must not be accepted by disabled configuration",
    );
  }
});


test("staging metadata accepts exact distinct workers.dev hosts without synthetic-environment or same-host bypasses", () => {
  // Host syntax/metadata only: no account is owned/contacted, no resource, JWT or provider success is supplied.
  const publicHost = "rf-staging.synthetic-account.workers.dev";
  const adminHost = "staff-rf-staging.synthetic-account.workers.dev";
  const source = sourceWith({ RUNTIME_ENV: "production", RF_PUBLIC_HOST: publicHost, RF_ADMIN_HOST: adminHost,
    RF_TURNSTILE_HOST: publicHost, RF_ACCESS_ISSUER: "https://synthetic-team.cloudflareaccess.com",
    RF_ACCESS_JWKS_URL: "https://synthetic-team.cloudflareaccess.com/cdn-cgi/access/certs",
    RF_ENABLE_PUBLIC_WRITES: "true", RF_INSTAPAY_MODE: "manual", RF_PROOF_STORAGE_MODE: "private-r2",
    RF_DATABASE_TRANSPORT: "worker-hyperdrive-pg", RF_STATIC_ASSETS_MODE: "worker-assets" });
  const result = validateEnabledWorkerApplicationConfig(source);
  assert.equal(result.publicHost, publicHost); assert.equal(result.adminSecurity.expectedAdminHost, adminHost);
  assert.throws(() => validateEnabledWorkerApplicationConfig({ ...source, RF_ADMIN_HOST: publicHost }), /must be distinct exact hosts/);
  assert.throws(() => validateEnabledWorkerApplicationConfig({ ...source, RF_PUBLIC_HOST: "catalogue.synthetic.test", RF_TURNSTILE_HOST: "catalogue.synthetic.test" }), /rejects synthetic \.test public and admin hosts/);
});
