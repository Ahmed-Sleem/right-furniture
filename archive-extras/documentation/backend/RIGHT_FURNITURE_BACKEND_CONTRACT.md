# RIGHT FURNITURE — Backend Contract

**Version:** 1.3 — repository-first, final-launch-account implementation contract

**Status:** This is the implementation contract. [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md) records completed P0a authorization for local/test-only repository code and the narrow P9 path for a noindex Cloudflare Pages static review host, which requires separate owner authorization. P0b remains a hard stop for connected infrastructure, public writes, real records, staff access, providers, payment activation, and launch; the static review host cannot mount any of those paths. At the owner's direction, all P1–P8 code-only phases are completed and merged before any P0b account/credential/provider/cloud task begins in P9.

**Design rule:** Build the smallest system that enforces this contract. Reuse the same domain rules, schema migrations, PostgreSQL data model, and HTTP behavior on Cloudflare Worker/Neon first and a later Node/Caddy/PostgreSQL/S3-compatible VPS. Do not add an abstraction, table, endpoint, worker, UI page, or dependency that a rule below does not require.

---

## 1. Shared conventions, configuration, and input rules

| Concern | Contract |
|---|---|
| Public API | `/api/v1/public/*` on the public production hostname. Browser calls are relative same-origin URLs only. |
| Admin API | `/api/v1/admin/*` on the separate protected admin hostname. It is not CORS-enabled for other origins. |
| Provider API | `/api/v1/webhooks/paymob`; provider-only, no browser CORS, no Access, no CSRF cookie. Its documented HMAC validation is the narrow authentication exception. |
| Current runtime | `runtime/` is static-only today. Its local cart/newsletter/Custom-call/sample values are not business records and must not be imported as if they were. |
| Encoding | JSON, except the single private proof-image multipart endpoint and CSV export. UTF-8. Public/admin APIs use a consistent safe error envelope with a request ID; it never echoes sensitive submitted fields. |
| IDs | Internal opaque UUIDv7/ULID IDs. Public order/call references are separate, immutable, non-sequential values such as `RF-...`; they aid support but are never credentials. |
| Time | Store UTC `timestamptz`; render a consultation appointment in `Africa/Cairo`. |
| Money | Integer Egyptian piastres only. EGP 1,000 is `100000`; no floating-point money. Money fields end in `_piastres`. |
| Tax/delivery | Catalog prices include tax. `delivery_fee_piastres` is exactly `100000` once per order; final total is `subtotal_piastres + delivery_fee_piastres`. There is no tax line, zone table, per-item delivery, or staff override. |
| Catalog authority | Published product/variant/price configuration is reviewed deployment configuration. It has a catalog version and is server-readable only. Missing/invalid catalog or delivery configuration disables quote/order creation. |
| Versions | Quote/catalog version prevents stale browser prices. Entity `revision` prevents a staff update from overwriting a newer one. |
| Pagination | Opaque cursor plus bounded limit. No endpoint dumps all customers/orders/addresses to a browser. |
| Request correlation | Generate/accept a safe request ID, return it in errors/audit, and log only safe metadata. |
| Cache | Public static catalog/media remain cacheable. Admin assets/API/proof reads use `Cache-Control: no-store`; no PII-bearing response is publicly cached. |

### 1.1 Validated deployment configuration

Startup/deployment validation must reject a production release if any required value is absent, malformed, test/live-mismatched, or assigned to the wrong environment. Worker secret/binding configuration is explicit per environment; it is not inherited by assumption.

- `DELIVERY_FEE_PIASTRES` must be the positive integer `100000`; every other value fails closed.
- The catalog version, public InstaPay IPA/recipient/approved QR reference, public/admin expected hostnames, Turnstile action/hostname pairs, Access issuer/AUD/exact-email list, and storage bucket binding are validated before corresponding routes are enabled.
- Paymob card routes remain absent/disabled unless the owner-supplied test or live secret, intended card integration ID, HMAC secret, notification URL, redirection URL, and environment mode match exactly. A test credential with a live integration ID, or reverse, is a startup/deploy failure.
- Secrets are provider secret storage only. Public IPA/recipient/QR is intentionally public configuration, but it must still be owner-approved/versioned.

### 1.2 Normalization and bounds

- Canonical primary mobile is the sole automatic customer key. Accept Arabic/Western digits, spaces, hyphens, local `01...`, `20...`, and `+20...` only when an explicit Egyptian mobile parser normalizes them to a valid E.164 Egyptian mobile. Store one canonical `+20...` form. Reject malformed/non-Egyptian input; do not guess.
- Email is required for an order, normalized only for syntax/storage comparison as documented by the implementation, and does not merge customers. It has a bounded maximum length; no email ownership claim is made.
- Name, governorate/city, area/district, and full address are required, trimmed, Unicode-normalized bounded plain-text strings. Delivery notes and staff notes are optional bounded plain text. Spare mobiles are independently normalized and capped at two; they never merge profiles.
- Accept no HTML in customer/staff text. Render text escaped. Reject control characters, object-shaped fields, unknown keys, overlong values, non-integer quantities, and ambiguous duplicate fields.
- Cart bounds are 1–30 distinct lines and quantity 1–20 per line. The server validates reviewed product/variant availability in configuration but makes no stock reservation/promise.
- `Idempotency-Key` is a high-entropy bounded header. The server binds it to route, actor/public scope, and normalized request fingerprint. Reuse with a different fingerprint fails; a safe retry returns the first safe result.

---

## 2. Persisted data, constraints, and immutability

PostgreSQL begins with the following domain tables. Migration bookkeeping is permitted, but no inventory, availability, reservation, warehouse, carrier, supplier, product-management, staff-role, password, or settings table is permitted.

| Model | Required fields / invariants |
|---|---|
| `customers` | `id`, unique `primary_mobile_e164`, first/last activity timestamps, and latest display contact values for convenience. Created/upserted only when a valid order or consultation persists. Latest fields never rewrite historical snapshots. |
| `orders` | Immutable `public_reference`, customer FK, order status, payment method/state summary, catalog version, subtotal/delivery/final snapshots, immutable contact/delivery snapshots, `revision`, timestamps. No delivery-zone or inventory field. |
| `order_lines` | Order FK, product/variant IDs and labels, unit price, quantity, catalog-version snapshot. Insert once; never update/delete through the application role. |
| `order_events` | Append-only order/payment/business event with actor/request ID, timestamp, and bounded safe note/reason. |
| `payment_attempts` | Order FK, method, exact amount/currency, state, opaque manual reference or provider correlation IDs, token version/expiry/consumed time for manual proof, safe provider status metadata, timestamps. Never raw card data. A Paymob merchant reference, provider order/intention ID, and provider transaction ID are unique when present. |
| `payment_provider_callbacks` | Provider, provider transaction/event identity where supplied, local payment FK when bound, payload digest, HMAC-verification result, decision code, and timestamps. It stores no raw callback body, PAN, CVV, token, or customer contact values. Its uniqueness supports replay-safe processing. |
| `proof_objects` | Payment-attempt FK, server-generated random object key, detected media type, byte size, dimensions, checksum, reserved/accepted state, and timestamps. Original filename/path and proof bytes never enter PostgreSQL/logs. At most one accepted proof exists for an InstaPay attempt. |
| `consultation_requests` | Customer FK when canonical mobile matches, immutable public reference/source/product context/submitted contact snapshot, lifecycle, follow-up time, `revision`, timestamps. |
| `consultation_appointments` | Request FK, actual agreed `starts_at` UTC, optional end time, state, booked actor. Partial unique constraint permits at most one active appointment per request. |
| `consultation_activities` | Append-only staff activity for contact, follow-up, note, booking, reschedule, cancellation, status change, and close actions. |
| `phone_list_subscribers` | Unique canonical mobile, first/last submitted times, count, source, and displayed policy-copy version. No campaign/send state. |
| `audit_events` | Append-only actor/action/entity/request ID/time and safe state transition metadata. It excludes raw address, full proof bytes/URL, payment secrets, tokens, card data, and raw webhook data. |
| `idempotency_keys` | Scope, route, fingerprint, safe response reference/body where needed, expiry, and timestamps. It cannot store plaintext sensitive receipt capabilities. |

### 2.1 Database enforcement

1. Use foreign keys, `NOT NULL`, `CHECK`, unique/partial-unique indexes, and conditional `UPDATE ... WHERE revision = ... AND state IN (...)` conditions as the primary rules. Application validation complements rather than replaces them.
2. Migration-owned trigger/permission guards prevent application-role updates/deletes of order lines, order events, consultation activities, audit events, accepted proof metadata, and immutable order/contact/delivery snapshot columns. A separate migration/maintenance role is used only by reviewed runbooks.
3. Payment/order/call updates that add an event, audit record, idempotency outcome, or snapshot run in one database transaction. There is no partial successful response from a rolled-back transaction.
4. This design deliberately uses PostgreSQL `READ COMMITTED` plus row locks, conditional updates, and declarative uniqueness for its short operations; it does **not** casually assume Serializable isolation. If a later approved rule requires Serializable, its handler must retry the whole transaction with a bounded retry budget and return no failed-attempt result.
5. There is no staff deletion UI. Retention/deletion requests require the owner-approved policy and a reviewed maintenance runbook; accepted proof retention remains indefinite as ratified.

A later order/request may use a different name, email, address, city, district, or spare phones. Old snapshots remain historical truth. Customer detail shows current convenience values plus complete per-order/request history only by primary mobile.

---

## 3. State machines and authorities

### 3.1 Order state

```text
new → contacted → confirmed → completed
new/contacted/confirmed → cancelled
```

- Public order creation starts at `new`.
- Only the explicit protected contact action may move an order to `contacted`; confirmation requires that recorded contact state/event.
- `completed` records a real business completion event. There is no `shipped`, `out_for_delivery`, `fulfilled`, or inventory transition.
- Cancellation requires a bounded staff reason and is forbidden after completion. A paid cancelled order does not automatically mean refunded; any later external refund/reversal is recorded separately from the order lifecycle.
- Every mutation verifies expected `revision`, writes the domain event and audit event in the same transaction, then increments revision.

### 3.2 Payment state

| Method | States / allowed transitions | Authority |
|---|---|---|
| COD | `pay_on_delivery → paid` only after a staff-recorded real collection event. | Protected staff collection confirmation; order confirmation is insufficient. |
| InstaPay | `awaiting_proof → proof_reserved → awaiting_manual_check → paid` or `rejected`. A failed/expired reservation returns to `awaiting_proof`; only one accepted proof is allowed. | Server accepts one valid private image; only protected staff, after external transfer/amount/reference match, may set `paid` or `rejected`. |
| Paymob card | `gateway_initializing → awaiting_gateway`, `gateway_unknown`, or `failed`; `awaiting_gateway → paid`, `failed`, `expired`, or `voided`; `paid → refunded` only from a verified provider result. | Server creates/binds the attempt. Only a verified, correlated, idempotently processed Paymob callback changes a card payment result. No staff override exists. |

A browser return page, “I paid” click, screenshot, redirect query string, local UI, or dashboard refresh never proves payment. Provider reversal/refund/void signals remain visible/audited for support and reconciliation; this contract adds no payment-settings or refund UI.

### 3.3 Consultation state

```text
requested → contacting → follow_up → booked → completed → closed_won / closed_lost
requested/contacting/follow_up → closed_lost
```

- Public input creates only `requested`.
- `booked` requires the same transaction to create/reschedule one active `consultation_appointments` row with a concrete agreed Cairo time. A generic status update cannot set `booked`.
- Cancelling/clearing an appointment appends activity and returns the request to `follow_up` unless staff closes it.

---

## 4. Public API contract

All public write endpoints use strict schemas, bounded body parsing before business handling, exact public-origin checks, one dedicated Turnstile action, conservative abuse limits, and idempotency. Turnstile/rate limiting never substitute for the database constraints above. Responses are safe and non-enumerating.

### `POST /api/v1/public/checkout/quote`

**Purpose:** Calculate the authoritative current preview without persisting an order or customer record.

**Request:** `items[]` with `product_id`, `variant_id`, integer `quantity`; required delivery `governorate_city`, `district`, `address`. It accepts no price, subtotal, total, fee, status, customer ID, or payment result.

**Success:** `catalog_version`, short bounded quote expiry, canonical order lines, `subtotal_piastres`, `delivery_fee_piastres: 100000`, `total_piastres`, `currency: "EGP"`, and `tax_included: true`.

**Rules:** This calculation endpoint is not a write. It is schema/body/rate-limited and emits no PII in logs. Missing/invalid delivery/catalog configuration returns safe unavailable; it never returns zero delivery.

### `POST /api/v1/public/orders`

**Purpose:** Create one order request and the initial payment attempt.

**Headers:** Required `Idempotency-Key`, exact public-origin material, and a fresh Turnstile token for action `checkout_order` validated server-side with expected hostname/action.

**Request:** Current quote/catalog version; bounded cart lines; required name/primary mobile/email/governorate city/district/address; optional delivery notes and no more than two spare mobiles; `payment_method` one of `cod`, `instapay`, `card`.

**Shared rules:** Recompute every line/subtotal, add exactly `100000`, normalize/upsert the customer, preserve order snapshots, and create the order/attempt/event/audit/idempotency outcome atomically. A stale catalog/quote creates no order and returns `QUOTE_STALE`.

- **COD:** Return a truthful submitted-for-staff-contact receipt with `pay_on_delivery`; never a payment claim.
- **InstaPay:** Return only owner-approved public recipient/IPA/QR reference, exact server amount, a unique server reference, and a 24-hour HMAC-authenticated opaque proof-upload capability bound to the payment attempt. The database stores capability version/expiry/consumed state, not a raw bearer token. It explicitly says review is pending, not paid.
- **Card:** Only exists when Paymob P0/onboarding and card configuration are complete. Persist the local `gateway_initializing` payment attempt and unique merchant reference before calling Paymob. Bind only the provider response matching local amount/currency/reference. Return a hosted continuation only after that binding. On ambiguous provider create result, return a truthful no-redirect recovery response and mark `gateway_unknown`; reconcile through the provider’s current documented inquiry/correlation path before any retry. Do not issue a second intention blindly.
- **Disabled card:** Reject with `PAYMENT_METHOD_UNAVAILABLE` before order/payment creation.

An idempotent retry returns the original safe receipt, not a duplicate order. Safe stored receipt data must not contain an unencrypted upload capability; regenerated capability is allowed only while its bound payment attempt is still active/unconsumed.

### `POST /api/v1/public/orders/{public_reference}/instapay-proof`

**Purpose:** Receive the single customer-provided InstaPay proof image for the current attempt.

**Authorization:** A valid unexpired HMAC-authenticated opaque upload capability plus the matching public reference; reference alone is never enough. The token is attempt-bound, versioned, one-use after acceptance, and expires after 24 hours. The endpoint also requires `Idempotency-Key`, exact public origin, and fresh server-validated Turnstile action `instapay_proof`.

**Body:** `multipart/form-data` with exactly one file part and required verification token material. Browser resizing is optional only; server enforcement is authoritative: maximum **2 MiB**, detected JPEG/PNG/WebP signature, maximum 4,096 pixels on either axis and 12,000,000 total pixels. It rejects declared-type trust, SVG, PDF, video, archives, executables, multiple files, metadata-based paths, and arbitrary binary.

**Storage/atomicity:** The Worker validates bytes before private storage, allocates a random application-owned key, and records a short `proof_reserved` state. It finalizes the proof metadata/checksum and `awaiting_manual_check` state in one database transaction. If object/database completion is interrupted, the same idempotent request may verify the reserved checksum/object and finalize; a bounded scheduled reconciler examines reservations, finalizes only matching validated objects, and expires/purges abandoned reservations. It never marks payment paid and never silently replaces an accepted proof.

**Success:** A receipt with `awaiting_manual_check`. It never says paid, confirmed, or scheduled. An accepted proof is immutable/retained; customer resubmission is not a replacement feature.

### `POST /api/v1/public/consultations`

**Request:** Required `name`, `primary_mobile`, source restricted to `custom_spaces` or `product_page`, optional validated catalog `product_id`, `Idempotency-Key`, exact public origin, and Turnstile action `consultation_request`.

**Success:** Safe request reference and `status: "requested"`. It can upsert/link a customer by canonical primary mobile but no public field can set staff, follow-up, appointment, booked, or closed state.

### `POST /api/v1/public/newsletter-subscribers`

**Request:** One `primary_mobile`, source, server-recognized displayed policy-copy version, `Idempotency-Key`, exact public origin, and Turnstile action `newsletter_subscribe`.

**Success:** Safe submitted/updated response. Upsert by canonical mobile, record first/last submission/count/source/current displayed-copy version, and never create a campaign, sender account, message, or consent checkbox.

### `POST /api/v1/webhooks/paymob`

This provider endpoint accepts only the current documented bounded transaction callback shape. It does not trust a redirect and does not use a generic raw-body HMAC rule. It calculates Paymob’s documented SHA-512 HMAC over the current required canonical callback fields, compares it constant-time with the received HMAC, then verifies stored provider order/intention/merchant reference, exact piastre amount, `EGP`, expected integration/environment, permitted provider outcome, and replay identity before an atomic update.

Valid duplicate callbacks become safe no-ops with a callback/audit record. Invalid, wrong-amount, wrong-currency, unbound, unexpected-integration, replayed, or failed-HMAC callbacks never mark a payment paid. The implementation stores only safe callback correlation/digest/decision metadata, not the raw body or card data. Provider documentation and test fixtures must be rechecked before enabling cards because canonical callback fields can change.

---

## 5. Protected admin API contract

Every admin request requires Cloudflare Access at the edge **and** valid server-side identity verification, expected admin host, normalized exact approved email, fixed shared `staff` capability, and `Cache-Control: no-store`. Mutating requests also require the CSRF/origin policy in section 6 and expected entity revision.

| Endpoint | Required behavior |
|---|---|
| `GET /api/v1/admin/bootstrap` | Returns verified actor and fixed common capability set; issues/refreshes host-only CSRF material. No users/roles configuration. |
| `GET /api/v1/admin/orders` and `GET /api/v1/admin/orders/{id}` | Cursor list/search/filter and detail with immutable snapshots, events, payment safe metadata, provider-reconciliation flag, and authorized proof metadata. No unbounded export. |
| `POST /api/v1/admin/orders/{id}/contact` | Requires expected revision and bounded contact outcome/note; records the contact event and moves `new → contacted` atomically. |
| `POST /api/v1/admin/orders/{id}/confirm`, `/complete`, `/cancel` | Require expected revision and the legal preceding state; cancellation requires bounded reason. Each appends event/audit atomically. |
| `POST /api/v1/admin/orders/{id}/cod/confirm-collected` | Requires expected revision and explicit confirmation; records actual COD collection as paid without implicitly changing order status. |
| `POST /api/v1/admin/orders/{id}/instapay/confirm` and `/instapay/reject` | Require expected revision and confirmation/reason. Confirmation is only after staff externally match received transfer amount/reference; rejection preserves proof/history. Both are atomic/audited. |
| `GET /api/v1/admin/orders/{id}/instapay-proof` | Streams the authorized private object through the application with fixed detected type, `nosniff`, restrictive sandbox CSP/content disposition, and `no-store`. No permanent/public URL or browser storage credential. |
| `GET /api/v1/admin/customers` and `GET /api/v1/admin/customers/{id}` | Phone-keyed list/detail with matching orders/consultations, immutable history, and current convenience values. |
| `GET /api/v1/admin/consultations/{id}` and contact/follow-up/note/close actions | Queue/detail plus legal activity actions with revision checks. No generic action may set `booked`. |
| `POST /api/v1/admin/consultations/{id}/appointments` | Creates/reschedules a concrete Cairo appointment. Only this transaction may create active appointment and set linked request to `booked`. |
| `POST /api/v1/admin/consultations/{id}/appointments/{appointment_id}/cancel` | Cancels active appointment, appends activity, and restores `follow_up` unless request is closed. |
| `GET /api/v1/admin/subscribers` and `/subscribers/export.csv` | Search/filter plus deliberate bounded CSV export. Export requires a constrained date/filter range, has a fixed maximum row count, and asks staff to narrow the query rather than silently emitting an incomplete list. No send/campaign endpoint. |
| `GET /api/v1/admin/analytics` | Bounded date-range server aggregates only. It does not ship raw orders/customer datasets to the browser. |

There are intentionally no endpoints or views for Products, stock/inventory, availability, delivery settings, payment settings, secrets, users, roles, or account management. There is no staff endpoint to mark a Paymob card attempt paid, refunded, or voided.

---

## 6. Access, CSRF, headers, logs, and abuse controls

### 6.1 Staff identity and host enforcement

1. Cloudflare Access policy uses an exact approved-email allow-list and email OTP; never an `everyone` selector. The owner chooses a session of one month or shorter.
2. The API consumes `Cf-Access-Jwt-Assertion`, selects remote Cloudflare JWKS by `kid`, and verifies signature/algorithm, expected issuer/team domain, expected application AUD, `exp`, `nbf`, subject, and token email. It accepts only an exact normalized approved email. Decoded-but-unverified claims/cookies are not identity.
3. The admin route checks the expected production host before identity. It rejects the public hostname, unexpected custom host, and direct/development Worker origin. Disabling public Worker development access where supported is required but not the sole control.
4. Offboarding removes the person from both the Access policy and server-side exact allow-list/configuration, revokes active Access sessions where the provider supports it, and is tested/recorded. Removing an Access session alone is not enough if entitlement allows a new OTP login.

### 6.2 Exact admin mutation CSRF policy

- Safe reads still require Access/JWT/host checks. Every state-changing admin request is JSON or the defined multipart form only and requires the exact expected `Origin` (`https://<admin-host>`), a matching host-only `__Host-` scoped CSRF cookie plus `X-RF-CSRF` request header, and `Sec-Fetch-Site: same-origin` when Fetch Metadata is present.
- The application sets the non-HttpOnly CSRF cookie only as `Secure; Path=/; SameSite=Strict` with the `__Host-` prefix; JavaScript reads it only to send the matching header. The Access cookie is never treated as this CSRF token.
- Missing/mismatched Origin/header/token, cross-site Fetch Metadata, form-encoded simple requests, or an unexpected content type fail closed. CORS is not CSRF protection.
- Paymob webhook is excluded because it has no browser credential/cookie route and is authenticated by its documented HMAC/correlation checks. Public writes use their own exact-origin, Turnstile, and idempotency requirements.

### 6.3 Response and logging policy

- Use HTTPS, `X-Content-Type-Options: nosniff`, narrow reviewed CSP, `Referrer-Policy`, constrained `Permissions-Policy`, and `frame-ancestors 'none'` on admin. Admin contains no unreviewed third-party script/embed.
- Log structured request ID, route, status, latency, safe actor ID, and error category only. Never log cookies, authorization/Access JWTs, Turnstile/upload tokens, mobile/email/address, proof bytes/URL, raw provider body, database URL, or provider secrets.
- Set body limits before parsing. Public limits/rate rules and Worker rate-limit bindings are defense in depth only: Cloudflare documents rate limiting as approximate/per-location, so database idempotency and constraints remain correctness controls.

---

## 7. Payment, proof, database, and recovery runbooks

### 7.1 Manual InstaPay

1. Server creates the order/attempt with exact total and a unique unguessable transfer reference.
2. Customer sees only owner-approved public recipient/IPA/QR plus amount/reference and the upload capability; “I paid”/proof means awaiting review only.
3. The Worker accepts at most one validated bounded proof image through the route in section 4. It writes no public URL, original filename, raw proof bytes, or browser storage credential.
4. Staff compare actual received transfer, amount, and reference outside the customer browser, then use an explicit protected confirmation/rejection action.
5. The decision preserves accepted proof metadata and writes payment/order-event/audit records atomically.

Private storage uses an application-owned random-key adapter. Cloudflare-first may use an R2 binding; VPS may use S3-compatible storage. Neither exposes listing, public reads, direct permanent presigned URLs, or bucket credentials to the browser. The selected design is Worker-mediated upload/read rather than direct browser presigning. Re-encoding/malware scanning is **not** falsely claimed: strict binary/type/dimension/private-delivery controls are the minimum, and owner risk approval or an approved scanning/re-encoding provider is required before proof launch if business policy requires it.

### 7.2 Paymob Hosted/Unified Checkout

- Only the Worker creates a current Paymob Intention with server-derived EGP amount, reviewed items, unique local merchant/special reference, intended integration ID, notification URL, and redirection UX URL. The browser receives only safe hosted continuation information.
- Persist the local attempt before the external request. On success bind Paymob intention/order identifiers in a transaction. On timeout/ambiguous response, mark `gateway_unknown` and reconcile with the owner-verified current provider inquiry/callback procedure before another intent is created. If that safe inquiry is not available/tested, card enablement remains blocked.
- Paymob’s current HMAC documentation specifies canonical field concatenation and SHA-512. Implementation tests must use provider fixtures for actual boolean/null/string canonicalization, query HMAC extraction, callback variants, and test/live environments; it must not substitute a generic raw-body HMAC approach.
- Browser return is status UX only. A verified callback is the sole card state authority. No PAN, CVV, embedded field, saved-card token, or raw card payload is accepted/stored by RIGHT FURNITURE.
- Refund/void/capture behavior is not an application UI feature. Any verified provider callback/operation signal is recorded as an event/state exception and handled with the owner-approved refund/support policy.

### 7.3 Database transport, migrations, and backup

- Cloudflare Worker requests use Hyperdrive with `pg` and a request-scoped transaction/client pattern. Do not combine it with a Neon serverless-driver pool or retain edge WebSocket connections.
- Schema migrations run through a direct Neon/PostgreSQL migration connection with a least-privilege migration role, checked SQL migrations, and a recorded version. Browser code never reaches PostgreSQL.
- Before launch, perform a fresh migration and an isolated encrypted restore of PostgreSQL plus a representative private-proof object/mapping. Verify proof checksum/metadata/read authorization and record actual RPO/RTO. “Backup exists” is not evidence.
- Restore/migration/export access, encryption, owner billing/recovery, cost/retention, and a future VPS rehearsal are owner-controlled P0b/launch evidence, not dashboard settings.

---

## 8. Required implementation tests

1. **Domain/config:** integer piastre arithmetic; exact `100000` delivery; tax-inclusive total; missing/invalid config fails closed; catalog/version rejection; Egyptian mobile normalization; input bounds; snapshots; legal state transitions.
2. **Database:** unique canonical mobile/references/provider IDs; immutable lines/contact/delivery snapshots; append-only guards; one accepted proof; one active consultation appointment; idempotency fingerprint conflict; revision conflict; atomic event/audit/idempotency writes; fresh migration/restore.
3. **Public API:** forged price/total/fee/status ignored; stale quote; duplicate/near-concurrent submit; malformed phone; disabled cards create no order; public request cannot book; newsletter dedupe/version/source; expected Turnstile hostname/action failure; body/origin rejection.
4. **Proofs:** guessed reference without capability denied; expired/used/wrong capability denied; multiple/oversized/wrong-signature/excessive-dimension files rejected; one accepted proof only; object/database interruption/reconciliation path; no public read; authorized versus denied admin read; manual reject/confirm audit.
5. **Paymob:** server-only intention; create timeout/ambiguous recovery; valid callback; failed HMAC; duplicate/replay; wrong order/reference/amount/currency/integration; pending/failed/expired/void/refund outcomes; redirect cannot mark paid; no staff card override.
6. **Admin:** Access allow/deny/expiry/offboarding; direct-host/origin bypass denial; bad JWT issuer/AUD/signature/email; all staff same capability; CSRF/origin/Fetch Metadata failures; stale revision; `no-store`; secret/log redaction.
7. **UI/operations:** no forbidden production dashboard pages; public zero-record staff-workspace shell contains no real data; loading/error/empty states; keyboard/touch/screen-reader/device review; backup restore; owner offboarding; payment/support rehearsal; VPS migration rehearsal.

For every new regression guard, deliberately break the guarded behavior once, observe failure, restore byte-for-byte, and retain the passing result. Static/source tests are not a substitute for launch-day browser/device/provider evidence.

---

## 9. P0a authorization and open P0b launch inputs

P0a is complete: the business owner authorized local/test-only repository development; the initial future staff model is owner plus two equal-capability staff; COD/manual InstaPay/Paymob cards remain intended; and the owner has now approved limited public policy copy: fixed EGP 1,000 shipping, inspection before acceptance, no change-of-mind/free-reason return, 14 days for repair/replacement/refund when there is damage or another issue, a 3-year warranty, premium solid natural wood, and zero-tools assembly. Public policy contact is +20 1222290290 only; Terms/Privacy use the RIGHT FURNITURE brand only until legal details are confirmed. The non-secret evidence is in [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md).

The following **P0b** items are deliberately deferred until the final P9 owner-account/setup and launch sequence. They are mandatory before the associated live feature or deployment is enabled; they do not block unmounted P1–P8 local/synthetic implementation. Do not collect credentials or create/configure an external account early merely to satisfy a code phase.

- Official business InstaPay IPA, recipient display name, approved QR, and manual reconciliation procedure before manual transfer/payment proof is public.
- Paymob merchant/onboarding plus current test/live callback, HMAC, inquiry/recovery, integration, and hosted-checkout evidence before cards are enabled or a provider call is made.
- Owner-reviewed privacy/retention/deletion/contact and payment-review operating policy, plus customer-support procedures for the approved fixed-shipping, 3-year-warranty, and issue-resolution policy, before customer operations rely on it.
- Owner-controlled provider, recovery, MFA, billing, backup, proof-retention cost, and future VPS account evidence before a production account/data store is used.
- Three exact approved staff emails, owner-selected Cloudflare Access session duration of one month or shorter, and tested revocation/offboarding before real staff login.
- Owner decision on public zero-record dashboard-shell reachability before protected-admin launch and separate explicit staging/production launch authorization.

The flat EGP 1,000 delivery decision is complete. P0b blocks real-world activation, not source/test code; local fixtures may never be mistaken for records or launch evidence.
