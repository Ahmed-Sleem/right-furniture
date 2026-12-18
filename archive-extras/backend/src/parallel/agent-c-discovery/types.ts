/** Shared, browser-safe data contracts for the hidden discovery components. */
export const AGENT_C_LANGUAGES = ["en", "ar"] as const;
export type Language = (typeof AGENT_C_LANGUAGES)[number];
export type Availability = "available" | "unavailable" | "unknown";

export interface LocalizedText {
  readonly en: string;
  readonly ar: string;
}

export interface ProductVariant {
  readonly id: string;
  readonly availability: Availability;
}

export interface CatalogueProduct {
  readonly id: string;
  readonly name: LocalizedText;
  readonly categoryId: string;
  readonly category: LocalizedText;
  readonly variants: readonly ProductVariant[];
  readonly tags: Record<Language, readonly string[]>;
}

export type CollectionBasis =
  | { readonly kind: "shared-tag"; readonly tag: LocalizedText }
  | { readonly kind: "shared-room-tag"; readonly tag: LocalizedText }
  | { readonly kind: "shared-category"; readonly categoryId: string; readonly label: LocalizedText };

export type RecommendationReasonCode =
  | "same-category"
  | "shared-room-tag"
  | "shared-current-product-tag"
  | "shared-current-product-collection"
  | "shared-cart-tag"
  | "shared-cart-collection"
  | "neutral-fallback";

export interface CatalogueCollection {
  readonly id: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly memberIds: readonly string[];
  readonly basis: readonly CollectionBasis[];
}

export interface CatalogueSnapshot {
  readonly products: readonly CatalogueProduct[];
  readonly collections: readonly CatalogueCollection[];
}

export interface CartContextLine {
  readonly productId: string;
  readonly variantId?: string;
}

export interface RecommendationContextInput {
  readonly productId?: string | null;
  readonly categoryId?: string | null;
  readonly roomTag?: LocalizedText | null;
  readonly cart?: readonly CartContextLine[];
}

export interface ValidatedRecommendationContext {
  readonly productId: string | null;
  readonly categoryId: string | null;
  readonly roomTag: LocalizedText | null;
  readonly cartProductIds: readonly string[];
}

export type RecommendationMode = "contextual" | "neutral" | "unavailable";
export type RecommendationAvailability = Exclude<Availability, "unavailable">;

export interface RecommendationItem {
  readonly productId: string;
  readonly score: number;
  readonly availability: RecommendationAvailability;
  readonly reasonCodes: readonly RecommendationReasonCode[];
}

export interface RecommendationResult {
  readonly mode: RecommendationMode;
  readonly items: readonly RecommendationItem[];
  readonly issues: readonly string[];
  readonly context: ValidatedRecommendationContext;
}

export interface RecommendationOptions {
  readonly limit?: number;
}

export interface ContextValidationSuccess {
  readonly ok: true;
  readonly context: ValidatedRecommendationContext;
}

export interface ContextValidationFailure {
  readonly ok: false;
  readonly issues: readonly string[];
}

export type ContextValidationResult = ContextValidationSuccess | ContextValidationFailure;

export interface ContextUpdateSuccess {
  readonly ok: true;
}

export interface ContextUpdateFailure {
  readonly ok: false;
  readonly issues: readonly string[];
}

export type ContextUpdateResult = ContextUpdateSuccess | ContextUpdateFailure;

export interface CompiledCatalogue {
  readonly snapshot: CatalogueSnapshot;
  readonly productsById: ReadonlyMap<string, CatalogueProduct>;
  readonly collectionsById: ReadonlyMap<string, CatalogueCollection>;
  readonly productCollections: ReadonlyMap<string, readonly string[]>;
  readonly tagsByProduct: ReadonlyMap<string, Record<Language, ReadonlySet<string>>>;
}

export interface CollectionNavigationOptions {
  readonly language?: Language;
  readonly linkForCollection?: (collectionId: string) => string;
  readonly onOpenCollection?: (collectionId: string, source: HTMLElement) => void;
  readonly onOpenProduct?: (productId: string, source: HTMLElement) => void;
  readonly onBack?: (collectionId: string, source: HTMLElement) => void;
}

export interface RecommendationViewOptions {
  readonly language?: Language;
  readonly onOpenProduct?: (productId: string, source: HTMLElement) => void;
}

export interface DisposableComponent {
  dispose(): void;
}
