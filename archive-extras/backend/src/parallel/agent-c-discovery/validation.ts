/** Strict, dependency-free boundary validation for synthetic/display catalogue snapshots. */
import {
  AGENT_C_LANGUAGES,
  type Availability,
  type CatalogueCollection,
  type CatalogueProduct,
  type CatalogueSnapshot,
  type CollectionBasis,
  type CompiledCatalogue,
  type ContextValidationResult,
  type Language,
  type LocalizedText,
  type ProductVariant,
  type ValidatedRecommendationContext,
} from "./types.js";

export const AGENT_C_LIMITS = Object.freeze({
  products: 100,
  variantsPerProduct: 50,
  tagsPerLanguage: 128,
  collections: 50,
  collectionMembers: 100,
  collectionBasis: 4,
  cartLines: 30,
  recommendations: 12,
  text: 240,
  tagText: 80,
  id: 64,
} as const);

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const CONTROL_OR_MARKUP = /[\u0000-\u001F\u007F<>]/u;
const AVAILABILITIES: readonly Availability[] = ["available", "unavailable", "unknown"];

export class AgentCValidationError extends Error {
  public readonly issues: readonly string[];

  public constructor(issues: readonly string[]) {
    super(issues.join("; "));
    this.name = "AgentCValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

function fail(path: string): never {
  throw new AgentCValidationError([path]);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return fail(path);
  return value as Record<string, unknown>;
}

function denseArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value) || value.length > AGENT_C_LIMITS.tagsPerLanguage) return fail(path);
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return fail(`${path}.${index}`);
  }
  return value;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, required: readonly string[] = allowed): void {
  const keys = Object.keys(value);
  if (keys.some((key) => !allowed.includes(key)) || required.some((key) => !Object.hasOwn(value, key))) return fail(path);
}

function text(value: unknown, path: string, maximum: number = AGENT_C_LIMITS.text): string {
  if (typeof value !== "string") return fail(path);
  const normalized = value.normalize("NFC").trim();
  if (normalized.length < 1 || normalized.length > maximum || CONTROL_OR_MARKUP.test(normalized)) return fail(path);
  return normalized;
}

function id(value: unknown, path: string): string {
  if (typeof value !== "string") return fail(path);
  const normalized = value.trim();
  if (normalized.length > AGENT_C_LIMITS.id || !SAFE_ID.test(normalized)) return fail(path);
  return normalized;
}

function localized(value: unknown, path: string): LocalizedText {
  const input = record(value, path);
  exactKeys(input, ["en", "ar"], path);
  return Object.freeze({
    en: text(input.en, `${path}.en`),
    ar: text(input.ar, `${path}.ar`),
  });
}

function stringArray(value: unknown, path: string, maximum: number, maximumLength: number): readonly string[] {
  const input = denseArray(value, path);
  if (input.length > maximum) return fail(path);
  const seen = new Set<string>();
  const result = input.map((entry, index) => {
    const normalized = text(entry, `${path}.${index}`, maximumLength);
    const key = normalizeTag(normalized);
    if (key.length === 0 || seen.has(key)) return fail(`${path}.${index}`);
    seen.add(key);
    return normalized;
  });
  return Object.freeze(result);
}

function availability(value: unknown, path: string): Availability {
  if (typeof value !== "string" || !AVAILABILITIES.includes(value as Availability)) return fail(path);
  return value as Availability;
}

function sameLocalized(left: LocalizedText, right: LocalizedText): boolean {
  return left.en === right.en && left.ar === right.ar;
}

function supportsTag(tags: Record<Language, ReadonlySet<string>>, tag: LocalizedText): boolean {
  return tags.en.has(normalizeTag(tag.en)) && tags.ar.has(normalizeTag(tag.ar));
}

function variant(value: unknown, path: string): ProductVariant {
  const input = record(value, path);
  exactKeys(input, ["id", "availability"], path);
  return Object.freeze({ id: id(input.id, `${path}.id`), availability: availability(input.availability, `${path}.availability`) });
}

function product(value: unknown, path: string): CatalogueProduct {
  const input = record(value, path);
  exactKeys(input, ["id", "name", "categoryId", "category", "variants", "tags"], path);
  const variantsInput = denseArray(input.variants, `${path}.variants`);
  if (variantsInput.length < 1 || variantsInput.length > AGENT_C_LIMITS.variantsPerProduct) return fail(`${path}.variants`);
  const variantIds = new Set<string>();
  const variants = variantsInput.map((entry, index) => {
    const parsed = variant(entry, `${path}.variants.${index}`);
    if (variantIds.has(parsed.id)) return fail(`${path}.variants.${index}.id`);
    variantIds.add(parsed.id);
    return parsed;
  });
  const tagsInput = record(input.tags, `${path}.tags`);
  exactKeys(tagsInput, AGENT_C_LANGUAGES, `${path}.tags`);
  const tags: Record<Language, readonly string[]> = {
    en: stringArray(tagsInput.en, `${path}.tags.en`, AGENT_C_LIMITS.tagsPerLanguage, AGENT_C_LIMITS.tagText),
    ar: stringArray(tagsInput.ar, `${path}.tags.ar`, AGENT_C_LIMITS.tagsPerLanguage, AGENT_C_LIMITS.tagText),
  };
  return Object.freeze({
    id: id(input.id, `${path}.id`),
    name: localized(input.name, `${path}.name`),
    categoryId: id(input.categoryId, `${path}.categoryId`),
    category: localized(input.category, `${path}.category`),
    variants: Object.freeze(variants),
    tags: Object.freeze(tags),
  });
}

function basis(value: unknown, path: string): CollectionBasis {
  const input = record(value, path);
  if (input.kind === "shared-tag") {
    exactKeys(input, ["kind", "tag"], path);
    return Object.freeze({ kind: "shared-tag", tag: localized(input.tag, `${path}.tag`) });
  }
  if (input.kind === "shared-room-tag") {
    exactKeys(input, ["kind", "tag"], path);
    return Object.freeze({ kind: "shared-room-tag", tag: localized(input.tag, `${path}.tag`) });
  }
  if (input.kind === "shared-category") {
    exactKeys(input, ["kind", "categoryId", "label"], path);
    return Object.freeze({
      kind: "shared-category",
      categoryId: id(input.categoryId, `${path}.categoryId`),
      label: localized(input.label, `${path}.label`),
    });
  }
  return fail(path);
}

function collection(value: unknown, path: string): CatalogueCollection {
  const input = record(value, path);
  exactKeys(input, ["id", "title", "description", "memberIds", "basis"], path);
  const memberInput = denseArray(input.memberIds, `${path}.memberIds`);
  if (memberInput.length < 1 || memberInput.length > AGENT_C_LIMITS.collectionMembers) return fail(`${path}.memberIds`);
  const memberIds = memberInput.map((entry, index) => id(entry, `${path}.memberIds.${index}`));
  if (new Set(memberIds).size !== memberIds.length) return fail(`${path}.memberIds`);
  const basisInput = denseArray(input.basis, `${path}.basis`);
  if (basisInput.length < 1 || basisInput.length > AGENT_C_LIMITS.collectionBasis) return fail(`${path}.basis`);
  const bases = basisInput.map((entry, index) => basis(entry, `${path}.basis.${index}`));
  return Object.freeze({
    id: id(input.id, `${path}.id`),
    title: localized(input.title, `${path}.title`),
    description: localized(input.description, `${path}.description`),
    memberIds: Object.freeze(memberIds),
    basis: Object.freeze(bases),
  });
}

/** Normalize only for exact supported-tag comparison; it is not a compatibility inference. */
export function normalizeTag(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/gu, "")
    .replace(/[أإآٱ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي")
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 1632))
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function tagSets(product: CatalogueProduct): Record<Language, ReadonlySet<string>> {
  return {
    en: new Set(product.tags.en.map(normalizeTag)),
    ar: new Set(product.tags.ar.map(normalizeTag)),
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

/** Validate, clone, normalize, and index one snapshot. No input object is retained. */
export function compileCatalogueSnapshot(input: unknown): CompiledCatalogue {
  const root = record(input, "snapshot");
  exactKeys(root, ["products", "collections"], "snapshot");
  const productsInput = denseArray(root.products, "snapshot.products");
  const collectionsInput = denseArray(root.collections, "snapshot.collections");
  if (productsInput.length > AGENT_C_LIMITS.products) return fail("snapshot.products");
  if (collectionsInput.length > AGENT_C_LIMITS.collections) return fail("snapshot.collections");
  const products = productsInput.map((entry, index) => product(entry, `snapshot.products.${index}`));
  const productIds = new Set<string>();
  const categories = new Map<string, LocalizedText>();
  for (const [index, item] of products.entries()) {
    if (productIds.has(item.id)) return fail("snapshot.products.id");
    productIds.add(item.id);
    const category = categories.get(item.categoryId);
    if (category !== undefined && !sameLocalized(category, item.category)) {
      return fail(`snapshot.products.${index}.category`);
    }
    categories.set(item.categoryId, item.category);
  }
  const productsById = new Map(products.map((item) => [item.id, item]));
  const collections = collectionsInput.map((entry, index) => collection(entry, `snapshot.collections.${index}`));
  const collectionIds = new Set<string>();
  const productCollections = new Map<string, string[]>();
  for (const item of products) productCollections.set(item.id, []);
  for (const item of collections) {
    if (collectionIds.has(item.id)) return fail("snapshot.collections.id");
    collectionIds.add(item.id);
    for (const memberId of item.memberIds) {
      if (!productsById.has(memberId)) return fail(`snapshot.collections.${item.id}.memberIds`);
      productCollections.get(memberId)!.push(item.id);
    }
    const basisKeys = new Set<string>();
    for (const basisEntry of item.basis) {
      let basisKey: string;
      if (basisEntry.kind === "shared-category") {
        basisKey = `category:${basisEntry.categoryId}`;
        if (item.memberIds.some((memberId) => {
          const member = productsById.get(memberId)!;
          return member.categoryId !== basisEntry.categoryId || !sameLocalized(member.category, basisEntry.label);
        })) return fail(`snapshot.collections.${item.id}.basis`);
      } else {
        basisKey = `tag:${normalizeTag(basisEntry.tag.en)}:${normalizeTag(basisEntry.tag.ar)}`;
        if (item.memberIds.some((memberId) => !supportsTag(tagSets(productsById.get(memberId)!), basisEntry.tag))) {
          return fail(`snapshot.collections.${item.id}.basis`);
        }
      }
      if (basisKeys.has(basisKey)) return fail(`snapshot.collections.${item.id}.basis`);
      basisKeys.add(basisKey);
    }
  }
  const snapshot = deepFreeze({ products: Object.freeze(products), collections: Object.freeze(collections) }) as CatalogueSnapshot;
  const tagsByProduct = new Map<string, Record<Language, ReadonlySet<string>>>();
  for (const item of products) tagsByProduct.set(item.id, tagSets(item));
  return {
    snapshot,
    productsById,
    collectionsById: new Map(collections.map((item) => [item.id, item])),
    productCollections: new Map([...productCollections].map(([key, value]) => [key, Object.freeze([...value])])),
    tagsByProduct,
  };
}

export function validateCatalogueSnapshot(input: unknown): CatalogueSnapshot {
  return compileCatalogueSnapshot(input).snapshot;
}

function emptyContext(): ValidatedRecommendationContext {
  return Object.freeze({ productId: null, categoryId: null, roomTag: null, cartProductIds: Object.freeze([]) });
}

function optionalId(value: unknown, path: string): string | null {
  if (value === undefined || value === null) return null;
  return id(value, path);
}

function supportedRoom(compiled: CompiledCatalogue, value: unknown): LocalizedText | null {
  if (value === undefined || value === null) return null;
  const room = localized(value, "context.roomTag");
  const supported = [...compiled.productsById.values()].some((item) => {
    const tags = compiled.tagsByProduct.get(item.id)!;
    return supportsTag(tags, room);
  });
  if (!supported) return fail("context.roomTag");
  return room;
}

/** Context errors are data, not exceptions, so callers can show an honest fallback. */
export function validateRecommendationContext(compiled: CompiledCatalogue, input: unknown): ContextValidationResult {
  try {
    const root = record(input, "context");
    exactKeys(root, ["productId", "categoryId", "roomTag", "cart"], "context", []);
    const productId = optionalId(root.productId, "context.productId");
    if (productId !== null && !compiled.productsById.has(productId)) return { ok: false, issues: ["unknown-product"] };
    const categoryId = optionalId(root.categoryId, "context.categoryId");
    if (categoryId !== null && ![...compiled.productsById.values()].some((item) => item.categoryId === categoryId)) {
      return { ok: false, issues: ["unknown-category"] };
    }
    let roomTag: LocalizedText | null = null;
    try {
      roomTag = supportedRoom(compiled, root.roomTag);
    } catch {
      return { ok: false, issues: ["unsupported-room"] };
    }
    const rawCart = root.cart;
    if (rawCart !== undefined && !Array.isArray(rawCart)) return { ok: false, issues: ["invalid-cart"] };
    let cart: unknown[];
    try {
      cart = denseArray(rawCart ?? [], "context.cart");
    } catch {
      return { ok: false, issues: ["invalid-cart-line"] };
    }
    if (cart.length > AGENT_C_LIMITS.cartLines) return { ok: false, issues: ["cart-limit"] };
    const cartProductIds: string[] = [];
    const seenProducts = new Set<string>();
    const seenLines = new Set<string>();
    for (const [index, entry] of cart.entries()) {
      try {
        const line = record(entry, `context.cart.${index}`);
        exactKeys(line, ["productId", "variantId"], `context.cart.${index}`, ["productId"]);
        const lineProductId = id(line.productId, `context.cart.${index}.productId`);
        const item = compiled.productsById.get(lineProductId);
        if (item === undefined) return { ok: false, issues: ["invalid-cart-line"] };
        let variantId: string | undefined;
        if (line.variantId !== undefined) {
          variantId = id(line.variantId, `context.cart.${index}.variantId`);
          if (!item.variants.some((variant) => variant.id === variantId)) return { ok: false, issues: ["invalid-cart-line"] };
        }
        const lineKey = `${lineProductId}:${variantId ?? ""}`;
        if (seenLines.has(lineKey)) return { ok: false, issues: ["invalid-cart-line"] };
        seenLines.add(lineKey);
        if (!seenProducts.has(lineProductId)) {
          seenProducts.add(lineProductId);
          cartProductIds.push(lineProductId);
        }
      } catch {
        return { ok: false, issues: ["invalid-cart-line"] };
      }
    }
    const context: ValidatedRecommendationContext = Object.freeze({
      productId,
      categoryId,
      roomTag,
      cartProductIds: Object.freeze(cartProductIds),
    });
    return { ok: true, context };
  } catch {
    return { ok: false, issues: ["invalid-context"] };
  }
}

export function emptyRecommendationContext(): ValidatedRecommendationContext {
  return emptyContext();
}

/** Single display-availability summary; never a stock or purchase authority. */
export function productAvailability(product: CatalogueProduct | undefined): "available" | "unavailable" | "unknown" {
  if (product === undefined || product.variants.every((variant) => variant.availability === "unavailable")) return "unavailable";
  return product.variants.some((variant) => variant.availability === "available") ? "available" : "unknown";
}
