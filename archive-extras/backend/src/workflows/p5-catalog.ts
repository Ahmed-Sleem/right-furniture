const SAFE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_VERSION_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const DELIVERY_FEE_PIASTRES = 100_000;

export interface P5CatalogVariantInput {
  readonly id: string;
  readonly label: string;
  readonly unitPricePiastres: number;
}

export interface P5CatalogProductInput {
  readonly id: string;
  readonly label: string;
  readonly variants: readonly P5CatalogVariantInput[];
}

export interface P5CatalogConfigInput {
  readonly version: string;
  readonly deliveryFeePiastres: number;
  readonly products: readonly P5CatalogProductInput[];
}

export interface P5CatalogLine {
  readonly productId: string;
  readonly productLabel: string;
  readonly variantId: string;
  readonly variantLabel: string;
  readonly unitPricePiastres: number;
}

export interface P5CatalogConfig {
  readonly version: string;
  readonly deliveryFeePiastres: typeof DELIVERY_FEE_PIASTRES;
  readonly lines: ReadonlyMap<string, P5CatalogLine>;
}

function assertSafeId(value: string, label: string): string {
  const normalized = value.trim();
  if (!SAFE_ID_PATTERN.test(normalized)) {
    throw new Error(`P5 ${label} must be a safe catalog identifier.`);
  }
  return normalized;
}

function assertLabel(value: string, label: string): string {
  const normalized = value.normalize("NFC").trim();
  if (normalized.length < 1 || normalized.length > 160 || /[\u0000-\u001F\u007F<>]/u.test(normalized)) {
    throw new Error(`P5 ${label} must be bounded plain text.`);
  }
  return normalized;
}

function lineKey(productId: string, variantId: string): string {
  return `${productId}:${variantId}`;
}

/**
 * Validates the reviewed, server-owned catalog snapshot. It intentionally
 * accepts no browser/catalog-script input and fails closed rather than pricing
 * an unknown item or changing the one-per-order delivery fee.
 */
export function validateP5CatalogConfig(input: P5CatalogConfigInput): P5CatalogConfig {
  const version = input.version.trim();
  if (!SAFE_VERSION_PATTERN.test(version)) {
    throw new Error("P5 catalog version must be a safe bounded value.");
  }
  if (input.deliveryFeePiastres !== DELIVERY_FEE_PIASTRES) {
    throw new Error("P5 delivery fee must be exactly 100000 piastres.");
  }
  if (input.products.length < 1 || input.products.length > 100) {
    throw new Error("P5 catalog must contain a bounded non-empty product set.");
  }

  const productIds = new Set<string>();
  const lines = new Map<string, P5CatalogLine>();
  for (const product of input.products) {
    const productId = assertSafeId(product.id, "product ID");
    if (productIds.has(productId)) {
      throw new Error("P5 catalog product IDs must be unique.");
    }
    productIds.add(productId);
    const productLabel = assertLabel(product.label, "product label");
    if (product.variants.length < 1 || product.variants.length > 50) {
      throw new Error("P5 catalog product variants must be bounded and non-empty.");
    }
    for (const variant of product.variants) {
      const variantId = assertSafeId(variant.id, "variant ID");
      const key = lineKey(productId, variantId);
      if (lines.has(key)) {
        throw new Error("P5 catalog product/variant combinations must be unique.");
      }
      if (!Number.isSafeInteger(variant.unitPricePiastres) || variant.unitPricePiastres < 1 || variant.unitPricePiastres > 100_000_000) {
        throw new Error("P5 catalog unit prices must be positive safe integer piastres.");
      }
      lines.set(key, {
        productId,
        productLabel,
        variantId,
        variantLabel: assertLabel(variant.label, "variant label"),
        unitPricePiastres: variant.unitPricePiastres,
      });
    }
  }
  return { version, deliveryFeePiastres: DELIVERY_FEE_PIASTRES, lines };
}

export function p5CatalogLine(catalog: P5CatalogConfig, productId: string, variantId: string): P5CatalogLine | undefined {
  return catalog.lines.get(lineKey(productId, variantId));
}
