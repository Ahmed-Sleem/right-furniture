# RIGHT FURNITURE — Cloudflare + GitHub only, no-card completion plan

**Chunk50 continuation checkpoint:** [Telegram plan current checkpoint](TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk50-current-checkpoint--continued-branch-recovery-owner-product-scope-hidden-workflow-session-composition) restores previously published phases20–49 omitted from the continued base, records owner recommendations/collections/final-products scope, and adds a hidden shared request-owned workflow session +receipt Siteverify signal propagation. No active D1 business/GitHub auth/runtime/UI/deployment completion claim; current source still requires deliberate selected-platform port.

**Current continuation / owner-added scope:** [Product discovery and final catalogue plan](PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md) tracks simple visitor-context recommendations and a Collections menu of coordinated product groups. Implement/test these before final owner testing; populate real products near the end after owner tests→fixes→explicitly authorized audit, then delta review/full regression→separate domain launch. No customer accounts/persistent tracking/paid provider or premature product-entry task implied. Existing runtime/D1/auth/Telegram/no-file/Free/restore gates retain priority. These additions are PLANNED, not implemented.

**Chunk39 implementation checkpoint:** [Telegram plan](TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md) now includes actual T1a backend code: shared sender/formatter, metadata-only durable PG ledger and opt-in order-event capture. Full receipt relay, payment-state replacement, customer retry UI, dashboard-without-file, selected D1/auth profile and runtime setup remain OPEN. Existing app is not activated or migrated; do not claim Telegram feature ready to test.

## Current chunk38 decision — Telegram group notifications and receipt forwarding

[TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md](TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md) is the latest scoped authority: owner approves Telegram as the notification/receipt exception to Cloudflare+GitHub-only hosting/source; use the existing team GROUP. Full business order details/codes + supplied file go to Telegram, dashboard retains details/manual paid actions but NO image/file/viewer/download. No permanent website image bytes or backend image-content inspection; bounded byte/time/order-authority/abuse controls remain. Customer waits for Telegram file AND required detail-part acknowledgements, not just an HTTP200/text send; failures/unknown results have bounded retry/status UX, with possible duplicates/reselection and no guaranteed file recovery without bytes. Delivery is NEVER paid; staff verify actual received funds.

GitHub Repository secrets BOT_TOKEN/CHAT_ID → separately approved deployment workflow → encrypted Cloudflare Worker secret bindings; not automatic Cloudflare access to GitHub, no GitHub Environment secrets or token in browser/build/logs. This is a PLAN update only, no runtime/workflow/provider/secret/deploy write. Chunk37 no-upload recommendation is NOT selected. Older D1/DO private-image-store, backend image-content checks, website proof viewer and image-backup tasks below describe the previous profile and are superseded for this TARGET only; prove dependency removal during implementation before retiring their source guards. Business DB/auth/backup/analytics/two-free-host/COD+InstaPay/future-Paymob/owner-test→fix→explicit-audit→lateproducts→finaldomain gates remain. Follow T0–T5 in the new plan, not the old selected-image-store experiment as next action.

**Chunk37 receipt-option research:** [INSTAPAY_RECEIPT_OPTIONS_RESEARCH.md](INSTAPAY_RECEIPT_OPTIONS_RESEARCH.md) compares no-upload, optional-upload and browser compression/cropping. Recommended simpler launch: NO receipt-image upload, ONLY if reliable staff received-transfer matching/dedup is proved and owner explicitly approves the scope change. “What if” is not consent: existing2MiB proof requirement/source/eligibility unchanged; do not disable guards, claim image blockers solved, or start DO port by inertia before this decision. Staff-triggered analytics is now explicitly preferred by owner; no polling/tracker. COD+InstaPay, two exact separate free hosts/same build, no-card and all remaining tests/audit/late-product/launch gates continue.

**Chunk36 current evidence/remaining-work overlay:** [FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md](FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md) records actual local workerd/D1/SQLiteDO receipt tests, analytics execution/cheaper-query evidence, every inherited remaining gap/decision/audit gate and additional products at the end. **Launch COD+InstaPay only; Paymob future-only, not a launch gate.** Source remains unmigrated; D1-only private receipt recommendation below is reopened, SQLiteDO is a candidate, actual hosted CPU/no-card/recovery remains unverified. Scope/evidence controls in that overlay take precedence; no deploy/provision/formal audit authorized.

**Version:** 1.1 (chunk36 scope/evidence revision) · **Reviewed:** 2026-11-29 · **Current architecture-planning authority.**
**Status:** researched TARGET, not implemented, provisioned, deployed, owner-tested or formally audited application. Current source still uses PostgreSQL/Hyperdrive/private R2/Access. A plan cannot change those dependencies by declaration.

## 1. Plain-English conclusion

**Research-date correction:** this review uses the session date2026-11-29. Prior proposal material dated later (including November30/December14 and January2027 provider excerpts) is not evidence of present availability; it is historical/unverified and excluded from this target. The superseded external-provider recommendation must not be treated as a verified current option.

Your constraints are now **Cloudflare and GitHub only; no payment and no payment method added.** This rejects my preceding Neon/Supabase/Access-onboarding recommendation. I should have made the distinction between an included allowance, a genuinely free plan and card-required onboarding more prominent. That recommendation was conditional, not implemented, but it is no longer the target.

The example has a good core: keep one small application/repository, reuse static assets, run tests/build before deployment, use native cryptography, batch database work and perform post-deploy checks. However, it is NOT evidence that this furniture shop will fit the same limits. Our existing private receipts, database invariants and staff access need a deliberate port.

**Recommended target: one application/repository; Cloudflare Workers Free + static assets + D1 Free records + Turnstile Free, with D1-chunk versus SQLiteDO private store decision reopened by chunk36; GitHub Free source/CI and proposed GitHub sign-in for approved staff. No Neon, Supabase, Hyperdrive, R2, Access onboarding or paid escape hatch.** This keeps customer ordering anonymous and staff-only data private. The browser does not connect directly to D1.

Recommended staging topology remains TWO named Worker deployments of the SAME application artifact, with distinct exact public/admin workers.dev hostnames. This preserves the existing origin-isolation requirement without buying a domain, and is not microservices. It still needs approval. The supplied “one hostname” design is inspiration, not an explicit instruction to weaken that boundary. If exactly one deployment/hostname is required, treat that as a separate security decision: same-origin cookies/CSP/CSRF are useful but do NOT reproduce public/admin origin isolation. Do not silently merge trust zones. One Worker application remains the code/composition owner either way; no independent API/dashboard/cron service.

**Feasibility verdict: plausible, conditional, NOT proven on Cloudflare Free.** Preserve all existing feature requirements, including the full 2 MiB receipt limit. Prove database atomicity, binary storage/restore and actual Worker CPU limits before claiming success. If evidence fails, stop and explain the exact conflict; no payment/card, unapproved external service or feature removal as a workaround. Finite free capacity can become unavailable when exhausted; “$0 forever, unlimited service” is not an honest guarantee.

No feature/security limit is reduced; no PWA/push/passkey feature is silently added. Paymob remains disabled and future-only, excluded from launch prerequisites.

## 2. Authority, decisions and what this task authorizes

This plan supersedes `ZERO_COST_DEPLOYMENT_PLAN.md` v1.0 for CURRENT provider/cost/auth/deployment execution. That file is historical research only; do not follow its external-provider or card-onboarding questions. The detailed business contract, complete L0–L11 plan, DEC01–13 and owner checklist continue to bind EXCEPT where the following explicitly proposed infrastructure changes would be approved and implemented. Current source/config are not already migrated.

| Decision | Status / consequence |
|---|---|
| D00 Cloudflare + GitHub only; $0; NO payment method; no paid fallback/trial | LOCKED by latest owner message. Never ask to add a card for Access/R2 or sign up for Neon/Supabase under this target. Verify no-card Free access in the intended account before any write; if a product asks for billing, STOP. |
| D01 Preserve all website, checkout, dashboard, private receipt and operational functionality | LOCKED. Detailed feature/code/test inventory in §5; no lowered file/cart limits, removed media/AR, fake payment, skipped auth, or discarded historical states to fit a quota. |
| D02 Replace PostgreSQL/Hyperdrive with D1 | RECOMMENDED TARGET, NOT IMPLEMENTED. Owner requested a researched revision, not blanket approval to rewrite source/provision. This changes an earlier locked stack and needs recorded implementation approval. Port repositories/invariants, not just SQL text. |
| D03 Private receipt store decision | REOPENED after chunk36 actual binding CPU evidence: D1 chunks NOT approved; private SQLiteDO candidate under evaluation, not implemented. Remaining paragraph describes prior D1 candidate only. Explicit exception to older “no proof bytes in database” architecture: private bytes in dedicated D1 tables, never in order/contact JSON, public assets or logs. Preserve privacy/CAS/fences/validation; require D1/CPU/backup evidence. |
| D04 GitHub sign-in for owner + two staff, with server-side sessions | PROPOSED replacement for card-required Access. Staff need their own free GitHub accounts; immutable account-ID allowlist, no shared login, no code/repository access granted. Owner approves usability/identities/session/recovery before implementation/activation. Not a fake Access assertion. |
| D05 Two free hostnames, identical artifact | PROPOSED to preserve existing exact separate-origin contract. One normal workers.dev URL cannot supply two distinct hosts. No temporary expiring version alias masquerading as durable admin destination. One-host alternative requires explicit risk review/approval, not a convenient default. |
| D06 No new PWA/push/billing/passkey/customer accounts | LOCKED existing scope. Do not copy the other app's features simply because its workflow mentions them. Existing web app remains browser-based/responsive; preserve all approved features. A separately requested future PWA must never cache private data or queue checkout/payment mutations offline. |
| D07 No custom domain now; existing future final-domain instruction retained | LOCKED until owner changes it. No purchase/DNS setup. No domain purchase is a deployment prerequisite. Future registration/renewal cost is NOT claimed free or authorized. |
| D08 Launch payment scope | LOCKED by latest owner: COD and manual InstaPay ONLY. Paymob is future-only, not implementation/onboarding/sandbox/credential/fee/launch prerequisite; dormant contracts/default-denial tests retained. No permanent destructive deletion or future integration authorized. |
| D09 Work sequence and permissions | Preparation → separately approved protected deployment → smoke/security → owner tests/notes → fixes/retests → explicitly authorized formal application audit → separately approved final launch/domain. This self-audit concerns planning/my recommendation, not resumption of the postponed formal application audit. Safe bounded metadata reads remain authorized; significant setup/deploy/migrate/security/secrets/delete writes require explicit confirmation. |

Keep one Cloudflare token `right-furniture-github`, Repository secrets only, never Environment secrets. The eventual GitHub OAuth client secret, session secrets and existing Turnstile/signing keys are application credentials, not extra Cloudflare deployment tokens; never reuse the Cloudflare token for staff login or expose it to the Worker/browser. No secret values in chat/source/logs. Do not switch the current Arena branch or merge/deploy merely to match the inspiration's main workflow.

## 3. Self-audit of the inspiration and my previous plan

| Claim / practice | Finding and corrected project decision |
|---|---|
| “One Worker serves the database” | Worker serves API; D1 is a separately bound Cloudflare database, not a file in a deployed asset or process memory. Provision/schema/restore still need evidence. |
| “Static asset hits don't count, ever” | False when routed Worker-first. Current `wrangler.jsonc` sets run_worker_first:true for all traffic. Direct eligible static hits avoid invocations, but handler-run requests consume allowance. Prove headers/host/private path/Range parity before changing this. |
| “No cold starts” | Do not promise zero startup/latency. Worker initialization, schema/database location, request processing and provider logins still cost time; test cold/warm paths. |
| “10 ms is plenty” | Not established for this app: 2 MiB image framing/hash/read/reassembly, D1 bindings/serialization, crypto, configuration, staff lists and repair may dominate CPU. Network waiting is distinct. Measure, do not lower validation. |
| “5 GB database” | Free has 5 GB TOTAL/account but only500 MB PER DATABASE. Orders, receipt bytes/chunks, indexes, audit, idempotency and sessions share our chosen DB budget. Not5 GB per DB. |
| “D1 batching is equivalent to existing transactions” | Batch is atomic when statements fail, but arbitrary JS SELECT→branch→write transactions are not supported. Existing withinTransaction uses BEGIN/COMMIT and PG-specific SQL. No fake no-op transaction shim. A guarded UPDATE affecting zero rows does NOT itself abort a batch. |
| “Migrations idempotent, so safe every deploy” | Migration tracking avoids reapplying completed files; CREATE TABLE IF NOT EXISTS can hide wrong schema, ALTER/partial compatibility still matters. Use reviewed immutable numbered/checksummed history, drift/compatibility tests and separately approved remote migrations; no blind DDL every push. |
| “test→build→migrate→deploy→health” | Keep tests/build/lock/smoke; add exact successful-CI SHA, reviewed plan, backup/compatibility, protected routes/security, rollback and unknown-result inspection. Health200 alone does not prove checkout/dashboard/privacy. Use manual approved dispatch, NOT automatic current-branch/main deployment. |
| “Generate secrets once, reuse forever” | No automatic key churn, but not forever: compromise/offboarding/lost keys/session revocation/signing-key rotation require a controlled procedure. VAPID not needed here. |
| “Inline app/offline-first” | Our fingerprinted external scripts/styles/local fonts already support strict CSP. Do not replace them with large inline documents or service-worker caches of PII/proofs/CSRF/receipts. Orders/payment cannot be queued offline. |
| “$0 forever / $5 ceiling” | No unlimited-capacity/$0-forever guarantee. Workers Paid starts at$5 plus metered charges, not a$5 cap, and is forbidden here. Free exhaustion must refuse safely, not upgrade. |
| “One account per app” | Not required; do not create accounts/cycle projects to multiply quotas or evade limits. Inventory this intended account's shared usage safely. |
| Earlier Neon/Supabase recommendation | Incompatible with latest two-provider boundary; RETIRED as target, no external account created/migration made. |
| Earlier Access Free suggestion | No-card requirement rejects current payment-detail onboarding. RETIRED; propose genuine GitHub authentication, not public/unprotected staff fallback. |
| Earlier D1 rejection | Correct that D1 is not a PG drop-in and a single2 MiB BLOB exceeds2,000,000 bytes. Incomplete as an alternative analysis: bounded multi-row chunks may preserve the2 MiB FEATURE with a new storage design. Investigate this instead of equating a row limit with inevitable feature loss. |

## 4. Official research ledger and capacity constraints

Direct official documents checked2026-11-29. Served pages sometimes include future-dated pricing/features; do not apply those as today's account entitlements. Recheck on implementation day and before setup/release; product asking for a payment method stops the process. Account behavior not exercised by this planning task. No provider tutorial/provision command executed.

| Source | Verified documentation / implementation consequence |
|---|---|
| https://developers.cloudflare.com/workers/platform/pricing/ | Free default;100,000 dynamic requests/day;10 ms CPU/invocation. Paid minimum$5 PLUS usage, forbidden here. |
| https://developers.cloudflare.com/workers/platform/limits/ |128 MB isolate memory;50 Free subrequests;6 simultaneous outgoing connections;5Free crons/account;20,000 asset files/25MiB each. Check current effective limits, not copied future table; subrequest/DB statement/row accounting are separate. |
| https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ | Direct assets free, Worker-first hits invoke; native static Range may return200/full file, not206. Test media/AR paths. |
| https://developers.cloudflare.com/d1/platform/pricing/ | Free5M rows read/day,100k rows written/day; limits shared/account; indexes add writes, batching saves round trips NOT row counts; no D1 egress charge. Quota errors/refusal, not auto-charge on Free. |
| https://developers.cloudflare.com/d1/platform/limits/ | Free500 MB/DB,5GB/account,10DBs;2,000,000 bytes max BLOB/string/row;100parameters/query;100,000bytes SQL;50queries/Free invocation. Check full-route query count, not only store batch. |
| https://developers.cloudflare.com/d1/sql-api/sql-statements/ and https://developers.cloudflare.com/d1/worker-api/d1-database/ | No BEGIN/COMMIT/SAVEPOINT through binding; batch ordered/transactional, rollback on failed statement; guarded CAS + constraints required. No interactive SQL transaction simulation. |
| https://developers.cloudflare.com/d1/best-practices/read-replication/ | Unreplicated/default API routes to primary. Use primary authority for sessions/CAS/payment decisions; no unconstrained stale replica read then state mutation. Sessions/bookmarks only with correct end-to-end consistency contract. |
| https://developers.cloudflare.com/d1/worker-api/prepared-statements/ and https://developers.cloudflare.com/d1/worker-api/ | Prepared bindings/binary types must be validated in pinned local workerd and actual D1; do not stringify whole images into order records. |
| https://developers.cloudflare.com/d1/get-started/ and https://developers.cloudflare.com/workers/get-started/guide/ | Published setup lists account/Node and database/Worker creation, not Access/R2 subscription checkout. This supports no-card evaluation, not proof of this account onboarding; stop on any payment request. |
| https://developers.cloudflare.com/r2/get-started/ | R2 requires subscription checkout and metered usage: excluded, not a free substitute for D1 receipts. |
| https://developers.cloudflare.com/d1/reference/migrations/ | Applied migration history is maintained in d1_migrations; separate new D1 directory required, never feed PG migration files to D1. |
| https://developers.cloudflare.com/d1/reference/time-travel/ | Always-on Free7day history, no added restore fee; restore overwrites that DB/cancels inflight work. NOT independent account-loss backup, not clone API. Isolated export/import target for rehearsal. |
| https://developers.cloudflare.com/d1/best-practices/import-export-data/ | Export blocks other DB requests; huge SQL values can break100k statement restore, large integers lose JS precision. Chunk-safe/bound restore, snapshot consistency and exact bytes/hash/IDs require tests; no real data in CI/public artifacts. |
| https://developers.cloudflare.com/cloudflare-one/setup/ | Zero Trust Free onboarding still requires payment details: forbidden under D00, not an owner question to repeat. |
| https://developers.cloudflare.com/kv/platform/pricing/ and https://developers.cloudflare.com/kv/concepts/how-kv-works/ | KV Free1GB/1000writes/day, eventual consistency/negative caching, no documented current P6 CAS. Not selected for payments/proof fencing/session authority. Do not add KV merely to increase quota. |
| https://developers.cloudflare.com/turnstile/plans/ | Free Turnstile suitable; exact host/action and real Siteverify required, no dummy keys in deployed acceptance. |
| https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps | Code flow/state; served docs support PKCE S256; fixed redirect and authenticated /user lookup required. Verify exact API/current PKCE support in approved sandbox; no silent downgrade. OAuth is NOT OIDC/ID-token/email authority. |
| https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps | No-scope OAuth can read public profile identity. No repo/admin/email scopes needed for immutable-ID staff allowlist; don't fetch private email. |
| https://docs.github.com/en/billing/concepts/product-billing/github-actions | Standard hosted public-repo runners free; larger runners/storage/caches/add-ons have separate rules. This repo observed public in preceding review; recheck before billing claim; no backup artifacts on public Actions. |

Reusable auth research: inspected Hono oauth-providers GitHub code at [d59d3cbc5418043ee97b61806286005edf0d9082](https://github.com/honojs/middleware/tree/d59d3cbc5418043ee97b61806286005edf0d9082/packages/oauth-providers/src/providers/github) (2026-10-28). It provides protocol structure but inspected version uses unbounded JSON/provider-message errors, extra email fetch and lacks our required PKCE/redirect/request-bound defenses: NOT blindly adopted. Arctic current README says deprecatedJuly2026, so not selected just because familiar. Evaluate [oauth4webapi aa7e6e889fd64a325adbef651419326e8a3266e7](https://github.com/panva/oauth4webapi/tree/aa7e6e889fd64a325adbef651419326e8a3266e7) (2026-11-20), maintained tree-shakeable standards/WebCrypto implementation, against GitHub quirks and our bounded transport/CPU tests; existing Hono/jose/cookie/shared validators stay reused where appropriate. No dependency/source copied or installed for this plan; final selection requires pinned source/license/security/Worker verification, no new auth SaaS.

## 5. Complete feature and code-owner inventory — REQUIRED preservation

**How to read:** W=website, C=checkout/payment, S=staff/dashboard, O=operations/cross-cutting. Every reference is an ACTUAL current repository file and code symbol, written `path::symbol`. Test paths below are actual current files. New target files in §9 are explicitly PROPOSED, not present. Status distinguishes current public static functionality from locally exercised opt-in application and deferred work; no checkbox/test count is owner acceptance.

### 5.1 Website / web app

| ID | Feature / required detail | Current exact code owner | Status / preservation evidence |
|---|---|---|---|
| W01 | Seven products/eleven variants, integer candidate prices, product labels/IDs and catalogue version preserved; owner still approves production values | `archive-extras/backend/src/workflows/l3-catalog.ts::l3CatalogueVariants` | Candidate/server local; `archive-extras/backend/test/l3-catalog.test.ts` compares all lines, not only homepage cards |
| W02 | Intro/splash readiness/progressive images, animations, critical visual wait and failure-safe dismissal | `archive-extras/frontend/scripts/storefront.js::waitCriticalVisuals` | Public/static; `archive-extras/backend/test/intro-readiness.test.ts`, `archive-extras/development/tests/hero-slider.test.js` |
| W03 | Shop, categories/collections, room covers/product grids/navigation | `archive-extras/frontend/scripts/storefront.js::setCat` | Public/static; `archive-extras/development/tests/navigation.test.js` |
| W04 | English/Arabic hidden search tags, normalized queries/result counts/empty state, accessible search UI | `archive-extras/frontend/scripts/storefront.js::matchingProducts` | Public/static; `archive-extras/development/tests/search.test.js` |
| W05 | Product full overlay/detail view, hero/gallery/thumbs, photo lens/navigation, dimensions/material/craft bars | `archive-extras/frontend/scripts/storefront.js::openP` | Public/static; `archive-extras/development/tests/product-details.test.js` |
| W06 | Product split resize/keyboard separator/mobile arrangement, scroll/focus return/close lifecycle | `archive-extras/frontend/scripts/storefront.js::bindProductSplit` | Public/static; same product-detail tests + real-device required |
| W07 | Variant sizes/scaling/quantity1–20, price display and cart actions; no inventory promise added | `archive-extras/frontend/scripts/storefront.js::selV` | Public/static; source `qty`, `variantScaleX` retained; product/checkout tests |
| W08 | Lazy Three/model loading, photo↔3D, shadows/reset/loading/fallback and precise per-variant scale | `archive-extras/frontend/scripts/storefront.js::loadProduct3D` | Public/static; hero/product/browser tests; retain every .glb asset, no quota-driven removal |
| W09 | AR WebXR/iOS Quick Look/media links and graceful unsupported-device fallback | `archive-extras/frontend/scripts/storefront.js::startAR` | Public/static with physical-device acceptance pending; retain .usdz/model paths |
| W10 | Wishlist save/un-save, existing theme/menu/search/cart visual language | `archive-extras/frontend/scripts/storefront.js::wl` | Public/static; presentation/navigation checks, no redesign justified by hosting |
| W11 | Persistent cart identities, quantities, summary/estimated shipping, remove/change and empty-state truth | `archive-extras/frontend/scripts/storefront.js::resolveCartLine` | Static cart; authoritative checkout separately below; `archive-extras/development/tests/checkout.test.js` |
| W12 | Native opt-in catalogue→cart→checkout handoff, multi-tab revision/writer lock, theme sync; never accept browser prices as server authority | `archive-extras/backend/src/checkout/storefront.ts::mountStorefrontCheckout` | Local native application evidence, not deployed; `archive-extras/backend/test/l6-storefront.test.ts`, `l6-persistent-cart.test.ts` in same directory |
| W13 | Phone-only contact/custom enquiry, policy dialogs, approved inspection/14-day issue/material/EGP1000 copy;1year warranty; universal assembly removed/bed-only text kept | `archive-extras/frontend/scripts/storefront.js::openPolicyDialog` | `archive-extras/development/tests/public-warranty.test.js`, `public-presentation.test.js`; do not invent legal identity/coverage/review deadline |
| W14 | Local licensed fonts, full-digest external scripts/styles, native action delegation, strict script/style CSP and no unsafe-inline/eval | `archive-extras/frontend/scripts/storefront.js::handlePublicAction` | `archive-extras/frontend/public-scripts.json`, `public-styles.json`, `fonts.json`; `archive-extras/development/tests/public-actions.test.js`, public-scripts/styles tests |
| W15 | Checkout bridge/query-preserving route, responsive themes/keyboard/focus/live errors and safe reduced/failed loading | `archive-extras/backend/src/checkout/session.ts::CheckoutRouteSession` | `runtime/checkout.html`, `archive-extras/frontend/scripts/bridge.js`; `archive-extras/backend/test/l6-session.test.ts`; desktop/mobile/AT acceptance still open |

### 5.2 Checkout and payment web application

| ID | Feature / required detail | Current exact code owner | Status / preservation evidence |
|---|---|---|---|
| C01 | Strict resolved cart1–30lines,1–20quantity; reject duplicate/unknown/invalid catalogue identities | `archive-extras/backend/src/workflows/p5-validation.ts::parseP5CartLines` | `archive-extras/backend/test/p5-orders.test.ts`; all bounds remain after D1 port |
| C02 | Quote reprice on server only; tax-inclusive integer piastres, delivery exactly100000 once/order, stale refresh | `archive-extras/backend/src/workflows/p5-repository.ts::P5OrderRepository` | `archive-extras/backend/test/p5-orders.test.ts`, `p5-signed-quote.test.ts`; SQL engine changes, authority does not |
| C03 | Signed current-catalogue/intent-bound expiring quote capability, tamper rejection; no secret in document | `archive-extras/backend/src/workflows/p5-signed-quote.ts::SignedP5QuoteTokens` | Quote tests + `archive-extras/backend/test/worker-bound-application.test.ts` |
| C04 | Required name/primary mobile/email/city/district/address, optional≤2spare phones/notes; Egyptian digits/E.164; contact/delivery snapshots escaped/immutable | `archive-extras/backend/src/workflows/p5-validation.ts::parseP5OrderSubmission` | `archive-extras/backend/src/workflows/p4-validation.ts::normalizeEgyptianMobile`; P5/SQL tests |
| C05 | One atomic customer upsert+order+lines+attempt+event+audit+idempotency; same-key first receipt, mismatched/expired key cannot create another | `archive-extras/backend/src/persistence/idempotency.ts::claimIdempotency` | `archive-extras/backend/test/idempotency.test.ts`, P5 orders; D1 needs new atomic implementation, not no-op BEGIN |
| C06 | COD truthful “order received/payment due on delivery”; staff calls/schedules/fulfils outside app, collection action separate | `archive-extras/backend/src/workflows/p5-order-policy.ts::P5_ORDER_TRANSITIONS` | `archive-extras/backend/test/l5-order-operations.test.ts`; no auto-confirm/payment |
| C07 | InstaPay unique random immutable transfer-note code, bounded collisions/retry and DB uniqueness, exact amount/approved recipient/QR | `archive-extras/backend/src/workflows/l4-transfer-code.ts::insertL4InstapayAttempt` | `archive-extras/backend/test/l4-transfer-code.test.ts`, `l4-instapay-receipt.test.ts`; real note/search rehearsal pending |
| C08 | Original receipt-only short-lived HMAC order/attempt/reference/key-bound upload capability and instructions; no public lookup/token persistence | `archive-extras/backend/src/workflows/l4-instapay-receipt.ts::L4InstapayReceiptService` | `archive-extras/backend/src/workflows/p6-capability.ts::P6ProofCapabilityService`; receipt/public-proof tests |
| C09 | Exactly one detected JPEG/PNG/WebP image≤2,097,152bytes, dimension/pixel/framing/hash validation; malformed/multiple/oversized rejected | `archive-extras/backend/src/workflows/p6-image.ts::validateSingleP6ProofImage` | `archive-extras/backend/test/p6-proofs.test.ts`; full limit retained, no compression/scanning SaaS introduced |
| C10 | Bounded multipart/private submission with strict host/origin/action/rate/Turnstile/capability and replay behaviour | `archive-extras/backend/src/workflows/p6-public.ts::createP6PublicRequestHandler` | `archive-extras/backend/test/l4-public-proof.test.ts`, `p6-submission.test.ts` |
| C11 | Private create-once store/fence/read integrity and reserve→put→verify→finalize; proof means awaiting_manual_check, never paid | `archive-extras/backend/src/workflows/p6-workflow.ts::P6ProofWorkflow` | `archive-extras/backend/src/workflows/p6-store.ts::P6PrivateObjectStore`; `archive-extras/backend/test/worker-proof-fence.test.ts`; new D1 adapter must pass same semantics |
| C12 | Lost response/double click/back/refresh/key expiry: explicit bounded same-intent recovery, no automatic second order or transfer | `archive-extras/backend/src/checkout/controller.ts::CheckoutController` | `archive-extras/backend/test/l6-controller.test.ts`, `l6-receipts.test.ts`, `l6-customer.browser.ts`; retryOrder/retryProof only original intent |
| C13 | App-switch transfer resume, memory-only details/deadlines/navigation retirement, refresh-loss support warning | `archive-extras/backend/src/checkout/controller.ts::CheckoutController` | `archive-extras/backend/test/l6-session.test.ts`, receipts/native browser; no PWA persistence of PII/capability |
| C14 | Revisioned/multi-tab cart writer ownership; deduct original committed units once, keep independently added units | `archive-extras/backend/src/checkout/persistent-cart.ts::PersistentCheckoutCart` | `archive-extras/backend/src/checkout/cart-reconciliation.ts::RevisionedCheckoutCart`; cart tests and packaged browser |
| C15 | Real bound Turnstile widgets, fresh operation-specific tokens, expired/error states, callback retirement; no dummy Siteverify | `archive-extras/backend/src/checkout/verification.ts::TurnstileCheckoutVerification` | `archive-extras/backend/test/l6-verification.test.ts`, `l6-bootstrap.test.ts` |
| C16 | Native form/validation/focus/errors/receipts, safe cancellation and strict browser transport deadlines/bounds | `archive-extras/backend/src/checkout/view.ts::CheckoutView` | `archive-extras/backend/src/checkout/transport.ts::CheckoutTransport`; l6-form/transport/customer.browser tests |
| C17 | Strict non-secret feature/bootstrap document metadata; incomplete backend/widget/recipient unavailable, not fake success | `archive-extras/backend/src/checkout/start.ts::startPublicCheckout` | `archive-extras/backend/src/checkout/configuration.ts::publicCheckoutMetadata`; l6-entry/worker-package tests |
| C18 | Paymob provider-independent attempt/callback/correlation/unknown-recovery/reversal code retained; card hidden/disabled, future-only outside launch | `archive-extras/backend/src/workflows/p7-workflow.ts::P7PaymobHostedCheckoutWorkflow` | `archive-extras/backend/src/workflows/p7-paymob.ts::P7PaymobCallbackVerifier`; `archive-extras/backend/test/p7-paymob.test.ts`; merchant evidence/live adapter NOT complete |

### 5.3 Protected staff dashboard — NOT runtime/dashboard.html

| ID | Feature / required detail | Current exact code owner | Status / preservation evidence |
|---|---|---|---|
| S01 | Private /staff/ HTML/JS/CSS, exact admin host; public dashboard shell isolated/zero records, never repurposed | `archive-extras/backend/src/admin-site/contract.ts::isAdminSitePath` | `archive-extras/backend/src/admin-site/handler.ts`; `archive-extras/backend/test/l5-assets.test.ts`, `l5-boundary.test.ts` |
| S02 | Owner+two staff same permitted capability, trusted actor for audit, bootstrap and protected shell | `archive-extras/backend/src/security/admin-shell.ts::createProtectedAdminRequestHandler` | Current Access-specific identity requires real refactor for GitHub sessions; `archive-extras/backend/test/admin-security.test.ts`; never manufacture Cf-Access-Jwt-Assertion |
| S03 | Origin/Fetch-Metadata/CSRF, no CORS, secure host cookie, escaped bounded text and no-store security headers | `archive-extras/backend/src/security/admin-security.ts::validateAdminMutationRequest` | `archive-extras/backend/src/security/admin-headers.ts::applyAdminResponseHeaders`; current tests retained/extended |
| S04 | Native connect/denied/error/closed lifecycle, one request epoch, no silent retry, clear all private state on loss/navigation | `archive-extras/backend/src/admin/session.ts::AdminSession` | `archive-extras/backend/test/l5-transport.test.ts`, `l5-browser.test.ts` |
| S05 | Orders bounded list/search/pagination/refresh, row→detail snapshots, payment/fulfilment separate and loading/empty/error/conflict states | `archive-extras/backend/src/admin/orders-controller.ts::AdminOrdersController` | `archive-extras/backend/src/admin/orders-model.ts::adminOrdersPage`; `archive-extras/backend/test/l5-orders.test.ts` |
| S06 | Explicit contact/confirm/complete/cancel; expectedRevision/conflict handling and confirmation/reason flows, no generic paid override | `archive-extras/backend/src/admin/order-detail-model.ts::adminOrderCommand` | `archive-extras/backend/src/workflows/p5-admin.ts::createP5AdminRequestHandler`; `archive-extras/backend/test/l5-order-operations.test.ts` |
| S07 | Explicit COD collection alone changes COD payment; order status action cannot imply collected money | `archive-extras/backend/src/workflows/p5-repository.ts::P5OrderRepository` | confirmCodCollection; `archive-extras/backend/test/l5-order-operations.test.ts` |
| S08 | Customers search/detail/phone-keyed history, bounded snapshots, no public list/export-all exposure | `archive-extras/backend/src/admin/customers-model.ts::adminCustomerDetail` | `archive-extras/backend/test/l5-customers.test.ts`; D1 repositories must keep scoping/pagination |
| S09 | Bounded date-range order aggregates/analytics, no browser-wide data dump | `archive-extras/backend/src/admin/analytics-model.ts::adminAnalyticsRange` | `archive-extras/backend/test/l5-analytics.test.ts`; endpoint /api/v1/admin/analytics/orders |
| S10 | InstaPay state/exact-transfer-code search queue and detail, expected amount/code/revision/state | `archive-extras/backend/src/admin/instapay-model.ts::adminInstapayFilter` | `archive-extras/backend/src/workflows/p6-review.ts::parseP6ReviewQuery`; `archive-extras/backend/test/l5-instapay.test.ts` |
| S11 | Protected bounded proof load/revalidation/blob URL; remove/revoke on hide/tab/disconnect/page lifecycle; no CDN/public URL | `archive-extras/backend/src/admin/orders-controller.ts::AdminOrdersController` | showProof/hideProof; `archive-extras/backend/src/admin/dom.ts::privateProofImage`; l5-proof-view/proof-transport tests; actual persisted bfcache evidence still pending |
| S12 | Staff manually searches external collected payments by exact code+amount; explicit match confirmation marks paid only, reject with reason; stale action/retry safe | `archive-extras/backend/src/admin/instapay-model.ts::adminInstapayCommand` | `archive-extras/backend/src/workflows/p6-repository.ts::P6ProofRepository`; `archive-extras/backend/test/l5-instapay-decisions.test.ts`; proof never authority |
| S13 | Semantic native view/keyboard/focus/confirmation/cancel/refresh/theme/narrow layout/AT obligations | `archive-extras/backend/src/admin/orders-view.ts::AdminOrdersView` | `archive-extras/backend/src/admin/dom.ts::confirmedActionForm`; `archive-extras/backend/test/l5-browser.test.ts`; physical/AT acceptance open |
| S14 | Consultation queue/detail/contact/notes/follow-up/book/cancel appointment/complete/close, Cairo timezone, mobile-list search/CSV and workflow analytics retained | `archive-extras/backend/src/workflows/p4-admin.ts::createP4AdminRequestHandler` | `archive-extras/backend/src/workspace/p8-contract.ts::P8_WORKSPACE_VIEWS`; `archive-extras/backend/test/p4-workflows.test.ts`, `p8-workspace.test.ts` |
| S15 | Distinguish P4 library/request/render contracts from finished native screens; keep phone-only public enquiry decision | `archive-extras/backend/src/workspace/p8-workspace.ts::renderP8WorkspaceScreen` | P4/native completeness must be checked explicitly in phase A4; no claiming six finished native tabs from six contract view names. DEC09 blocks public form reactivation, not ordinary checkout |
| S16 | Audit-safe actor/actions/request correlation, bounded immutable event history; no PII/proof/provider message logs | `archive-extras/backend/src/security/admin-logging.ts::createSafeAdminAuditLogRecord` | `archive-extras/backend/test/admin-logging.test.ts`; GitHub actor mapping must remain stable across sessions |

### 5.4 Backend, build, operations and explicit exclusions

| ID | Feature / required detail | Current exact code owner | Status / preservation evidence |
|---|---|---|---|
| O01 | Single Hono composition/route authority, exact known API methods/hosts, fail-closed complete bundles | `archive-extras/backend/src/routes.ts::APPLICATION_ROUTE_AUTHORITY` | `archive-extras/backend/src/composition.ts`; composition/http-contract/source-boundary tests |
| O02 | Complete enabled binding constructor and inactive canonical default; no partial enabled fallback | `archive-extras/backend/src/adapters/worker-application.ts::createBoundWorkerApplication` | `archive-extras/backend/src/worker-configuration.ts::validateEnabledWorkerApplicationConfig`; currently PG/R2/Access-specific, must be explicitly replaced |
| O03 | App/static package, embedded private bundles, headers/cache/noindex/metadata/redirect/asset budget/integrity | `archive-extras/backend/src/adapters/worker-package.ts::createPackagedWorker` | `archive-extras/backend/src/worker-asset-path.ts`; worker-package/assets/scheduled tests |
| O04 | Bounded fair proof repair after expiry+15minute grace, persistent admission/backoff and disabled default cron; no unsafe late upload resurrection | `archive-extras/backend/src/adapters/worker-proof-reconciliation.ts::runProofReconciliation` | `archive-extras/backend/test/p6-scheduled-recovery.test.ts`, `worker-package-scheduled.test.ts` |
| O05 | Immutable snapshots/lines/audit/idempotency/transfer reference; legal status/payment transitions, foreign keys, migrations and recovery | `archive-extras/backend/src/persistence/migrations.ts::runMigrations` | `archive-extras/backend/migrations/0001_core_schema.sql` through0010; invariants/migration/idempotency tests. PG roles/triggers cannot be assumed on D1 |
| O06 | Shared native DOM/EGP/schema/http safe bounds and errors; independent browser/server authority | `archive-extras/backend/src/browser/money.ts::formatEgp` | `archive-extras/backend/src/browser/http.ts`; current native customer/staff tests, no copied parallel transport |
| O07 | Locked deterministic build and central verification, source secrecy boundaries, actual packaged customer/staff browser stories | `archive-extras/development/scripts/verify_project.py::main` | `.github/workflows/backend-foundation.yml`; `archive-extras/backend/test/worker-package.browser.ts`; current PG/R2 synthetic evidence not D1/GitHub acceptance |
| O08 | SEO/noindex/robots/canonical/domain at final stage; policy/legal/catalogue/receipt/retention/backup/RPO/RTO/offboarding ownership | `archive-extras/backend/src/adapters/worker-package.ts::renderWorkerStorefront` | `archive-extras/documentation/SEO_READINESS_AND_LAUNCH_GUIDE.md`, existing DEC01–13/owner checklist; real approvals pending |
| O09 | No inventory/warehouse/carrier/product CRUD/settings/role UI/customer accounts/auto campaigns/public order lookup/refund override | `archive-extras/backend/src/routes.ts::P5_ADMIN_ROUTE_MANIFEST` | Existing backend contract exclusions remain; auth/session infrastructure tables are not a users-management product |
| O10 | Main website/customer checkout/staff-dashboard end-to-end honesty: public static checkout inactive, opt-in local app exercised, no supplied working review URL yet | `archive-extras/backend/src/adapters/worker.ts::handleWorkerApplicationRequest` | Static/runtime/default source unchanged by planning. All22 owner checks pending; no task finished by deleting an acceptance feature |

### 5.5 Exact API method/path inventory — preserve meanings, not just screen names

Current route authority is `archive-extras/backend/src/routes.ts::APPLICATION_ROUTE_AUTHORITY`. Each API path below has current source ownership; default inactive application refuses known business routes rather than accepting real writes. Current opt-in local composition, not the route-manifest comment alone, determines local mounted capability. New auth/session routes are PROPOSED separately in A3 and must update route authority/guards; no code invents a public order lookup.

| Existing method/path | Actual manifest symbol in routes.ts |
|---|---|
| `GET /api/v1/health` | `P1_ROUTE_MANIFEST` |
| `GET /api/v1/admin/bootstrap` | `P3_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/public/consultations` | `P4_PUBLIC_ROUTE_MANIFEST` |
| `POST /api/v1/public/newsletter-subscribers` | `P4_PUBLIC_ROUTE_MANIFEST` |
| `GET /api/v1/admin/consultations` | `P4_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/consultations/:id` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/contact` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/follow-up` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/notes` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/appointments` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/appointments/:appointmentId/cancel` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/complete` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/consultations/:id/close` | `P4_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/subscribers` | `P4_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/subscribers/export.csv` | `P4_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/analytics/workflows` | `P4_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/public/checkout/quote` | `P5_PUBLIC_ROUTE_MANIFEST` |
| `POST /api/v1/public/orders` | `P5_PUBLIC_ROUTE_MANIFEST` |
| `GET /api/v1/admin/orders` | `P5_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/orders/:id` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/orders/:id/contact` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/orders/:id/confirm` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/orders/:id/complete` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/orders/:id/cancel` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/orders/:id/cod/confirm-collected` | `P5_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/customers` | `P5_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/customers/:id` | `P5_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/analytics/orders` | `P5_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/public/orders/:publicReference/instapay-proof` | `P6_PUBLIC_ROUTE_MANIFEST` |
| `GET /api/v1/admin/instapay/attempts` | `P6_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/instapay/attempts/:attemptId` | `P6_ADMIN_ROUTE_MANIFEST` |
| `GET /api/v1/admin/instapay/attempts/:attemptId/proof` | `P6_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/instapay/attempts/:attemptId/confirm` | `P6_ADMIN_ROUTE_MANIFEST` |
| `POST /api/v1/admin/instapay/attempts/:attemptId/reject` | `P6_ADMIN_ROUTE_MANIFEST` |

`/staff/` and `/staff/assets/` are protected application HTML/code paths, never public static fallback. `/`, `/index.html`, `/checkout`, `/checkout.html` and canonical `/assets/` preserve current public package responsibilities. P7/provider manifest is deliberately empty/default callback404; `/api/v1/webhooks/paymob` is a reserved future contract, not a live endpoint. Do not copy the inspiration's `/v1/*` prefix and break our existing `/api/v1/*` clients.

Inventory acceptance: preserve15 website +18 checkout +16 staff +10 operational rows =59 obligations. Feature names are not claims all interfaces are already native/deployed: P4 native screens and actual selected auth/DB/store/Turnstile/device/AT/bfcache/operating evidence are not fabricated; Paymob is future-only, not required for current launch. Each discrepancy stays blocked or must be implemented in its owning phase, not silently lost.

## 6. Proposed architecture and private receipt design

### 6.1 Runtime shape

```text
GitHub repo / credential-free tests + build / separately approved deploy
                        |
        identical Worker application artifact
           /                            \
public workers.dev                  staff workers.dev
website + checkout + public API     GitHub login + /staff/ + admin API
           \                            /
                one D1 Free database
      orders / customers / immutable audit / idempotency
      private proof metadata + binary chunk rows / fences
      short-lived OAuth attempts + revocable staff sessions

Turnstile Free protects configured public writes.
GitHub authenticates staff; Worker/D1 authorize every private request.
No database credential, receipt bytes/key or staff secret in public assets.
```

No origin-to-origin API/CORS dependency: customer API is relative on public origin; staff API relative on staff origin. Github login redirects are deliberate identity navigation, not a browser request carrying DB credentials. No Access subscription, Hyperdrive, R2 bucket, KV authority, email/SMS provider, push service, custom domain or billable scheduler needed. P6 housekeeping may use ONE approved cron on designated deployment only after proof; second deployment must not schedule duplicate work. Both deployments share account quotas, not double capacity.

### 6.2 Why receipts in D1 are possible only with an explicit new design

A single2 MiB receipt is2,097,152 bytes: greater than D1's2,000,000-byte row/BLOB limit. **Do not lower the accepted image limit.** Preferred bounded feasibility candidate: dedicated private `proof_store_objects` metadata/fence row and `proof_store_chunks` with BLOB≤32 KiB. Up to64 chunks covers the entire original limit; do not place chunks in order/contact JSON or store base64. Logical image remains one proof; staff sees one image through existing authorized API, not64 browser files.

Atomic put candidate: normal INSERT unique immutable object key/metadata + grouped prepared multi-row chunk INSERTs in ONE D1 batch. Eight groups of8 chunks =8 statements,24 parameters per group if key/index/blob columns, plus metadata/guards. Count FULL HTTP workflow (reserve/read/finalize/audit/session/rate), not just9 store statements, against50 queries/invocation. SQL text compact with bound values, not binary SQL literals. A constraint failure rolls back metadata AND all chunks. Precondition conflict maps to unavailable/existing semantics, never overwrite an accepted image or fence. Strict max/positive lengths, sequential unique indexes, expected count/last length/type/hash verified before return; read≤64rows/2MiB, bounded allocation/serialization and full image validation retained.

Atomic fence candidate: same unique object key in same metadata authority, kind=fence, zero chunks/size0, no later update-to-image. Existing `P6PrivateObjectStore.fenceMissing` returns true only when durable fence exists; competing image means false, error/quota/permission/unknown response is NOT absence. No late-writer overwrite/delete; marker lifetime retains current unresolved-write barrier. Cleanup only approved lifecycle after no in-flight operation can resurrect proof; cannot erase idempotency/fences just to make capacity appear adequate. Object access port stays private; no public GET/list/presign/download link.

Use the SAME D1 database for domain and proof tables initially: no cross-database atomicity promise, no runtime sharding to inflate capacity. Put/finalize can remain separately committed with current reconciliation contract; consolidate only if tests preserve exact retry/fence semantics. D1-backed storage is an explicit architecture exception, not pretending the old R2 binding accepts D1.

**Early CPU warning:** official D1 bindings convert BLOB values to JavaScript number arrays. A local Node22 round-trip microbenchmark at2MiB (array construction/JSON encode/decode/reassembly) consumed roughly118–169ms warm CPU; a hex-string codec round-trip roughly15–23ms. These are NOT Workers CPU measurements, not a claim every route does all those steps, but serious negative evidence against assuming a direct binary adapter fits10ms. A0 must benchmark the ACTUAL minimal binding path before a large port; D1 binary storage is a HIGH-RISK candidate, not a validated solution. A local workerd/D1 SELECT hex(unhex(?)) check succeeded, but this only establishes that codec operation exists; it does not prove full-route CPU. No hex/base64 codec is silently selected to hide cost. If no full-limit path fits Free, STOP and report an unresolved constraint conflict before implementation, not after rebuilding the shop.

Source-only feasibility performed for this plan with Python SQLite, NOT D1: exact2MiB split64×32KiB,8 grouped INSERTs+metadata,24parameters/group, exact byte/hash readback, duplicate image and fence both orders, rollback of partial batches, two-connection race with one winner passed. This proves only relational shape, not D1 binding limits/serialization, full-route SQL counts, Worker10ms CPU, hosted concurrency or production readiness. Repeat those tests in local workerd and actual authorized Free D1 before claiming parity.

### 6.3 Capacity, privacy and backup consequences

One Free DB is500 MB, NOT5GB. At2MiB each even the mathematical raw upper bound is only a few hundred proofs BEFORE tables/indexes/audit/chunks/session/DB overhead and reserve; this is NOT a supported receipt-count promise. Measure database growth per realistic/max image and transaction, accepted retention/traffic, backlogs, write/read/index counts, snapshot/export duration and request CPU. Reserve capacity for repair/audit/fences/auth; reject a new operation before storage exhaustion where feasible, never acknowledge uncommitted state. Daily/account quota exhaustion still causes outage. No automatic archive/delete/paid expansion; owner must accept finite capacity/retention or launch stays blocked. No account cycling.

D1 Time Travel7days now includes proof bytes BECAUSE they are in the same DB, but is not independent backup or business-payment rollback. Restore cancels inflight operations and rewinds idempotency/orders/sessions too; disable writes and reconcile external transfers/committed outcomes before reopen. Revoke/rotate sessions after restore (restored sessions must not become valid), preserve offboarding outside restored DB in approved config, never resurrect denied staff. Use isolated synthetic D1/export/import for rehearsal; Time Travel does not offer a free clone API.

An independent backup restricted to Cloudflare+GitHub is NOT solved by uploading plaintext to this PUBLIC repository/Actions artifacts. Candidate only after owner privacy/custody approval: client-side/envelope-encrypted bounded exports to a separate PRIVATE GitHub recovery repository using free allowed storage, with encryption key outside the backed-up account and safe minimal credentials. That repository must NOT become a public app dump, oversized binary history, Git LFS paid service or Actions artifact store; enforce repository/file/retention/size/usage limits and secure deletion policy. Do not create it or store customer data now. If reliable encrypted independent retention/recovery cannot meet$0/two-provider restrictions, expose that blocker; do not claim Time Travel alone handles account loss. Owner-approved local encrypted copy is another option ONLY if the owner explicitly permits storage outside the two hosted providers. RPO/RTO/legal retention/key-custody decisions remain owner gates, not invented values. Restore must verify EVERY object/chunk count/checksum/order link/auth denial, plus bounded SQL/text/precision compatibility, not only row totals.

## 7. D1 port contract — no pretend PostgreSQL adapter

Current `archive-extras/backend/src/database-boundary.ts::withinTransaction` runs BEGIN/COMMIT/ROLLBACK; repositories make intermediate SELECT/UPDATE decisions; migrations use jsonb/casts/arrays/timestamptz/PLpgSQL/roles/triggers and PG lock/constraint semantics. D1 requires actual command-oriented repositories/batches and SQLite schema/triggers. Never regex-replace$1 with? and make transaction methods no-ops.

Create new D1 migration history, preserve existing PG files/evidence unchanged until explicit retirement after parity/portability review. For EVERY0001–0010 invariant record source→D1 implementation→negative/concurrency test: all domain tables/customer-mobile uniqueness, integer totals/fees, immutable order/contact/lines/events/audit/idempotency, legal order/payment/proof/P4 transitions, immutable transfer code/recipient snapshot, exact-code review index, proof claims/admission/grace. Preserve gateway_unknown/failed/expired/voided/refunded states even with cards disabled. Safe timestamp format/UTC+Cairo display, IDs, JSON parse, cursor/sort/case handling and JS integer precision require explicit conversions.

Order command must atomically claim idempotency+upsert customer+insert immutable order/≤30lines+one attempt+events+audit+receipt capability metadata, with no effect on exact replay and no changed-key duplicate. Use unique constraints/guarded SQL/triggers/claim tokens so idempotency conflict cannot commit later fresh rows. App-level SELECT-before-INSERT is not enough. A zero-row guarded UPDATE is not an error: dependent events/payment/audit must either be guarded by SAME successful command token or a DB constraint/RAISE(ABORT) that fails the whole batch. Prove intentional stale-revision abort actually rolls back every dependent write. Pre-generate IDs and bounded candidate codes; batch collision must roll back entirely before a bounded safe retry. Do not fabricate successful safe receipt from an unknown commit.

D1 has no rf_app/rf_migrator SQL-role parity. Separate Cloudflare control-plane migration permission from runtime DB binding, fixed query ownership/no arbitrary SQL endpoint, DB trigger/constraint protection and secret-scoped deploy jobs mitigate but DO NOT reproduce a restricted PostgreSQL DB role. Record residual capability (compromised Worker can access its binding), demonstrate no accidental endpoint path, owner/security acceptance required. Retain optional later Node/PostgreSQL portability as domain-port compatibility/test evidence, not a second runtime database or duplicate business rules. When porting schema/repositories is selected, revise old PostgreSQL-only implementation contract explicitly rather than leaving two current authorities.

## 8. Staff authentication without Access/card

Proposed workflow: staff clicks “Sign in with GitHub” on the protected host; GitHub identifies them; Worker matches stable immutable GitHub account ID against the THREE owner-approved identities; Worker creates an opaque session. Customer checkout never needs a GitHub account. Staff need no repository collaborator/write permission. No automatic sign-up/admission by email/domain/username, no admin/password/settings UI. Approve staff convenience/MFA/recovery before adoption; do not silently switch to passkeys/email/shared secret.

Use maintained audited OAuth protocol components only after code/Worker/CPU review. Required defenses: fixed GitHub authorization/token/API endpoints; fixed expected callback origin/path; CSRF state bound to one short-lived browser attempt; S256 PKCE when verified supported; atomic one-time callback claim; no open redirect/arbitrary return URL; bounded code/state/body/UTF8/JSON/response time/redirect handling and sanitized errors. Revalidate /user with token on each login and compare validated immutable ID, not name/public/private email/client headers. No repo/user:email/admin scopes; reject unexpected broad consent from reused registration. Dedicated OAuth app/client with minimum public-profile-only scope; registration/setup/secret writes separately approved. If PKCE/token semantics differ in current GitHub production, stop/research explicitly rather than weakening checks.

No OAuth access/refresh tokens in browser/localStorage/logs/cookie URLs; token held server-side only for identity lookup then discarded, no ongoing GitHub API calls per staff data request. Discarding token ≠ GitHub grant revocation: local sessions last until own expiry/logout/offboarding; GitHub deauthorization is not instant application-session revocation by itself. Decide short bounded idle/absolute lifetimes and optional fresh-login policy with owner. Do not claim private GitHub MFA status from public-profile scope; require owner-controlled MFA/recovery policy and rehearsal. GitHub outage prevents new login, existing local sessions follow approved expiry, never fail open.

Session opaque cryptographically random≥256bits, only hash stored in D1; `__Host-` Secure/HttpOnly/Path=/ cookie (SameSite policy deliberately tested with OAuth top-level callback), no Domain attribute or permissive sibling cookie. Current CSRF cookie is a separate JS-readable contract and must NOT be conflated with HttpOnly session cookie. Session fixation prevention/rotation, logout authenticated POST+CSRF, server revocation/expiry and current allowlist membership checked on EVERY private HTML/JS/CSS/API/proof request. Rate-limited login/callback/session failure; no request-ID/IP bypass. Keep Origin/Fetch-Metadata/CSRF/no-store/CSP/exact-host guards; refresh login page assets public only if they contain no private application bundle/records. Deny spoofed Cf-Access-Jwt-Assertion/X-User/email headers; do not wrap an unsigned fake Access token around a cookie.

Preserve stable append-only actor mapping across logins/offboarding, owner-managed session version/recovery switch outside DB restore state, no personal identifiers in public docs/artifacts. Login/out changes are isolated infrastructure work; do not fork authorization in every route. Existing `AccessAssertionVerifier` accepts only a header string, so simply injecting it is NOT sufficient for cookie/session/CSRF lifecycle. Refactor one actual request-aware identity boundary with tests for ALL handlers/assets and retain AdminIdentity interface where appropriate. This is a real new security-sensitive integration requiring separate formal-audit delta after user tests, not “free auth already done.”

## 9. Proposed file/port change map (NOT existing implementation)

All future names below are proposals; source is untouched by this planning task. Reuse cohesive existing modules; avoid a general ORM/multi-provider framework.

| Boundary | Existing code to reuse/modify | Proposed new artifact and obligation |
|---|---|---|
| D1 persistence | src/database-boundary.ts; workflows/p4,p5,p6,p7 repositories; persistence/idempotency | Under archive-extras/backend/: `migrations-d1/`, `src/persistence/d1/` with explicit command ports/batches/invariants; keep domain state/validation single-source. No SqlExecutor fake-transaction adapter. |
| Binary private store | workflows/p6-store.ts, p6-workflow.ts, P6image/capability/recovery | `src/adapters/d1-private-proof-store.ts` implementing P6PrivateObjectStore plus typed chunks/fences, bounds/restore and local+hosted negatives. |
| Staff identity | security/admin-shell/security/contract, admin-site handler/session and composition | `src/security/github-staff-identity.ts` + `src/security/staff-session.ts`; request-aware auth pipeline, approved session/callback routes and stable actor mapping. No raw unsigned-header trust. |
| Explicit enabled constructor | worker-configuration.ts, adapters/worker-application.ts, worker-package.ts | New validated D1/session-only profile; current private-r2/Hyperdrive/Access profile does NOT automatically work. Reject mixed/partial config. Actual binding names decided once; no invented final IDs in plan. |
| Website/checkout/private UI | canonical frontend sources, checkout/*, admin/*, workspace/p8-* | Preserve59 rows/API meanings; complete any genuinely unfinished P4 native/workspace view separately with original gates. No duplicate React/PWA rewrite or mock public dashboard conversion. |
| Build/release | scripts/build-worker.ts/build-admin.ts/build-checkout.ts/verify-worker-assets.ts; .github/workflows/backend-foundation.yml | Add reviewed manual deployment workflow only after offline parity; no change in this planning task. Artifact version/schema/config hash, same artifact pair, migration/rollback and smoke. |
| Tests/evidence | current backend tests + central verify + native package browser | D1-local and GitHub-session-native suites, real approved Free staging acceptance; preserve existing PG/R2 suite as historical portability reference until deliberate retirement, never relabel its green result as D1 acceptance. |

## 10. Execution phases with exact gates

Each phase: reread AGENT_RULES.md, CHUNKING_MECHANISM.md, CODE_ASSET_REUSE_MECHANISM.md plus named files below; temporary atomic checklist; bounded related chunks; reuse; deliberate failing/restored evidence for every new guard; focused + central/build/security checks; TWO manual reviews; four records/map; active-branch-only publication and exact ordinary CI. No22 human checkboxes accepted by agent. All phases use existing complete-plan business/security/test matrices and §5 inventory; no requirement disappears when architecture changes.

### A0 — Freeze clarified requirements and source-only feasibility (NEXT)
**Purpose:** make target decisions and preservation costs explicit for a nontechnical owner.
**Entry gate:** this request; no connected writes.
**Required reread:** §§1–9, old complete-plan §§2–6/DEC01–13, owner ledger, actual config/constructor/store/repositories/security and route manifests.
**Build only:** approve/reject D02–D05 in plain language; source/local feasibility and DB/query/CPU/backup/auth budgets; exact feature parity acceptance record. Owner decides staff GitHub accounts/host isolation/privacy, not SQL/crypto details.
**Must not build:** paid fallback/card request, external-provider signup, domain/provision/secret/deploy, claimed production migration.
**Automated proof:** inventory paths/symbols/route/count controls; source-only relational proof labelled limited; actual pinned local D1 maximum2MiB binding CPU/heap/query feasibility before broad port (early Node serialization warning must not be dismissed); validate target/provider restrictions and sequence documents.
**Manual proof:** adversarial self-review of no-card/invariants/auth/threats/restore, owner-readable recommendation and approval scope.
**Exit gate and permanent record:** source rewrite choices specifically approved or blockers recorded; this plan completion is not those approvals.

### A1 — D1 schema, command ports and domain transaction parity
**Purpose:** port PG persistence without losing business correctness.
**Entry gate:** D02 implementation approval; complete source contract/invariant map and test-only target.
**Required reread:** §7; database-boundary.ts/withinTransaction, migrations0001–0010, persistence/idempotency, workflows/p4–p7 repositories and all corresponding current tests.
**Build only:** reviewed migrations-d1/command ports, SQLite constraints/triggers/guarded atomic batches, pure domain policy reuse and stable output codecs; role/portability differences recorded. Reprice remains server-only.
**Must not build:** no-op transactions/SQL regex shim, remote schema, R2/Neon, weakened immutable/audit/idempotency/state constraints, actual Paymob transport.
**Automated proof:** full invariant negative/concurrency matrix in local actual D1/workerd; max30-line order within query/parameter budgets; stale revision/duplicate/collision rollback; changed/expired keys; fresh migrate/drift/replay/cursor/JSON/UTC/precision; all corresponding old contract scenarios.
**Manual proof:** trace each PG invariant/source to D1 guard/test; inspect zero-row update/dependent-write traps and runtime binding vs PG-role residual risk.
**Exit gate and permanent record:** offline parity, deliberate faults/central CI and explicit remaining hosted evidence; no operational “done.”

### A2 — Selected private image store, fence, capacity and restore
**Purpose:** keep full receipt feature without card-required storage; evaluate SQLiteDO versus prior D1 chunks using chunk36 evidence.
**Entry gate:** A0 storage/CPU/resource decision and A1 domain primitives; D03 updated with explicit implementation scope. No automatic DO namespace/binding setup.
**Required reread:** chunk36§2/§4 capacity/provider conflicts; p6-store/worker-proof-store/p6-image/p6-workflow/reconciler/reservation/P6SQLiteD1/DOlocal experiments; old immutable R2/fence tests; restore/private retention rules.
**Build only:** actual selected internal store preserving2MiB/create-once/fence semantics; DO canonical namespace if selected, explicit D1/DO staged reconciliation with no cross-store atomicity claim; integrate original workflow. Quiesced/consistent independent encrypted record+byte+fence manifests, bounded restore/revocation and capacity accounting.
**Must not build:** public object URLs/PII assets, lowered proof limit, unbounded binary JSON or unapproved hex codec, fake R2 compatibility, unsafe fence deletion, paid backup, silent provider switch or unbounded store partitioning to evade quotas.
**Automated proof:** exact0/1/limit/limit+1 bytes, chunk ordering/truncation/hash/MIME/framing, image/image/fence both orders, response lost after commit, partial rollback/quota/denial/corruption/repair and original staged domain parity. Full front-Worker/selected-store CPU/heap/query/statement/parameter budgets and isolated complete byte-exact restore, not simplified fixture alone.
**Manual proof:** inspect binary/internal authority/no logs/public links; trace admission/reservation/fence/expiry and conservative finite retention/headroom; resolve DOFreeCPU/storage wording and actual account behavior only under setup approval, no-card must hold.
**Exit gate and permanent record:** true local selected-store/full-flow parity and independent recovery evidence; hosted CPU/no-card/capacity/restore gates remain before real data; unresolved failure blocks broad port/launch, no paid escape.

### A3 — Request-aware GitHub staff identity and sessions
**Purpose:** replace Access with real no-card authentication, not a bypass.
**Entry gate:** D04 and session/MFA/recovery design approved; A1 supports session/attempt persistence; no GitHub OAuth app/secret write until setup consent.
**Required reread:** §8, existing admin-shell/admin-security/headers/logging, admin-site handler/session and OAuth source research/current GitHub official docs.
**Build only:** bounded protocol adapter over vetted maintained primitives, request-aware identity port, one-time state+PKCE/callback, hashed opaque session and fixed3immutable-ID allowlist; real logout/offboarding/recovery paths.
**Must not build:** email/username admission, repo permissions/customer login, fake Access JWT/header/cookie trust, token browser persistence or built-in shared password fallback.
**Automated proof:** wrong state/cookie/origin/callback/PKCE/duplicate/replayed/expired code, bounded-denial-provider data, account switch/username rename/disallowed ID, fixation/logout/CSRF/offboarding/restored-session denial, all private HTML/JS/CSS/API/proof gates and no raw tokens/logs.
**Manual proof:** inspect chosen library source/dependency/CPU fit and actor mapping; synthetic native browser auth pipeline without test-bypass in product source; list real GitHub login acceptance still required.
**Exit gate and permanent record:** offline/native parity; owner-friendly final sign-in procedure and setup scope; no live accounts activated yet.

### A4 — Complete integrated public/checkout/dashboard parity and Free budget
**Purpose:** keep the actual app experience while replacing plumbing.
**Entry gate:** A1–A3 and D05 topology decision; all59 inventory rows have owning proof or explicit block.
**Required reread:** §5inventory; checkout/controller/view/storefront/cart/verification; admin orders/session/proof/customer/analytics; P4/workspace contracts; worker config/composition/package/static builders/tests.
**Build only:** D1/session enabled constructor/profile; preserve customer/staff native views, scripts/styles/media/CSP/local fonts; explicitly complete unfinished required P4 native capabilities rather than relabel contracts as screens. Profile config/crypto/image/D1 overhead and optimize only measured bottlenecks.
**Must not build:** PWA/push/passkeys/React rewrite, public dashboard data, mixed PG/R2/D1 profile, card enablement, blanket asset-first bypass/private leak or lowered security/limits.
**Automated proof:** full native unchanged-meaning catalogue→quote→COD/InstaPay→proof→staff external-match/state separation→repair, all59 cases; method/path/host/encoded/private/cache/noindex/CSP/asset-Range/skew/budget; memory/indicativeCPU+query reports.
**Manual proof:** desktop/narrow/phone/3D/AR/theme/keyboard/slow/lost reply; inspect max-input cost; AT/real bfcache not automatically proven. Private/public origins never collapsed silently.
**Exit gate and permanent record:** offline integrated feature parity, no visible dead actions; hosted10ms and provider acceptance remain explicit.

### A5 — Reviewed pipeline and separately approved no-card setup
**Purpose:** prepare a safe release, then provision only named approved Free resources.
**Entry gate:** A4 CI/parity; D02–D05 accepted, actual intended Free account/no-card onboarding verified; owner explicit scope/impact confirmation before D1/OAuth/Turnstile/secrets/security/migration writes.
**Required reread:** §11release/backup policy, existing .github/workflows/backend-foundation.yml/read-only boundary, Wrangler/build configs and provider current docs.
**Build only:** exact-SHA/manual deployment job opt-in defaultfalse, standard free runner, tests/build before secret injection/remote operations, concurrency no overlap, compatible migration history/backup checkpoint and rollback receipt. Approved isolated synthetic D1 and OAuth/Turnstile config; same Cloudflare token/minimal revised permission only if proven needed.
**Must not build:** push-to-main auto activation, Environment secrets, paid/card onboarding, automatic setup key churn, arbitrary ID guessing, live customer data, plaintext/public backup artifacts or automatic unknown-write retries.
**Automated proof:** workflow guards for nofork secrets/exact SHA/redtests/disabled flag/bad plans/partial config/concurrent deployment; offline dry-run then approved remote migration+actual D1 atomic/binary/restore/denial tests, no schema drift disguised by IF NOT EXISTS.
**Manual proof:** operator reviews exact resources/privacy/exposure/$0/no-card/rollback; approved staff tests GitHub login/offboard and fixed callback. Verify OAuth/Turnstile secrets stayed server-side. Stop if payment method demanded.
**Exit gate and permanent record:** actual safe named resource receipts/config outside public logs; setup success not deploy success, separate deployment confirmation required.

### A6 — Approved free-host deployment, real CPU and security smoke
**Purpose:** supply an actual working protected review environment.
**Entry gate:** A5 and exact successful-CI artifact/schema/config pair, explicit deploy/upload consent, protected synthetic records/non-payable instructions/reset/retention approved.
**Required reread:** §11, current staging runbook,59feature trace, compatible rollback pair, Free CPU/query/headroom acceptance envelope.
**Build only:** deploy same reviewed artifact to approved destinations, no preview aliases, real D1/Turnstile/GitHub identity, synthetic smoke/cost/CPU/restore testing; one disabled-or-approved bounded repair schedule on designated deployment.
**Must not build:** unrestricted test write API, dummy auth/provider verification, real transfer/customer data, paid upgrade if10ms fails, claim deployment/health200 means app accepted.
**Automated proof:** root/assets/quote/order/proof/admin/session/state/retry/reconciliation/security-denial, full2MiB/maxcart CPU/heap/query/startup and account quotas; verify exact pair hashes/schema, private media/no-store/denied IDs/hostspoof/alternate URL; backup restore bytes/invariants in isolated target.
**Manual proof:** authorized/unauthorized/offboarded staff journeys plus owner desktop/mobile synthetic order; precise URL/revision/access/payment-modes/fixture/reset/limitations handoff, no secrets or real money.
**Exit gate and permanent record:** hosted Free path really works with adequate measured headroom; failures block handoff. If impossible, report exact capacity/CPU/feature conflict, no hidden fallback.

### A7 — Owner tests and notes, fixes and retests
**Purpose:** user's own experience precedes postponed formal audit.
**Entry gate:** A6 safe working review URL/handoff; all22 owner checklist lines still pending (former card task replaced with late-product acceptance by latest instruction).
**Required reread:** OWNER_REVIEW_CHECKLIST.md, §5inventory, release evidence and device/AT/bfcache/privacy gaps.
**Build only:** collect exact device/browser/steps/expected/actual; reproduce every finding, fix bounded chunks, full regression, approved redeploy/security smoke and owner retest. Explain in plain language; engineering owns SQL/provider verification, owner owns business/experience decisions.
**Must not build:** agent ticks approval, catalogue-only test labelled complete checkout/staff test, formal audit starts automatically, live transfer.
**Automated proof:** meaningful failing defect reproduction then fix+regression/CI; every59 inventory obligation done or blocked with named owner.
**Manual proof:** owner actual phone/desktop/accessibility/receipt/staff/recovery checklist, approved external payment-note rehearsal at appropriate later live-payment gate; real persisted bfcache/AT evidence distinct from automation.
**Exit gate and permanent record:** notes resolved/retested or explicitly launch-blocking; separate explicit owner's authorization before formal audit.

### A8 — Authorized formal application audit, then late-product delta
**Purpose:** audit the implemented/deployed COD/InstaPay app after owner tests; preserve all scope and add owner-supplied products at the end with audit delta.
**Entry gate:** A7 + explicit formal-audit authorization; no Paymob onboarding/sandbox/integration condition applies.
**Required reread:** full repository audit plan/map, complete-plan business/security L9/P0b, current source59inventory/D1/auth/restore/provider sources and all DEC01–13 as mapped by chunk36 overlay.
**Build only:** part-by-part formal security/data/privacy/UX/accessibility/performance/operations audit; fix/retest findings. After core review, intake additional products when owner supplies them, canonical catalogue/media/price/version changes only, full regression and owner acceptance/audit delta before launch. Keep future card functionality disabled without adding provider adapter.
**Must not build:** Paymob merchant/card integration work, browser-return payment authority, card fields/PAN/CVV, automatically close existing gates or launch; no products added after launch without change review.
**Automated proof:** full current suites + discoveries, actual selected-store concurrency/restore/D1/auth/offboarding/CPU/secret/dependency/build/source integrity; card-unavailable regression only. New products get stale-quote/variant/cart/media/integer price/projection/asset/native tests and affected audit delta.
**Manual proof:** exact audit findings/severity/owner/evidence; deny/offboard/restore/incident and external code+amount workflow; owner checks late products/prices/media, no agent approval.
**Exit gate and permanent record:** formal findings/product-delta findings resolved or launch-blocking; Paymob future-only outside current release, catalogue accepted before separately approved launch.

### A9 — Separately approved final launch and ongoing recovery
**Purpose:** launch only what is truly accepted without violating two-provider/no-card budget.
**Entry gate:** A8, applicable22/DEC/P0b business/security/recovery approvals, accepted finite capacity/RPO/RTO, independent-backup solution or explicit unresolved blocker; separate launch consent and final-domain decision.
**Required reread:** complete-plan L10/L11, SEO_READINESS_AND_LAUNCH_GUIDE.md, §11, actual Free plans/capacity/restore/identity release record.
**Build only:** approved real contact/recipient/policy/catalogue configuration, final-host/SEO/indexing/canonical transition ONLY if separately approved; otherwise no domain action/launch claim. Assign safe quota/backup/offboarding/incident/payment-disable observation and rollback owner. No domain purchase is implicitly free.
**Must not build:** charge/card/auto-upgrade/paidbackup, delete/fence/audit erasure, unprotect staff, use old consent for new host/identity/callback/provider changes.
**Automated proof:** final-host/static/security/Turnstile/GitHub callback/quote/order/receipt/staff/restore/SEO/release integrity and account budgets; no real data in CI artifacts/logs.
**Manual proof:** owner-authorized business launch, exact customer/staff supported-device journey, encrypted restore/recovery and accountable support; no migration/DB rewind as routine deploy undo.
**Exit gate and permanent record:** exact revision/hosts/schema/config/modes/evidence/owner/time/rollback receipt; continuing finite quotas/change monitoring; no “$0 forever” guarantee and no automatic removal of deferred features.

## 11. Release, rollback and operating safeguards

**Read-only versus writes:** public docs/GitHub source/ordinary CI metadata can be researched safely; no token repair/provision needed just to revise the plan. One Cloudflare token kept; Repository secrets, immutable reviewed checkout, secret-free tests/build, narrow final credentialed steps. Preserve existing safe discovery job's scope; adding D1/token endpoints to it requires explicit reviewed change, not arbitrary cloud HTTP. No caller-supplied command/account/URL or untrusted fork ref with secrets.

**Deployment:** current branch only, no automatic merge/main switch. Proposed manual workflow runs all tests/build before approved remote migration; explicit expected SHA/config/artifact/schema verification, opt-in defaultoff, concurrency with no unsafe cancellation mid-migration. Do not generate persistent signing/session/OAuth keys every deploy. Backend secrets injected at runtime securely; compiled public metadata allowlist excludes connection/staff/token/code/proof details. Unapplied migration lists/drift/checksums, compatibility, snapshot and approval before remote apply; same immutable pair artifact tested. Health200 plus checkout/receipt/staff security negatives and exact hashes required. No provider write command is authorized by this plan.

**Failure/rollback:** unknown write/commit/deploy result → bounded status inspection before retry; keep receipts/audit/proofs/paid evidence. Failure of second named deployment → previous compatible pair or fail-closed writes, not mixed unreviewed releases. Code rollback only if schema/config/store/session compatible; cannot point D1-backed proof keys to old R2 or D1 SQL at PG. No DB restore/payment rewind as ordinary app rollback. Security/quota/resource incident→disable affected operations safely, approved phone support, do not tell customer to transfer/order again blindly. Expired idempotency keys remain non-recyclable. Restore with separate incident approval, reconcile externally completed transfers/orders and invalidate sessions before reopen; no deletes in production as a rehearsal.

**Privacy/caching/efficiency:** dynamic documents/API/CSRF/admin/receipts/proof no-store; no PII/session/token logs; private code embedded/protected, not in public assets. Public immutable media/scripts/fonts eligible direct delivery only after exact-host/config/method/path/header/MIME/Range/skew tests; currentWorker-first remains until proven replacement. Build computes hashes/precomputable config once; security/current quote/session authorization remains per request. No offline service-worker cache of private UI/records/proof, no queued writes/payment; no re-encoded image or lower limit just to fit10ms. MeasuredCPU includes binary D1 serialization, full validation and repair; local timers/wall-clock not cloudCPU proof. Free cron is10ms too, do not assume daily cleanup gets unlimited compute; bound by admission/deadline/query/writes and resume fairly.

**Abuse/quotas:** real Turnstile/action/origin/body/capability; D1 or supported Free runtime/edge rate measures verified for workers.dev account, not assumed WAF feature. Approximate per-location rate binding is not exact global cap; no-op limiter forbidden. Session expiry/allowlist enforcement/capacity auth must fit50queries and DB outage fails private access closed. Triggers/indexes/chunk writes/audits add row usage; cron/batches/export/migrations/API queries share quotas. No new account trick, free-tier arbitrage or artificial keepalive. Reject new unsupported operations truthfully, retain committed history and recovery capacity, no automated paid upgrade.

**Business/policy:** all DEC01–13 remain appropriate-stage gates: recipient/QR/code external search; rejected/expired proof/reissue support; acceptable image risk/retention; manual review cadence/unmatched escalation; tax/invoice/refund/reversal/consumer/privacy/incident ownership; owner catalogue/fonts/policies; staff/account recovery and retention/RPO/RTO; final domain/SEO; DEC-04 Paymob merchant contract deferred OUT of this release. No new legal promises, automated bank matching/fulfilment/messaging/refund UI. Your role is to approve business needs and test the experience; engineering must present safe technical evidence, not ask you to debug SQL/permissions.

## 12. Gaps, self-review record and next action

| Gap | Owner / phase | Required evidence |
|---|---|---|
| GAP-CF-ONLY-ARCHITECTURE | Owner+engineering / A0 | D02–D05 implementation/topology/staff-account choices approved; current PG source explicitly distinct from target. No external/card question repeated. |
| GAP-D1-DOMAIN-PARITY | Backend / A1,A5,A6 | AllPG0001–0010 rules/commands/retries ported to real D1 atomically; no-op transaction/zero-row/CAS traps fail tests. |
| GAP-D1-PRIVATE-PROOFS | Backend/security / A2,A5,A6 | Full2MiB/chunk/fence/private/hash/unknown-response/restore/query/CPU parity proven; PythonSQLite alone insufficient. |
| GAP-GITHUB-STAFF-AUTH | Security+owner / A3,A5,A6 | No-card registration, approved3 immutable IDs/MFA/recovery/session policy and actual GitHub login/revoke/offboarding/restore-denial evidence. |
| GAP-FREE-COMPUTE | Performance/backend / A4,A6 | Real10msCPU/heap/startup/full50query/100param budget with maximum inputs and headroom, not assumed from another app. |
| GAP-NATIVE-P4-PARITY | Frontend/backend+owner / A4,A7 | Inventory six contract views vs actual native screens; complete required protected consultation/mobile-list capabilities without re-enabling declined public forms. |
| GAP-ZERO-COST-RECOVERY | Owner+operations / A2,A5,A6,A9 |7dayTimeTravel + independently encrypted permitted backup/capacity/key custody/restore proof; privacy/retention/RPO/RTO and account-loss risk not guessed. |
| GAP-STAGING-HOST-MAPPING / GAP-STAGING-DATABASE / GAP-OWNER-REVIEW-ENV | Deployment+owner / A0,A5,A6 | Approved exact hosts, actual no-card FreeD1, real protected fully working app handoff. Older Neon/Access blockers become superseded TARGET decisions, not secretly solved source tasks. |
| Existing applicable DEC01–13/P0b,22owner/manual/device/AT/bfcache/finaldomain gates (card deferred) | Named existing owners / A7–A9 | Not closed by this self-audit, docs tests or CI. |

Historical chunk35 self-review1 (architecture/data/security): rejected earlier external/card stack; traced D1 transaction API vs withinTransaction, zero-row batch trap, restricted-role difference, binary row/query/parameter/text bounds, restore precision/snapshot/7day account-loss limitations and private image/fence races. Source-only SQLite feasibility supports shape, not hostedCPU/port acceptance. Node22 binary-serialization microbenchmarks substantially exceed10ms and are recorded as negative indicative evidence; tiny local workerd hex-codec success is not maximum-input acceptance. This reopens A0 resource feasibility before broad implementation. No binary/migration/auth dependency added.

Historical chunk35 self-review2 (features/authority/release): compared all59 detailed code-owned requirements and actual route manifests/native modules; identified P4 contract views are not all completed native tabs; no fake dashboard completeness. Challenged one-host same-origin “security equivalence,” health-only smoke, permanent session/GitHub grant revocation confusion, offline checkout caching, secret regeneration, D1export large SQL and unlimited/$5ceiling claims. Preserved original test-before-audit/Paymob-last/finaldomain sequence and unchanged22owner lines at that checkpoint; chunk36 supersedes Paymob-last and replaces only its owner checklist task with late-product approval; every material new unknown has phase/owner/evidence rather than optimistic approval.

**Next safe action:** follow chunk38 Telegram T0–T4 contract/event/relay/UI and selected-profile resource/parity proof, with inherited business D1/auth/backup work; no cloud writes. The older image-store phase cards are historical requirements replaced by the top override, not an instruction to provision DO/D1 byte storage. D1 records, real GitHub staff sessions and two exact free origins remain proposed; naive D1 private-byte transport is NOT approved, SQLiteDO private store is an explicit candidate. These are engineering choices to prove, not a request that the nontechnical owner solve SQL/storage algorithms. Preserve full functionality/security; ask only consequential business/approval questions in plain language. No card/payment method as fallback. Provision/deploy/remote migration/OAuth registration/secrets changes require separate scoped confirmation after offline evidence. Launch COD+InstaPay only, additional products at the end with regression/owner review/audit delta, Paymob future-only.

Planning-task verification/publication outcomes are recorded when observed in the four permanent working records and map§3.57, not predicted here. This deliverable is the corrected detailed PLAN plus self-audit, not a claim the application has been ported/deployed or all future evidence passed. Current source/SQL/runtime/workflows/inactive defaults and all22 owner checkbox lines remained unchanged by chunk35; chunk36 replaces only the obsolete card setup task with owner-requested late-product acceptance, all unchecked. Feature preservation is an acceptance obligation; feasibility is not guaranteed by writing a plan.


## Chunk60 continuation — native receipt/recovery and safe schema sub-milestone

[Native receipt/recovery source contract and code-owner map](parallel/leader-integration/NATIVE_TELEGRAM_RECEIPT_RECOVERY.md) supersedes earlier native receipt/recovery/schema **absence**. Explicit native0012–0015 preserve all private/COD/dormant-card/proof/callback history, add full-manifest/current-generation/immutable recovery/send+late-ack authority and browser-secret handoff with fixed DB-global admission/cleanup. Explicit Node-only BUSINESS registry pins15source checksums/exact measured schema checkpoints/contiguous receipts and guards adoption/replay/drift/FK/history/race/one-source rollback/multi-source resume; no migration on startup, implicit Wrangler application or remote write. Unknown/auth-co-resident schema fails closed pending selected combined-schema orchestration. Original10A1+0011retained.

Native command-level new-attempt Telegram opt-in and review evidence exist without fake private proof; actual external funds/exact code+amount still needed.21new native tests,31meaningful faults/exact restoration/two ordinary reviews, not formal audit. Full GAP-A2-NATIVE-TELEGRAM remains OPEN for atomic initial continuation/automatic capture/cohesive no-file/manual HTTP/UI/native A+B+C/P4/profile+installed schema/resource/primary/cleanup/retention/Free/independent encrypted business restore/approved hosted+phone gates. No new owner setup, paid fallback/payment method, cloud/security/secrets/remote migration/deploy/real provider/main merge or launch. Not newly owner-test-ready.
