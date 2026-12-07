# GUI and backend-readiness audit

**Audit date:** 2026-11-29

**Scope:** Current static runtime GUI, its executable regression contracts, runtime deployment boundary, and the available backend planning material.

**Explicit boundary:** This audit does **not** start, scaffold, configure, or deploy a backend. No production runtime code was changed as part of the audit.

## Evidence collected

- Read the governing rules, repository/deployment contract, active audit, roadmap, changelog, implementation log, current runtime source, and the complete available backend checklist.
- The initial static audit ran 36 Node subtests. The final v3.2/v1.2 phase-complete re-audit runs `node --test archive-extras/development/tests/*.test.js`: **45/45 pass**, including the backend-plan and reusable-playbook document guards.
- The current `python3 archive-extras/development/scripts/verify_project.py` run passes inventory/asset integrity, **45 static Node subtests**, **9 backend foundation tests**, dependency audit, strict TypeScript build, and **3 inline plus 7 external JavaScript syntax checks**.
- Served `runtime/` on `0.0.0.0:4174` and verified `200` responses for the storefront root/index, checkout bridge, dashboard, catalog/detail/gallery/tag/model scripts, and an intro cutout. The served `index.html` byte-matched the workspace copy.
- Parsed all three static runtime documents. No duplicate static IDs, missing `alt` attributes, broken non-template local `src`/`href` references, unresolved static fragment links, or production `console.log` calls were found.
- No Chromium, Chrome, Firefox, Playwright, Puppeteer, or other browser renderer is installed in this workspace. Visual pixels, real keyboard focus traversal, screen-reader output, touch gestures, AR camera behavior, and browser console/network evidence remain **unverified** rather than assumed.

## GUI audit matrix

| Surface | Static/VM result | Readiness conclusion |
|---|---|---|
| Intro, shared navigation, category menu, search, rooms, shop | Regression coverage exercises shared nav/menu state, bilingual search, responsive intro layout contracts, collection filtering, and empty states. Static references resolve. | Structurally healthy; real-browser layout/interaction evidence remains required. |
| Custom Furniture & Spaces | One section sits Shop → Custom → newsletter; one Book a call CTA; the warm framed treatment is distinct from newsletter; name/mobile dialog preserves PDP context and Eastern-Arabic-digit normalization. Empty endpoint prevents transmission, reset, storage, or a fake booking. | Honest pre-backend boundary is correctly represented. Native-dialog Esc/focus behavior needs browser/device confirmation. |
| PDP, gallery, 3D, AR | Catalog/gallery/model existence and binary contracts, split controls, keyboard splitter, 480w → 800w → full image progression, JPEG recovery, and demand-only 3D/AR are covered by tests/VM checks. | Static behavior is covered; all real renderer, image-network, drag/zoom, touch, AR, and console tests remain unverified. |
| Cart and checkout bridge | Cart keeps `productId`, `variantId`, and quantity limits; checkout bridge routes to `/#checkout`; form never creates an order or charges a payment; it produces a truthful not-active status after submit. | Not an operational checkout. See GAP-028: its pre-submit presentation still needs a truthfulness decision before go-live. |
| Newsletter | Mobile validation works, but data is appended to browser `localStorage["rf-subscribers"]`; no server receives it. | Not an operational subscription system; see GAP-029. |
| Dashboard | Explicit static workflow preview with generated sample data only; the old fake `API.login`/`rf-admin` pseudo-session is removed. Legacy Product/stock mock material remains in the public sample. | Must never be used as staff software. A real admin is a separate protected host and must replace—not adapt—the sample/mock material. |
| Baseline static accessibility | Static images have alternatives, static IDs are unique, visible input labels/ARIA labels exist, native consultation dialog has labelled/described/live-status semantics, and the global Escape handler closes search/drawer/PDP/checkout states. | See GAP-031 for remaining keyboard/semantic work that static inspection found. |

## Open GUI/readiness gaps

### GAP-028 — Checkout presentation is not yet an operational customer flow

The checkout form displays payment choices and a **Complete order** action, but no endpoint exists. Only after a valid submit does it state that checkout is not active, no order was placed, and no payment was charged. This is safer than a fake success, but a customer can still enter personal data and select a payment method before learning that the flow is unavailable. The pre-submit payment copy also says “Encrypted & verified” and describes hosted card/InstaPay methods that are not connected.

**Required before live commerce:** decide whether to hide/replace the unavailable checkout action until the order/payment backend exists, or implement the entire audited order flow. Do not send or persist checkout data in the interim.

### GAP-029 — Newsletter capture is local-only; server collection remains gated

The current newsletter collects a mobile number in browser-local storage and cannot make it available to staff. The v3.2/v1.2 contract resolves the former channel conflict: the future feature remains mobile-number only, retains the current no-checkbox wording, records source/time/displayed-copy version, and provides staff search/CSV export only—no automated messages or campaigns.

**Required before implementation:** P0 policy/privacy/retention/contact evidence, then the audited server flow. Until then, the current local-only claim must not be treated as a real subscription.

### GAP-030 — Dashboard is a public static sample, not an authenticated staff application

`runtime/dashboard.html` is publicly deployable with the rest of `runtime`, but the previous fake login/`rf-admin` local-storage marker was removed. It now declares static sample workflow/generated data/no live operations. It still has no server session, authorization, audit log, API, persistence, or permission to contain real data—and it retains historical Product/stock mock material outside the production scope.

**Required before staff use:** build a separate protected admin host from the v3.2/v1.2 contract with Access/JWT/CSRF/host enforcement and real persistent endpoints. Do not replace the sample’s local adapter in place, add RBAC/user pages, or carry its Products/stock mock into the protected system.

### GAP-031 — Keyboard and semantic audit follow-up

Static inspection found a product card primary action rendered as a clickable `<div class="pa" onclick="openP(...)">` with nested buttons. It is mouse/pointer oriented and cannot safely become a semantic button without restructuring because nested interactive controls are invalid. The product overlay and cart drawer do receive global Escape handling, but they are not modelled with complete dialog/drawer focus-management semantics. Search also exposes `role="listbox"`/`role="option"` without a corresponding active-descendant or arrow-key navigation model.

**Required before final GUI sign-off:** replace/restructure the product-card primary control as a keyboard-operable semantic control; define and test focus entry, focus return, and modal/drawer semantics; either implement the expected listbox keyboard model or use semantics matching the actual Tab-to-button behavior. Validate with a real keyboard and screen reader in a browser.

### GAP-032 — Backend-plan completeness/reconciliation (resolved as documentation)

The original checklist was incomplete/stale and conflicted with the then-visible payment/newsletter/dashboard assumptions. The v3.2 checklist and v1.2 contract now supersede it, reconcile manual InstaPay/Paymob/phone-list/consultation behavior, define persistence/API/security/operations/portability gates, and add a source ledger plus a regression guard.

**Current rule:** P0a authorizes local/test-only P1 code and its non-secret decisions are recorded. P0b still blocks activation. Do not infer missing security, money, retention, legal, provider, or deployment values.

## Backend handoff facts verified from the current GUI

| Concern | Current source of truth / seam | Backend implication |
|---|---|---|
| Catalog | `runtime/assets/product-catalog.js`, `product-details.js`, gallery JSON/JS, model catalog/manifest | Treat these as reviewed deployment-configuration inputs, not browser authority. Server validates product/variant IDs, visibility, prices, and media labels; it must not add stock state/reservations. |
| Cart | `localStorage["rf-cart"]`, line shape includes `{productId, variantId, q}` | Browser data is customer intent only. Server must quote/reprice/recheck reviewed catalog configuration and bounds transactionally; it must not promise stock. |
| Checkout | Guest fields: name, phone, **required email**, governorate, district, address, notes, payment method; in-memory idempotency helper | Server validates/normalizes and durably owns idempotency; client totals, labels, and payment selection are untrusted. The current static submit sends/saves nothing. |
| Custom calls | `RF_CUSTOM_CONSULTATION_ENDPOINT=""`; the public UI is an explicitly non-persistent name/mobile request seam with source/product context | Add the contract’s rate-limited endpoint only after P0, storage, Access/admin, retention, and team process exist. Maintain the disabled UI boundary until then. |
| Newsletter | Phone-only local capture today | Contract now locks mobile-only wording/no checkbox, server-recorded source/time/displayed-copy version, and search/CSV export only; P0 policy evidence remains required. |
| Dashboard | Labelled public static sample with generated Custom calls and legacy Product/stock mock material; no login/local-storage pseudo-session | Do not adapt the sample adapter. Build a separate protected workspace from the v3.2/v1.2 contract after P0; no Products/inventory/users/settings screens. |
| Deployment | GitHub Pages publishes `runtime/` only; `archive-extras/backend/` now holds the local/test-only package and is never published. No server/database/provider account, environment secret, or API deployment exists. | Keep Pages static until an owner-controlled Cloudflare production host proves same-origin `/api/v1/*` Worker routing without breaking static paths. Backend source stays outside `runtime/` and cannot be improvised into the public site. |

## Backend prerequisites that remain owner-controlled

The v3.2/v1.2 split gate is the current source of truth: P0a permits code-only work; P0b controls launch. It requires owner-controlled domain/DNS/hostnames, exact Access OTP/session/offboarding evidence, business IPA/recipient/QR and manual reconciliation procedure, Paymob merchant/onboarding plus callback/inquiry evidence before cards, privacy/retention/contact/payment-review policy plus customer-support procedures for the owner-approved shipping/warranty/issue-resolution copy, backup/recovery/billing/MFA ownership, storage/restore/RPO-RTO decisions, public-write abuse controls, and the public-sample decision. Do not add email notifications, staff-role UI, inventory, a VPS, or an alerting platform merely because an older audit listed them.

## Recommended safe sequence when backend work is explicitly authorized

1. P1 may use only local/synthetic code/test fixtures under completed P0a. Resolve/record every P0b evidence row before activation; do not turn a local-only flow into a fake API call or infer missing commercial/legal/provider values.
2. Re-check the official provider/security sources recorded in the v3.2 ledger, especially Paymob callback/inquiry details, Access/Turnstile behavior, Neon/Hyperdrive limits, and pricing/retention.
3. P1–P8 are complete as secret-free/local-synthetic code evidence. P2 supplies checked PostgreSQL migrations, invariant guards, role baseline, and an encrypted synthetic restore proof; P3 supplies an unmounted Access-style protected-shell security boundary using in-memory signed assertions; P4 supplies unmounted Custom-call/mobile-list/appointment/search/export/aggregate Fetch seams with synthetic Turnstile and P3 identity inputs; P5 supplies unmounted reviewed-catalog quote/COD order/customer Fetch seams with exact EGP 1,000 arithmetic, snapshots, idempotency, protected lifecycle/COD collection, and bounded reads/aggregates; and P6 supplies a library-only proof capability/validation/reservation/reconciliation contract plus protected private review seams. P7 adds injected Paymob hosted-checkout/callback/recovery contracts with empty P7 route manifests and no provider activation. None is production persistence, a real Access session, a real payment, proof collection, or a public submission. P9 is the next phase after P8 GitHub merge; P0b policy/catalog/contact/Turnstile/host/Access/database/proof-storage and Paymob evidence remains mandatory before any enablement and owner account/provisioning work begins only then.
4. Follow v3.2 phases in order with atomic evidence, deliberate guard mutation, review, and stop gates. No later phase begins early; P0b is checked again before activation.
5. Keep GitHub Pages as the present static preview until an owner-controlled Cloudflare production host proves same-origin public API routing and separate protected admin hosting without breaking static paths. A later VPS remains a rehearsed portability path, not the initial target.

## Audit conclusion

The static storefront has strong regression and integrity coverage and correctly avoids faking an order or custom-call submission. P1 foundation, P2 local/synthetic persistence evidence, P3 unmounted local/synthetic security evidence, P4 unmounted local/synthetic Custom-call/mobile-list workflow evidence, and P5 unmounted local/synthetic authoritative quote/COD order/customer evidence are complete under P0a, but no live feature is ready: P0b, the payment/access/storage/Turnstile/catalog/policy launch controls, and the identified GUI gaps still require evidence or later work. P4/P5 must remain disabled in `runtime/` until P0b and later P8 wiring gates are met.

## Architecture and dashboard revision — 2026-11-29

This revision supersedes the audit's dashboard and backend-plan observations where they described the earlier files.

### Dashboard boundary corrected

`runtime/dashboard.html` no longer accepts arbitrary email/password input, exposes `API.login`, writes `rf-admin`, or reads a browser pseudo-session. It now opens with a clear **Static workflow preview** disclosure: generated sample records only; no authenticated API, live customer data, payment access, request storage, or staff sign-in. The source and central verifier reject a return to the fake-auth pattern.

The preview adds a **Custom calls** destination and overview attention counts. Its sample workflow has a searchable/filterable queue, request/source/product context, internal notes, assignee/follow-up information, and a lead detail screen. It makes the distinction required for the eventual backend visible and executable in sample state:

- a new request has `appointmentAt: null` and says **No call time is booked**;
- a staff-only **Save booked call** action requires a concrete date/time and is the only preview action that sets `status:"booked"`;
- status controls cannot turn a request into `booked` without that scheduling action;
- an existing booking can be rescheduled or cleared back to follow-up.

This is a truthful visual/API-adapter target, not proof of real access control. Cloudflare Access, server JWT validation, database staff roles, CSRF/origin checks, scoped queries, audit events, and persistent endpoints remain mandatory before real use.

### Backend-plan blocker corrected

`archive-extras/documentation/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` v2.0 replaces the old incomplete Hostinger-first plan. It deliberately selects a PostgreSQL-first portable design: Hono/Web-standard route and domain code with distinct Cloudflare Worker and Node adapters; Neon PostgreSQL for the constrained Cloudflare-first profile; standard PostgreSQL on a VPS later; shared SQL migrations, data model, API schemas, Cloudflare Access identity mapping, and explicit migration/recovery runbook.

The plan does **not** promise that a Worker and Docker are the same runtime or that a free tier is indefinitely reliable. It retains Cloudflare at the edge after VPS migration, documents static/dynamic route separation, free-tier controls, and a trigger/rehearsal for an orderly move. It also makes payment/InstaPay, newsletter consent, retention/legal review, staff identity, backup ownership, and commercial rules owner-controlled P0 gates rather than inferred implementation details.

### Current readiness status

- The earlier checklist-completeness defect is closed as documentation work (GAP-032).
- The misleading fake-dashboard boundary is closed for the current public preview (GAP-030).
- P1 foundation, P2 local/synthetic persistence proof, P3 unmounted local/synthetic protected-shell proof, P4 unmounted local/synthetic Custom-call/mobile-list workflow proof, and P5 unmounted local/synthetic authoritative quote/COD order/customer proof are complete under P0a. P0b blocks real activation, and the still-open checkout, newsletter, and accessibility decisions/fixes (GAP-028, GAP-029, GAP-031) remain release-relevant.
- The current static Custom Furniture dialog and newsletter capture remain correctly disabled/non-persistent despite P4 source completion; no frontend copy has been changed to imply receipt or booking. They cannot be wired until P0b and later P8.

## Decision-capture update — 2026-11-29, re-audited

`archive-extras/documentation/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` **v3.2** and `RIGHT_FURNITURE_BACKEND_CONTRACT.md` **v1.2** supersede this audit's older backend-plan wording. They retain the deliberately smaller system: no inventory or dashboard product management, phone-keyed customers with immutable snapshots, contact-confirmed orders, tax-inclusive prices, EGP 1,000 flat per-order delivery, COD/manual InstaPay/Paymob-hosted cards, mobile-list search/CSV only, and exact-email Cloudflare OTP with shared staff capability.

The re-audit closes material execution-design gaps. P1 supplies the source/test foundation; P2 supplies checked portable PostgreSQL SQL, database-enforced invariants, role baseline, and isolated encrypted synthetic restore proof; P3 supplies an unmounted Access JWT/host/CSRF/header/redaction boundary with local signed assertions; and P4 supplies unmounted strict Custom-call/mobile-list workflow seams with synthetic Turnstile/Access inputs, appointment-only booking, safe audit/export/aggregate behavior, and a lifecycle SQL guard. Hyperdrive/direct-migration boundary, one bounded Worker-mediated proof and database/object reconciliation, Paymob canonical SHA-512 callback/correlation plus ambiguous-intention recovery, direct-origin/sample-dashboard replacement controls, a source ledger, PUP controls, and launch evidence remain contract requirements. No production data/backend/provider/account has been created.

P0a is complete for local/test repository work. P0b remains blocked on owner IPA/recipient/QR/reconciliation evidence, Paymob merchant/onboarding/callback-inquiry evidence, privacy/retention/commercial policy, account/recovery/backup evidence, Access session/offboarding choice, proof-risk decision, production domain/route plan, and explicit launch authorization. The real dashboard must not retain the public sample's Products/stock material.

## Backend P6 update — 2026-11-29

P1–P7 are now complete only as secret-free/local-synthetic code evidence. P6 adds an unmounted library proof pipeline (attempt/version/24-hour HMAC capability; one bounded detected JPEG/PNG/WebP input; opaque keyed private-store contract; reservation/reconciliation; immutable accepted metadata) and unmounted P3-protected staff proof-read/confirm/reject seams. It creates no public multipart upload/read, object provider/bucket/account, public URL/listing/presign, recipient/IPA/QR, real record/payment, browser credential, runtime change, or deployment. The static checkout/dashboard therefore remain non-persistent and truthful. P7 adds only injected Paymob intention/inquiry/canonical-callback/recovery seams and `0006` state guards; it makes no provider call, reads no credential, mounts no card callback/return route, and keeps cards disabled. Current Paymob merchant test/live callback/HMAC/inquiry evidence and all other P0b controls remain mandatory before P7 can be enabled; P8 is next only as local code.


## Backend P8 update — 2026-11-29

P8 is complete as unmounted local/synthetic repository evidence: `src/workspace/` holds injected same-origin contracts for the five permitted protected views, P4–P6 CSRF/revision actions and no-store reads, bounded subscriber CSV intent, read-only payment labels, and truthful P4/P5 public receipts. It does not mount a Worker route, import/adapt `runtime/dashboard.html`, use `fetch` or browser persistence, contact a provider, expose a payment override/proof upload/card flow, or create live data. The static dashboard remains an explicitly labelled public sample; the default foundation Worker still returns `404` for P8 paths. Focused P8/source-boundary tests, central inventory/runtime scans, and the P8 runbook record the contracts and deferred P9 browser/host/Access/Turnstile/provider evidence. Deliberately adding a P8 manifest route made the focused test fail; the file was restored byte-for-byte. P9 is now the final owner-account, staging, recovery, and controlled-launch phase after this branch merges.
