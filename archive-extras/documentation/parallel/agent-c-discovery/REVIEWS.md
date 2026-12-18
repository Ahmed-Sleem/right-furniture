> Leader correction (2026-11-29): this is preserved worker evidence/draft, not the final acceptance or current publication state. Actual published C head `029fd02cadf34ea680100690deb643e898dc3d38` was subsequently retrieved and corrected on the leader. Read [leader acceptance](../leader-integration/AGENT_C_ACCEPTANCE.md) for defects, final tests/faults/two reviews and limits. C remains hidden/unmounted. Historical dates and original worker results below are not the leader review date/proof; wiring proposals require separate leader review and runtime gates.

# Agent C local reviews

Date: 2026-12-17. These are two distinct local code reviews of the hidden synthetic implementation. They are **not** a formal launch audit, independent external approval, real-device/assistive-technology acceptance, or authorization to populate products/deploy.

## Review 1 — discovery, privacy, availability, and authority

Scope inspected: `types.ts`, `validation.ts`, `recommendations.ts`, `recommendation-view.ts`, the synthetic fixtures, and the recommendation/boundary tests. The existing catalogue, cart, checkout, and workflow owners were traced without editing them.

Findings and corrections:

1. The neutral fallback call had an incomplete excluded-set refresh; it now excludes current and cart products consistently.
2. The renderer initially trusted caller-supplied availability, reason codes, and context projections. It now validates exact fields, rejects duplicate/unknown products and reasons, checks mode/item consistency, derives availability from the validated snapshot, and preserves a validated context summary.
3. Category identity and shared-category rationale could disagree. Validation now requires consistent category labels and checks every member against the basis. Shared-room-tag rationale was added with the same every-member proof, and duplicate underlying rationale is rejected.
4. Malformed cart lines now produce a specific invalid-cart-line issue instead of leaking a generic context failure. Session updates remain atomic, bounded, resettable, and disposable.
5. Input ordering was checked: scores and neutral results use deterministic code-unit ID ordering and do not depend on catalogue/collection array order. No clock, randomness, network, account, analytics, or persistent profile is used.
6. The source boundary review found no storage, network, HTML sink, server/database import, or top-level mount in the Agent C production graph. The structural test is labelled as structural evidence, not a substitute for behavior tests.
7. A final runtime-boundary pass added sparse-array rejection for snapshots, variants, tags, cart lines, collection membership/basis, and renderer result lists. Runtime `null` limit/language values no longer become defaults. Focused tests passed, and the final 30-case fault harness subsequently verified every case against the restored final bytes.

Residual limits: real catalogue mapping, real availability, real bilingual wording, and purchase/checkout integration remain leader/owner work. Synthetic fixtures prove library behavior only.

## Review 2 — collections, accessibility, lifecycle, and integration

Scope inspected: `collection-shared.ts`, `collections-menu.ts`, `collection-view.ts`, `collections-browser.ts`, `view-utils.ts`, scoped CSS, collection/browser tests, and the actual public script/style build registries.

Findings and corrections:

1. The Collections panel is now a semantic `<nav>` disclosure with ordinary links/lists, not a fake ARIA menu. Arrow keys, Home/End, Escape, outside click, and focus return are covered.
2. Menu updates now construct and validate links before clearing the old view, so an unsafe adapter cannot leave a partially updated menu. Modified browser clicks are not intercepted.
3. Collection-list callbacks now receive a still-connected source element before detail content replaces the list. Invalid collection IDs fail closed; unknown valid IDs show an honest unavailable state.
4. Unavailable members remain listed with no action; unknown availability remains distinct. No bulk-add, bundle, price override, substitution, or new order type exists.
5. Status regions, heading focus styling, language/direction updates, safe same-origin links, and idempotent disposal were checked. Scoped CSS uses existing tokens and has no URL/import/font dependency.
6. The integration review confirmed that the classic storefront's private lexical catalogue/cart/router bindings cannot be accessed directly by a separate bundle. `STOREFRONT_INTEGRATION.md` therefore requires a narrow leader-owned adapter in the owner scope and explicit public script/style registry changes.

Residual limits: JSDOM tests do not prove real Chromium, physical-device, screen-reader, hosted CSP, or router behavior. The leader must perform native browser/accessibility acceptance and independent integration review before exposure.

## Review disposition

- Discovery/privacy/authority review: corrections applied and focused tests rerun green.
- Accessibility/lifecycle/integration review: corrections applied and focused tests rerun green.
- Deliberate-fault evidence: see `FAULT_EVIDENCE.md`; 30 intended fault cases produced the intended test's `ERR_ASSERTION`, exact original bytes were restored and hash-checked, and each relevant test file reran green.
- Formal audit, real final-product population, deployment, and launch remain separate gates.
