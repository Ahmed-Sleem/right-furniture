import assert from "node:assert/strict";
import test from "node:test";

import {
  L3_CATALOGUE_VERSION,
  L3_DELIVERY_FEE_PIASTRES,
  l3CatalogueConfig,
  l3CatalogueConfigInput,
  l3CatalogueDisplayProjection,
  l3CatalogueVariants,
} from "../src/workflows/l3-catalog.js";
import { createP5SyntheticStore, TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";

const EXPECTED_LINES = [
  ["right-sofa", "standard", "RIGHT SOFA", "Standard", 3_490_000],
  ["flick", "standard", "FLICK", "Standard", 1_780_000],
  ["right-bed", "full", "RIGHT BED", "Full", 2_510_000],
  ["right-bed", "queen", "RIGHT BED", "Queen", 2_675_000],
  ["right-bed", "king", "RIGHT BED", "King", 2_840_000],
  ["couchy", "180cm", "COUCHY", "180 cm", 2_790_000],
  ["couchy", "200cm", "COUCHY", "200 cm", 2_990_000],
  ["ety", "standard", "ETY", "Standard", 3_980_000],
  ["drobe-3", "160cm", "DROBE 3", "160 cm", 2_800_000],
  ["drobe-3", "180cm", "DROBE 3", "180 cm", 3_000_000],
  ["tri", "standard", "TRI", "Standard", 1_580_000],
] as const;

test("L3 candidate covers every current product/variant as integer piastres with the exact fixed delivery fee", () => {
  const variants = l3CatalogueVariants();
  assert.equal(variants.length, EXPECTED_LINES.length);
  assert.deepEqual(
    variants.map((variant) => [
      variant.productId,
      variant.variantId,
      variant.productLabel,
      variant.variantLabel,
      variant.unitPricePiastres,
    ]),
    EXPECTED_LINES,
  );
  assert.ok(variants.every((variant) => Number.isSafeInteger(variant.unitPricePiastres) && variant.unitPricePiastres > 0));

  const config = l3CatalogueConfig();
  assert.equal(config.version, L3_CATALOGUE_VERSION);
  assert.equal(config.deliveryFeePiastres, L3_DELIVERY_FEE_PIASTRES);
  assert.equal(config.deliveryFeePiastres, 100_000);
  assert.equal(config.lines.size, EXPECTED_LINES.length);
  for (const [productId, variantId, productLabel, variantLabel, unitPricePiastres] of EXPECTED_LINES) {
    assert.deepEqual(config.lines.get(`${productId}:${variantId}`), {
      productId,
      productLabel,
      variantId,
      variantLabel,
      unitPricePiastres,
    });
  }
});

test("L3 display projection is deterministic, complete, and cannot mutate the candidate authority", () => {
  const first = l3CatalogueDisplayProjection();
  const second = l3CatalogueDisplayProjection();
  assert.deepEqual(first, second);
  assert.equal(first.version, L3_CATALOGUE_VERSION);
  assert.deepEqual(
    first.products.map((product) => [product.id, product.variants.map((variant) => [variant.id, variant.priceEgp])]),
    [
      ["right-sofa", [["standard", 34_900]]],
      ["flick", [["standard", 17_800]]],
      ["right-bed", [["full", 25_100], ["queen", 26_750], ["king", 28_400]]],
      ["couchy", [["180cm", 27_900], ["200cm", 29_900]]],
      ["ety", [["standard", 39_800]]],
      ["drobe-3", [["160cm", 28_000], ["180cm", 30_000]]],
      ["tri", [["standard", 15_800]]],
    ],
  );

  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.products[0], second.products[0]);
  assert.notStrictEqual(first.products[0]!.variants[0], second.products[0]!.variants[0]);
  assert.equal(l3CatalogueConfig().lines.get("right-sofa:standard")?.unitPricePiastres, 3_490_000);
});

test("L3 candidate remains compatible with P5 server validation and rejects an unknown browser SKU", async () => {
  const store = await createP5SyntheticStore({
    ...TEST_P5_WORKFLOW_INPUT,
    catalog: l3CatalogueConfigInput(),
  });
  try {
    const quote = store.repository.quote({
      items: [{ productId: "right-bed", variantId: "queen", quantity: 2 }],
      delivery: { governorateCity: "Cairo", district: "Maadi", address: "1 Example Street" },
    });
    assert.equal(quote.subtotalPiastres, 5_350_000);
    assert.equal(quote.deliveryFeePiastres, 100_000);
    assert.equal(quote.totalPiastres, 5_450_000);

    assert.throws(() => store.repository.quote({
      items: [{ productId: "browser-forged-sku", variantId: "standard", quantity: 1 }],
      delivery: { governorateCity: "Cairo", district: "Maadi", address: "1 Example Street" },
    }), { name: "P5DomainError" });
  } finally {
    await store.database.close();
  }
});
