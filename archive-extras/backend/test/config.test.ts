import assert from "node:assert/strict";
import test from "node:test";

import {
  ConfigurationError,
  TEST_FOUNDATION_CONFIG,
  validateFoundationConfig,
} from "../src/config.js";

test("P1 foundation config accepts only the documented local/test-safe values", () => {
  const config = validateFoundationConfig(TEST_FOUNDATION_CONFIG);

  assert.equal(config.runtimeEnvironment, "test");
  assert.equal(config.deliveryFeePiastres, 100000);
  assert.equal(config.publicWritesEnabled, false);
  assert.equal(config.instaPayMode, "disabled");
  assert.equal(config.paymobMode, "disabled");
  assert.equal(config.proofStorageMode, "disabled");
});

test("P1 foundation config fails closed for missing or live-looking settings", () => {
  const cases = [
    {
      source: { ...TEST_FOUNDATION_CONFIG, DELIVERY_FEE_PIASTRES: undefined },
      message: /DELIVERY_FEE_PIASTRES must be exactly 100000/,
    },
    {
      source: { ...TEST_FOUNDATION_CONFIG, DELIVERY_FEE_PIASTRES: "99999" },
      message: /DELIVERY_FEE_PIASTRES must be exactly 100000/,
    },
    {
      source: { ...TEST_FOUNDATION_CONFIG, RF_ENABLE_PUBLIC_WRITES: "true" },
      message: /RF_ENABLE_PUBLIC_WRITES must be exactly false/,
    },
    {
      source: { ...TEST_FOUNDATION_CONFIG, RF_PAYMOB_MODE: "test" },
      message: /RF_PAYMOB_MODE must be exactly disabled/,
    },
    {
      source: { ...TEST_FOUNDATION_CONFIG, RUNTIME_ENV: "production" },
      message: /RUNTIME_ENV must be test or development/,
    },
  ] as const;

  for (const { source, message } of cases) {
    assert.throws(() => validateFoundationConfig(source), {
      name: ConfigurationError.name,
      message,
    });
  }
});
