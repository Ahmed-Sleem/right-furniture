# Product discovery and final catalogue — owner-requested scope

Status: hidden C source independently reviewed/corrected on the leader; integration and exposure remain OPEN. This document adds scope; it does not replace the Telegram/no-card completion plan or authorize cloud/deployment/security writes.

## Approved outcomes and sequence

1. Continue the existing selected runtime, D1 business-data/auth, Telegram receipt/no-file dashboard and backup/restore work first. Do not skip those gates to build unrelated shopping features.
2. Implement and verify simple user-based recommendations and curated collections BEFORE final owner testing. Reuse the existing product catalogue, cards, menus, routes, cart, bilingual copy and design tokens. No placeholder menu, empty fake collection, incompatible alternative purchase path or duplicated pricing authority.
3. Owner tests the complete experience, supplies notes, then fixes are verified. Formal audit starts ONLY after explicit authorization.
4. Add the real final products near the end, AFTER owner testing, fixes and the explicitly authorized audit. Product population is followed by delta review and full regression checks, including recommendations/collections, before separate final custom-domain launch approval. This is not an excuse to test only an empty catalogue: synthetic/non-live catalogue fixtures support development without inventing actual products.

## Simple user-based recommendations

GAP-PRODUCT-RECOMMENDATIONS — OPEN. A lightweight, deterministic recommendation system, not an AI service, new paid provider or collaborative-filtering infrastructure. Rank eligible existing catalogue products using the visitor's explicit current browsing/product/cart context (for example room, category, finish/style tags and curated compatibility). Keep displayed results relevant to that visitor, not a random list presented as personalization.

Default scope is anonymous, session-local preferences; NO customer accounts, persistent identifiers, cross-device tracking or server-side behavioural profiles are introduced by this request. Persistent browser storage or additional analytics needs a deliberate privacy decision first; staff-triggered analytics preference remains unchanged. No sensitive inference, contact/order/receipt data, private staff information or third-party tracking. Explain recommendations in simple terms, allow a neutral fallback when context is absent, and never falsely claim knowledge of a returning person.

Acceptance: deterministic stable ties; valid/deduplicated product IDs; exclude the current product and inappropriate cart duplicates where relevant; honour existing catalogue availability and variant rules; safe finite fallback for sparse/empty context; no invented stock or compatibility. Prices and purchase validation remain authoritative in existing catalogue/checkout owners, not in recommendation scores. Bound candidates/results/context so no unbounded history accumulates. Verify English/Arabic, keyboard, mobile and desktop flows, no-layout/checkout regressions, and no new tracking/network provider dependency. Exact scoring weights and optional dismiss/reset interaction are implementation decisions to document/test, not owner-supplied business facts.

## Collections menu and coordinated product groups

GAP-PRODUCT-COLLECTIONS — OPEN. Add an accessible Collections menu whose entries open curated groups of products that work well together. Each collection has a stable ID, bilingual name/description, valid member product IDs and a brief honest coordination rationale (room/function, finish, style, dimensions as actually supported by product data). Reuse existing product presentation and navigation. Do not automatically claim physical fit from a matching tag or inferred dimension.

Collections are separate from single-category navigation: one coordinated collection can include several types of product. Products may belong to multiple collections and remain individually purchasable. No compulsory bundle, bundle discount, new order type, bulk-add-cart shortcut or price override is implied. Preserve existing cart quantity, option, availability, pricing and server validation for each product.

Acceptance: no dangling/duplicate member IDs, no accidental unpublished items, no empty/broken menu entries, safe unavailable-member treatment with no silent substitute, valid deep links/back navigation, shared catalogue identity, accessible keyboard/focus/mobile behavior, RTL/LTR and no duplication of component/token/business owners. Final catalogue population must revalidate all memberships and displayed coordination claims with the owner.

## Final product population and release gate

GAP-FINAL-PRODUCT-POPULATION — OPEN. Owner supplies/approves real product identities, names, descriptions, prices, variants, dimensions, materials, photos and any 3D/AR assets before publication. Do not invent business facts, availability or compatibility, and do not ask for this content during unfinished runtime work. Populate the same catalogue source consumed by storefront, checkout and server validation; preserve historical order snapshots.

At the end: validate asset provenance/paths/size/performance, bilingual text, price/variant/cart/server parity, search/category/collections/recommendations and mobile/desktop/keyboard purchase journeys. Re-run the full regression suite and review changes since the authorized audit; material changes may require additional explicitly scoped audit work. COD + manual InstaPay only at launch, Paymob remains FUTURE ONLY. No universal tool-free/self-assembly claims, retain bed-specific approved copy and 1-year warranty. Phone-only customer support, two separate free public/staff origins, Cloudflare + GitHub/$0/NO payment method, Telegram narrow notification exception, 22 pending owner checks and separate domain launch approval remain unchanged.


## Chunk54 hidden-source checkpoint — not exposure

Actual C head `029fd02cadf34ea680100690deb643e898dc3d38` retrieved (29 additions only) and original 25 tests/TypeScript independently reproduced on leader `3ac0cc5`. Leader corrected origin/base handling, stale-control/root ownership, failed-update/composite atomicity, ranking projection integrity, focus/disposal and array preflight; consolidated card/availability/language helpers and fixed long-name viewport overflow discovered in a real Chromium component fixture. Final focused 39 tests (25 original + 13 leader regressions + 1 native browser) pass; 35 deliberate assertion faults/exact restoration. [Leader acceptance](parallel/leader-integration/AGENT_C_ACCEPTANCE.md) owns detailed provenance, two ordinary reviews, final combined proof and remaining limits. No active catalogue/route/menu/entry/registry changes or real products. Both discovery gaps remain OPEN until actual integrated browser/physical-device/deep-link/catalogue acceptance after selected runtime gates. Owner tests/fixes/explicit audit/late final products/delta and full regression/separate launch order remains unchanged.
