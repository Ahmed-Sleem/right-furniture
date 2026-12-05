# RIGHT FURNITURE — Backend Contract

**Version:** 1.0

**Status:** Reviewed design contract only. It is not backend code, an OpenAPI file, a provider setup guide, or permission to create infrastructure. Implementation starts only after every P0 stop gate in [`RIGHT_FURNITURE_BACKEND_CHECKLIST.md`](RIGHT_FURNITURE_BACKEND_CHECKLIST.md) is evidenced and the owner expressly authorizes P1.

**Design rule:** Use the smallest implementation that enforces this contract. Reuse the same domain rules, schema migrations, and HTTP contract on Cloudflare Worker/Neon first and a later Node/Caddy/PostgreSQL/S3-compatible VPS. Do not add an abstraction, service, table, endpoint, or UI page that is not required below.

---

## 1. Shared conventions and money rules

| Concern | Contract |
|---|---|
| API base | `/api/v1`. Browser requests use same-origin relative URLs only. |
| Encoding | JSON except the private proof-image multipart endpoint and CSV export. UTF-8. |
| IDs | Opaque UUIDv7/ULID internal IDs. Public order/call references are separate, immutable, non-sequential values such as `RF-...`; they are not credentials. |
| Time | Store UTC `timestamptz`; render appointments in `Africa/Cairo`. |
| Money | Integer Egyptian piastres only. EGP 1,000 is `100000`; no floating-point money. API money field names end in `_piastres`. |
| Tax | Catalog price is tax-inclusive. No tax calculation or tax line exists. |
| Delivery | `delivery_fee_piastres` is exactly `100000` once per order, independent of product, quantity, city, area, or district. Address fields remain required for delivery and customer contact. |
| Final total | `subtotal_piastres + delivery_fee_piastres`. The client never submits a trusted subtotal, total, price, fee, status, customer ID, or payment result. |
| Currency | `EGP` only. |
| Catalog authority | Valid published product/variant/price come from reviewed server configuration. Existing static catalog/media stay browseable; configuration changes require reviewed deployment, not a dashboard screen. |
| Pagination | Opaque cursor plus bounded `limit`; no endpoint dumps every customer/order/address to a browser. |
| Versions | Quote/catalog version protects against a stale browser price; entity `revision` protects staff mutations from overwriting a newer action. |
| Request correlation | API creates/accepts a safe request ID and returns it in errors/audit. Logs never contain secret or sensitive payload values. |

### 1.1 Input normalization

- Canonical primary mobile is the only automatic customer key. Accept Arabic/Western digits, spaces, hyphens, local `01...`, `20...`, and `+20...` inputs only when they normalize to a valid Egyptian E.164 mobile. Store the canonical `+20...` form.
- Reject malformed/non-Egyptian numbers rather than silently guessing.
- Email is required for orders and syntactically validated; it does not merge customers.
- Name, governorate/city, area/district, and full address are required trimmed bounded strings. Delivery notes and a maximum of two spare mobiles are optional snapshot fields.
- HTML is never accepted in public or staff notes. Notes are bounded plain text, rendered escaped, and staff-only where applicable.

---

## 2. Persisted data and immutability

PostgreSQL begins with only the following domain tables. Exact column naming can follow repository conventions, but the behavior may not change.

| Model | Required fields / invariants |
|---|---|
| `customers` | `id`, unique `primary_mobile_e164`, first/last activity timestamps, latest display contact values for convenience. It is created/upserted only after a valid order or consultation persists. |
| `orders` | `id`, immutable `public_reference`, customer FK, order status, payment method/state, catalog version, subtotal/delivery/final snapshots, immutable contact snapshot, immutable delivery snapshot, `revision`, timestamps. No delivery-zone or inventory field. |
| `order_lines` | Order FK, product/variant IDs, product/variant labels, unit price, quantity, and catalog-version snapshot. These values never change after creation. |
| `order_events` | Append-only order/payment/business event, actor/request ID, timestamp, bounded safe note/reason. |
| `payment_attempts` | Order FK, method, exact amount/currency, opaque manual/provider reference, state, safe provider metadata, timestamps. Never raw card data. |
| `proof_objects` | Payment-attempt FK, random object key, detected media type, byte size, checksum, replacement/supersession link, upload/view metadata. Image bytes stay outside PostgreSQL in private storage. |
| `consultation_requests` | Customer FK if canonical mobile matches, public reference, source, optional valid product ID, submitted name/mobile snapshot, lifecycle, follow-up time, `revision`, timestamps. |
| `consultation_appointments` | Request FK, actual agreed `starts_at` UTC, optional end time, state, booked actor. At most one active booking per request. |
| `consultation_activities` | Append-only staff activity stream for contact, follow-up, note, booking, reschedule, cancellation, status change, and close actions. |
| `phone_list_subscribers` | Unique canonical mobile, first/last submitted times, count, source, displayed policy-copy version. No campaign/send state. |
| `audit_events` | Append-only actor/action/entity/request ID/time plus safe before/after state. It excludes raw address, full proof bytes/URL, payment secrets, tokens, and card data. |
| `idempotency_keys` | Scope, route, request fingerprint, safe response reference, expiry. Same key plus different request fails; a retry of the same request returns the original safe result. |

There are no stock, availability, reservation, warehouse, carrier, supplier, product-management, staff-role, or password tables.

A later order may use changed name, email, address, city, area, or spare phones. Old snapshots remain historical truth. Spare phones never merge customer profiles. A customer detail can show convenient latest values plus complete per-order/request history by primary mobile.

---

## 3. State machines

### 3.1 Order state

```text
new → contacted → confirmed → completed
new/contacted/confirmed → cancelled
```

- Public order creation always starts at `new`.
- Staff contact is required before `confirmed`.
- `completed` records the real business completion event only. There is no `shipped`, `out_for_delivery`, `fulfilled`, or inventory transition.
- Cancellation is a staff action with a bounded reason and cannot occur after completion.
- Every valid mutation checks `revision`, writes an order event and audit event in the same transaction, then increments revision.

### 3.2 Payment state

| Method | Initial state | Valid terminal/next state | Payment authority |
|---|---|---|---|
| COD | `pay_on_delivery` | `paid` after a staff-recorded real collection event; cancellation may leave it unpaid | Staff records collection; order confirmation alone is insufficient. |
| InstaPay | `awaiting_proof` | `awaiting_manual_check`, `paid`, or `rejected` | Only protected staff manual confirmation after an external transfer/reference match sets `paid`. |
| Paymob card | `awaiting_gateway` | `paid`, `failed`, or `expired` | Only a valid, idempotently processed Paymob HMAC callback with exact stored order/amount/currency binding sets `paid`. |

A browser return page, “I paid” click, screenshot, redirect query string, or a dashboard refresh never proves payment. Staff cannot manually mark a Paymob card attempt paid.

### 3.3 Consultation state

```text
requested → contacting → follow_up → booked → completed → closed_won / closed_lost
requested/contacting/follow_up → closed_lost
```

- Public input creates only `requested`.
- `booked` requires a real active `consultation_appointments` row with a concrete agreed Cairo time. A generic status PATCH may not set `booked`.
- Reschedule and cancellation append activity. Cancelling/clearing an appointment returns the request to `follow_up` unless staff closes it.

---

## 4. Public API contract

All public write endpoints apply strict schemas, bounded body sizes, server-side Turnstile validation, origin checks where applicable, rate limiting as mitigation, and idempotency. They return safe generic failures without customer enumeration.

### `POST /public/checkout/quote`

**Purpose:** Calculate the current authoritative purchase preview without persisting an order.

**Request:** `items[]` with `product_id`, `variant_id`, and integer quantity (1–20); required delivery `governorate_city`, `district`, `address`; optional delivery notes/spare phones are not needed for a quote.

**Success:** `catalog_version`, bounded expiry, canonical order lines, `subtotal_piastres`, `delivery_fee_piastres: 100000`, `total_piastres`, `currency: "EGP"`, and `tax_included: true`.

**Rules:** The server validates every item against current catalog configuration. It does not accept price/fee/total fields. A disabled/missing/invalid flat-delivery configuration returns a safe unavailable result; it never returns zero delivery.

### `POST /public/orders`

**Purpose:** Create one order request and its initial payment attempt.

**Headers:** `Idempotency-Key` and required Turnstile/origin material. The key is bound to route and normalized request fingerprint.

**Request:** Current quote/catalog version; bounded cart lines; required `name`, `primary_mobile`, `email`, `governorate_city`, `district`, `address`; optional `delivery_notes`, `spare_mobiles` (maximum two); `payment_method` one of `cod`, `instapay`, `card`.

**Success:** Safe `public_reference`, `order_status: "new"`, server amounts/currency, selected payment state, and receipt-safe next action. It never returns another customer’s data.

- `cod` returns a truthful submitted-for-contact receipt with `pay_on_delivery`; no payment claim.
- `instapay` returns the public owner-approved IPA, recipient display name, QR asset/reference, exact server amount, server-generated unique payment reference, and a short-lived opaque proof-upload token. It explicitly says transfer review is pending, not paid.
- `card` exists only after Paymob P0/onboarding is complete and cards are explicitly enabled. It returns a provider-hosted continuation/redirect only after the server has created and bound the exact payment attempt. While disabled it fails before order/payment creation with `PAYMENT_METHOD_UNAVAILABLE`.

The server recomputes the catalog subtotal and adds exactly `100000` delivery. If catalog version is stale, it returns `QUOTE_STALE` and creates no order. An idempotent retry returns the original safe receipt, not a duplicate order.

### `POST /public/orders/{public_reference}/instapay-proof`

**Purpose:** Receive one manually supplied InstaPay proof for the current payment attempt.

**Authorization:** The short-lived opaque token returned only to the order-creation response; public reference alone is never enough.

**Body:** One image file only. Browser may pre-scale to 1600 px and target 1.5 MB, but the server independently enforces the final hard byte limit, detected JPEG/PNG/WebP signature, and dimensions. It rejects SVG, PDF, video, archives, executables, and arbitrary binary data.

**Success:** `awaiting_manual_check` receipt. It never says paid or confirmed. A retry/replacement creates an immutable attempt/event trail; it does not silently delete evidence.

### `POST /public/consultations`

**Request:** `name`, `primary_mobile`, source `custom_spaces` or `product_page`, and optional validated catalog `product_id`; Turnstile and idempotency required.

**Success:** A safe request reference and `status: "requested"`. No public field can set staff, follow-up, appointment, or booked status.

### `POST /public/newsletter-subscribers`

**Request:** One `primary_mobile`, source, and the displayed copy/policy version. It retains the current no-checkbox public wording.

**Success:** Safe submitted/updated response. It upserts by canonical mobile and never creates a campaign, sender account, or message.

### `POST /webhooks/paymob`

This is provider-only, has no browser CORS use, and is not behind Access. Verify the documented raw-body HMAC/signature before parsing business data, then deduplicate provider events and verify stored provider order ID, exact amount, and `EGP` before any atomic payment update. Invalid, replayed, unbound, or wrong-amount callbacks do not mark paid.

---

## 5. Protected admin API contract

Every admin request requires Cloudflare Access at the edge **and** valid server-side JWT checks for signature/JWKS, issuer, audience, expiry/not-before, subject, normalized approved email, origin, CSRF policy, and one shared `staff` capability. Admin responses are `Cache-Control: no-store`.

| Endpoint | Required behavior |
|---|---|
| `GET /admin/bootstrap` | Returns verified actor and the fixed shared capability set only; no users/roles configuration. |
| `GET /admin/orders` and `GET /admin/orders/{id}` | Cursor list/search/filter and detail with immutable snapshots, events, payment metadata, and authorized proof metadata. No full unbounded export. |
| `PATCH /admin/orders/{id}` | Requires expected revision and an allowed order transition plus optional bounded internal note/reason. Creates event/audit atomically. |
| `POST /admin/orders/{id}/cod/confirm-collected` | Requires revision and a clear confirmation action; records real COD collection as paid with audit. It does not alter order status implicitly. |
| `POST /admin/orders/{id}/instapay/confirm` | Requires revision and explicit confirmation intent; only after staff match amount/reference externally. Marks the attempt paid with event/audit atomically. |
| `POST /admin/orders/{id}/instapay/reject` | Requires revision and bounded internal reason. Keeps proof/history and marks the attempt rejected. |
| `GET /admin/orders/{id}/instapay-proof` | Streams/redirects a short-lived authorized private read with `no-store`; no permanent public URL. |
| `GET /admin/customers` and `GET /admin/customers/{id}` | Phone-keyed list/detail with matching orders and consultations, immutable history, and current convenience fields. |
| `GET/PATCH /admin/consultations/{id}` | Queue/detail plus allowed contact, follow-up, note, and close actions with revision checks. A status PATCH cannot create `booked`. |
| `POST /admin/consultations/{id}/appointments` | Creates/reschedules a concrete Cairo appointment; only this transaction can set the linked request to `booked`. |
| `POST /admin/consultations/{id}/appointments/{appointment_id}/cancel` | Cancels active appointment, appends activity, and restores `follow_up` unless closed. |
| `GET /admin/subscribers` and `GET /admin/subscribers/export.csv` | Search/filter and deliberate bounded CSV export of phone-list records. No send/campaign endpoint. |
| `GET /admin/analytics` | Returns bounded date-range aggregate counts/totals/series from the server. It does not send raw order datasets to the browser. |

There are intentionally no endpoints or views for Products, inventory, availability, delivery settings, payment settings, secrets, users, roles, or account management.

---

## 6. Payment and private-object rules

### Manual InstaPay

1. Server creates the order/attempt with exact server total and a unique unguessable payment reference.
2. Customer sees only owner-approved public recipient/IPA/QR plus the amount/reference.
3. Proof upload changes only to `awaiting_manual_check`.
4. Staff compare actual received transfer, amount, and reference outside the customer browser, then use a confirmation dialog and protected confirmation endpoint.
5. Confirmation/rejection preserves proof metadata and writes payment, order-event, and audit records atomically.

Proof storage uses a private bucket/object-store adapter with random object keys, no public listing, no browser storage credentials, no permanent URL, and no proof bytes in PostgreSQL/logs. Keep final proof indefinitely only with approved retention/backup process. The Cloudflare-first adapter may be R2; the VPS adapter is S3-compatible. Both implement the same private read/write contract.

### Paymob cards

- Use Hosted/Unified Checkout only after merchant approval, enabled integration IDs, server secrets, verified callback/redirect URLs, and sandbox/live acceptance evidence.
- The Worker alone creates provider intentions; the browser receives only safe hosted continuation information.
- No PAN, CVV, embedded card fields, or raw card token is accepted by RIGHT FURNITURE.
- Browser return is status UX only. The verified webhook is the sole transition to `paid`.

---

## 7. Security, privacy, and operations

- Public writes use strict allow-listed fields, JSON/multipart limits before application parsing, Turnstile, and conservative edge rate limiting. These mitigations never replace database idempotency and constraints.
- Use HTTPS, `nosniff`, narrow CSP, `Referrer-Policy`, constrained `Permissions-Policy`, and `frame-ancestors 'none'` on admin after reviewing actual third-party assets.
- Logs may contain request ID, route, status, latency, safe actor ID, and error category only. Redact cookies, authorization headers, Access JWTs, Turnstile tokens, mobile/email/address, proof content/URL, raw webhook body, database URL, and provider secrets.
- The owner maintains exact Access email allow-list, session choice of one month or shorter, and immediate offboarding/revocation. Ordinary staff do not need Cloudflare-account membership.
- Back up PostgreSQL and proof objects/inventory to owner-controlled encrypted storage; perform isolated restore rehearsal before launch and record evidence.
- The owner must approve privacy/retention/deletion/contact, delivery, consumer, returns, and warranty operating text before public collection. This contract does not invent legal compliance language.

---

## 8. Required implementation tests

1. Unit/domain: piastre arithmetic; exact `100000` flat delivery; tax-included total; catalog/version rejection; Egyptian mobile normalization; snapshots; allowed state transitions; idempotency; revision conflict.
2. Database: unique canonical mobile; immutable line/contact/delivery snapshots; unique active manual reference; one active consultation appointment; event/audit transaction atomicity; fresh migration and restore.
3. Public API: forged price/total/fee/status ignored; stale quote; duplicate submit; malformed phone; oversized/wrong proof; guessed reference without token; public request cannot book; newsletter dedupe.
4. Payments: manual proof/reject/confirm audit; Paymob valid, invalid, duplicate, wrong-amount, wrong-currency, and unbound HMAC callback; browser redirect cannot mark paid.
5. Admin: Access allow/deny/expiry/revocation; direct Worker/origin bypass denial; bad JWT/origin/CSRF; all-staff same capability; stale revision; authorized versus denied proof read.
6. UI/operations: no forbidden dashboard pages; sample preview holds no real data; loading/error/empty states; keyboard/touch accessibility; backup restore; owner offboarding; desktop/phone acceptance; VPS migration rehearsal.

For every new regression guard, deliberately make the guarded behavior fail once, observe the test fail, restore it, and retain the passing result.

---

## 9. Open P0 inputs before implementation

- Official business InstaPay IPA, recipient display name, and QR approval.
- Paymob merchant/onboarding and verified callback requirements before cards are enabled.
- Approved privacy/retention/deletion/contact and consumer/returns/warranty/delivery operating policy.
- Owner-controlled provider, recovery, MFA, billing, backup, and future VPS account evidence.
- Owner-selected Cloudflare Access session duration of one month or shorter and revocation/offboarding confirmation.

The flat EGP 1,000 delivery decision is complete. It removes the zone-fee-table input, but not any remaining P0 gate.
