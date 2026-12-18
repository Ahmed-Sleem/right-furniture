/** Deterministic anonymous discovery over a validated, bounded in-memory snapshot. */
import {
  AGENT_C_LANGUAGES,
  type CatalogueProduct,
  type CompiledCatalogue,
  type ContextUpdateResult,
  type RecommendationAvailability,
  type RecommendationItem,
  type RecommendationOptions,
  type RecommendationReasonCode,
  type RecommendationResult,
  type ValidatedRecommendationContext,
} from "./types.js";
import {
  AGENT_C_LIMITS,
  productAvailability,
  compileCatalogueSnapshot,
  emptyRecommendationContext,
  normalizeTag,
  validateRecommendationContext,
} from "./validation.js";

const DEFAULT_LIMIT = AGENT_C_LIMITS.recommendations;
const REASON_CODES: readonly RecommendationReasonCode[] = [
  "same-category",
  "shared-room-tag",
  "shared-current-product-tag",
  "shared-current-product-collection",
  "shared-cart-tag",
  "shared-cart-collection",
  "neutral-fallback",
];

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function freezeContext(context: ValidatedRecommendationContext): ValidatedRecommendationContext {
  return Object.freeze({
    productId: context.productId,
    categoryId: context.categoryId,
    roomTag: context.roomTag === null ? null : Object.freeze({ en: context.roomTag.en, ar: context.roomTag.ar }),
    cartProductIds: Object.freeze([...context.cartProductIds]),
  });
}

function hasContext(context: ValidatedRecommendationContext): boolean {
  return context.productId !== null || context.categoryId !== null || context.roomTag !== null || context.cartProductIds.length > 0;
}

function eligible(product: CatalogueProduct): boolean {
  return productAvailability(product) !== "unavailable";
}

function availability(product: CatalogueProduct): RecommendationAvailability {
  const summary = productAvailability(product);
  if (summary === "unavailable") throw new Error("Unavailable product cannot be recommended.");
  return summary;
}

function sharedTagCount(
  compiled: CompiledCatalogue,
  leftId: string,
  rightId: string,
): number {
  const left = compiled.tagsByProduct.get(leftId);
  const right = compiled.tagsByProduct.get(rightId);
  if (left === undefined || right === undefined) return 0;
  const shared = new Set<string>();
  for (const language of AGENT_C_LANGUAGES) {
    for (const tag of left[language]) if (right[language].has(tag)) shared.add(tag);
  }
  return shared.size;
}

function sharedCollectionCount(compiled: CompiledCatalogue, leftId: string, rightId: string): number {
  const left = compiled.productCollections.get(leftId) ?? [];
  const right = new Set(compiled.productCollections.get(rightId) ?? []);
  return left.filter((collectionId) => right.has(collectionId)).length;
}

function roomMatches(compiled: CompiledCatalogue, productId: string, room: ValidatedRecommendationContext["roomTag"]): boolean {
  if (room === null) return false;
  const tags = compiled.tagsByProduct.get(productId);
  if (tags === undefined) return false;
  return tags.en.has(normalizeTag(room.en)) && tags.ar.has(normalizeTag(room.ar));
}

function resultLimit(options: RecommendationOptions | undefined): number {
  if (options === undefined) return DEFAULT_LIMIT;
  if (options === null || typeof options !== "object" || Array.isArray(options)) throw new RangeError("Recommendation options must be an object.");
  const keys = Object.keys(options);
  if (keys.some((key) => key !== "limit")) throw new RangeError("Recommendation options contain an unknown field.");
  const limit = options.limit === undefined ? DEFAULT_LIMIT : options.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > AGENT_C_LIMITS.recommendations) {
    throw new RangeError("Recommendation limit must be an integer from 1 to 12.");
  }
  return limit;
}

function neutralItems(compiled: CompiledCatalogue, limit: number, excluded: ReadonlySet<string>): RecommendationItem[] {
  return [...compiled.productsById.values()]
    .filter((product) => eligible(product) && !excluded.has(product.id))
    .sort((left, right) => compareIds(left.id, right.id))
    .slice(0, limit)
    .map((product) => ({
      productId: product.id,
      score: 0,
      availability: availability(product),
      reasonCodes: Object.freeze(["neutral-fallback"]),
    }));
}

function rank(
  compiled: CompiledCatalogue,
  context: ValidatedRecommendationContext,
  limit: number,
  issues: readonly string[],
): RecommendationResult {
  const eligibleProducts = [...compiled.productsById.values()].filter(eligible);
  if (eligibleProducts.length === 0) {
    return Object.freeze({
      mode: "unavailable" as const,
      items: Object.freeze([]),
      issues: Object.freeze([...issues]),
      context: freezeContext(context),
    });
  }
  const excluded = new Set<string>([...context.cartProductIds]);
  if (context.productId !== null) excluded.add(context.productId);
  const contextual: RecommendationItem[] = [];
  if (hasContext(context)) {
    for (const product of eligibleProducts) {
      if (excluded.has(product.id)) continue;
      let score = 0;
      const reasons: RecommendationReasonCode[] = [];
      if (context.categoryId !== null && product.categoryId === context.categoryId) {
        score += 6;
        reasons.push("same-category");
      }
      if (roomMatches(compiled, product.id, context.roomTag)) {
        score += 4;
        reasons.push("shared-room-tag");
      }
      if (context.productId !== null && context.productId !== product.id) {
        const tagCount = sharedTagCount(compiled, context.productId, product.id);
        if (tagCount > 0) {
          score += Math.min(6, tagCount) * 2;
          reasons.push("shared-current-product-tag");
        }
        const collectionCount = sharedCollectionCount(compiled, context.productId, product.id);
        if (collectionCount > 0) {
          score += Math.min(2, collectionCount) * 5;
          reasons.push("shared-current-product-collection");
        }
      }
      let cartTagProducts = 0;
      let cartCollectionProducts = 0;
      for (const cartProductId of context.cartProductIds) {
        if (sharedTagCount(compiled, cartProductId, product.id) > 0) cartTagProducts += 1;
        if (sharedCollectionCount(compiled, cartProductId, product.id) > 0) cartCollectionProducts += 1;
      }
      if (cartTagProducts > 0) {
        score += Math.min(6, cartTagProducts);
        reasons.push("shared-cart-tag");
      }
      if (cartCollectionProducts > 0) {
        score += Math.min(6, cartCollectionProducts);
        reasons.push("shared-cart-collection");
      }
      if (score > 0) {
        contextual.push({
          productId: product.id,
          score,
          availability: availability(product),
          reasonCodes: Object.freeze([...new Set(reasons)]),
        });
      }
    }
  }
  const useContextual = contextual.length > 0;
  const items = useContextual
    ? contextual
      .sort((left, right) => right.score - left.score || compareIds(left.productId, right.productId))
      .slice(0, limit)
    : neutralItems(compiled, limit, excluded);
  if (items.length === 0) {
    return Object.freeze({
      mode: "unavailable" as const,
      items: Object.freeze([]),
      issues: Object.freeze([...issues]),
      context: freezeContext(context),
    });
  }
  return Object.freeze({
    mode: useContextual ? "contextual" as const : "neutral" as const,
    items: Object.freeze(items),
    issues: Object.freeze([...issues]),
    context: freezeContext(context),
  });
}

/** Pure functional entry point; malformed snapshots fail closed at validation. */
export function recommendProducts(
  snapshot: unknown,
  contextInput: unknown,
  options?: RecommendationOptions,
): RecommendationResult {
  const compiled = compileCatalogueSnapshot(snapshot);
  const limit = resultLimit(options);
  const validated = validateRecommendationContext(compiled, contextInput);
  if (!validated.ok) return rank(compiled, emptyRecommendationContext(), limit, validated.issues);
  return rank(compiled, validated.context, limit, []);
}

/** A disposable session owns context only for the lifetime of this object. */
export class RecommendationSession {
  private catalogue: CompiledCatalogue | undefined;
  private context: ValidatedRecommendationContext = emptyRecommendationContext();
  private disposed = false;

  public constructor(snapshot: unknown) {
    this.catalogue = compileCatalogueSnapshot(snapshot);
  }

  private activeCatalogue(): CompiledCatalogue {
    if (this.disposed || this.catalogue === undefined) throw new Error("Recommendation session is disposed.");
    return this.catalogue;
  }

  public replaceContext(input: unknown): ContextUpdateResult {
    if (this.disposed) return { ok: false, issues: Object.freeze(["disposed"]) };
    const validated = validateRecommendationContext(this.activeCatalogue(), input);
    if (!validated.ok) return { ok: false, issues: Object.freeze([...validated.issues]) };
    this.context = freezeContext(validated.context);
    return { ok: true };
  }

  public recommend(options?: RecommendationOptions): RecommendationResult {
    const catalogue = this.activeCatalogue();
    return rank(catalogue, this.context, resultLimit(options), []);
  }

  public getContext(): ValidatedRecommendationContext {
    this.activeCatalogue();
    return freezeContext(this.context);
  }

  public reset(): void {
    this.activeCatalogue();
    this.context = emptyRecommendationContext();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.context = emptyRecommendationContext();
    this.catalogue = undefined;
  }
}

export function createRecommendationSession(snapshot: unknown): RecommendationSession {
  return new RecommendationSession(snapshot);
}

/** Exposed for presentation tests and adapters that need the fixed reason vocabulary. */
export const RECOMMENDATION_REASON_CODES: readonly RecommendationReasonCode[] = Object.freeze([...REASON_CODES]);
