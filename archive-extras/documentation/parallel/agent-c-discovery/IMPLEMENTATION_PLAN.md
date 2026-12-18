# Agent C implementation and verification plan

Status: hidden implementation and local verification checkpoint, 2026-12-17. Work remained sequential within the current branch. Leader integration, real-data population, formal audit, deployment, and launch remain separate gates.

## Reading and owner trace completed before coding

Read in full or in the explicitly recorded relevant ranges: the product-discovery/final-catalogue plan, agent rules (including implementation, testing, production, security, UI, and session requirements), failure-avoidance playbook (requirement mapping, mutation evidence, receipt, and review rules), Cloudflare/GitHub-only target and phase gates, Telegram plan boundaries, current sections/tails of the four permanent records, and repository-map current ownership sections. The earlier repository inventory was truncated; this is not a claim to have read every historical file.

Actual owners traced:

- `runtime/assets/product-catalog.js`: seven current display products, stable IDs, categories, variant prices/IDs, and existing collection handles.
- `runtime/assets/product-details.js` and `runtime/assets/models/catalog.js`: detail and variant/model ownership; not a recommendation authority.
- `runtime/assets/product-tags.json`: supported English/Arabic search tags.
- `archive-extras/frontend/scripts/storefront.js`: current category/collection filtering, menu callbacks, room/category context, cart actions, product detail callbacks, and router synchronization. Its legacy HTML-string rendering and private card functions are not copied.
- `archive-extras/frontend/styles/`: existing tokens and scoped public styles.
- `archive-extras/backend/src/browser/dom.ts`: safe native text/button/focus primitives reused without modification.
- `archive-extras/backend/src/workflows/l3-catalog.ts`, `p5-catalog.ts`, `p5-validation.ts`, and `p5-repository.ts`: server catalogue/price/variant/cart/order authority; Agent C does not replace them.
- `archive-extras/backend/src/checkout/{storefront,cart,persistent-cart}.ts`: existing cart handoff/storage owner; Agent C does not mount or mutate it.
- Existing navigation/search/product-details/checkout, L3/L6, public asset, and native browser tests: regression and integration evidence boundaries.

## Sequence

1. Write this atomic checklist and contract/plan (done at this checkpoint).
2. Add pure types/validators and the bounded recommendation engine/session under the exclusive production directory.
3. Add safe native-DOM recommendation and collection components plus scoped token-based CSS under the exclusive production directory.
4. Add actual-export tests with synthetic bilingual fixtures under the exclusive test paths. Include adversarial invalid input, unavailable members, unsafe links, XSS-like text, keyboard/focus, direction, update/dispose, and source-boundary checks.
5. Run focused tests and TypeScript. For each new guarded behavior, use an exact-byte mutation harness: mutate one production token, observe the intended behavioral assertion failure (not an import/compile failure), restore the original bytes, and rerun green. Keep the harness/log outside Git or in the documentation evidence directory without generated artifacts.
6. Run relevant existing backend/frontend/public/browser/central checks that are feasible at the current checkpoint. Do not substitute old baseline results for new results.
7. Perform review 1 (deterministic discovery, privacy, availability, catalogue/checkout authority) and review 2 (collection semantics, accessibility, bilingual/RTL, links, lifecycle, integration boundaries). Record findings and corrections honestly; these are local reviews, not formal audit/independent approval.
8. Write `STOREFRONT_INTEGRATION.md`, `FINAL_PRODUCT_POPULATION_CHECKLIST.md`, `HANDOFF.md`, `REVIEWS.md`, and draft updates for `AUDIT_AND_TODO.md`, `IMPLEMENTATION_LOG.md`, `CHANGELOG.md`, and `NEXT_SESSIONS_ROADMAP.md` in this documentation directory. Also draft a repository-map entry. Do not edit the permanent records themselves.
9. Re-read the original request and checklist line by line, inspect the final diff/scope and credential scan, and report exactly what was and was not verified.

## Deliberate-fault categories

At minimum: scoring/tie/exclusion, room/tag normalization, context bound/reset/dispose, invalid IDs/duplicates/dangling members, unsupported rationale basis, unavailable/unknown member rendering, unsafe link rejection, text-as-HTML prevention, keyboard/focus/escape, language/direction, stale update/dispose, and prohibited storage/network/global-mount source boundaries. Each fault must produce a meaningful test assertion failure before restoration; structural source checks are labelled as structural and are not a substitute for behavior tests.

## Explicit non-goals

No live storefront wiring, real final product population, second catalogue, price/variant/stock/checkout authority, physical compatibility inference, compulsory bundle, discount, new order type, automatic bulk-add, silent substitution, persistent tracking, account/profile, sensitive inference, third-party recommendation call, provisioning, deployment, migration, secret/security write, real Telegram send, real customer/provider transaction, formal audit, or launch approval.

## Implementation checkpoint

Steps 1–9 are implemented locally: production modules, synthetic actual-export tests, scoped CSS, 30 exact-restore fault cases, two local reviews, integration/population guides, `HANDOFF.md`, and draft permanent-record updates exist. Final focused tests passed 25/25, existing regressions passed 32/32, the full backend suite passed 521/521, TypeScript/build/dry-run/audit passed, and the central verifier exited 0 (public 1/1, checkout 11/11, package 3/3). Final file-level scope/credential review passed: 29 new Agent C files, 0 tracked modifications, 0 out-of-scope files, 0 credential-pattern findings, and 0 exact top-level display-product-ID hits. Steps requiring leader integration, real final products, formal audit, deployment, or launch are not marked complete.
