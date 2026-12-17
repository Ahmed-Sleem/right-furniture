# L9 chunk24 — measured performance assessment and full-project audit plan

## Current chunk36 override — verified feasibility and complete remaining launch scope

[FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md](FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md) is the current evidence/remaining-work overlay: actual local workerd D1/SQLiteDO2MiB/atomicity experiments, dashboard analytics trigger/query-budget analysis, ALL inherited gaps/decisions/testing/audit phases and late additional-product intake. **Launch COD and InstaPay ONLY. Paymob is future-only, not a launch prerequisite or final task.** Older Paymob-last/merchant/sandbox instructions below are historical and superseded for this release. Existing dormant safety code remains disabled; no card/provider work required now.

D1-only private receipt storage is NOT approved by local green checks: measured binding/profiling warnings remain. Evaluate private SQLite Durable Objects as an explicit alternative before broad port; real Free CPU/no-card/recovery/resource acceptance remains unverified. No provisioning/deployment/payment method/security write/formal audit resumed. No analytics runtime change in this investigation. All22 owner checks remain unchecked; former card-setup checkbox is replaced with owner-requested late-product acceptance, other21 unchanged. Core owner tests/fixes precede explicitly authorized formal audit, then product delta/tests/owner review/audit delta before separately approved final-domain launch.

Historical chunk24 baseline sections are followed by chunk25 and **Chunk26 current disposition** below; chunk26 is current and retains all unfinished audit/owner acceptance gates.

Date: 2026-11-29. Baseline source: `3cac9d6020412dd11832672045dfe705d53d2379`. **Assessment and audit planning only; no production optimization or full-audit/launch acceptance claim.** Current application code, assets, headers, dependencies and activation defaults are unchanged. Use [repository map](REPOSITORY_MAP.md) §3.46 and [complete launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md) for ownership/release gates.

## Reproduction and bounds

From `archive-extras/backend`, after the locked install:

```sh
npx tsx scripts/measure-performance.ts /tmp/rf-performance.json 3
npx tsx --test test/performance-probe.test.ts
```

The diagnostic builds the real official Worker package once, then reuses the unchanged-package fixture, synthetic SQL/infrastructure and shared native HTTPS bridge. No alternate implementation of the application/authentication/business rules, live provider, account, customer data or production analytics. Each sample creates a fresh browser context (empty browser cache/storage), blocks service workers, and uses a visible page with normal motion. No request routing: Playwright routing disables HTTP cache. Cache is enabled within each cold load; existing public header policy is honored. Pin: Chromium `158.0.8127.0`, Node `v22.22.3`, Linux x64. Desktop/narrow use the desktop browser identity and default DPR1; narrow viewport is **not a physical phone/mobile CPU**.

| Profile | Viewport | Latency | Download | Upload | CPU slowdown |
|---|---|---:|---:|---:|---:|
| desktop | 1280×900 | 40ms | 1,250,000 bytes/s (10Mbps) | 125,000 bytes/s | 1× |
| narrow | 390×844 | 150ms | 200,000 bytes/s (1.6Mbps) | 93,750 bytes/s | 4× |

CDP `Network.emulateNetworkConditionsByRule` uses an empty-URL matching rule; `Emulation.setCPUThrottlingRate` sets the explicit factor. No navigator connection-state spoof. Each run waits for splash readiness/body `ld` removal and existing cart initialization, then observes another fixed2seconds. Latest LCP entry **before input**, windowed CLS (exclude recent input; <1second gap and <5second session), long tasks and completed resource timings are recorded. Separate requested-path evidence catches requests still in flight or blocked/failed, not just completed Resource Timing entries. Afterward: search `sofa` → first product → add → close product → open cart → verify item → fixed1second observation. Reports include post-interaction observations and **sampled Event Timing maximum**, not field INP or a complete user journey. No checkout submission/proof/widget/3D/AR activation is involved.

The HTTPS bridge buffers bodies, does not model deployed CDN compression/edge geography/cache, real Cloudflare CPU, Hyperdrive/PostgreSQL concurrency, radio or physical devices. Encoded body sizes below are observed local asset body bytes, not real CDN billed transfer or compressed deployment estimates. Resource counts exclude the navigation document. Browser LCP may be a splash logo or animated text, so do not substitute its small desktop value for time-to-useful-product. Results are three local samples per profile, not percentiles or field certification. No speed improvement is claimed and there is no CI timing budget.

## Evidence: unchanged package, final sequential three-run assessment

Worker script SHA256: `3ea78ca3dad8a8ff46aa7979e7b0d8f24a05a97dccfd3518e4f13f8a18d971f5`. JSON attribution and logs were written to OS temporary files `/tmp/rf-chunk24-final.json` and `/tmp/rf-chunk24-final.log`; sanitized results retained here, raw machine-local timings are not shipped assets.

| Profile/run | Ready ms | Pre-input LCP ms | Windowed CLS | Sampled interaction max ms |
|---|---:|---:|---:|---:|
| desktop1 | 1478 | 396 | 0.283396 | 192 |
| desktop2 | 1447 | 348 | 0.283396 | 176 |
| desktop3 | 1429 | 320 | 0.283396 | 184 |
| narrow1 | 7865 | 9376 | 0.103338 | 240 |
| narrow2 | 7877 | 9372 | 0.103338 | 232 |
| narrow3 | 7849 | 9356 | 0.103338 | 216 |

- Desktop median ready1447ms/LCP348ms; LCP is splash `.sb1 > img.rf-brand-img` (`/assets/brand/logo-dark.svg`), **not product readiness**. 33completed resources /1,468,272encoded body bytes, 0observed long-task ms in the pre-input window.
- Narrow median ready7865ms/LCP9372ms; latest LCP is the active intro description `.rf-cutout-info.is-active > p`, not the product image. 29completed resources /1,427,236encoded body bytes; long-task total median245ms, range241–275ms. Sampled interaction median232ms vs desktop184ms is lab evidence only, not field INP or a pass/fail decision.
- All six samples passed native visibility/API presence, browser/bridge error, foreign-origin request, no provider verification/JWKS activity and pre-input lazy vendor/model guards. Search/add/cart worked through actual public assets in the real package. This says nothing about real AR/provider/AT acceptance.

## Findings and next bounded implementation order

1. **GAP-L9-INTRO-LAYOUT (OPEN).** Largest shifts consistently occur at intro readiness/layout: desktop one shift≈0.282247, narrow≈0.103338, with `.rf-cutout-word` sources. Smaller splash-progress/font/nav shifts also exist. Source `layout()` sets measured title top/font/image placement after fonts and all five image decodes; existing loading overlay does not make underlying shifts irrelevant to browser metrics. Attribution localizes the symptom but does not prove which individual property contributes how much. Next investigate stable pre-reveal geometry (including font-ready/splash/hidden content semantics), preserve all five products, safe bounds, navigation, reduced motion and accessibility; compare same profiles before/after and inspect real rendered layouts. Do not simply suppress observers, hide useful content longer or delete animation/product requirements.
2. **GAP-L9-INTRO-LOADING (OPEN).** All five intro cutouts preload and readiness awaits all five decodes. In narrow run1 `flick.webp` is the largest cutout252,642bytes, while initial `right-sofa.webp`110,632bytes is downloaded twice (preload plus image); it is also used in the grid. Current packaged non-fingerprinted asset `no-store` policy explains why within-load reuse cannot be assumed even with cache enabled. No cache/security policy changed. Investigate exact initiators/cache headers and selected-hero versus warm-pool readiness together; preserve glitch-free manual/auto navigation. Use existing digest/asset ownership rather than broad cache relaxation or duplicate URL/version systems. Checkout JS151,325raw bytes also arrives on entry; whether safe deferred loading is worth the complexity needs separate evidence, not assumed benefit.
3. **GAP-L9-INTERACTION-ASSESSMENT (OPEN).** Trace sampled search/open/add/cart tasks only if optimizing this path; measure representative real-device/deployed interactions before judging INP. Do not install a telemetry/third-party SDK as a shortcut or weaken checkout/payment authority.

**Decision:** no speculative production optimization in this checkpoint. A comparable baseline and causal-isolation work are prerequisites for a bounded fix, not permission to call L9 complete. First implementation candidate is intro geometry/loading; preserve lazy3D/AR, admin no-store, catalogue/prices, original intent and original-unit cart debit, manual payment/fulfilment,1year warranty/bed-only assembly/EGP1000shipping/14day support/phone-only policies.

## Measurement integrity, deliberate faults and reviews

Deterministic tests cover CLS gap/session boundaries/recent-input/validation/order, exact profile/CDP/cache settings, unsupported/hidden/missing-LCP rejection, valid interaction aggregation and null (not zero) for no sampled event. The native test runs both profiles without wall-clock pass thresholds. It checks actual observations/asset guards/report persistence. Existing bridge/package/browser authority checks are reused, not reimplemented.

During development, an invalid checkout selector was removed in favor of the agreed search/product/add/cart diagnostic, not a fake checkout. A nested named helper inside Playwright init-script serialization broke browser execution (tsx helper not injected); the real browser correctly rejected missing LCP. Inlined browser-safe attribution restored real measurements. Initial cache-disabled/routed trials were discarded and all three final samples/profile rerun with cache enabled. A deliberate eager-vendor fetch initially escaped a completed-resource-only guard: fixed by observing request starts separately, reran fault and all final samples. This caught a genuine false-negative check rather than weakening it.

12 intentional mutations detected/restored: CLS gap,5second boundary,recent-input exclusion,invalid values,chronology,disabled cache,wrong throughput units,unsupported API,missing LCP,hidden page,false zero interaction,eager vendor request. Four final document status/map/open-finding/incomplete-audit faults were also detected/restored (16total). Two manual reviews: (1) source/API/math/cache/metric lifecycle, no false field claims, no domain or header changes; (2) independent request-start versus completed-resource coverage, init-script serialization, resource cleanup, artifact privacy, exact observations and audit boundaries. Second review prompted the request-start correction. Final verification/publication receipts are recorded in the implementation log.

## Full-project audit plan and coverage map (not yet completed)

Every part must reread its owners/contracts, trace real reachable paths through storage/headers/permissions, inspect error/timeout/retry/reload boundaries, run existing focused tests, add only necessary regression checks, deliberately break/restore every new check, make bounded fixes, perform two reviews and rerun central verification before publication. Record findings as severity + exact source/route + reproduction + affected authority + fix/verification status. Keep historical/synthetic evidence distinguished from current release truth. Do not count file inventory or green tests as a full code audit.

| Order / bounded part | Source/contract owners | Required inspection/evidence | Current state |
|---|---|---|---|
| A — measured intro fixes | canonical `frontend/scripts/storefront.js`, `styles/{base,intro}.css`, runtime entry/preloads, digest builder/registries | isolate findings1/2 above; same-setting before/after, visual/motion/safe-bound checks, reversible provenance, no broad caching bypass | OPEN; baseline only |
| B — runtime and build/provenance | runtime manifests/assets, frontend registries/provenance, development builders/guards, package/lock/TS/CI, archived references | complete reachable asset/source inventory; regenerate consistency, no private/test assets, licenses, dependency/support/bundle budgets, staged versus deployed claims | OPEN |
| C — public catalogue/cart/checkout | catalogue/gallery/mappings, shared client/DOM/currency/schema, L6 controllers/entry/forms/persistence + P4 workflow/service/repository/migrations | identity/stock/quantity/quote, cart revisions/cross-tab/debit, original intent/nonreplacement, idempotency, contact/zone/COD/InstaPay, errors/reload/unknown outcomes | OPEN |
| D — private proofs/reconciliation | multipart/normalization, P5 workflow/service/repository/private R2, proof migrations; scheduler policy/admission/fence/lifetime | type/size/magic, private locators, durable fences/late writes/overlap/leases, fair retry, default-off scheduling, operator visibility/retention boundaries | OPEN; local scheduler evidence is not cloud acceptance |
| E — staff access and operations | Access/JWKS/CSRF/rate/security headers, P6 staff routes/service/repository; admin client/DOM/paging | exact hosts/roles/identity, no-store, permissions/cursor bounds/CAS, payment and fulfilment staff-only state machine, private viewer, retries/stale tabs | OPEN |
| F — Worker security/integration | Worker/application/package/config/adapters, SQL sessions/R2/provider adapters, migrations, native package/browser/TCP fixtures | binding/default validation, header/cache/CSP/path/body/time bounds, actual artifact integration, no unintended public authority, session cleanup/cancellation semantics | OPEN; real PostgreSQL/Hyperdrive remains end gate |
| G — UX/content/accessibility | canonical styles/HTML/scripts and public/admin/checkout shared primitives, presentation/policy tests | keyboard/focus/labels/live errors/reduced motion/contrast/responsive/loading/empty states, accurate policy/one-year copy, no demo or universal assembly, accessible safety/privacy | OPEN; real AT/device review end-only |
| H — runbooks/release/docs reconciliation | launch plan, map, READMEs, owner checklist, deployment/rollback/backups/restore/retention/monitoring/payment runbooks, audit/log/roadmap | reconcile claims with current source, list every unresolved release gate, independent full regression/security/credential scan, package evidence and rollback/recovery completeness | OPEN |
| I — owner/P0b acceptance | existing `OWNER_REVIEW_CHECKLIST.md` and launch-plan gates | all22 human/device/AT/cloud/provider/real SQL/retention acceptance tasks together at end; separate authorization for connected infrastructure | NOT STARTED; end-only |

Use existing launch-plan L8/L9 exits, not a parallel roadmap replacing them. Audit findings can require another bounded code chunk before moving to the next part. No merge/deployment/default/provider/account/cron activation is authorized by this plan. Scheduler stays locally implemented/inactive. Paymob remains disabled/last. Nothing here closes L8/L9 or asks the owner to perform tasks early.

### Primary method references

- https://github.com/GoogleChrome/web-vitals/blob/main/README.md — lifecycle/visibility/field/iframe limitations; no library installed.
- https://github.com/GoogleChrome/web-vitals/blob/main/src/lib/LayoutShiftManager.ts — strict1second-gap/5second-session CLS window semantics; test-only math, not a production vitals implementation.
- https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Network.pdl — by-rule throttling, bytes/second/ms and separate navigator-state override.
- https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Emulation.pdl — CPU slowdown factor.

### Restored verification receipt

171project/375backend/strictTS/build/audit0/public3viewport-font/native11/packaged3 PASS; independent51/51; focused current-doc/provenance127/127. Fresh locked install161installed/162audited/0vulnerabilities,16meaningful faults restored/two manual reviews,974text credential scan0new candidates, protected production/default/owner files unchanged, diff check passed. Exact active-branch CI/remote/clean proof follows publication, not a deployment or L8/L9/full-audit acceptance claim.

## Chunk25 current disposition — geometry fixed locally, image-loading work still OPEN

2026-11-29; supersedes the chunk24 baseline's initial layout status only. **GAP-L9-INTRO-LAYOUT locally fixed** for the initial unmeasured decorative-word shifts; small splash/font/nav shifts remain observed. **GAP-L9-INTRO-LOADING remains OPEN**, as does GAP-L9-INTERACTION-ASSESSMENT. Audit partA is partially complete, not all intro performance work or partsB–I.

Causal isolation first appended one test-only CSS response rule over baseline449e605 (unmodified module, deliberately altered diagnostic response): desktop CLS0.283396→0.001162/narrow0.103338→0.000157, unchanged readiness/LCP. This identifies pre-ready decorative title paint, not a reason to hide useful content longer. Production fix uses the existing `#intro.is-ready` boundary: only `.rf-cutout-words` are `visibility:hidden` before measured layout; they remain measurable, then reveal in the same task/time as before. Existing words were already decorative/aria-hidden. Images, descriptions, controls, all-five decode/fonts gate, preload order, autoplay, geometry math and post-readiness incoming/outgoing transitions are unchanged. MDN's [visibility reference source](https://github.com/mdn/content/blob/main/files/en-us/web/css/reference/properties/visibility/index.md) confirms hidden retains layout, unlike display:none. No production telemetry, observer filtering or arbitrary delay was introduced.

The new full-page native test also exposed duplicate ArrowRight/Left ownership (intro listener plus general Escape dispatcher), skipped by the isolated intro VM. Removed the general dispatcher's arrow handling; the intro listener is now the one owner with existing product-modal/checkout-body/text-input suppression and explicit no-navigation-before-ready. Physical keys now move exactly one piece in either direction. General Escape behavior, auto/swipe/button controls and staff/payment/cart authority stay unchanged.

### Same-setting before/after, three sequential samples per profile

Exact unchanged-package measurement procedure/profile/cache/motion from chunk24; new before samples used449e605 again in this continuation. Before Worker script SHA256 `3ea78ca3dad8a8ff46aa7979e7b0d8f24a05a97dccfd3518e4f13f8a18d971f5`, final after `469d0e094f347ff3375307a9d75b73a3208a3d466a6d515e89e831c0e993e617`. OS-temp evidence `/tmp/rf-chunk25-{before,after-final}.json` and matching logs; original raw files are not checked in.

| Profile | Before CLS (all3) | After CLS (runs1/2/3) | Median readiness before→after | Median pre-input LCP before→after |
|---|---:|---|---|---|
| desktop | 0.283396 | 0.001162 /0.001162 /0.001162 | 1436→1440ms | 336→344ms, splash logo |
| narrow | 0.103338 | 0.000097 /0.000097 /0.000157 | 7881→7856ms | 9388→9332ms, active description |

This is a **measured local layout-stability improvement**, NOT a loading-speed/field-INP/deployed/physical-phone claim. No meaningful readiness/LCP improvement is claimed. Resource counts stay33desktop/29narrow; body bytes grow77 to1,468,349desktop/1,427,313narrow. Canonical intro CSS9421→9574bytes (+153), classic JS91966→91890 (-76); deterministic gzip9/mtime0 CSS2581→2652/JS29153→29120. Byte change is footprint, not a runtime speed claim. Sampled interaction median desktop224→208ms/narrow208→272ms varied and is NOT INP or evidence of improvement/regression causality; representative interaction/deployed acceptance remains open. Do not hide the remaining≈7.9s narrow readiness problem behind the improved CLS result.

### Regression coverage and review

Centrally discovered native `intro-readiness.test.ts` reuses official Worker build/package/HTTPS/probe fixtures. It holds actual cutout responses before release, proves hidden-but-measurable five-word loading geometry (controls not hidden), no premature key navigation or first-load word shift, then all-five decode/readiness/reveal and single-step forward/reverse navigation. It verifies outgoing words stay visible, normal/reduced transitions, viewport resize/safe bounds/no horizontal overflow and no eager vendor/models/widget/provider work. Separate font+one-image404 case asserts the failures truly happened and existing rejection fallback still reveals. Product-modal guard uses the actual product UI; checkout guard uses only its synthetic `cop` visual state, without mounting a provider widget/submitting checkout; real checkout journeys remain covered elsewhere. No timing pass/fail budget.

Native test development found a masked check: an input retained focus after closing search, so the input guard rescued a broken checkout guard. Test now focuses a non-input control first; the broken checkout guard genuinely fails. Initial screenshots also caught the legitimate900ms product close animation still in progress; the test now awaits actual overlay retirement, not a sleep. Desktop/narrow/reduced and blocked-font/failure screenshots are OS-temp artifacts, manually reviewed. Reversible `intro-readiness-correction.json` is applied first only in provenance identity tests; semantic/browser tests consume real current emitted bytes. Builder removes only obsolete digest assets. Two manual reviews trace (1) visibility/readiness/geometry/five-image/motion semantics and real key ownership, (2) unmasked guard subjects, error cleanup/serialization/synthetic-vs-real boundaries, provenance chain, screenshots and complete source diff. Final restored/fault/publication receipts follow in permanent logs.

Next bounded work remains intro loading causal isolation (five-cutout contention/repeated no-store initial hero), then audit partsB–H and end-only all22 owner/P0b acceptance. Do not relax public/admin cache policy, change provider/default activation, renew intents or repeat completed scheduler/cart-estimate work. Paymob stays disabled/last.

Chunk25 final proof: restored central172project/376backend/strictTS/build/audit0/public3viewport-font/native11/packaged3; independent52/52; final focused135/135, including latest readable full-hash provenance.18meaningful faults restored, two reviews/screenshots/fresh install/976textscan0new/protected-boundary/diff checks PASS. Staged public241files/75429639bytes/max3115291 (+77), Worker955.10KiB raw/218.26KiB gzip. Publication exactCI/remote/clean follows in Git/CI/final report; no deployment or full-audit acceptance.

Final review also anchored resize assertions to the current native viewport height, not just mutually consistent old geometry. Removing the real resize listener now fails that exact assertion; restored native check passes. This18th fault is included in the final campaign.

## Chunk26 current disposition — redundant intro transfers fixed locally

2026-11-29; supersedes chunk25's open redundant-preload loading finding. **GAP-L9-INTRO-LOADING locally fixed** for the demonstrated duplicate-cutout transfer/contention cause. All-five decoded reveal remains an intentional existing requirement, not a new optimization target. Audit partA's bounded measured source fixes are complete locally; **audit partsB–I remain OPEN**, along with GAP-L9-INTERACTION-ASSESSMENT and real deployment/device/AT/provider/operational gates. No fullL8/L9 or optimal-load-time claim.

### Cause, candidate comparison and minimum source change

MDN's [preload source](https://github.com/mdn/content/blob/main/files/en-us/web/html/reference/attributes/rel/preload/index.md) describes early fetch scheduling/cache reuse where appropriate; [img source](https://github.com/mdn/content/blob/main/files/en-us/web/html/reference/elements/img/index.md) distinguishes eager/default behavior, fetch-priority hints and browser-defined lazy proximity. The current real package intentionally applies no-store to non-fingerprinted cutouts. A completed preload cannot be assumed reusable when the JS consumers arrive later. Native resource evidence showed right-sofa110,632bytes and couchy38,862bytes each transferred twice. Supplying more hints or relaxing cache headers would be the wrong fix here.

Diagnostic-only response mutations (not production code): removing only right-sofa hint left couchy duplicated (narrow7300ms ready); removing all five hints yielded7116ms/each cutout once. An extra room-image lazy/default-priority experiment yielded7131ms, same request counts; those room cards remain within the browser's preload proximity. Reject the room change for lack of demonstrated benefit. Do not add a lazy-loader/manifest/digest system merely to avoid deleting redundant hints.

Production delta is **only five head cutout preload lines removed from `runtime/index.html`**. Both brand SVG hints remain. No image asset/URL/dimensions, canonical JS/CSS, decoded readiness, navigation/animation, preload of brand, module/parser ordering, private/admin cache policy, server/SQL/payment authority or dependency/config/default changes. The existing script eagerly creates the actual five image consumers and waits for all five decode/font promises exactly as before. HTML-only `intro-loading-correction.json` reverses that declared deletion before earlier provenance layers; semantic/native fixtures still use current bytes, not restored hints.

### Comparable final before/after evidence

Fresh sequential3runs/profile with the exact pinned browser/CPU/network/cache/motion/readiness/sampling method described above; no response mutations in these acceptance runs. Before source805f490, Worker script SHA256 `469d0e094f347ff3375307a9d75b73a3208a3d466a6d515e89e831c0e993e617`; after `24569a11cfaa05f024313b73aae62ca32fb431e34d7ef86d2f4ae8856d03c0f9`. Evidence `/tmp/rf-chunk26-{before,after}.json` and matching logs, no raw diagnostic assets in Git.

| Profile | Ready before runs ms | Ready after runs ms | Median ready before→after | Median pre-input LCP before→after | CLS before/after |
|---|---|---|---|---|---|
| desktop | 1527 /1429 /1432 | 1388 /1360 /1367 | 1432→1367ms | 348→312ms, splash logo | 0.001162 /0.001162 |
| narrow | 7916 /7885 /7853 | 7129 /7136 /7123 | 7885→7129ms | 9376→8604ms, active description | 0.000157 /0.000157 |

Narrow median readiness improves≈756ms (9.6%) in this local lab; desktop≈65ms. Narrow latest pre-input LCP improves≈772ms in the same observation window. This is measured lab evidence, not field/real-phone/CDN/Cloudflare certification; LCP remains text/logo rather than a substitute for useful product readiness. Narrow readiness is still≈7.1seconds; do not call loading instantaneous or globally optimized.

All five cutouts are requested once as image consumers, with one completed nonzero transfer per path. Pre-input resources33→31desktop/29→27narrow; encoded resource body bytes1,468,349→1,318,855desktop/1,427,313→1,277,819narrow, a149,494byte reduction in both profiles. Navigation HTML is excluded from resource totals and shrinks508bytes separately. Staged asset body sizes do not shrink: files are unchanged. No real CDN compression/billed transfer claim. Sampled Event Timing medians200→192ms desktop/256→224ms narrow are not INP or representative field interaction proof.

### Regression and acceptance boundaries

Existing native readiness/failure/motion/key/resize tests now explicitly reject cutout preload hints while preserving both brand hints and the exact successful cutout `no-store` headers. The real-package lab test verifies request-start counts AND completed nonzero image-initiator transfers for each of five paths, without hardcoding timing budgets. Existing five-image/font hold and decode-rejection tests remain; no first-hero-only shortcut. The older VM test's head-href assertion was deliberately replaced by the new no-hint contract; its actual image-consumer/dimension/provenance/alpha checks remain. Full current bytes/registry identity checks guard the declared HTML-only change.

Deliberate faults exercise reintroduced hint, missing brand, relaxed actual package cache policy, missing real image consumer, real duplicate request, zero completed transfer, corrupted provenance and current-document boundaries; all must be restored before final verification. Two manual reviews trace (1) preload/cache/initiator causality, minimum source scope/all-five visual readiness, (2) request starts versus completed entries, failure-subject validity, provenance composition, privacy/cleanup, screenshots and full diff. Existing native desktop/narrow/blocked-font captures are reused for visual review; no physical-device claim.

Next: full-project audit partB (runtime/build/provenance/dependencies/CI support and packaged-public boundary), then C–H and end-only I. Keep real-device/deployed performance and interactions visible as acceptance work rather than speculative intro redesign. All22 owner/P0b tasks remain at the end; no merge/deploy/default/provider/account/cron activation, scheduler inactive, Paymob disabled/last. Preserve1year warranty/bed-only assembly/EGP1000shipping/14day support/phone-only/original intent/nonreplacement/original-unit debit/staff-only manual payment and fulfilment.

Review2 additionally found GAP-AUDIT-B-BUILD-LABELS (OPEN for next auditB): a normal dist bundle and OS-temp diagnostic bundle have different generated source-path comments/CommonJS registry key labels. Retained both outputs and verified all200differing lines are exactly the same root-prefix substitution, with no other function body/embedded config/document change. Normal dist module977512bytes/SHA25699fc5a297617ac5ea92a1bd08d0796bfac960d2e07d136c3219bd87f1554efe0; diagnostic module987912bytes/SHA25624569a11cfaa05f024313b73aae62ca32fb431e34d7ef86d2f4ae8856d03c0f9 (matches the measured artifact). Before/after diagnostics use the same output-root shape and official unchanged build/transport; hashes above identify the actual lab package, NOT bit identity with normal dist. Module labels must be reviewed for deterministic/release-artifact evidence in partB; no product/asset/cache/authority modification or deployed exposure is inferred. OS-temp diff evidence `/tmp/rf-chunk26-build-normalization.log`; labels are local build metadata, not customer data. No bit-identical/deployed/real-cloud claim.

Chunk26 final proof: restored central173project/376backend/strictTS/build/audit0/public3viewport-font/native11/packaged3; independent52/52; final focused136/136.11meaningful faults restored, two reviews/screenshots/fresh install/977textscan0new/protected-boundary/diff PASS. Staged assets241files/75429639bytes unchanged, HTML-508, normal module954.60KiB raw/218.19KiB gzip; diagnostic label/hash distinction above remains explicit for auditB. Publication exactCI/remote/clean follows in Git/CI/final report, not a deployment or full-audit acceptance claim.

## Chunk27 finishing override — no formal audit started

Owner now requires known implementation finishing → owner tests → formal audit only on return/authorization, superseding the prior “next partB/end-only review” sequence. GAP-AUDIT-B-BUILD-LABELS is closed locally as known implementation work using canonical official Wrangler `minify:true` and exact normal-dist/OS-temp Worker byte comparison. Historical chunk26 diagnostic hashes/measurements remain unchanged and are not relabeled as current minified release performance. No new comparable performance run or speedup is claimed. FullL8/L9, field/device/interaction/deployed/cloud/database/provider/AT/bfcache/retention acceptance remain open. See map§3.49 and the single owner checklist for available and unprovisioned test surfaces.

## Chunk28 sequence override — deployed owner tests before audit

The owner explicitly selects free workers.dev staging, custom domain only at final launch. Finish preparation → individually approved token-using setup/deploy → deployment safety checks → owner tests/notes → fixes/retests → explicitly authorized formal audit → approved domain launch. Repository secrets only/one token/fresh confirmation before EVERY use including read-only validation/run/retry. No formal audit started or cloud token used. Follow the current Workers staging runbook/map§3.50; two-host mapping/database/cloud/P0b/real-device/AT/retention gates remain open. This supersedes earlier next-audit/end-only-review language.

## Chunk29 consent override — safe reads authorized, audit still paused

Owner now authorizes routine safe read-only Cloudflare discovery without repeated confirmation; this supersedes ask-before-every-use. Big/risky writes/deployments/provisioning/migrations/deletions/DNS/Access/secrets/billing still require explicit confirmation. The fixed manual metadata job does not perform a formal audit or deployment; host mapping/Neon/staging acceptance remain OPEN. Free staging→owner tests/notes/fixes→authorized formal audit→domain launch remains unchanged. See map§3.51/current Workers staging runbook.
