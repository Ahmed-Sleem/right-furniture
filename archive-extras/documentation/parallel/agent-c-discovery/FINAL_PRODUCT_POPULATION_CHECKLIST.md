# Final-product population validation checklist — Agent C handoff

**Current owner clarification — Chunk65:** Collections are simply owner-supplied item groups (perhaps four, not a fixed count), attractively presented using the existing design language. No collection-management feature, inferred compatibility or mandatory coordination rationale. The [canonical discovery plan](../../PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md) supersedes any richer draft collection requirement below; reconcile hidden C schema/content and tests before exposure after runtime gates. Do not invent owner groups or request final catalogue content now.

Status: **future owner/leader checklist; not executed**. Synthetic `alpha-*`, `beta-*`, and similar fixture records in the Agent C tests are test data only. They are not storefront products and must not be promoted into the real catalogue.

## Gate zero — authorization and provenance

- [ ] The leader has completed the runtime/database/authentication gates and the required independent review.
- [ ] Owner tests and fixes for the integrated hidden components are complete.
- [ ] The explicitly authorized formal audit has been completed; this Agent C handoff is not that audit.
- [ ] The owner has approved the exact real products, variants, bilingual copy, collections, and availability source and has recorded provenance.
- [ ] No real final product is populated before the preceding approvals. No deployment or launch approval is inferred.

## Real snapshot preparation

- [ ] Build the snapshot only from the approved display/catalogue owner projection; do not copy synthetic fixture IDs or invent missing facts.
- [ ] Confirm every real product has a stable safe ID and a unique identity within the snapshot.
- [ ] Confirm product and category names/descriptions have owner-approved English and Arabic text, bounded plain text, and reviewed wording.
- [ ] Confirm every product has at least one real variant with a stable ID and an explicit `available`, `unavailable`, or `unknown` state. Missing variant/availability data must not be silently converted to `available`.
- [ ] Confirm supported English/Arabic tags come from the approved tag owner; do not infer physical compatibility, dimensions, assembly, price, stock, discounts, bundles, or production fit from a tag.
- [ ] Confirm category IDs and localized category labels are consistent across products.
- [ ] Map only approved collection handles and member IDs. Reject dangling, duplicate, empty, unsafe, or unpublished/unknown members instead of substituting another product.
- [ ] Give every collection a non-empty verified `basis`: shared tag, shared room tag, or shared category. Every basis entry must be supported by every listed member and must not duplicate the same underlying rationale.
- [ ] Review owner-supplied natural-language collection descriptions separately from machine-checkable `basis` validation.
- [ ] Run `validateCatalogueSnapshot` on the exact real snapshot and retain the validation result/provenance.
- [ ] Diff the real snapshot against the approved owner projection; investigate every added, removed, renamed, reordered, or availability-changed record.

## Negative and boundary validation before exposure

- [ ] Test duplicate product/variant/collection/member IDs, dangling members, inconsistent category labels, and unsupported/duplicate rationale with real-shape negative fixtures.
- [ ] Test invalid current product/category/room/cart context, more than 30 cart lines, duplicate cart lines, and unknown variants; confirm atomic session updates and honest fallbacks.
- [ ] Test current-product/cart exclusion, explicit unavailable exclusion, unknown availability retention, deterministic ties, result bounds, and empty/exhausted states.
- [ ] Test unavailable and all-unavailable collection members: identities remain visible, no silent substitution occurs, and no purchase action is invented.
- [ ] Test markup-like text, unsafe IDs, unsafe/unrelated links, and malformed result projections; confirm text is not interpreted as HTML and fails closed.
- [ ] Test English/Arabic and LTR/RTL, keyboard arrows/Home/End/Escape/outside click, focus return, deep-link/back callbacks, update/dispose, and listener cleanup in the actual integrated browser.
- [ ] Confirm the components make no storage, network, analytics, account, cart-write, or provider calls and install no automatic storefront mount.

## Integrated review and release gates

- [ ] Run focused Agent C tests and relevant existing catalogue/cart/public/browser/central suites against the exact integrated tree.
- [ ] Run TypeScript, build/Worker dry-run, audit, credential/scope diff review, and native browser/CSP/accessibility checks.
- [ ] Complete real desktop/phone and assistive-technology review, or record the exact unperformed limitation and keep exposure blocked.
- [ ] Obtain independent review of the integrated adapter and final real-data snapshot; do not treat the two local Agent C reviews as independent approval.
- [ ] Complete the explicitly authorized formal audit after owner tests/fixes.
- [ ] Only then populate/approve real final products and repeat the complete snapshot validation checklist.
- [ ] Run delta and full regression after real population.
- [ ] Obtain a separate launch approval before deployment or public exposure.

## Current Agent C boundary

No item in this checklist authorizes the Agent C change itself to populate real products. The current deliverable is hidden, independently testable source, synthetic tests, documentation, and local reviews only.
