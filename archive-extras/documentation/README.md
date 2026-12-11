# RIGHT FURNITURE documentation

- Historical GitHub Pages publication: https://ahmed-sleem.github.io/right-furniture/
- [General SEO readiness playbook — reusable for any website](GENERAL_SEO_READINESS_PLAYBOOK.md)
- [RIGHT FURNITURE SEO readiness and production launch guide](SEO_READINESS_AND_LAUNCH_GUIDE.md)
- [Cloudflare Pages staging runbook](CLOUDFLARE_PAGES_STAGING_RUNBOOK.md)
- [Egyptian payment-provider comparison and decision record](PAYMENT_PROVIDER_COMPARISON_AND_DECISION.md)
- [Complete application, payment, operations, and launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md)
- [Living repository map](REPOSITORY_MAP.md)
- [Backend owner decisions and launch-evidence ledger](backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md)
- [Backend delivery/launch checklist](backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md)

## Current execution status

[`COMPLETE_APPLICATION_LAUNCH_PLAN.md`](COMPLETE_APPLICATION_LAUNCH_PLAN.md) v1.1 is the current L0–L11 execution roadmap. L0–L2 are complete as local/test-only work. L3 adds the repository-local seven-product/eleven-variant catalogue candidate and generalized synthetic COD/InstaPay order-attempt factory; card remains disabled, and owner production-catalogue approval is still P0b. The published `runtime/` remains a static, disconnected catalogue/cart-review site. The default Worker has no business dependencies: it retains safe health, returns a generic unavailable response for known P3–P6 paths, and has no P7/P8 route. A complete synthetic P3–P6 bundle is test-only and is not deployment, a public workflow, a customer record, or payment activation. L4 chunks1–4 now implement internal code allocation, atomic initial instructions/capability, idempotent proof retry and an explicitly injected synthetic bounded HTTP receipt/upload bundle. Staff queue/exact-code/state search/detail, P8 models and full fake storyboard are still open; see map §3.10. The complete InstaPay target flow remains: server-issued unique transfer-note code, customer proof image, protected staff external exact-code-and-amount match, then explicit paid confirmation. No Cloudflare, provider, database, storage, account, public-write, payment, or deployment action is authorized until the owning L-phase and P0b evidence gate pass.

**L4 in progress:** its first local/test chunk persists one random, collision-bounded, immutable internal transfer code per new InstaPay attempt. No code-bearing customer receipt, upload endpoint, review queue, recipient configuration or production activation is provided by that chunk. See [repository map §3.7](REPOSITORY_MAP.md#37-l4-manual-transfer-authoritygap-matrix--first-chunk-implemented).

**L4 chunk 2:** an explicitly injected synthetic library continuation now snapshots transfer instructions, initializes/signs the original upload claims atomically and reconstructs eligible retries without renewal. Expired/consumed attempts require support; existing HTTP responses and runtime remain code/capability-free. Multipart abuse controls, public projection, staff queue/search and full L4 completion remain pending; see repository map §3.8.
