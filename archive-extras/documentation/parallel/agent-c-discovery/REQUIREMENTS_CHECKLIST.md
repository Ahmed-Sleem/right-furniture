# Agent C discovery — atomic requirements checklist

Status: hidden implementation/local-synthetic checkpoint, 2026-12-17. All local C01–C09 items are complete and supported by code/tests/reviews. This is not evidence of storefront activation, real products, independent/formal audit, deployment, or launch; integrated Agent C browser/device/assistive-technology acceptance remains open.

## A. Discovery engine

- [x] A01 Provide a browser-safe TypeScript recommendation library with no server, database, account, analytics, or third-party dependency.
- [x] A02 Accept a validated catalogue snapshot containing stable product IDs, bounded bilingual product text, supported English/Arabic tags, variants with explicit availability states, and collection relationships.
- [x] A03 Reject duplicate/unsafe product, variant, category, tag, collection, and member identities at the boundary; reject missing members and accidental unpublished/unknown members rather than substituting another product.
- [x] A04 Keep current product, category, room-tag, and cart context only in a disposable in-memory session; never persist it or create a returning-person/profile claim.
- [x] A05 Bound catalogue, tags, context, cart lines, result count, reasons, and scoring work; reset and dispose release all session references.
- [x] A06 Validate context input honestly: invalid/empty/sparse context produces a labelled neutral or unavailable fallback, never fabricated personalization or sensitive inference.
- [x] A07 Rank eligible existing products deterministically using only supported category, room/tag, current-product, cart, and curated-collection relationships; use stable code-unit ID tie-breaking and no randomness, clock, or network.
- [x] A08 Exclude the current product and products already in the cart; exclude explicitly unavailable products, retain unknown availability as unknown, and never turn a tag into physical compatibility, stock, price, or purchase authority.
- [x] A09 Return bounded human-readable reason codes/projections suitable for English/Arabic presentation without interpreting text as HTML.
- [x] A10 Provide an accessible recommendation-list component with safe text rendering, keyboard-operable detail callbacks, localized empty/unavailable states, and clean update/dispose behavior.

## B. Curated collections

- [x] B01 Provide a browser-safe TypeScript Collections menu with stable collection IDs and bilingual titles/descriptions.
- [x] B02 Validate every collection member against the same catalogue snapshot; reject duplicate/dangling/empty membership definitions and inconsistent shared-data rationale.
- [x] B03 Generate a brief rationale from verified shared tags, shared category, or supported room tags; do not infer fit, dimensions, assembly, stock, discounts, bundles, or production compatibility from tags.
- [x] B04 Provide collection-detail and collection-list views that preserve individual product identity and individual purchase authority; provide no bulk-add, compulsory bundle, price override, or new order type.
- [x] B05 Render unavailable members honestly with no action or a safe detail-only action as appropriate; never silently substitute another member or hide a broken membership behind a fake success.
- [x] B06 Provide stable same-document deep-link/callback adapters and back callbacks without taking ownership of the storefront router; reject unsafe/unrelated link targets.
- [x] B07 Use semantic navigation/disclosure/list semantics, visible keyboard focus, Escape/outside-click handling, logical focus return, screen-reader status text, and no incomplete ARIA menu/listbox pattern.
- [x] B08 Support English/Arabic and LTR/RTL through language/direction attributes on each rendered region; use existing design tokens and scoped CSS only.
- [x] B09 Make mount, update, and dispose idempotent and listener-safe; no global storefront listener, route, cart writer, storage API, or network call is installed by importing a module.

## C. Assets, tests, and handoff

- [x] C01 Keep every implementation file inside the three exclusive Agent C paths; do not edit shared modules, runtime generated files, package manifests, configuration, workflows, or other agents' work. Final file-level review passed: 29 new Agent C files, 0 tracked modifications, and 0 out-of-scope files.
- [x] C02 Add scoped presentation CSS using existing tokens and no new theme, font, image, network URL, or dependency.
- [x] C03 Test actual production exports, including validators, deterministic scoring/ties, context bounds/reset/dispose, collection validation/rationale, safe unavailable members, links/back callbacks, DOM text safety, keyboard/focus, bilingual direction, and lifecycle cleanup.
- [x] C04 For every new behavioral check or guarded behavior, observe an intended assertion failure after a deliberate mutation, restore exact original bytes, rerun green, and record the evidence; import/compile errors do not count. Thirty cases are recorded in `FAULT_EVIDENCE.md`; three are labelled structural.
- [x] C05 Run focused tests, TypeScript checks, relevant existing regression suites, build/audit/central verification where feasible, and a credential/scope diff review; report any unrun real-browser or hosted acceptance explicitly. Focused 25/25, regressions 32/32, full backend 521/521, TypeScript/build/audit, central exit 0, and final scope/credential review passed. Integrated Agent C real-browser/device/assistive-technology/hosted acceptance remains unperformed and is reported in `HANDOFF.md`.
- [x] C06 Record two distinct local reviews (discovery/privacy/authority and accessibility/lifecycle/integration), not a formal launch audit or independent external approval.
- [x] C07 Write an exact storefront integration guide, final-product population validation checklist, HANDOFF.md, and draft updates for all four permanent records under the documentation directory only. Guides, handoff, and all five draft record/map updates exist; permanent records were not edited.
- [x] C08 Leave recommendations and Collections unmounted and hidden; do not populate real final products, activate either feature, deploy, migrate, provision, write secrets, send real provider messages, or perform real customer/provider transactions.
- [x] C09 Preserve the leader-owned integration sequence: runtime/database/authentication gates and independent review precede leader integration; owner tests/fixes precede explicitly authorized formal audit; real final products follow that audit, then delta/full regression and separate launch approval.
