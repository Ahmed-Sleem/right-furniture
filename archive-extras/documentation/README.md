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

[`COMPLETE_APPLICATION_LAUNCH_PLAN.md`](COMPLETE_APPLICATION_LAUNCH_PLAN.md) v1.1 is the current L0–L11 execution roadmap. L0–L2 are complete as local/test-only work. L3/L4 have synthetic catalogue/order/manual InstaPay code, original receipt/upload and protected reconciliation authority. L5 implements the opt-in protected staff workspace (orders, customers, bounded analytics, InstaPay proof/external-code+amount decisions) with composed and Chromium tests. Human/device/AT/bfcache and operational acceptance remain open, not claimed by those tests.

**Now: L6 chunk6, immutable public styles/self-hosted fonts.** Native delivery/quote/contact/COD/InstaPay/proof and explicit original-intent recovery forms now use the real controller, shared browser-safe DOM/EGP/schema primitives, an injected verification-widget port and strict resolved-cart identities. Composed synthetic form actions prove orders/proof review and same-file loss recovery. The explicit Turnstile API adapter now binds order/proof/recovery purposes separately, consumes a bounded provider token once and retires callback epochs on reset/teardown; no provider script/sitekey binding or live CAPTCHA is activated. Public CSS and pinned licensed local fonts now deploy as checked-in immutable assets, with raw integrity guards, preserved existing CSS semantics and real desktop/narrow/blocked-font static-browser smoke. The staged style-element/font CSP exists only in the test fixture, not deployed/full CSP. Public storefront mounting/cart write-back, production widget wiring, executable script/handler/style-attribute extraction/full CSP and complete customer browser flow remain unfinished. The owner directed us to continue building and defer human tests/reviews to [one pending checklist](OWNER_REVIEW_CHECKLIST.md). No further per-chunk approval is needed for ordinary COD ordering or staff-checked InstaPay. Calls and fulfilment remain staff work; proof upload alone never confirms payment or advances an order.

The published `runtime/` is still a static catalogue/cart-review site with disabled checkout and zero-record public dashboard shell. The default Worker returns a generic unavailable response for known P3–P6 paths and mounts no checkout or operational staff capability. Code-only evidence is not a live website/backend/payment deployment. Actual Cloudflare/private hosts/Access/Worker/database/private storage, approved recipient/operating policies and P0b remain release gates. Paymob comes last. Final obsolete product-copy cleanup and measured efficiency, then the full-project audit plan/map and part-by-part audit, follow implementation. [The living map](REPOSITORY_MAP.md) records current boundaries and evidence; no speculative performance or completion claim replaces them.
