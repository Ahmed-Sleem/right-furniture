# DRAFT update — REPOSITORY_MAP.md (not applied)

Target: `archive-extras/documentation/REPOSITORY_MAP.md`  
Insertion: add a new numbered subsection after current §3.73. The permanent map was not edited in this change.

## Proposed text

### 3.74 Agent C hidden discovery components — local synthetic source, not active storefront wiring

- `backend/src/parallel/agent-c-discovery/` contains the hidden browser-safe TypeScript contracts, strict snapshot/context/result validators, deterministic recommendation engine/disposable session, safe recommendation renderer, collection shared/menu/detail/browser views, barrel export, and scoped `assets/agent-c-discovery.css`. It is explicitly imported only by tests at this checkpoint; no runtime HTML, active Worker composition, route, cart writer, or server catalogue owner imports it.
- `backend/test/parallel-agent-c-recommendations.test.ts`, `parallel-agent-c-collections.test.ts`, `parallel-agent-c-boundaries.test.ts`, and `test/parallel-agent-c/fixtures.ts` contain synthetic bilingual fixtures and actual-export behavioral/structural tests. They are not real final-product data.
- `documentation/parallel/agent-c-discovery/` contains the atomic checklist, proposed/implemented contract, plan, reading coverage, local reviews, deliberate-fault evidence, leader-only storefront integration guide, final-product population checklist, handoff, and draft permanent-record/repository-map updates.
- Existing authority remains unchanged: `runtime/assets/` display catalogue/models/tags, classic `archive-extras/frontend/scripts/storefront.js` routing/UI, persistent cart/checkout owners, and P5/L3 server catalogue/price/variant/order validation. Agent C is not a second catalogue, stock/price authority, purchase flow, persistence layer, or router.
- Local synthetic tests/reviews do not prove real browser/device/hosted acceptance, independent integration approval, formal audit, real final-product population, deployment, or launch. The leader must preserve the runtime/database/authentication/independent-review/owner-test/audit/regression/launch sequence in `HANDOFF.md`.
