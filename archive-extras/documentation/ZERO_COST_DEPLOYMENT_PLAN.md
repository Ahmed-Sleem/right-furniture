# RIGHT FURNITURE — Zero-cost deployment and feature-preservation plan

**SUPERSEDED / HISTORICAL chunk34 proposal.** The owner has now rejected external providers and all payment-method onboarding. Use [CLOUDFLARE_GITHUB_ONLY_PLAN.md](CLOUDFLARE_GITHUB_ONLY_PLAN.md) as current target. This retained research does not authorize Neon/Supabase/Access/R2 or an implementation. Old statuses/phase cards below are historical, not current next actions.

**Version:** 1.0 — researched execution revision, 2026-11-29.
**Status:** PLAN COMPLETE FOR REVIEW; infrastructure, provider replacement, host topology and operational acceptance remain BLOCKED on the explicit gates below. This is a planning/architecture review, NOT the postponed formal application audit and NOT deployment authorization.
**Read first:** [complete business/application plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md), [owner decisions](backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md), [backend contract](backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md), [staging runbook](CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md), [single owner checklist](OWNER_REVIEW_CHECKLIST.md), [repository map](REPOSITORY_MAP.md).

## 1. Executive decision and precedence

**Recommendation: preserve the existing Cloudflare Worker application, PostgreSQL/Neon and Hyperdrive; evaluate Supabase Free PRIVATE Storage as the lowest-change replacement for metered R2. Keep Access Free and Turnstile Free.** Public static delivery should avoid unnecessary Worker executions only where identical security/host/header behaviour is proven. No database rewrite, feature removal, fake authentication or public proof links.

This is the preferred candidate, NOT an approved provider migration or proven lossless deployment. Selection requires Z0 decisions, Z1 contract evidence and Z4 connected tests. If any candidate fails, STOP and return the exact conflict to the owner; do not enable R2, buy a plan, lower security/image limits or silently drop InstaPay. A fully free, unlimited, always-available, business-critical service is not established by any research here.

Owner instructions outrank all documents. This file is the CURRENT COST/DEPLOYMENT EXECUTION OVERLAY to the complete plan's L0–L11, not a replacement business contract. It supersedes older instructions to activate R2 next, blindly expand permissions, or assume a free hostname means a free backend. Existing one-Worker/private-R2/Neon decisions and source remain unchanged until a specific replacement/topology decision is approved. Old code/status tables elsewhere are historical checkpoints where newer source/map evidence differs; do not infer code must be rebuilt from them. Owner approval of this plan does not itself authorize provisioning/deployment/billing/security writes.

**Locked sequence:** preparation → separately approved protected free-host deployment → deployment smoke/security checks → owner tests and notes → fixes/retests → explicitly authorized formal audit → final custom-domain launch decision. Paymob disabled and last; its separate later sandbox/security/retest gate must not bypass that sequence. No custom domain/DNS purchase/setup now.

## 2. Reality checked, not assumed

| Fact | Evidence location | Confidence / consequence |
|---|---|---|
| Current checked-in starting revision c88096de8dbe7ce8e46fe16213f3921a7fc3bb24; ordinary push CI49198047168 succeeded in preceding work | Git/log and preceding exact-CI receipt | Historical verification, not a new deployment or this revision's future CI |
| Published/static runtime has disabled checkout and a zero-record dashboard, not an operational shop | `runtime/`, `.github/workflows/pages.yml`, static tests | High; do not send real records/money to it |
| Complete enabled application has explicit constructor/package and synthetic native customer/staff/repair evidence; default stays fail-closed | `src/adapters/worker-{application,package,production}.ts`, WORKER_APPLICATION_BINDINGS.md / WORKER_PACKAGE.md; all paths under `archive-extras/backend/` | High for source/local evidence, not live acceptance; reuse, do not restart L2–L8 |
| Current server catalogue candidate has seven products / eleven variants | `src/workflows/l3-catalog.ts`, `test/l3-catalog.test.ts` | High for source; independently approve prices/production catalogue. Owner walkthrough's historical “five” count is stale, not authority to omit products |
| Proof limit is 2 MiB = 2,097,152 bytes, detected JPEG/PNG/WebP; one accepted image per attempt | `src/workflows/p6-image.ts`, P6 contract/tests | High; not 5 MB or arbitrary image hosting |
| Current object adapter needs atomic absent-only image and same-key fence puts, read/metadata verification and bounded recovery | `src/adapters/worker-production.ts`, `p6-{proofs,reconciliation,scheduled-recovery}.test.ts` | High; S3 compatibility alone is insufficient |
| Actual enabled config still requires private-r2, worker-hyperdrive-pg and distinct public/admin hosts | `src/worker-configuration.ts`, `wrangler.jsonc` | High; docs cannot substitute a storage URL or enable a partial profile |
| Canonical config has workers_dev:false, preview_urls:false, no business bindings/cron; all requests are Worker-first | `archive-extras/backend/wrangler.jsonc` | High; no deploy-ready profile yet; static-delivery optimization is source work, not a dashboard toggle |
| Exact70d74a5 diagnostic49197921512/check151348287273: subdomain configured; current GA Worker list observed1; Hyperdrive observed0; R2 HTTP403/code10042; Access HTTP403/code9999 + access_not_enabled:true | Sanitized preceding run receipt / runbook §chunk33 | High for that finite observation; no account names/IDs stored, not complete inventory or permission/billing acceptance |
| All22 owner checks remain unchecked; no review URL, actual Neon staging DB or approved host mapping | Owner checklist / latest records | High; only the plan is being completed here |

## 3. Zero-cost contract and research matrix

Interpret “totally free” conservatively as **$0 provider hosting/service invoices, no automatic paid upgrades, no paid trial expiry and no metered overage exposure**. Exact current provider plans must be verified before setup. Free quotas/pauses can interrupt service: preserve every feature and its authority when available, but do not promise unlimited capacity/uptime. If “without losing functionality” means uninterrupted full operation for unlimited usage, it conflicts with strict $0; owner decision is required, not marketing language.

No-payment-method is a separate UNRESOLVED requirement: Access Free onboarding currently asks for payment details. Do not treat $0 pricing as permission to supply a card/accept billing terms, nor delete Access to evade onboarding. Existing unrelated paid subscriptions cannot be certified absent from our finite metadata read; owner checks intended account plan safely, no automatic downgrades affecting other projects. Cost/availability monitoring is not a hard billing cap.

| Service / published allowance | Decision / failure boundary | Primary source |
|---|---|---|
| Workers Free: 100,000 dynamic requests/day/account, 10 ms CPU/invocation, 128 MB memory, 50 external subrequests/request | Candidate. Network waiting is not CPU. Profile cold/warm config, JWT/CSRF, pg setup, quote/order, 2 MiB image validation/hash/read, worst allowed lists and scheduled repair. A wall-clock timeout/local test is not CPU proof. Exceeded quota/CPU means error, never upgrade | [pricing](https://developers.cloudflare.com/workers/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Static Assets: direct requests free/unlimited, 20,000 files/25 MiB each on Free | Reuse existing asset-budget guard. run_worker_first:true consumes Worker invocations even for public assets; bypass only eligible public bytes after Z2 proof | [asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [static headers](https://developers.cloudflare.com/workers/static-assets/headers/) |
| Hyperdrive Free: 100,000 database statements/day/account | Not orders/visits. Connection/transaction and reconciliation statements count; inventory other-account use. Quota exhaustion fails safely. Disable query caching where freshness/authority requires; verify actual connection policy | [pricing, Hyperdrive section](https://developers.cloudflare.com/workers/platform/pricing/#hyperdrive), [Neon connection guide](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/) |
| Neon Free: served pricing advertises $0/no card, 100 CU-hours/project/month, 1 GB PostgreSQL/project, 5 GB egress/project | Keep selected provider. Reconfirm effective console allowances/region/restore window before provisioning; do not rely on newer/future-dated plan text as account evidence. Scale-to-zero and compute/egress suspension/storage restrictions are availability risks; use real idle policy, not keep-alive traffic. Hyperdrive pool/cron must not unnecessarily keep DB awake | [pricing](https://neon.com/pricing), [plans](https://neon.com/docs/introduction/plans) |
| Supabase Free: 1 GB file storage, 5 GB egress + separately advertised cached egress, 2 active projects; projects pause after a week inactivity; optional DB500 MB | Preferred STORAGE candidate, not capacity guarantee. Verify quota sharing, private-read egress, inactive-project effects on storage and restore/export before choice. Free-plan documentation says no charge, unlike Pro's partial spend cap. Never rely on fake keep-alives, project cycling or paid add-ons | [pricing](https://supabase.com/pricing), [cost control](https://supabase.com/docs/guides/platform/cost-control), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| Supabase private buckets and non-upsert standard uploads | Private server-to-server REST candidate; documentation says first completed concurrent upload wins and others conflict. Verify zero-byte marker support, collision/error shapes, visibility and ambiguous completion; no browser storage credential/signed URL | [private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals), [standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) |
| Access Free: published50-user allowance; onboarding requires team/plan/payment details even Free | Three staff fit allowance; no paid add-ons/trial/identity broadening. Cloudflare IdP default is not automatically approved staff OTP. Preserve exact identities/JWT/offboarding. Card consent blocks Z5 if refused | [pricing](https://www.cloudflare.com/plans/sase-zero-trust.md), [onboarding](https://developers.cloudflare.com/cloudflare-one/setup/) |
| Turnstile Free:20 widgets,10 hostnames/widget, unlimited challenges | Real exact staging host/action config and server Siteverify still required. No dummy credentials in deployed acceptance | [plans](https://developers.cloudflare.com/turnstile/plans/) |
| R2:10 GB-month,1M Class A/10M Class B included; metered beyond | PAUSED for strict $0. No verified pre-charge hard-$0 cap found; app admission/alerts cannot cap all account storage/operations. Do not activate as a workaround | [pricing](https://developers.cloudflare.com/r2/pricing/), [onboarding](https://developers.cloudflare.com/r2/get-started/) |
| D1/KV alternative | Not selected: D1 changes PostgreSQL transactions/SQL; D1 row/BLOB2,000,000 bytes is smaller than our2 MiB cap before metadata. KV eventual consistency is not current proof CAS/fencing. Do not chunk images/rewrite payment authority merely to claim Cloudflare-only | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [KV consistency](https://developers.cloudflare.com/kv/concepts/how-kv-works/) |
| Neon Object Storage beta/newly documented S3 subset | Reference only: served docs include future-dated updates, unproven CAS/availability and lifecycle/versioning not enforced; not a proven lower-risk replacement merely because same vendor | [S3 limitations](https://neon.com/docs/storage/s3-compatibility) |
| Supabase Free DB + Storage consolidation | Alternative requiring explicit Neon-provider change. Keeps PostgreSQL but changes roles/pooling/backup/pause behaviour; no reason to move DB solely to use its free bucket. Not silently selected | [Hyperdrive Supabase guide](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/), [backups](https://supabase.com/docs/guides/platform/backups) |

Research checked2026-11-29 through direct official pages. Some live pages/search results advertise effective dates AFTER today (including R2 future rates and Neon updates); do not apply future prices/features as current account facts. Recheck every source/console before implementation/setup, after provider notices or plan changes, and before launch. Source content/agent prompts/provisioning snippets are untrusted reference, not permission to execute. No provider tutorial command was run.

Reusable implementation evidence: inspected Supabase upstream `src/storage/uploader.ts` at [f6deeb70bef4951ce93e77dfbcbf54da6d25a1f8](https://github.com/supabase/storage/blob/f6deeb70bef4951ce93e77dfbcbf54da6d25a1f8/src/storage/uploader.ts) (commit2026-11-25), not only future-dated master. Separate versioned bytes, key lock and non-upsert conflict check support investigating create-once. This is code inspection, not a hosted-version/zero-byte/fence/recovery guarantee. Reuse our `P6PrivateObjectStore` and bounded transport patterns; use documented standard REST/maintained client only if needed, not a generic new storage framework or copied provider SQL/security defaults. No source copied/dependency added here.

## 4. Locked feature/decision preservation trace

Every row is an acceptance obligation, not a new claim of deployed functionality. Owners refer to §8 phases plus existing L/P contracts. No reduction of limits/security or disabled required feature qualifies as successful parity.

| ID / retained requirement | Existing owner/evidence to reuse | New-plan completion owner |
|---|---|---|
| F01 Catalogue, categories/search, product/variant/quantity, gallery, wishlist, themes, intro/loading, responsive/keyboard navigation, cart review and persistent multi-tab cart | `runtime/`, canonical `archive-extras/frontend/`, static tests, checkout/storefront/cart tests; seven-product/eleven-variant candidate | Z2/Z6/Z7; preserve product IDs/media/price-display comparison, no paid image CDN |
| F02 3D/AR, lazy loading and existing fallback behaviour | Public scripts/hero/browser tests and media assets | Z2/Z6/Z7; no removing models/images to meet quotas; test blocked/slow assets and real mobile AR |
| F03 EGP1,000 once/order=100000 piastres, integer tax-inclusive catalogue, server-authoritative quotes/stale refresh, required customer fields and normalized Egyptian primary-mobile identity | P5/L3 catalogue/order/SQL; quote/order tests | Z1/Z4/Z6/Z7; no stock promise/tax line/fee override/browser authority |
| F04 COD received/payment due; staff call/fulfil outside app; explicit COD collection only | P5 domain/workspace/SQL | Z6/Z7; no payment inference from confirm/complete |
| F05 Manual InstaPay exact amount/approved recipient/QR + unique random transfer-note code; staff external code+amount match then explicit paid check | P5/L4/P6/workspace, immutable attempts/audit | Z1/Z4/Z6/Z7; no proof/redirect/manual-code-as-credential/automatic bank match authority |
| F06 Exactly one accepted detected JPEG/PNG/WebP proof up to2 MiB, bounded dimensions/framing/checksum/multipart; short-lived order/attempt-bound upload capability | `p6-image/public/submission`, original receipt HMAC capability | Z1/Z4/Z6/Z7; no public GET/list/presign/object keys/bytes in DB or logs; receipt remains awaiting review |
| F07 Idempotent atomic snapshots/events, concurrent revisions, duplicate/stale/expired keys, unknown outcomes and explicit same-intent recovery | P2/P5/P6 SQL, checkout controller/transport/recovery/native tests | Z1/Z4/Z6/Z7; no automatic new order/transfer/payment retry; memory-only continuation, refresh loss/support warning |
| F08 Private create-once image/fence semantics and fair bounded reconciliation, expiry+15-minute grace, persistent admission, disabled-by-default schedule | production R2 adapter/P6 recovery/migration0010/packaged scheduled tests | Z1/Z4/Z6; tombstones/fences cannot be deleted to free quota while late writes can still complete |
| F09 Owner+two staff same operational capability; protected workspace/assets, orders/actions, customer/history, bounded date analytics, exact-code/state queue/detail/proof/reject/external-match check | P3/P5/P6/P8/real admin site and native transport | Z5/Z6/Z7; unapproved/offboarded staff denied, payment separate from new→contacted→confirmed→completed/cancel rules |
| F10 Exact public/admin hosts; Access JWT issuer/AUD/exp/nbf/email, allowlist, CSRF/Origin/Fetch-Metadata, no CORS/private cache | `security/admin-*`, composition, worker config/package | Z2/Z3/Z5/Z6; no Basic Auth/shared password or client-only replacement |
| F11 Strong CSP/no executable inline handlers, local licensed fonts/assets/integrity, no-store APIs/admin/proof/PII, safe errors/logs, real Turnstile and approximate rate/body limits | public tests; browser/http; Worker headers/bindings/security | Z1/Z2/Z5/Z6; no unsafe-inline/no-op rate/dummy security to fit Free |
| F12 Copy: warranty1year, approved inspection/14-day issue/material/shipping/phone-only contact, bed-only assembly description; universal/footer assembly removed | Public warranty/presentation tests, owner decisions | Z2/Z7/Z10; no invented delivery coverage/timing/review deadline/legal promise |
| F13 P4 consultation/mobile-list domain code, bounded protected workflows/analytics and deliberate CSV export | P4 route manifests/workspace/contracts | Retain code/tests; phone-only public UX remains; DEC-09 owner decision before any public reactivation. No unrequested campaigns/automated calls |
| F14 Paymob hosted-card future capability and provider-independent state/replay/recovery preserved, hidden/disabled until merchant gates | P7/complete plan L7 and provider decision ledger | Z9; no PAN/CVV/token collection, callback sole authority, no second payment provider or claim gateway fees are free |
| F15 Persistence portability, forward migrations/role separation, immutable audit/history, backup+object mapping/restore/incident/support/retention ownership | SQL0001–0010, app rf_app vs migration role; plan DEC01–13 | Z4/Z6/Z8/Z10; no browser/local-storage business DB, no PGlite in deployment |
| F16 Process/authority: one Cloudflare token right-furniture-github; Repository secrets only, never Environment secrets; safe reads free of repeated consent, significant writes separately confirmed | existing read-only workflow/client and owner decisions | All phases; no credential values in chat/source/artifacts; extra provider service credentials are distinct approved secrets, never reuse the Cloudflare token against another vendor |
| F17 No custom domain now; deploy/test/fix before authorized formal audit;22 owner checks never accepted by agent | Owner checklist, complete plan, prior conversation | Z0/Z6–Z10; current planning review does not close postponed formal audit |
| F18 Simple e-commerce only; no inventory/warehouse/carrier/product CRUD/settings/roles/customer passwords, automatic messaging, queues/Redis/microservices/new provider UI | Existing explicit exclusions | All phases; provider/topology change alone adds no business feature |

## 5. Decisions and conflicts — explicit, not invented

| ID / status | Required decision / owner | What it blocks |
|---|---|---|
| C0 LOCKED | Owner's strict totally-free requirement controls over older R2 activation guidance; maintain all features/security | Any metered service activation under this plan |
| C1 OPEN | Owner accepts free-quota/idle-pause outages versus unlimited-availability expectation; no auto-upgrade | Claim of operational suitability/launch; code may measure/report without assuming acceptance |
| C2 PROPOSED | Approve private Supabase Free Storage evaluation/replacement of R2, exact account/region/retention and approved credential process; Neon remains selected | Product adapter/config change and connected storage provisioning; Z1 source-only feasibility is safe first work |
| C3 OPEN | Is a payment method acceptable for Access Free? Exact Free plan/terms/team name/identities/offboarding approved by owner | Zero Trust onboarding; if no-card is mandatory, retain security and return a new design decision, not DIY auth |
| C4 PROPOSED | For durable free staging hosts, allow TWO named Worker deployments of ONE identical application artifact, no new API/service boundary; both share staging DB/store and exact host config | Topology/profile/deployment changes; explicitly revises one-deployment rule only if approved; quotas shared, no doubled allowance |
| C5 OPEN | Actual Neon Free project/branch/region/roles, intended quotas, caching/idle policy and recovery budget (zero invoice), ownership/MFA/recovery | DB/migrations/Hyperdrive setup |
| C6 OPEN | Existing DEC01–13 remain with named business/security owners: rejected/expired proof support, image risk, recipient/code rehearsal, policies/tax/refunds/incidents, identities, catalogue, retention/RPO/RTO, final domain/SEO and Paymob merchant evidence | Corresponding operational capability/launch; stage uses synthetic records/non-payable transfer instructions, never invented real recipient |

C4 is a recommendation to avoid the one-Worker/two-free-host dead end, not permission to create a second Worker. A single normal workers.dev address does not supply two distinct hosts. An aliased Version URL shares that version's resources, expires with version retention and lacks normal logs; not our default durable admin hostname. New isolated Previews do not prove exact public/admin security or identical shared application data. If one deployment must remain absolute, prove an acceptable exact-host solution separately or STOP; do not collapse both trust zones under /admin.

Version-URL tradeoffs reference: [official version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/) and [workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

Proposed two-deployment design, after approval: same reviewed build hash/schema/config version in public+admin deployments, protected admin destination only, exact-host rejection in app, all alternative/version/preview routes disabled or denied, no public staff assets. Release while writes disabled/test-only until both revisions match; second-deployment failure leaves prior compatible pair or fail-closed state, not mixed unreviewed active versions. Consider returning to one deployment/two custom hosts only at final separately approved domain stage; no automatic topology flip.

## 6. Required parity and operational controls

**Storage boundary:** implement one concrete adapter over existing P6PrivateObjectStore after C2. Standard REST non-upsert with server-only scoped credentials is the first candidate, not assumed S3 PutObject If-None-Match support. Keep put/get/fenceMissing/delete contract; same-key zero-byte typed fence must prevent late image replacement. Conflict is not absence; permission/auth/quota/timeouts/malformed metadata must not become “missing.” Verify media type/size/hash from bounded private reads. No overwrite/upsert, signed browser delivery, browser credentials, raw metadata/errors or public bucket. No storage retries that can replay a business mutation. Bounded URL host/redirect/body/UTF8/deadline/cancellation handling; secrets isolated from public assets/logs. A Supabase service/secret key can bypass RLS and may be project-wide, not bucket-scoped: verify the actual minimum credential capability, use a dedicated approved storage project if needed, and record the residual privilege; no invented narrow-scope guarantee. Bucket MIME restrictions must allow the internal application/x-rf-proof-fence zero-byte marker without allowing that type through the public image endpoint; test both boundaries.

Prove interleavings: image vs image, image vs fence both orders, response lost after put commit, upload/fence delayed beyond timeout, absent/read stale/malformed, provider denial/paused/full quota, replayed submission and later repair; one accepted proof, no deleted winner, no paid state. Reserve capacity for fences/reconciliation, include provider-internal losing-upload objects in quota investigation; reject admission conservatively before approaching capacity. Application counters are not a provider-wide hard cap. Do not delete markers or approved records/receipts to evade quotas; retention/deletion requires approved lifecycle and proof that late operations cannot resurrect data. No table blob, base64-in-order, Git/GitHub artifact, email/WhatsApp or browser-storage replacement.

**Public static delivery:** current ASSETS directory must contain only deliberately public files. Direct delivery bypasses application exact-host/config/header checks: prove acceptable static-byte host policy first, no admin/API/proof/document fallthrough. Generate _headers from ONE shared header policy if selected, validate header syntax/line/count limits and merging, preserve restrictive response metadata. Never assume _headers affects Worker-generated responses. Keep dynamic document/config injection, API and all staff routes Worker-first; selectively bypass only safe public media/fonts/fingerprinted scripts/styles. Check HEAD/404/encoded paths, methods, MIME/no-sniff/CSP/CORP/HSTS/cache, range/AR behaviour, version-skew assets, preview aliases and security during missing config. If equivalent boundary cannot be proven, keep Worker-first and assess resulting quota honestly.

**CPU/capacity:** profile synchronous CPU separately from wall time; timers/await wait do not prove CPU fit. Cold/warm/current-max allowed input/crypto/streaming/pg/JWT/repair and concurrent heap must be tested. Local profile is indicative; decisive acceptance is representative actual Workers Free runs after separately approved deployment. Observe no resource-limit errors plus budget headroom at accepted expected load; do not rely on occasional CPU grace. If it fails after measured reuse/optimization, STOP and report zero-cost/feature/architecture conflict. Never lower proof limit, skip image checks/auth, silently buy Workers Paid, or offload unapproved personal data.

**Database:** existing PostgreSQL0001–0010 invariants/revision/transaction history remain. Direct migration role separate from rf_app through Hyperdrive; TLS and constrained privileges verified, no Neon driver pool in parallel. Staging separate from production data. Rehearse connect suspension/resume/quota denial/transaction rollback/unknown commit; no global pg client or per-statement sessions inside a transaction. Query counts, egress, DB wakeups and cron frequency have a measured envelope; no keep-alive/health SQL to simulate continuous free availability.

**Backups/operations:** provider database backup is NOT a backup of private proof bytes. Approve encrypted independent DB + object-byte/hash manifest backup, key custody, retention/legal holds, exact RPO/RTO and restore owner before real data; use owner-approved existing secure storage only if its capacity/cost really qualifies. No promise free cloud backup/paid PITR; never customer data in Git, public Actions artifacts or raw CI logs. Test isolated restore of schema/history, IDs/keys/hash mapping and authorized proof access plus denials. Reconcile ambiguous outcomes/external payments before reopening writes after restore; restoring DB alone can cause duplicate orders/payments. Never restore/delete production as a test. If zero-cost recoverability cannot meet accepted requirements, launch stays blocked.

**Quotas/security/monitoring:** provider Free status verified per intended account; reserve capacity, bounded queue/list pagination, no unbounded polling/cron. Approximate per-location rate limits are not exact global spend caps, per-person identities or payment authority. Use real Turnstile + rate/body/host/origin protections; verify workers.dev restrictions and account features rather than assume custom-zone WAF rules are available there. Monitor only aggregate health/error/resource/quota indicators, no PII/provider messages/tokens/proof. No paid logs/Logpush/add-on/analytics trial; verify current Free retention. Record outage/support/owner-contact procedure, unapproved/offboarded denial, restore and payment-disable rehearsal. Manual support must not tell a customer to transfer again merely because the app is unavailable.

**CI/deployment:** keep repository public/private runner-minute/storage billing distinction explicit; verify repository visibility/runner entitlement and package/build/artifact limits before promising $0 CI. Use existing locked Node22/build/native tests, no paid Workers Builds needed; deploy manually from GitHub Actions with immutable reviewed successful-CI SHA, least permissions, explicit scope/confirmation and Repository-secret step env only. No new Environment-secret requirement, fork-secret job, raw environment dumps, credentials/artifacts/customer data in logs, automatic merge/deploy on push or unknown-result replay. Describe resources/impact/cost/rollback before confirming any setup/deploy/migration/Access/secret/DNS/cron/deletion write. Respect current fixed branch; no merge authorization inferred.

## 7. Phase graph and evidence discipline

Z0 decisions/source-only feasibility → Z1 proof-storage parity + Z2 asset/CPU package work → Z3 offline release/profile → separately approved Z4 data setup + Z5 identity/security setup → separately approved Z6 deployment/smoke → Z7 owner tests/fixes → separately authorized Z8 formal audit → Z9 Paymob-last gate when ready → separately approved Z10 final-domain launch.

Z1/Z2 may be prepared in bounded related chunks without cloud writes; actual adapter/topology choices require C2/C4 first. Z4/Z5 may obtain connected evidence unavailable offline, never pretend mock proof settles it. Z6 cloud CPU evidence is an entry to handoff, not a requirement to authorize blind production activation. Paymob can remain hidden while core acceptance proceeds; Z9 preserves the intended future feature and requires its own audit delta/retests before any activation.

Every phase rereads AGENT_RULES.md, CHUNKING_MECHANISM.md, CODE_ASSET_REUSE_MECHANISM.md and its exact owners below. Use temporary atomic checklist; keep code coherent, source research/reuse, meaningful deliberate failures/restoration for each changed guard, two manual reviews, focused + central + security scans, permanent four records/map updates, active-branch push and exact ordinary CI. Plan completion does not tick any owner acceptance or operational gap.

## 8. Executable phase cards

### Z0 — Decision and feasibility freeze (NEXT; no cloud writes)
**Purpose:** settle material cost/topology/auth choices without inventing approvals.
**Entry gate:** this plan reviewed; C0 preserved; latest source/requirements reread.
**Required reread:** §§1–6, complete plan §§2–4/DEC01–13, owner decisions/checklist; research sources and worker config/production/package.
**Build only:** source-only feasibility record for CAS/fence, static bypass, Free CPU and C1–C6; obtain narrow decisions and record accepted/rejected/pending reasons; keep C2/C4 explicitly proposed until owner responds.
**Must not build:** provider migration/new auth/deploy profile with invented hosts or dummy production credentials; no provisioning/terms/billing.
**Automated proof:** source/contract inventory and document-link/phase/feature/authority guards; command comparison with actual config, manifests, catalogue/proof cap and protected defaults.
**Manual proof:** review options against exact owner constraints; owner answers C1–C4/C5 via non-secret decisions; engineering explains technical differences in plain English.
**Exit gate and permanent record:** recorded decisions or precise blockers per owning phase; next safe source-only evidence task named. No operational-readiness claim.

### Z1 — Private proof-store adapter parity
**Purpose:** replace only the infrastructure seam, retaining complete receipt/recovery authority.
**Entry gate:** C2 approved for implementation; Z0 contract/source feasibility; no cloud write until Z4 confirmation.
**Required reread:** §6 storage, worker-production/P6PrivateObjectStore, p6-image/submission/reconciliation, worker-configuration/application/package, P6 tests, source ledger pinned upload code.
**Build only:** narrow documented REST adapter/config mode and bounded server secret path; reuse existing domain/ports, formalize typed-fence and conflict/unknown semantics; update WORKER_APPLICATION_BINDINGS/package docs/tests centrally, not a wrapper pretending Supabase is an R2 binding.
**Must not build:** generic multi-provider framework, browser SDK access/public bucket/presign/upsert, lowered validation, active cron or paid fallback.
**Automated proof:** offline contract/concurrency/interruption matrix from §6; existing P6/native packaged order→proof→staff suite unchanged semantically; deliberate marker/CAS/denial/byte/time/privacy faults caught-restored.
**Manual proof:** inspect raw request/response schema through synthetic transport without credentials; list which hosted guarantees await Z4.
**Exit gate and permanent record:** offline parity evidence, no critical hidden assumptions; hosted approval remains BLOCKED until Z4; update app/config docs only for actual implementation.

### Z2 — Public delivery and Free compute budget
**Purpose:** save invocations without exposing private routes or losing presentation/validation.
**Entry gate:** Z0; C4 before topology-specific build changes; reuse existing build and security policy.
**Required reread:** §4F01–F12/§6 static+CPU, src/adapters/worker-package.ts, src/worker-asset-path.ts, scripts/build-worker.ts / verify-worker-assets.ts, frontend manifest/scripts/styles, public/native/package tests and official asset/header limits.
**Build only:** measured eligible public-asset routing/header generation and runtime CPU/heap/startup/subrequest profile with unchanged feature limits; preserve metadata document injection and admin embedding.
**Must not build:** blanket asset-first routing, new public admin bundle, weakened CSP/auth/image validation, duplicate app logic or paid optimization service.
**Automated proof:** byte/build determinism, MIME/headers/encoded-path/method/404/host/config failures, range/3D fallback/version-skew, existing 20k/25MiB limits and CPU worst-input indicative report.
**Manual proof:** desktop/mobile visual/AR/keyboard/slow/blocked-font/script smoke; inspect both-host access graph and documented quota assumptions; not hosted CPU acceptance yet.
**Exit gate and permanent record:** measured changes only, explicit hosted Z6 CPU check remaining or STOP on known infeasibility; no feature removed to pass.

### Z3 — Offline release package and reviewed manual workflow
**Purpose:** make a safe deployable staging profile after known source gaps close.
**Entry gate:** Z1/Z2 offline exits, C2/C4 decisions, complete configuration schema; no placeholders accepted as final values.
**Required reread:** §6 CI and C4 release-pair rules, existing backend-foundation.yml/secrets preflight, Wrangler/build entry, configuration/source-boundary/package tests; GitHub manual dispatch docs.
**Build only:** inactive canonical profile retained; separate validated staging profile/input manifest; manual exact-SHA deploy job with bounded operations, state receipt/concurrency/rollback, preflight before secret injection. Keep build+verify jobs credential-free.
**Must not build:** deploy-on-push, Environment-secret dependency, broad tokens, automatic migration/cron/domain changes, raw secret/artifact dumps or guessed Access AUD/hosts.
**Automated proof:** preflight staleSHA/missing inputs/wrong plans/mixed config/wrong-host/missing identity/bucket/database rejection, zero-credential build, dry-run, provenance hash, rollback compatibility; meaningful faults.
**Manual proof:** review precise resources/account effects/secrets movement/expected cost and recovery for failed second deployment; operator can identify outcome without retrying blindly.
**Exit gate and permanent record:** exact code CI/diff/secret review, minimal write authorization request prepared; no deployment made.

### Z4 — Approved Free data services and recovery rehearsal
**Purpose:** prove hosted PostgreSQL and private store guarantees before any customer submission.
**Entry gate:** Z3; C2/C5/retention/test reset/backup decisions; explicit owner confirmation for named Free resources/migration/secret writes.
**Required reread:** §6 storage/database/backups, SQL0001–0010/migration runner/roles, P6 contracts and provider exact current plans/endpoints/quotas.
**Build only:** authorized isolated synthetic staging DB/roles/TLS/Hyperdrive and private store; secure runtime/service credentials distinct from migration role, same Cloudflare token retained; validate pauses/quotas; synthetic connected race/fence/restore evidence.
**Must not build:** production data import, paid plan/add-on, public DB API/policies, unrestricted app role, personal data in CI, destructive cleanup or production restore.
**Automated proof:** actual independent DB connection/concurrent transactions/uniqueness/rollback/immutable audit; conditional image/fence races, zero-byte/typed marker/retrieval/error/quota tests and consistent encrypted DB+object restore in isolated target.
**Manual proof:** authorized operator verifies Free account/region/pause/restore status and key custody/RPO/RTO; tests expired/denied credentials/private anonymous GET/list denial; evidence sanitized.
**Exit gate and permanent record:** hosted parity/restore passed, configuration/evidence references secure; otherwise STOP, no silent R2 fallback and no “lossless” claim.

### Z5 — Approved identity, host and public-write protections
**Purpose:** establish real security before enabling reachable business capabilities.
**Entry gate:** Z3/C3/C4 and exact identity/session/team/recovery decisions; separately confirmed Access/Turnstile/rate/secrets setup; never provision identity through a guessed plan.
**Required reread:** §4F09–F11, admin-security/shell/logging, composition/configuration/worker-application, Access/Turnstile/worker-host docs and existing P3 tests.
**Build only:** exact public/admin destinations and approved testers, Access edge policy + existing in-app issuer/AUD/JWKS/email checks, CSRF, real Turnstile hostname/action/secret, independent signing keys and real rate binding. Protect public staging writes from unintended users without blocking the intended browser flow.
**Must not build:** bypass login, shared password/new customer accounts, blanket account-wide policy, wildcard workers.dev allowlist, public preview or dummy Siteverify acceptance.
**Automated proof:** wrong/absent/expired/wrong-AUD/email assertion, public-host admin denial, CSRF/origin failures, offboarding, wrong Turnstile action/hostname/replay, unavailable/deny rate limiter; canonical profile still inactive.
**Manual proof:** approved actor login on exact URLs; unapproved/offboarded actor cannot get workspace HTML/JS/CSS/API/proof even via alternate deployment/version/preview URL; test public challenges independently.
**Exit gate and permanent record:** identities secured and negative checks evidenced before any operational binding is exposed. No production activation implied.

### Z6 — Separately approved deployment and safety smoke
**Purpose:** supply a real protected review environment on free hosts, not a static/demo API.
**Entry gate:** Z4/Z5 and exact successful-CI SHA/profile/resources/rollback reviewed; explicit deploy/upload confirmation; synthetic fixtures/non-payable instructions/test-data reset approved; no real transfer.
**Required reread:** §§4/6/9, staging runbook, release receipt/previous pair and complete plan L8/L10/L11 safety gates.
**Build only:** deploy reviewed artifact to approved host arrangement with matching revisions while public writes remain protected; exact URL/config/schema/bindings receipt, then controlled synthetic exercise and real Free CPU observation.
**Must not build:** domain/DNS/paid plan/migration surprise, cards/live recipient, unrestricted public testing, log PII, claim success from green deployment alone or auto-retry unknown write.
**Automated proof:** public root/cart/assets/CSP/cache/static/API/method/host denials; quote/COD and InstaPay upload/review/order/payment separation; duplicate/lost reply/recovery, quotas/pauses/provider outage; CPU/heap/startup/subrequest headroom, no private cache/direct-store access. Verify schema and both artifact revisions.
**Manual proof:** desktop/mobile synthetic order and staff check with real Access/Turnstile, denied identity, offboarding/recovery/backup/incident; record environment/URL/actor/steps/expected/observed/private evidence reference and remaining limitations.
**Exit gate and permanent record:** safety checks passed and exact owner-accessible handoff (revision/URLs/login/synthetic fixtures/payment modes/reset/retention/limitations). Resource-budget or parity failure BLOCKS owner acceptance; never hand off a nonfunctional substitute.

### Z7 — Owner tests, notes and fixes
**Purpose:** obtain the user's actual full application experience before formal audit.
**Entry gate:** Z6 smoke and handoff complete; [single22-item checklist](OWNER_REVIEW_CHECKLIST.md) unchanged/pending until owner acts.
**Required reread:** that checklist, §4feature trace, current release receipt, manual device/AT/bfcache and operating decision gaps.
**Build only:** guide owner desktop/phone/keyboard/AT/COD/InstaPay/staff testing with synthetic data; collect exact findings, fix bounded related defects, rerun affected/full checks and redeploy only with required confirmation, then owner retest.
**Must not build:** agent-ticked approvals, substitute static catalogue for checkout test, audit-first shortcut, live transfer or newly invented business policy.
**Automated proof:** reproduce reported defects with failing tests, restore/fix, regression/secret/CI/security smoke per release; preserve two-host/data invariants.
**Manual proof:** owner records pass/fail/device/steps/notes for the existing checklist; separately arrange AT and actual persisted bfcache evidence if not already proven; untested items stay open.
**Exit gate and permanent record:** notes resolved/retested or explicitly blocking; owner separately authorizes resuming formal audit. This phase does not authorize audit by default.

### Z8 — Explicitly resumed formal audit
**Purpose:** evaluate the implemented/deployed system after owner tests, not declare this planning review a substitute.
**Entry gate:** Z7 and explicit owner's formal-audit authorization.
**Required reread:** existing full-project audit plan/map, complete plan L9/P0b, feature trace, source/provider/operating decisions and full current release evidence.
**Build only:** part-by-part source/security/SQL/payment/CSP/privacy/ops/accessibility/performance/device review with updated map; fix and independently retest findings; audit actual free-budget fit and data/recovery controls.
**Must not build:** automatic launch/domain/paid activation, accepting unchecked gates, replacing independent evidence with test counts.
**Automated proof:** full existing suite plus discovered negatives/concurrency/restore/secret/dependency/source/build integrity; meaningful failures and exact-CI evidence for changes.
**Manual proof:** actual staff auth/offboarding, private-proof lifecycle, approved device/AT/bfcache, backup/restore and external InstaPay procedure; report unresolved risk/owner by severity.
**Exit gate and permanent record:** authorized audit report with findings resolved or launch-blocking; owner acceptance separate, no automatic operational launch.

### Z9 — Paymob last, separately gated
**Purpose:** preserve intended hosted cards without making a merchant integration a prerequisite to testing COD/manual InstaPay.
**Entry gate:** core deployed tests/fixes/audit accepted; owner explicitly requests card stage and supplies current merchant-specific documentation/config safely; zero-cost hosting does not imply free transaction processing.
**Required reread:** complete plan L7/DEC04, P7 fixtures/state/replay/recovery, provider ledger and current merchant checkout/HMAC/callback/inquiry/refund/reversal evidence.
**Build only:** isolated real hosted-provider adapter after evidence, feature-gated sandbox; callback sole authority, amount/currency/integration/attempt correlation and unknown-outcome recovery; separate owner testing/audit delta for new code.
**Must not build:** card fields/PAN/CVV, browser-return paid authority, fake callback, staff paid override, unapproved live fees/merchant/account activation or second provider.
**Automated proof:** disabled-before-ready, tampered/replayed/wrong-amount/currency/integration callbacks, canonical signature, ambiguous create/inquiry/delay/reversal and hosted navigation; no raw provider payload/credentials in logs.
**Manual proof:** separately approved sandbox success/failure/cancel/delayed/duplicate callback/recovery with provider dashboard comparison and owner card UAT; no real money in staging.
**Exit gate and permanent record:** sandbox + card audit/retests/owner approvals before live enablement; if merchant/cost decision pending, retain feature implemented only to evidence level, hidden/disabled and explicitly unfinished, never silently removed.

### Z10 — Final launch, domain and continuous safe operation
**Purpose:** perform owner-approved operational release only after all applicable evidence, not merely publish a free hostname.
**Entry gate:** Z8 plus Z9 if enabling cards; all applicable DEC/P0b/manual/data/policy gates accepted, owner launch authorization, actual quota/load/recovery envelope accepted; no secret/legal defaults.
**Required reread:** complete plan L10/L11, SEO_READINESS_AND_LAUNCH_GUIDE.md, owner checklist/DEC ledger, current safe release/restore/runbook and provider effective pricing.
**Build only:** final owner-controlled custom-domain/DNS/SEO/indexing/canonical/routing cutover after separate confirmation; approved real recipient and operating policies; tested startup/observation/rollback; minimize paired deployments only if specifically reviewed. Domain registration/renewal/provider fees are separate owner cost decisions, not claimed free.
**Must not build:** buy domain, enable live payment/cron/delete records/paid services automatically; unprotect admin or erase audit/history during rollback; publicize staging/private pages to search.
**Automated proof:** final-host CSP/cache/host/Turnstile/Access/webhook/SEO/crawl/assets/API checks, exact artifact/schema/revision, backup/restore integrity and safe disable/rollback; effective free tiers reconfirmed.
**Manual proof:** owner authorizes real records and operating responsibility, staff external code/amount rehearsal, launch operator performs final customer/staff journey, incident/support and quota observation; record approved card/COD/InstaPay states.
**Exit gate and permanent record:** signed non-secret launch receipt with exact revision/hosts/modes/time/owner/evidence and residual blockers; ongoing quota/backup/retention/offboarding checks and provider-change re-evaluation assigned. No everlasting $0/uptime claim.

## 9. Scenario and release/rollback checklist

Run the existing complete-plan §10 test matrix PLUS storage parity, static routing and Free-resource cases above; do not replace it with happy paths. Must retain: quote stale/tamper; COD due/collection; manual transfer/code/capability and invalid proof; exact replay/concurrent duplicate/lost replies; staff stale revision/reject/paid-check; unavailable/paused/full DB/store/Turnstile/rate; wrong identity/host/preview; privacy on disconnect/tab/navigation/refresh/real bfcache; source asset/style/fonts/3D/AR/fallback; migration roles/immutable history; backup+byte mapping/restore; payment-disable and identity offboarding. Every failed scenario names phase/owner and blocks corresponding acceptance.

Release record before write: explicit consent scope, intended account/Free plans, CI SHA+artifact hash, schema/config versions, both exact hosts/revisions, dependency/binding identities held securely, secret names only, enabled payment modes, audience/tester scope, synthetic fixture/reset/retention approval, resource envelope, expiry/recheck trigger, previous compatible artifact/config/pair and rollback operator. Never secret values or customer records.

Failure ordering: unknown setup/deployment result → inspect status/read-only before any replay; second deployment fails → retain compatible old pair or deny writes; CPU/quota/security/parity failure → disable affected public writes/payment safely, retain committed receipts/payment/audit, use truthful approved support, no browser-store fallback or another transfer request. Roll back code only with schema/config/storage compatibility; backend conversion rollback cannot point new-store keys at R2. Never roll back DB/payment evidence as routine deploy undo. Restore requires separate incident confirmation, isolated rehearsal and reconciliation before reopening. Test rollback itself before owner handoff, not for first time during live incident.

## 10. Risk register, ownership and next action

| Gap | Status / owner | Required evidence / blocked phase |
|---|---|---|
| GAP-ZERO-COST-CONFLICT | OPEN / owner + engineering | C1/C2/C3 approved choices and verified non-metered active tiers; blocks claims of full $0 deployment readiness |
| GAP-PROOF-STORE-PARITY | OPEN / backend/security | Z1+Z4 create-once/fence/zero-byte/metadata/private/unknown-outcome/retention parity, no S3-assumption; blocks replacing private-r2 |
| GAP-FREE-COMPUTE | OPEN / backend/performance | Z2 indicative + Z6 hosted worst-input CPU/heap/startup/subrequest budget; blocks working-Free claim |
| GAP-PUBLIC-ASSET-BYPASS | OPEN / frontend/security | Exact policy/headers/host/private-route parity before bypass; optimization is not permission to weaken host checks |
| GAP-STAGING-HOST-MAPPING | OPEN / owner+deployment/security | C4/topology approval, real exact host destinations/denials, artifact-pair/update/rollback proof; blocks release |
| GAP-STAGING-DATABASE | OPEN / owner+DB engineer | C5/Z4 actual Neon Free DB/schema/TLS/roles/cache/idle/suspension and backup/object restore; Hyperdrive is not a database |
| GAP-ZERO-COST-RECOVERY | OPEN / owner+operations | Accepted RPO/RTO/retention, encrypted independent DB+proof backup capacity/key custody and actual restore; blocks real data/launch |
| GAP-OWNER-REVIEW-ENV | OPEN / deployment+owner | Z6 real protected working review URLs and handoff; all22 checklist items remain unchecked |
| Existing real-device/AT/bfcache/DEC01–13/P0b/fullL8/L9/Paymob gates | OPEN / named existing owners | Not closed by this plan, two reviews or CI; sequence as Z7–Z10 |

**Next safe action is Z0 source-only feasibility and the three narrow choices C2/C3/C4, not R2 activation or another token-permission retry.** Confirm whether external free private storage and two same-artifact staging deployments are acceptable, and whether Free Access payment-method onboarding is acceptable. Owner's general request to create the best plan is not a fabricated “yes” to these consequential choices. Engineering owns implementation/proof, not asking the owner to solve technical routing/SQL/adapter details. No formal application audit or connected write starts in this planning task.

## 11. Planning review and verification record

Six passes performed for this plan: discovery/reality (current source vs old tables); scope/contract (F01–F18 and DEC01–13); technical/security/provider (Free billing/CPU/storage CAS/headers/backup); phase-design (Z0–Z10 dependencies/entry/exits); cross-document adversarial (current overlay vs historical R2/one-Worker/source checkpoints); final readiness (tests/faults/reviews/request comparison/publication evidence recorded in four permanent working records and map§3.56). These are PLANNING passes, not completion of the postponed formal application audit.

Review1: independently trace public input→server quote→transaction→receipt→private proof→external-match staff action→recovery, plus static bypass and provider plan limits. Review2: challenge consent/zero-cost/availability claims, all18 feature rows, no-card/host conflicts, DB+object restore, paired release/rollback and owner-test-before-audit order. Reopen any affected phase if later evidence changes a premise; no fixed number of reviews proves absence of bugs.

This revision changes only planning/docs/document guards. No runtime, backend source, SQL, dependency, workflow, token, policy, provision, deploy, scheduler, domain or payment activation. No new cloud/token call needed. Actual verification/fault-restoration/push/exact-CI outcomes are recorded when observed, not predicted; see current working records. New manual/provider tests above are REQUIRED FUTURE WORK, not passed results. Preserve all22 owner checkbox lines unchanged. The finished plan makes unknowns executable blockers; it does not claim the desired infrastructure is already fully free, provisioned or accepted.
