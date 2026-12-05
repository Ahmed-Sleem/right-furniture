# GUI and backend-readiness audit

**Audit date:** 2026-11-29

**Scope:** Current static runtime GUI, its executable regression contracts, runtime deployment boundary, and the available backend planning material.

**Explicit boundary:** This audit does **not** start, scaffold, configure, or deploy a backend. No production runtime code was changed as part of the audit.

## Evidence collected

- Read the governing rules, repository/deployment contract, active audit, roadmap, changelog, implementation log, current runtime source, and the complete available backend checklist.
- Ran `node --test archive-extras/development/tests/*.test.js`: **36/36 pass**.
- Ran `python3 archive-extras/development/scripts/verify_project.py`: inventory and asset integrity checks pass; **36 Node subtests pass**; **3 inline and 7 external JavaScript blocks parse**.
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
| Dashboard | UI/data shapes are useful backend targets, but the static `API.login` accepts any nonempty email/password, demo data is mutable in memory, and `rf-admin` is only a browser key. | Must never be used as a staff system in the current public static deployment; see GAP-030. |
| Baseline static accessibility | Static images have alternatives, static IDs are unique, visible input labels/ARIA labels exist, native consultation dialog has labelled/described/live-status semantics, and the global Escape handler closes search/drawer/PDP/checkout states. | See GAP-031 for remaining keyboard/semantic work that static inspection found. |

## Open GUI/readiness gaps

### GAP-028 — Checkout presentation is not yet an operational customer flow

The checkout form displays payment choices and a **Complete order** action, but no endpoint exists. Only after a valid submit does it state that checkout is not active, no order was placed, and no payment was charged. This is safer than a fake success, but a customer can still enter personal data and select a payment method before learning that the flow is unavailable. The pre-submit payment copy also says “Encrypted & verified” and describes hosted card/InstaPay methods that are not connected.

**Required before live commerce:** decide whether to hide/replace the unavailable checkout action until the order/payment backend exists, or implement the entire audited order flow. Do not send or persist checkout data in the interim.

### GAP-029 — Newsletter capture is local-only and conflicts with the backend plan

The current newsletter collects a mobile number and stores it in browser-local storage while saying the number is “on the list.” It cannot subscribe the customer or make the data available to staff. The available backend plan instead defines an email double-opt-in newsletter flow (`P11.2`).

**Required before implementation:** owner decision on the product requirement: phone-based marketing consent, email double opt-in, or both. Then align UI copy/fields, privacy/legal treatment, database model, consent evidence, confirmation/unsubscribe method, rate limits, and dashboard export. Until then, the current local-only claim must not be treated as a real subscription.

### GAP-030 — Dashboard is a public frontend-only mock, not an authenticated staff application

`runtime/dashboard.html` is publicly deployable with the rest of `runtime/`. Its login accepts any nonempty credentials, writes an `rf-admin` local-storage marker, and exposes generated demo order/customer/product screens. It has no server session, authorization, audit log, API, or persistence.

**Required before staff use:** protect the dashboard server-side and replace its `API` object with real authenticated endpoints, sessions, RBAC, and data scope. Before that work, either keep the dashboard inaccessible to staff/production users or clearly isolate it as a non-production mock. No real customer data may ever be placed in it.

### GAP-031 — Keyboard and semantic audit follow-up

Static inspection found a product card primary action rendered as a clickable `<div class="pa" onclick="openP(...)">` with nested buttons. It is mouse/pointer oriented and cannot safely become a semantic button without restructuring because nested interactive controls are invalid. The product overlay and cart drawer do receive global Escape handling, but they are not modelled with complete dialog/drawer focus-management semantics. Search also exposes `role="listbox"`/`role="option"` without a corresponding active-descendant or arrow-key navigation model.

**Required before final GUI sign-off:** replace/restructure the product-card primary control as a keyboard-operable semantic control; define and test focus entry, focus return, and modal/drawer semantics; either implement the expected listbox keyboard model or use semantics matching the actual Tab-to-button behavior. Validate with a real keyboard and screen reader in a browser.

### GAP-032 — Available backend checklist is incomplete, stale in places, and has unresolved contract conflicts

The only backend checklist defines phases 1–11, but it references undefined P13/P13.4, P14, and P17 steps plus Appendices A, B, C, and E that are absent. Its “what already exists” section predates the current runtime layout (it describes `RIGHT_FURNITURE.html`, base64 assets, and an old demo checkout), and it contains no Custom Furniture consultation-lead contract.

It also conflicts with current UI choices:

- The checkout exposes `cod`, `instapay`, and `card`; locked decision D12 specifies COD plus Paymob card, while O3 mentions an optional wallet integration without deciding whether the visible InstaPay option is supported.
- The current newsletter captures phone numbers; P11.2 specifies email double opt-in.
- The current static dashboard model and storefront data use more fields than the old summary describes, including external asset catalogs, gallery/3D metadata, product/variant IDs, and the compact generic consultation request.

**Required before Phase 1 begins:** complete and ratify the backend checklist (missing phases, appendices, endpoint contract, data model, deployment/runbook/backup/go-live steps), reconcile payment/newsletter/custom-consultation scope with the current UI, and record every owner decision in `DECISIONS.md`/`QUESTIONS.md` in the future private backend repository. Do not infer missing security, money, retention, legal, or deployment rules.

## Backend handoff facts verified from the current GUI

| Concern | Current source of truth / seam | Backend implication |
|---|---|---|
| Catalog | `runtime/assets/product-catalog.js`, `product-details.js`, gallery JSON/JS, model catalog/manifest | Treat these as migration inputs, not browser authority. Server must issue immutable product/variant IDs, visibility, prices, stock state, and media URLs. |
| Cart | `localStorage["rf-cart"]`, line shape includes `{productId, variantId, q}` | Browser data is customer intent only. P7 must quote/reprice/recheck stock and enforce limits transactionally. |
| Checkout | Guest fields: name, phone, optional email, governorate, district, address, notes, payment method; in-memory idempotency key helper | P7 must validate/normalize server-side; idempotency must be durable in PostgreSQL; client totals, labels, and payment selection are untrusted. |
| Custom calls | `RF_CUSTOM_CONSULTATION_ENDPOINT=""`; `{kind:"consultation",status:"new",source,productId|null,name,mobile,intent:"general",projectType:null,brief:""}` | Add an authenticated, rate-limited server endpoint only after the lead storage, staff dashboard view, authorization, privacy/legal retention, and team process are designed. Maintain the disabled UI boundary until then. |
| Newsletter | Phone-only local capture today | Requires owner scope/legal decision before a backend API/schema is designed. |
| Dashboard | Static `API` adapter currently exposes login/orders/products/customers shapes | Preserve/adapt the UI adapter only after defining canonical API response schemas, staff roles, sessions, CSRF protections, pagination, scoped queries, and audit logging. |
| Deployment | GitHub Pages publishes `runtime/` only; no server, database, package manifest, container, environment file, or API source exists in this repository | A backend must be deliberately introduced on the planned VPS/private deployment path, not improvised into the Pages runtime. |

## Backend prerequisites that remain owner-controlled

All are unchecked in the available plan. At minimum: VPS and SSH public-key access (O1), domain/DNS/hostnames (O2), shipping/delivery/warranty/contact decisions (O7), payment merchant/test credentials before payments (O3), email provider before notifications (O4), off-site backup storage and offline encryption key (O5), legal/privacy/consumer/tax review (O6), and real alerts/staff-role list before go-live (O8).

## Recommended safe sequence when backend work is explicitly authorized

1. Resolve or explicitly defer all five gating items (GAP-028 through GAP-032); do not convert a misleading local-only flow into a fake API call.
2. Complete and ratify the backend plan before code: missing phases/appendices, current runtime inventory, payment decision, newsletter scope, consultation lead lifecycle, retention/legal decisions, API schemas, and staging/production runbooks.
3. Record owner answers and unknowns. If any security, money, legal, data-retention, or infrastructure question remains unanswered, stop that phase rather than guessing.
4. Only after explicit authorization and prerequisites, begin **Phase 1 only** on the VPS; follow the checklist in order with per-task evidence. No Phase 2+ work starts early.
5. Keep GitHub Pages as the current static preview until a reviewed deployment plan moves the storefront/admin to the same-origin VPS architecture.

## Audit conclusion

The static storefront has strong regression and integrity coverage and correctly avoids faking an order or custom-call submission. It is **not ready to begin backend implementation blindly**: the backend plan needs completion/reconciliation, owner prerequisites are all outstanding, and the four UI gaps plus the backend-plan gate require decisions or fixes. No backend work was started by this audit.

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
- Actual backend implementation remains blocked by owner P0 ratification (GAP-033), plus the still-open checkout, newsletter, and accessibility decisions/fixes (GAP-028, GAP-029, GAP-031).
- The current static Custom Furniture dialog remains correctly disabled/non-persistent until P4 completes; no frontend copy has been changed to imply receipt or booking.

## Decision-capture update — 2026-11-29

`archive-extras/documentation/backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` v2.2 and `RIGHT_FURNITURE_BACKEND_CONTRACT.md` supersede this audit's older stock/product-role/newsletter/payment assumptions. They record owner direction for a deliberately smaller system: no inventory or dashboard product management, phone-keyed customers, contact-confirmed orders, price-includes-tax, an EGP 1,000 flat per-order delivery calculation, COD/manual InstaPay/Paymob-hosted card design, a phone-list export without automatic sending, and exact-email Cloudflare OTP with a shared staff capability set.

The system is still not ready for backend implementation: no production data/backend/provider/account has been created. The delivery-fee input is resolved, but P0 remains blocked on IPA/recipient/QR configuration, Paymob merchant choice/onboarding, privacy/retention/commercial terms, account/backup evidence, and the provider-supported one-month maximum Access session decision. The new customer/order/dashboard target also removes the preview's Products/stock area; real dashboard work must not retain those features.
