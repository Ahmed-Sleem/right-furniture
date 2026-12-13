import {
  validateP5CatalogConfig,
  type P5CatalogConfig,
  type P5CatalogConfigInput,
} from "./p5-catalog.js";

export const L3_CATALOGUE_VERSION = "l3-catalogue-candidate-2026-11-29";
export const L3_DELIVERY_FEE_PIASTRES = 100_000 as const;

export interface L3CatalogueVariant {
  readonly productId: string;
  readonly productLabel: string;
  readonly variantId: string;
  readonly variantLabel: string;
  readonly unitPricePiastres: number;
}

export interface L3CatalogueProductProjection {
  readonly id: string;
  readonly label: string;
  readonly variants: readonly {
    readonly id: string;
    readonly label: string;
    readonly priceEgp: number;
  }[];
}

export interface L3CatalogueDisplayProjection {
  readonly version: string;
  readonly products: readonly L3CatalogueProductProjection[];
}

/**
 * Repository-local candidate only. This is the server/test input that must be
 * independently owner-reviewed before any P0b activation. Runtime display
 * files, browser prices, and browser-supplied catalogue versions are never
 * read here or accepted as an authority.
 */
const L3_CATALOGUE_VARIANTS: readonly L3CatalogueVariant[] = [
  { productId: "right-sofa", productLabel: "RIGHT SOFA", variantId: "standard", variantLabel: "Standard", unitPricePiastres: 3_490_000 },
  { productId: "flick", productLabel: "FLICK", variantId: "standard", variantLabel: "Standard", unitPricePiastres: 1_780_000 },
  { productId: "right-bed", productLabel: "RIGHT BED", variantId: "full", variantLabel: "Full", unitPricePiastres: 2_510_000 },
  { productId: "right-bed", productLabel: "RIGHT BED", variantId: "queen", variantLabel: "Queen", unitPricePiastres: 2_675_000 },
  { productId: "right-bed", productLabel: "RIGHT BED", variantId: "king", variantLabel: "King", unitPricePiastres: 2_840_000 },
  { productId: "couchy", productLabel: "COUCHY", variantId: "180cm", variantLabel: "180 cm", unitPricePiastres: 2_790_000 },
  { productId: "couchy", productLabel: "COUCHY", variantId: "200cm", variantLabel: "200 cm", unitPricePiastres: 2_990_000 },
  { productId: "ety", productLabel: "ETY", variantId: "standard", variantLabel: "Standard", unitPricePiastres: 3_980_000 },
  { productId: "drobe-3", productLabel: "DROBE 3", variantId: "160cm", variantLabel: "160 cm", unitPricePiastres: 2_800_000 },
  { productId: "drobe-3", productLabel: "DROBE 3", variantId: "180cm", variantLabel: "180 cm", unitPricePiastres: 3_000_000 },
  { productId: "tri", productLabel: "TRI", variantId: "standard", variantLabel: "Standard", unitPricePiastres: 1_580_000 },
];

function copyVariant(variant: L3CatalogueVariant): L3CatalogueVariant {
  return { ...variant };
}

/**
 * Returns a copy so code outside this module cannot mutate the authoritative
 * candidate between validation and quoting.
 */
export function l3CatalogueVariants(): readonly L3CatalogueVariant[] {
  return L3_CATALOGUE_VARIANTS.map(copyVariant);
}

/**
 * Converts the candidate only into the existing strict P5 server catalogue
 * contract. It does not compose a route or turn the candidate into production
 * configuration.
 */
export function l3CatalogueConfigInput(): P5CatalogConfigInput {
  const products = new Map<string, {
    readonly id: string;
    readonly label: string;
    readonly variants: {
      readonly id: string;
      readonly label: string;
      readonly unitPricePiastres: number;
    }[];
  }>();
  for (const variant of L3_CATALOGUE_VARIANTS) {
    let product = products.get(variant.productId);
    if (product === undefined) {
      product = { id: variant.productId, label: variant.productLabel, variants: [] };
      products.set(variant.productId, product);
    }
    product.variants.push({
      id: variant.variantId,
      label: variant.variantLabel,
      unitPricePiastres: variant.unitPricePiastres,
    });
  }
  return {
    version: L3_CATALOGUE_VERSION,
    deliveryFeePiastres: L3_DELIVERY_FEE_PIASTRES,
    products: [...products.values()].map((product) => ({
      id: product.id,
      label: product.label,
      variants: product.variants.map((variant) => ({ ...variant })),
    })),
  };
}

export function l3CatalogueConfig(): P5CatalogConfig {
  return validateP5CatalogConfig(l3CatalogueConfigInput());
}

/**
 * A deterministic projection generated from the server candidate for a later
 * display integration. It has no runtime import or network route and remains
 * non-authoritative: all money validation must use l3CatalogueConfig().
 */
export function l3CatalogueDisplayProjection(): L3CatalogueDisplayProjection {
  const config = l3CatalogueConfigInput();
  return {
    version: config.version,
    products: config.products.map((product) => ({
      id: product.id,
      label: product.label,
      variants: product.variants.map((variant) => ({
        id: variant.id,
        label: variant.label,
        priceEgp: variant.unitPricePiastres / 100,
      })),
    })),
  };
}
