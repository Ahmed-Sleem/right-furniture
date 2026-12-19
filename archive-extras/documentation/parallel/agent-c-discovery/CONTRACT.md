> Leader correction (2026-11-29): this is preserved worker evidence/draft, not the final acceptance or current publication state. Actual published C head `029fd02cadf34ea680100690deb643e898dc3d38` was subsequently retrieved and corrected on the leader. Read [leader acceptance](../leader-integration/AGENT_C_ACCEPTANCE.md) for defects, final tests/faults/two reviews and limits. C remains hidden/unmounted. Historical dates and original worker results below are not the leader review date/proof; wiring proposals require separate leader review and runtime gates.

**Current owner clarification — Chunk65:** Collections are simply owner-supplied item groups (perhaps four, not a fixed count), attractively presented using the existing design language. No collection-management feature, inferred compatibility or mandatory coordination rationale. The [canonical discovery plan](../../PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md) supersedes any richer draft collection requirement below; reconcile hidden C schema/content and tests before exposure after runtime gates. Do not invent owner groups or request final catalogue content now.

# Agent C hidden component contract

Status: implemented hidden draft contract, 2026-12-17, with local synthetic verification. Nothing in this contract mounts into `runtime/`, changes a route, or activates a feature. Leader integration remains separate.

## Authority and ownership

- The existing runtime catalogue, gallery/model assets, classic storefront, persistent cart, checkout controller/session, and P5/L3 server catalogue remain the owners of product facts, variants, prices, stock, cart mutations, routing, and order validation.
- Agent C receives a narrow, validated display/discovery snapshot. It never reads browser storage, reads contact/order/receipt data, writes cart state, calculates a quote, or calls a service.
- Collection membership has one input location: `CatalogueSnapshot.collections[].memberIds`. Product-to-collection relationships are derived from that list. This avoids two membership authorities.
- A collection's machine-checkable `basis` entries must be supported by every member. `shared-room-tag` is an owner-labelled supported room tag, not an inference from a generic tag. The UI shows the generated basis rationale separately from owner-supplied bilingual description copy. Structural validation proves the basis references, not the owner's natural-language wording or the semantic decision to call a tag a room; final population requires owner wording and room-tag review. Duplicate underlying tag rationale is rejected even if its basis kind differs.
- Availability is tri-state: `available`, `unavailable`, or `unknown`. `unknown` is never displayed as in stock. Explicitly unavailable products are not recommended. Collection views retain and label unavailable members without a purchase action or substitute.

## Snapshot and context types

The production modules export types and runtime validators for:

```ts
type Language = "en" | "ar";
type Availability = "available" | "unavailable" | "unknown";
interface LocalizedText { readonly en: string; readonly ar: string }
interface ProductVariant { readonly id: string; readonly availability: Availability }
interface CatalogueProduct {
  readonly id: string;
  readonly name: LocalizedText;
  readonly categoryId: string;
  readonly category: LocalizedText;
  readonly variants: readonly ProductVariant[];
  readonly tags: Record<Language, readonly string[]>;
}
interface CollectionBasis =
  | { readonly kind: "shared-tag"; readonly tag: LocalizedText }
  | { readonly kind: "shared-room-tag"; readonly tag: LocalizedText }
  | { readonly kind: "shared-category"; readonly categoryId: string; readonly label: LocalizedText };
interface CatalogueCollection {
  readonly id: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly memberIds: readonly string[];
  readonly basis: readonly CollectionBasis[];
}
interface CatalogueSnapshot {
  readonly products: readonly CatalogueProduct[];
  readonly collections: readonly CatalogueCollection[];
}
interface CartContextLine { readonly productId: string; readonly variantId?: string }
interface RecommendationContextInput {
  readonly productId?: string | null;
  readonly categoryId?: string | null;
  readonly roomTag?: LocalizedText | null;
  readonly cart?: readonly CartContextLine[];
}
```

IDs use the existing safe lower-case hyphenated shape, bounded to 64 characters. Text is NFC-normalized, trimmed, bounded plain text; markup is never interpreted. Product/variant/category/collection IDs must be unique in their respective scopes. Each product needs at least one variant and at least one collection member is required for a non-empty collection. A snapshot may have no collections, which produces an honest empty menu state. Tags are bounded and may be empty for sparse data.

Snapshot, context, and renderer arrays reject sparse entries. Runtime `null` recommendation `limit` and component `language` values are rejected rather than silently converted to defaults.

`RecommendationContextInput` is deliberately small. A room is a pair of supported English/Arabic tag labels, not a free-text inference or a persistent preference. Cart lines carry stable product/variant IDs only; quantities and prices are not recommendation inputs. The session accepts at most 30 cart lines and at most 30 distinct cart products. Invalid session updates are atomic and leave the prior valid context untouched; the pure recommendation function instead returns a neutral fallback with issue codes for invalid input.

## Recommendation result

`createRecommendationSession(snapshot)` validates and snapshots the catalogue. `replaceContext(input)`, `reset()`, `dispose()`, and `recommend(options?)` operate only on that instance. `recommendProducts(snapshot, input, options?)` is the pure functional equivalent.

The result contains `mode` (`contextual`, `neutral`, or `unavailable`), bounded `items`, `issues`, and a context summary. Each item contains the product ID, score, availability summary, and reason codes. No timestamp, random value, user identifier, or persistent key is emitted.

Scoring is fixed and documented in code:

- same category: +6;
- exact supported room-tag match: +4;
- current product: +2 per distinct shared supported tag, capped at six tags, and +5 per shared collection, capped at two;
- cart context: +1 per distinct cart product sharing at least one supported tag, capped at six, and +1 per distinct cart product sharing at least one collection, capped at six.

The current product and every cart product are excluded. A candidate must have at least one variant not explicitly unavailable. If there is no valid context or no positive contextual match, the result is explicitly `neutral`, not falsely labelled personalized. If no eligible product exists, it is `unavailable`. Results are sorted by descending score and then code-unit product ID; neutral results use code-unit product ID order. The default/maximum result limit is 12, with caller limits bounded to 1–12.

## Components and navigation ports

Production exports include:

- `mountRecommendationList(document, root, snapshot, result, options)` for safe localized recommendation rendering and detail callbacks; the snapshot is required to validate product identity and availability;
- `mountCollectionsMenu(document, root, snapshot, options)` for an accessible disclosure navigation menu;
- `mountCollectionView(document, root, snapshot, options)` for collection list/detail rendering, `showCollection`, `showCollectionList`, `update`, and `dispose`;
- `mountCollectionsBrowser(document, root, snapshot, options)` as the optional composition of menu and detail view with deep-link/back callbacks.

Every mount returns a handle with `update`/`dispose` as applicable. Rendering uses native DOM text nodes and the existing safe DOM primitives. The recommendation renderer rejects malformed/duplicate items, unknown reason codes, inconsistent modes, and availability/context projections that disagree with the validated snapshot; failed updates leave the previous usable view intact. No module top-level code touches `document`, `window`, storage, routing, or network APIs.

Navigation is injected. Collection links must resolve to the document's own HTTP(S) origin and cannot contain credentials; unsafe targets fail closed. A click callback receives the stable collection ID and source element; list callbacks run before the list is replaced so the source remains connected, and modified browser clicks retain native behavior. The detail view's back button invokes an injected back callback and restores focus to a still-connected opener or the menu trigger. The leader must supply the actual storefront route adapter; the default hash is only a stable candidate deep link, not a claim that a route exists.

Product actions are detail callbacks only. There is no add-to-cart or buy-now control in these components. Collection member cards show `available`, `unavailable`, or `unknown` honestly in the selected language. Unknown/available members may open existing product details; unavailable members have no action.

## Presentation and lifecycle

The scoped CSS uses only existing variables such as `--bg`, `--g1`, `--g2`, `--line`, `--ink`, `--ink2`, `--acc`, `--tint`, and `--pad`, plus scoped layout rules. It has no URL, import, font, global selector, or new color authority. Language and direction are set on each component region (`lang="en|ar"`, `dir="ltr|rtl"`). Reduced motion is respected by not adding animation.

Menu behavior uses a button disclosure and ordinary links/lists, not a fake ARIA menu. Arrow keys, Home/End, Escape, outside click, focus return, and natural Tab behavior are covered by tests. Detail headings receive focus on explicit collection navigation. Update replaces only owned children and removes owned listeners; dispose is idempotent and cannot revive pending work.

## Integration boundary

`STOREFRONT_INTEGRATION.md` identifies the exact leader-owned files and adapter steps for the classic storefront and the one-Worker public bundle. It does not tell the leader to copy Agent C code into shared authority modules. The leader must build/bundle a browser entry, register the scoped CSS through the existing offline public-style pipeline, add only the reviewed route/navigation adapters, and run native browser/CSP/accessibility acceptance before exposure. No such integration is performed here.

## Evidence boundary

Tests use synthetic fixtures only. JSDOM proves synthetic DOM behavior; the central native-browser suites cover existing storefront/checkout/package flows, not an integrated Agent C mount. Two local reviews are recorded. Integrated Agent C real-browser, physical-device, assistive-technology, hosted-CSP, and real-data acceptance remain open. Formal audit, real final product population, deployment, and launch remain separate leader/owner gates.


## Leader-corrected lifecycle/result additions

All four mounts share exclusive root ownership and staged render generations. Old controls cannot regain callback authority by being reattached after redraw/disposal. Failed preparation leaves the previous component intact; failed initial mounts release ownership. Composite preparation validates both detached children before replacing live content. Collection update/back rejection retains prior language/catalogue/selection. Callbacks may dispose their component without its continuation reviving it.

Links are resolved against `document.URL` (not mutable `baseURI`) and emitted as canonical absolute same-origin URLs. The recommendation renderer reuses the ranking owner to check score/reason/order/exclusion consistency with validated context. Sparse-array scans reject oversized inputs before per-index traversal. Language, availability summary and product cards are shared within C; existing safe DOM action primitives remain reused. Disclosure closes when focus leaves without stealing it; composite back can focus the persistent trigger. Scoped long-text wrapping is native-browser checked against viewport bounds.

The leader now has isolated real Chromium component evidence under strict fixture CSP, desktop English/narrow Arabic and zero observed unexpected network/storage/CSP errors. This does not close integrated route, physical-phone, screen-reader, real-data or hosted-policy acceptance.
