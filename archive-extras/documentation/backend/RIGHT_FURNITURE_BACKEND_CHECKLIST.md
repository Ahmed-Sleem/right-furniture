# RIGHT FURNITURE — portable commerce backend and operations plan

**Version:** 2.1 — owner decisions captured; implementation remains gated

**Reconciled:** 2026-11-29
**Status:** architecture/operating plan only. **No backend, database, Cloudflare account, Neon project, Paymob account, DNS record, secret, staff identity, payment, upload bucket, or production customer record has been created from this plan.**

---

## 1. Plain-language product boundary

RIGHT FURNITURE needs a deliberately small, solid system.

### 1.1 What customers can do

1. Browse the existing furniture catalog.
2. Place a normal furniture order.
3. Select one payment method: **cash on delivery (COD)**, **manual InstaPay transfer**, or **hosted debit/credit-card payment**.
4. Submit a Custom Furniture & Spaces **Book a call** request.
5. Submit a mobile number to the existing newsletter/offers form.

There are no customer accounts, password resets, wish-list accounts, chat systems, automatic SMS campaigns, stock promises, warehouse workflow, or live availability claims.

### 1.2 What staff can do

Every approved staff member has the same operational dashboard access:

1. View and manage orders.
2. Contact a customer, then move an order through a small workflow.
3. Review InstaPay proof and manually confirm or reject receipt after matching the transfer.
4. View phone-number-based customer history.
5. View and manage Custom Furniture call requests, follow-ups, notes, and actual call bookings.
6. View/search/export the submitted newsletter mobile-number list.
7. View basic analysis.

There is **no** dashboard screen to create staff users, change Access policy, change payment destination, edit the delivery-fee map, manage secrets, configure retention, or manage products/catalog/stock. Those are owner-controlled deployment or provider controls, not ordinary staff operations.

### 1.3 Explicitly out of scope for the first real release

- Inventory counts, stock reservations, low-stock warnings, “out of stock” controls, and inventory analytics.
- Product/catalog CRUD in the dashboard.
- Customer-facing order-history login/account.
- Shipment/carrier, warehouse, procurement, supplier, or fulfillment systems.
- Automatic SMS/WhatsApp/email sending or marketing campaigns.
- Public file uploads other than one restricted InstaPay proof image per payment submission.
- Customer design/reference uploads for Custom Furniture.
- Microservices, Redis, queues, Kubernetes, event brokers, or a separate analytics stack.

The current public `runtime/dashboard.html` is a labelled static workflow preview. It is not the real staff dashboard and must remain free of real customer data.

---

## 2. Decisions recorded from the owner discussion

### 2.1 Locked design decisions

| ID | Decision | Recorded approach |
|---|---|---|
| D-01 | Initial platform | Cloudflare static delivery + a small TypeScript/Hono Worker API + Neon PostgreSQL, with a clean Node/Caddy/PostgreSQL VPS migration path. |
| D-02 | Commerce scope | Enable orders, COD, manual InstaPay, card payment, Custom Furniture call requests, customer history, mobile-number collection, dashboard management, and basic analysis. Nothing broader is required. |
| D-03 | Catalog | Products/prices remain reviewed versioned configuration, not dashboard-managed data. Existing static catalog/media remain the customer-facing source until a controlled server catalog configuration is introduced. |
| D-04 | Stock | No stock tracking, stock check, reserve/hold, product availability claim, or inventory UI. An order is a request for staff confirmation, not a stock guarantee. |
| D-05 | Tax | Product prices displayed to customers already include tax. The checkout adds **only** the configured delivery fee. It must not add a tax line or calculate extra tax. |
| D-06 | Delivery fee | Fees vary by delivery place. The owner will provide the location/fee table later. The table is deployment configuration, not a dashboard setting. Checkout/payments remain disabled until it is supplied and reviewed. |
| D-07 | Order workflow | `new → contacted → confirmed → completed`, or cancellation from any non-completed state. There is no shipping/warehouse state. |
| D-08 | Customer identity | The normalized primary mobile number is the only automatic customer key. Name, email, address, and spare phones are historical order snapshots, not matching keys. |
| D-09 | Customer contact fields | Required: name, primary mobile, email, governorate/city, area/district, full address. Optional: delivery notes and up to two spare mobile numbers. |
| D-10 | Custom calls | A public request is `requested`, never booked. Only staff saving a concrete agreed Cairo date/time creates a booked call. Matching primary mobile links a call request to the customer history. |
| D-11 | COD | A COD order is created as `pay_on_delivery`; it remains unpaid until the owner-defined operational collection event is recorded. Staff still contact every order before confirmation. |
| D-12 | InstaPay | Public IPA and QR code are allowed public configuration. Server calculates exact amount, generates a unique payment reference, requires one optimized proof image, and records a customer claim. Only a staff member manually matching the received transfer/reference can mark it paid after a confirmation dialog. |
| D-13 | Card payments | Use Paymob Hosted/Unified Checkout if the owner completes merchant onboarding and test/live verification. Card details never enter RIGHT FURNITURE code, database, or Workers. A verified provider webhook—not the browser redirect—sets `paid`. |
| D-14 | Newsletter | Preserve the current phone-only form and wording; do not add a checkbox or automated messaging. The backend later records an explicit submitted mobile, source, timestamp, and displayed-copy/policy version, deduplicates it, and exposes staff search/CSV export only. |
| D-15 | Staff access | Cloudflare Access with an exact approved-email allow list and Cloudflare one-time email codes. All approved staff have the same operational app permissions. No custom passwords and no Cloudflare-account requirement for ordinary order staff. |
| D-16 | Staff/configuration UI | No Users, Roles, Payment settings, Delivery settings, or Secrets page. The business owner changes approved staff at Cloudflare and technical configuration through an audited deployment process. |
| D-17 | Proof retention | Retain the final restricted InstaPay proof image indefinitely at owner request. It is private evidence, not a public image. This is not a promise of unlimited/free storage and requires the privacy/retention notice before go-live. |
| D-18 | Ownership | The owner will create and retain recovery/billing control for the business Cloudflare, domain/DNS, Neon/PostgreSQL, Paymob, backup, and future VPS accounts. |

### 2.2 Important limit: staff sessions cannot be permanent

The owner requested a permanent staff sign-in if available. Cloudflare Access browser application/global sessions are not permanent: current official documentation permits a maximum of **one month** for global, application, and policy sessions. A session can also be revoked. Therefore a “forever login” must not be promised or implemented. At P3 configuration time, the owner must approve the maximum available **one-month** session or choose a shorter duration; the plan defaults to **one month pending that final confirmation**. Re-check the current Access documentation at setup time.

### 2.3 Still required before real checkout/payment is enabled

| Blocking input | Why it is required |
|---|---|
| Delivery table: every supported governorate/city/area/zone and EGP fee | The server must produce exactly one correct final amount for COD, InstaPay, and Paymob. No guessed fee, free-delivery assumption, or staff dashboard override is permitted. |
| Official business IPA and recipient display name | Required to build the public InstaPay panel and its QR code. The IPA itself is public configuration, not a secret. |
| Owner-approved Paymob merchant onboarding | Required before card UI becomes live: merchant verification, test/live keys, enabled card integration ID, webhook HMAC secret, notification URL, redirect URL, and successful sandbox/live acceptance evidence. |
| Business privacy/retention/consumer terms | Required because orders contain contact/address data, newsletter numbers are collected, and proof images are retained indefinitely. This plan does not claim legal compliance or invent legal wording. |
| Delivery/returns/warranty and customer-contact operating policy | Required so staff can honestly confirm orders and customers see correct commercial terms. |
| Owner controlled account/recovery/backup details | Required before any provider is created or payment/customer data is accepted. |

---

## 3. Current static site facts and migration boundary

1. GitHub Pages currently publishes only `runtime/`. `archive-extras/` is not public.
2. `runtime/index.html` is a static storefront. Cart intent is currently browser-only `localStorage["rf-cart"]` with `{productId, variantId, q}`. It is not an order.
3. The static checkout currently presents COD, InstaPay, and card choices but sends no order, payment, or contact data. That is truthful and remains so until the matching APIs are live.
4. The current newsletter stores phone values only in the browser. Those values are not business records and must never be bulk-imported as backend subscribers.
5. The Custom Furniture dialog has a deliberately empty endpoint and does not persist requests.
6. `runtime/dashboard.html` contains generated sample orders, customers, custom-call records, products, and analytics. It is public preview code, not authentication or staff software.
7. The public dashboard sample currently has a Products/stock workflow. That conflicts with D-03/D-04. The future real dashboard excludes Products, stock, restock, product visibility, and inventory metrics.
8. The current published `dashboard.html` must be removed from the public staff path or remain visibly labelled as preview when the real admin is introduced. The production admin is a separate protected hostname, for example `admin.rightfurniture.com`.

No browser is allowed to call a database URL, a Neon URL, a VPS address, `localhost`, or a secret-bearing payment endpoint. Browser-facing code calls same-origin relative paths only.

---

## 4. Simple portable architecture

### 4.1 First controlled data-bearing launch

```text
Customer browser
  └─ rightfurniture.com through Cloudflare
       ├─ static storefront assets and catalog/media
       └─ /api/v1/public/* ── Hono Worker ── Neon PostgreSQL
                                        └─ private proof-object storage adapter

Staff browser
  └─ admin.rightfurniture.com
       └─ Cloudflare Access exact-email OTP gate
            ├─ protected dashboard assets
            └─ /api/v1/admin/* ── Hono Worker ── Neon PostgreSQL
                                      └─ verifies Access JWT on every admin call

Paymob (only after onboarding)
  └─ signed webhook ── /api/v1/webhooks/paymob ── Hono Worker ── PostgreSQL
```

- Static storefront files remain static/cacheable and should not invoke Worker code merely for routine asset requests.
- Only dynamic API paths invoke the Worker.
- The admin dashboard and every `/api/v1/admin/*` endpoint are protected by Access **and** independently validate the signed Access JWT. A public static HTML file or hidden URL is never accepted as access control.
- Direct/unprotected Worker development hostnames must be disabled or protected with the same policy.
- Public webhooks are intentionally not Access-protected; they accept only the provider’s signed payload verification path and do not enable browser CORS.

### 4.2 VPS target without rewrite

```text
Customer/staff browser
  └─ Cloudflare proxy, Access, Turnstile (retained)
       └─ Caddy on small VPS
            ├─ static storefront/admin build
            └─ Node Hono adapter
                 └─ PostgreSQL on a private Docker network
                 └─ S3-compatible private proof storage adapter
```

The Worker and VPS are not identical runtimes. These components change: entry point, configuration binding, database driver, static serving, object-store adapter, and deployment files. These remain the same: contracts, validation, domain rules, schema, migrations, data, PostgreSQL constraints, test suite, audit model, and most Hono route/domain code.

### 4.3 Planned private backend layout

This is a future private backend repository layout, not a request to create a backend inside the public static artifact now.

```text
apps/
  api/
    src/app.ts                    # Hono routes/middleware composition
    src/entries/worker.ts         # Worker adapter only
    src/entries/node.ts           # Node adapter only
    src/http/public/
    src/http/admin/
    src/http/webhooks/
packages/
  contracts/                      # OpenAPI/Zod schemas + browser types
  domain/                         # money, order/call/payment transitions, permissions
  catalog-config/                 # reviewed products/variants/prices, no stock
  db/
    migrations/                   # committed PostgreSQL SQL migrations
    repositories/                 # small PostgreSQL repository ports
  auth/                           # Access JWT verification and actor extraction
  storage/                        # private proof object-store port
  testkit/
ops/
  worker/                         # Wrangler templates; no committed secrets
  vps/                            # Caddy/Compose/backup/restore runbooks
  owner/                          # account setup, recovery, and go-live checklists
```

Portable domain code may use injected Web-standard interfaces, `Request`, `Response`, `URL`, `crypto`, a clock, ID generator, config, logger, and repository ports. It must not import `process`, `fs`, Workers bindings, `window`, direct payment-provider calls, or platform environment variables.

---

## 5. Owner-controlled configuration

Configuration is not dashboard data. It is validated at deploy/startup, reviewed, versioned in the **private** backend configuration process where appropriate, and never exposed as secret browser JavaScript.

| Configuration | Storage/owner approach | Public? |
|---|---|---:|
| Published product/variant IDs, labels, price in piastres, visibility | Reviewed private/backend catalog configuration derived from the existing catalog; deployment change required | Selected public fields only |
| Delivery zones and fees | Reviewed versioned configuration table/file; owner supplies source list; deployment change required | Fee selected for customer location only |
| Tax policy | Locked to `price includes tax`; no calculated extra tax | Yes, reflected in final total |
| InstaPay IPA, recipient name, QR payload | Public business configuration; reviewed deployment asset/config | Yes |
| Cloudflare Access exact approved emails | Cloudflare Zero Trust policy; owner manages in Cloudflare, not in app | No |
| Staff application permission | One fixed shared `staff` operational permission set; no user/role UI | No |
| Paymob secret/public/HMAC keys and integration IDs | Provider/Worker secret storage, never repository or browser | No |
| Turnstile secret/site key | Secret in Worker + public site key only | Site key only |
| Database URL, backup encryption key, object-store credentials | Secret storage only | No |

A missing, invalid, duplicate, zero/negative, or unrecognized delivery fee must make checkout fail closed with a customer-safe “contact us to confirm delivery” state. It must never default to zero.

---

## 6. Data model and business integrity

Use PostgreSQL from the first data-bearing release. Store money in integer **Egyptian piastres**; never floats. Store timestamps as `timestamptz` UTC and render business scheduling in `Africa/Cairo`. Use opaque UUIDv7/ULID primary keys; public order/call references are separate immutable non-secret identifiers.

### 6.1 No inventory data model

There are no `stock`, `inventory_movements`, `reservation`, `availability`, supplier, or warehouse tables in the first design. Product/variant records carry identity, display data, price, and publication state only. The order process does not reserve a piece or guarantee availability.

### 6.2 Catalog configuration

The server must calculate prices from reviewed catalog configuration, not from the browser cart. At minimum the server-side catalog representation has:

```text
product_id / slug
published boolean
name
category
variant_id
variant label
price_piastres (tax already included)
display metadata/version
```

An order line records immutable snapshots of the product/variant IDs, name, label, unit price, quantity, and catalog version. A later catalog-price update never changes an old order.

### 6.3 Customers and order snapshots

| Table/model | Required behavior |
|---|---|
| `customers` | `id`, unique canonical `primary_mobile_e164`, first/last activity time, latest display name/email/city/area for convenience only. Created/upserted when an order or consultation with a matching primary mobile is successfully persisted. |
| `orders` | `id`, human `RF-...` reference, customer FK, order status, payment method/state, subtotal/delivery/final total snapshots, delivery-zone key, quote/catalog version, immutable `contact_snapshot`, immutable `delivery_snapshot`, creation/revision timestamps. |
| `order_lines` | Order FK; immutable product/variant/name/label/unit-price/quantity snapshots. |
| `order_events` | Append-only event stream: submitted, contacted, confirmed, completed, cancelled, and relevant payment events. Stores actor, time, safe reason/note, and request ID. |
| `payment_attempts` | One or more payment attempts with provider/manual reference, exact amount, currency, state, safe provider/reference metadata, and timestamps. Never stores raw card data. |
| `consultation_requests` | Matching customer FK determined by canonical primary mobile; retains its own submitted name/mobile source/product and lifecycle. |

**Primary mobile normalization** accepts expected Egyptian dialing input with Arabic or Western numerals, spaces, hyphens, `01...`, `20...`, or `+20...`, then stores one canonical E.164 `+20...` number. Validation must reject malformed/non-Egyptian inputs rather than silently change them.

A primary phone match links an order/call to a customer. Names and email addresses never cause automatic merge. Up to two optional spare phones are stored in the relevant `contact_snapshot` only; they do not automatically merge customer profiles because they can belong to a family member or delivery contact.

Historical snapshots are immutable. A customer can enter a different name, email, address, city, area, or spare phone on a later order; the old order continues to show exactly what was entered then. Customer pages may display latest values as a convenience, but must show per-order original details in order detail/history.

### 6.4 Order request and status model

A submitted order is a request for staff contact—not a promise of availability or delivery.

```text
Order status
new ──> contacted ──> confirmed ──> completed
  └───────────────> cancelled
contacted/confirmed ─────────────> cancelled
```

Rules:

- The public order API always starts at `new`.
- Staff contact every order before it is `confirmed`, regardless of payment method.
- `completed` is used only after the business’s real delivery/collection completion event.
- `cancelled` requires a staff action/reason and has no silent browser cancellation path.
- There is no `shipped`, `out_for_delivery`, `fulfilled`, stock hold, or stock release workflow in v1.
- Each state mutation checks current entity revision, uses an allowed transition, creates an `order_events` row, and writes an immutable audit event in the same PostgreSQL transaction.

### 6.5 Payment states and rules

Order status and payment state are deliberately separate.

| Payment method | Initial state | Authority to move to paid | Key restrictions |
|---|---|---|---|
| COD | `pay_on_delivery` | Owner-defined real collection completion recorded by staff | Order confirmation is not cash collection. |
| InstaPay | `awaiting_proof` | Authorised staff manual confirmation after external transfer/reference match | Customer “I paid,” proof image, or browser action never equals paid. |
| Card / Paymob | `awaiting_gateway` | Valid HMAC-verified Paymob server callback with matching order/amount/currency | Redirect/return screen is UX only and never payment proof. |

#### InstaPay manual-transfer workflow

1. Customer selects InstaPay.
2. The server creates an order with server-calculated subtotal, place-specific delivery fee, final amount, and an opaque short unique payment reference.
3. The storefront shows the public business IPA as text, a copy control, an owner-approved QR code, recipient display name, exact amount, and the required reference to place in the InstaPay notes.
4. Customer transfers money in InstaPay, then uploads one proof screenshot and presses the truthful equivalent of **“I paid — send proof for review.”**
5. The order becomes `awaiting_manual_check`; the public receipt says the transfer is awaiting verification. It never says “paid” or “confirmed.”
6. Staff open the protected order detail, compare the actual received transfer’s amount/reference with the order, and select **Confirm InstaPay payment received**.
7. The dashboard presents a clear confirmation dialog describing that this changes the payment to paid. On confirmation, the server writes the payment event, actor identity, timestamp, order event, and audit record atomically.
8. Staff may select **Reject proof / payment not found**, with a bounded internal reason. This does not erase the proof/history.

The payment reference must be generated by the server using an unguessable/low-collision alphabet; it is unique among active payment attempts and is not chosen by the customer.

#### Card payment via Paymob Hosted/Unified Checkout

The planned integration is hosted checkout, not card fields embedded in RIGHT FURNITURE:

1. Server validates the same order/fee/catalog total and creates an order/payment attempt idempotently.
2. Server calls Paymob’s Intention Creation API using server-only credentials and enabled Egyptian card integration ID(s).
3. The browser receives only the hosted checkout redirect/client reference and completes card/3-D Secure input at Paymob.
4. The browser return page shows “payment is being confirmed” or the latest known state; it is not an authority.
5. Paymob calls the public webhook. The API verifies the exact documented HMAC/signature against the raw callback data, deduplicates the provider event, looks up the stored provider/gateway order ID, verifies the exact EGP amount/currency/order binding, and atomically updates the payment state.
6. Only after that verified callback is `paid` stored and visible to staff/customer receipt.

Paymob merchant onboarding, supported methods, HMAC field order, live/test keys, and integration IDs must be re-read from current official documentation and tested in sandbox before any live card control is enabled. The current documentation describes an Egypt Hosted/Unified Checkout route and says backend callbacks are the source of truth; it also requires merchant onboarding/verification, credentials, integration IDs, notification URL, and redirect URLs.

### 6.6 Private InstaPay proof images

| Requirement | Rule |
|---|---|
| Count | One proof image per submitted InstaPay payment attempt. Replacing/retrying produces an immutable attempt/event trail rather than silently deleting prior evidence. |
| Customer access | A short-lived opaque submission token, returned only by the initial order creation response, is required with the public proof upload. It prevents a guessed order reference from accepting arbitrary files. |
| Size/types | Browser prepares a maximum 1600px, target ≤1.5 MB image; Worker independently enforces a hard bounded size and detected JPEG/PNG/WebP signature/type. SVG, PDF, executable, archive, video, and arbitrary binary files are rejected. |
| Original image | Store only the prepared upload, not a second original camera file. Browser re-encoding is used where supported to reduce pixels/metadata. The server must not claim metadata stripping or malware scanning that it does not actually perform. |
| Storage | Private bucket/object store only. Object key is random and never equals a customer phone/order reference. No public bucket, directory listing, permanent URL, or direct browser bucket credential. |
| Staff display | Authenticated dashboard requests a short-lived, authorization-checked image response or signed read URL. Responses are `no-store`; unsafe types are never served inline. |
| Retention | Keep the final proof indefinitely per owner decision. Track object count/bytes and backup/restore it; no claim of free unlimited storage. Privacy/retention/deletion contact must be reviewed before launch. |
| Audit | Upload, replacement, staff view/access where practical, confirmation, and rejection events are recorded without storing image bytes in PostgreSQL/audit logs. |

Cloudflare R2 is the likely initial private object-store adapter because it keeps the Worker design small; an S3-compatible adapter is required for the VPS target. The owner must approve actual storage pricing/limits before creation.

### 6.7 Custom Furniture consultation model

| Table/model | Required behavior |
|---|---|
| `consultation_requests` | Public reference, source (`custom_spaces` or `product_page`), optional validated product ID, submitted name, canonical primary mobile, customer FK if phone matches, status, follow-up timestamp, real appointment summary, revision/timestamps. Public input cannot choose status, assignment, or booked time. |
| `consultation_appointments` | Request FK, actual agreed `starts_at` UTC, `Africa/Cairo` display semantics, optional end time, state (`booked`, `cancelled`, `completed`), booked actor. At most one active booked appointment/request. |
| `consultation_activities` | Immutable staff/private stream: received, contacted, follow-up set, note added, appointment booked/rescheduled/cancelled, status changed, closed. |

```text
requested → contacting → follow_up → booked → completed → closed_won / closed_lost
requested/contacting/follow_up ───────────────────────────────> closed_lost
```

- Public request is always `requested` and records no appointment.
- `booked` is valid only when a concrete appointment row exists with a real agreed start time.
- A status endpoint cannot set `booked` by text alone.
- Rescheduling retains appointment activity; clearing/cancelling a booking sends the request back to `follow_up` unless staff closes it.
- Customer pages show matching consultation history by primary mobile as requested.
- No public design/reference upload is included in this release.

### 6.8 Newsletter/mobile list

The existing public wording says customers leave a mobile number for new pieces/showroom updates. The owner explicitly requested no checkbox or UI change.

When this form is connected to the backend, it will:

- normalize and validate the mobile;
- upsert a one-row phone-list record by canonical mobile;
- store first/last submission time, source/form, displayed copy/policy version, and submission count;
- return a simple truthful success/failure response;
- provide protected staff list/search/filter/date range and CSV export;
- provide **no** automatic SMS, WhatsApp, email, provider account, campaign, segmentation engine, or send button.

This operational direction does not itself determine lawful marketing consent. The owner must approve accurate privacy/marketing wording and deletion/contact process before live collection. Existing browser-local numbers are not migrated as consent evidence.

### 6.9 Staff identity and audit records

There is one operational permission level: `staff`.

- Cloudflare Access exact-email policy is the first gate.
- The API verifies Access JWT signature, issuer, audience, expiration/not-before, subject, and normalized email on every admin request.
- A lightweight `staff_identities` table may record first/last authenticated verified subject/email for audit attribution; it is not a dashboard-managed users list and does not store passwords/tokens.
- All successfully authenticated approved staff share the same dashboard operational capabilities.
- Application configuration, Access policy, and direct Worker protection prevent bypass. Access alone is not treated as sufficient if a direct origin/worker route is reachable.
- Audit events append actor subject/email, action, entity, request ID, safe before/after state, and timestamp. They never contain passwords, Access tokens, full raw addresses, raw proof bytes, card values, or secrets.

---

## 7. API contract and expected call frequency

All APIs are versioned under `/api/v1`, use strict schemas, bounded bodies, normalized errors, request IDs, idempotency for public mutations, and opaque cursor pagination. Browser endpoints are same-origin relative URLs.

### 7.1 Public API

| Endpoint | What it does | When called / expected frequency |
|---|---|---|
| Static catalog/assets | Existing static catalog/media delivery; no database call on ordinary product browse at initial launch | Cached browser/CDN reads; no dynamic API per product view. |
| `POST /public/checkout/quote` | Validates cart product/variant IDs, current catalog config, location fee, tax-included item price, and returns final server quote | On explicit checkout review and meaningful cart/location change; never every keystroke. |
| `POST /public/orders` | Validates required contact/address/payment choice, quote freshness, Turnstile, and idempotency. Creates the `new` order and correct payment attempt. For card it returns hosted Paymob continuation; for InstaPay it returns instructions/reference/short-lived proof token; for COD it returns a truthful submitted-order receipt. | Once per customer submit/retry with the same idempotency key. Duplicate browser taps must return the original safe result, not duplicate an order. |
| `POST /public/orders/{publicRef}/instapay-proof` | Accepts one bounded proof image using the opaque one-time/short-lived submission token and transitions to `awaiting_manual_check` | One call per proof attempt. |
| `POST /public/consultations` | Validates Turnstile/name/primary mobile/source/optional product and creates `requested` | Once per Book a call request/retry idempotency key. |
| `POST /public/newsletter-subscribers` | Validates/deduplicates submitted mobile and records source/copy version | Once per subscribe submission; repeat submission updates safe activity rather than creating duplicate list rows. |
| `POST /webhooks/paymob` | Verifies raw provider signature/HMAC, amount/currency/provider ID, handles replay safely, persists payment result | Provider initiated; retries are expected and must be idempotent. No browser calls this endpoint. |

### 7.2 Admin API

| Endpoint group | What it does | When called / expected frequency |
|---|---|---|
| `GET /admin/bootstrap` | Verified actor, shared capabilities, CSRF/origin bootstrap information | Once when dashboard loads or session renews. |
| `GET /admin/orders`, `GET /admin/orders/{id}` | Paginated/filterable order queue/detail with order/contact snapshots, payment status/proof metadata, activity | On page open, explicit search/filter/pagination, detail open, or staff refresh. No automatic live polling in v1. |
| `PATCH /admin/orders/{id}` | Allowed order status change with revision and optional bounded internal note | Only when staff saves an intentional status action. |
| `POST /admin/orders/{id}/instapay/confirm` | Requires confirmation intent/revision; marks payment paid only after staff’s real transfer match | Once per legitimate manual confirmation; duplicate/replay safely returns current result. |
| `POST /admin/orders/{id}/instapay/reject` | Records missing/rejected proof/payment result | Only on an intentional staff action. |
| `GET /admin/customers`, `GET /admin/customers/{id}` | Phone-based customer list/detail, matching order/call history | On page open/search/pagination/detail open. |
| `GET/PATCH /admin/consultations...` | Queue/detail/status/follow-up/note and appointment actions | On page interactions. A dedicated appointment endpoint is required to book/reschedule. |
| `GET /admin/subscribers`, `GET /admin/subscribers/export.csv` | Phone-list search/filter and owner-authorised CSV export | On page open/filter or deliberate export; no mass-send endpoint. |
| `GET /admin/analytics` | Server aggregates selected bounded range; returns counts/totals/series only | On analytics page open or date-range change; never downloads all raw orders to the browser. |

The dashboard does not poll every few seconds. Staff use navigation, explicit refresh, or a normal page reload. This is intentional simplicity and lowers Worker/database usage.

### 7.3 Error and mutation rules

Public error shape is safe and generic:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please correct the highlighted details.",
    "fields": {"mobile": "Enter a valid Egyptian mobile number."},
    "requestId": "req_..."
  }
}
```

- Mutations use an `Idempotency-Key`; server binds it to route, safe request fingerprint, and public/staff scope.
- Staff state-changing requests send a current revision/`If-Match`; stale views receive a conflict response and reload relevant detail rather than overwriting another staff action.
- Admin mutations require valid Access identity, JWT verification, allowed same-origin `Origin`, CSRF protection, and the shared staff permission.
- Lists are cursor-paginated and bounded. Customer/order/address data is never dumped in one huge response.

---

## 8. Security and privacy baseline

### 8.1 Cloudflare Access implementation

1. Owner creates a Cloudflare Zero Trust organization under a business-controlled account.
2. Configure **One-time PIN** as a login method; Cloudflare’s newer default identity provider is not used for ordinary staff because they should not need Cloudflare account membership.
3. Create one self-hosted Access application for `admin.rightfurniture.com` and protect matching `/api/v1/admin/*` routes.
4. Add an **exact approved-email allow list**, not an open “any OTP user” rule and not a broad public-email-domain rule.
5. Configure app/policy/global session duration to the maximum supported one month only if the owner accepts the non-permanent limit. Re-check current provider limits at deployment.
6. Staff open admin URL, enter their approved email, receive a single-use time-limited code, and enter it. They require no app password and no Cloudflare account.
7. Owner adds/removes staff in Cloudflare; no dashboard configuration UI is created.
8. Worker validates JWT independently and must fail closed if expected issuer/audience/key/claim/config is missing.
9. Configure immediate Access token/session revocation procedure for lost devices or departed staff; it is part of the offboarding runbook.

### 8.2 Public-write protection

- Server-side Turnstile validation for public order, proof-upload initiation, consultation, and newsletter endpoints.
- Strict JSON/multipart limits before application parsing.
- Exact allowed fields/enums; client cannot submit price, delivery fee, order status, staff, customer ID, payment success, appointment status, or role.
- Conservative Worker edge rate limiting plus database idempotency/unique constraints. Rate limiting is an approximate mitigation, not global truth.
- Validate/match origin for browser writes; use rate-limit and content checks without giving attackers customer-enumeration clues.
- Public order and upload receipts use high-entropy opaque continuation tokens; public references alone do not authorize data access.

### 8.3 Payment safety

- Hosted Paymob checkout only; no PAN, CVV, card form, or card token passes through the storefront or database.
- Webhook raw body/signature verification is mandatory before business parsing/transition.
- Use constant-time signature comparison where the provider algorithm permits.
- Verify stored provider gateway ID plus expected order amount/currency before payment transition.
- Browser redirect, query string, self-reported InstaPay payment, screenshot, and a dashboard refresh do not prove payment.
- Manual InstaPay confirmation is intentionally allowed but audited and confirmation-dialog-protected; all staff share this power by owner decision.

### 8.4 Data minimization, logs, headers, and backups

- Store only order/call/newsletter/proof data needed for the defined workflows.
- Logs record request ID, route, status, latency, safe actor ID, and error category. They redact Authorization/Cookie, Access JWT, Turnstile token, phone, email, address, proof bytes/URL, raw webhook body, database URL, and all payment secrets.
- Use HTTPS, `nosniff`, `Referrer-Policy`, constrained CSP, `frame-ancestors 'none'` on admin, and narrow `Permissions-Policy`. Confirm all third-party assets before final CSP.
- Backups include PostgreSQL plus proof-object inventory/data. Encrypt exports before independent owner-controlled storage. Regularly restore to an isolated environment and record evidence.
- Indefinite proof retention does not remove the need for a deletion/contact/privacy process, legal review, or an owner-approved backup cost plan.

---

## 9. Account ownership and operator guide

The owner controls recovery email, MFA, billing, and administrator rights. Do not create production services under a developer/employee personal account that the business cannot recover.

### 9.1 Create accounts only when P0 says to proceed

1. **Business recovery foundation**
   - Use a business-controlled recovery email inbox, not a staff member’s disposable/personal inbox.
   - Turn on MFA for this owner inbox and record recovery codes in owner-controlled secure storage.
   - Decide at least one emergency backup owner/recovery path without broadly sharing passwords.

2. **Cloudflare**
   - Owner creates/controls the Cloudflare account and domain/DNS access.
   - Turn on Cloudflare account MFA.
   - Record account recovery process and restrict technical collaborators to least privilege.
   - Create Zero Trust only when ready; current docs require selecting a plan/payment details during onboarding even for Free. Record actual plan/limits/date checked.

3. **Neon/PostgreSQL**
   - Owner creates the organization/project and makes staging/production ownership clear.
   - Keep database credentials in secret storage only; create least-privilege application/migration roles.
   - Confirm backup/export controls and cost/quota alerts before data entry.

4. **Paymob**
   - Owner creates/controls merchant onboarding, payout/bank/financial contacts, test/live credentials, and webhook HMAC secret.
   - Do not share merchant credentials in chat, repository, screenshot, or browser.
   - Use sandbox/test checkout and signed callback verification before requesting live enablement.

5. **Proof object storage and backup destination**
   - Owner controls account/billing and encryption/recovery keys.
   - Record object-storage lifecycle (indefinite proofs), capacity/price alert, and restore procedure.

6. **Future VPS**
   - Owner controls provider, billing, root/recovery access, domain routing, backup destination, and documented Caddy/Firewall/Tunnel access.
   - PostgreSQL has no public port. Cloudflare remains the public edge/Access/Turnstile layer.

### 9.2 Staff onboarding/offboarding (no dashboard setting)

1. Owner obtains the staff member’s correct personal/work email.
2. Owner adds that exact email to the Cloudflare Access allow policy.
3. Staff visit the admin URL and prove access through their email one-time code.
4. App records first verified identity for audit only.
5. On departure/lost device, owner removes/blocks exact email in Access and revokes active tokens; verify API denies the user.

---

## 10. Cloudflare-free-first constraints and VPS exit

- Static content should remain static. Do not route every photo/model/catalog request through a Worker.
- Cloudflare Workers Free and Neon Free/entry plans have finite dynamic/database/storage/network quotas. The architecture is free-first, not “forever free.”
- Dynamic outage must fail closed: no browser-local queue claiming an order/payment was accepted. Present truthful contact/fallback copy.
- Avoid database keep-alive traffic. It wastes limited compute and does not improve the design.
- Monitor Worker request/CPU errors, API 429/5xx, database compute/storage/network, object bytes/count, failed card webhooks, manual-payment backlog, and backup/restore status.
- Plan VPS migration before quota/cost/reliability becomes an emergency, before upload volume becomes material, or before commercial requirements exceed provider limits.

### VPS migration runbook

1. Freeze public writes with a truthful maintenance response; keep safe static browse available.
2. Verify current encrypted PostgreSQL export, proof-object inventory/export, schema migration version, and recent isolated restore result.
3. Deploy same tagged Hono app/migrations/config to staging VPS; restore sanitized data and run contract/auth/payment-webhook tests.
4. Take final export/object sync, restore to private VPS PostgreSQL/object store, compare row counts/checksums/object inventory/migration versions.
5. Move only origin/runtime routing behind Cloudflare. Browser domains and relative API paths stay unchanged.
6. Verify Access JWT, Turnstile, Paymob test callback, admin deny/allow, order/call/subscriber/proof read, backup, metrics, alert, and rollback before reopening writes.
7. Retain source system read-only only for a documented owner-approved rollback window.

---

## 11. Build phases and stop gates

No phase starts because a UI exists. Each phase needs tests, negative tests, documentation, owner evidence, and a focused commit in the future private backend repository.

### P0 — final ratification, account/fee/legal inputs

- [x] Record small system scope, no stock, no product dashboard, common staff access, phone-based customers, COD/InstaPay/card intention, call semantics, and owner account control.
- [x] Record tax-included product price rule and no extra checkout tax.
- [x] Record Cloudflare exact-email OTP approach and non-permanent session constraint.
- [ ] Owner supplies/reviews delivery-zone/fee table.
- [ ] Owner provides official IPA/recipient display name/QR approval.
- [ ] Owner approves Paymob as card processor and completes merchant/onboarding decision.
- [ ] Owner approves privacy/retention/deletion/contact/returns/warranty language after appropriate business/legal review.
- [ ] Owner confirms maximum one-month Access session rather than requested permanent session.
- [ ] Owner creates/records business-controlled account and recovery/backup ownership checklist when ready.
- [ ] Decide whether public `dashboard.html` stays as clearly labelled preview or is removed before real admin launch.

**Stop gate:** no real order, payment, subscription, upload, or staff data until every open P0 item has an owner/date/evidence.

### P1 — contract-first portable foundation

- [ ] Create private backend repository; strict TypeScript, dependency/secret scanning, lint/format, tests, protected CI.
- [ ] Create portable Hono app with Worker/Node adapters and typed config validation.
- [ ] Define OpenAPI schemas, errors, cursor/idempotency/revision conventions, request IDs, and no-secret example configuration.
- [ ] Contract-test both adapters with no database/customer data.

### P2 — PostgreSQL and configuration foundation

- [ ] Create local integration database and owner-controlled dev/staging Neon only after account readiness.
- [ ] Commit reviewed PostgreSQL migrations for customers/orders/events/payments/calls/newsletter/audit/idempotency/proof metadata. Do not create inventory tables.
- [ ] Implement catalog and delivery configuration validation; reject missing/invalid fees.
- [ ] Test fresh migration, constraints, primary mobile normalization, immutable snapshots, restore/export, and failed config startup.

### P3 — protected admin boundary

- [ ] Create protected admin hostname/application and exact-email OTP Access policy.
- [ ] Set approved one-month-or-shorter session duration; test allow, unapproved email, expired/revoked session, direct-worker bypass, bad JWT, and disabled route.
- [ ] Implement Access JWT verification, same shared staff capabilities, audit actor, CSRF/origin checks, and `no-store` admin responses.
- [ ] Build real dashboard shell without Products/stock/users/settings pages.

### P4 — Custom Furniture request/call workflow

- [ ] Build public request validation/Turnstile/idempotency and `requested` persistence.
- [ ] Build staff queue/detail/note/follow-up/appointment APIs and customer-by-phone linking.
- [ ] Prove mutation cannot create `booked` without a real appointment row/time.
- [ ] Replace static sample adapters only under protected admin; leave public dialog disabled until persistence/error/operating process passes.

### P5 — order, customers, newsletter, and delivery calculation

- [ ] Build server quote/order process with tax-inclusive catalog price + configured delivery only, contact/address snapshot, payment selection, and idempotency.
- [ ] Implement minimal order statuses, payment-state separation, phone-based customer page/history, linked calls, phone list/CSV export, and server analytics.
- [ ] Replace static browser-local newsletter/order behavior only after consent/privacy wording and error/retry/availability states are approved.
- [ ] Test manipulated totals, missing/changed delivery zone, duplicate submit, malformed phones, stale quote, cross-customer access, and audit/revision conflicts.

### P6 — payment and proof storage

- [ ] Implement private proof storage port, bounded upload endpoint, token authorization, type/size tests, restricted reads, object backup/inventory, and capacity alert.
- [ ] Implement manual InstaPay reference/proof/review/confirmation/rejection workflow with confirmation dialog and atomic audit events.
- [ ] Complete Paymob test account flow, hosted initiation, callback HMAC verification, exact amount binding, replay tests, failure/pending/paid states, and owner financial sign-off.
- [ ] Do not expose a live card choice until sandbox/live provider evidence is complete.

### P7 — reliability, launch, and VPS rehearsal

- [ ] Configure metrics/alerts, backup encryption and isolated restore rehearsal for PostgreSQL/proofs.
- [ ] Complete desktop/mobile/accessibility/browser/network manual acceptance, Access offboarding, payment test, delivery/table correctness, and operational handover.
- [ ] Run timed VPS migration rehearsal before declared trigger.
- [ ] Obtain owner go-live approval with a dated provider/terms/limits re-check.

---

## 12. Required verification matrix

| Area | Required proof |
|---|---|
| Domain rules | Tests for piastres arithmetic, tax-included total, delivery map, Egyptian primary-phone canonicalization, customer linking, snapshots, allowed order/call/payment transitions, idempotency, and revision conflicts. |
| PostgreSQL | Integration tests for unique canonical mobile, immutable order lines/snapshots, delivery config validity, unique payment reference, webhook dedupe, one active appointment, audit/event atomicity, migration and restore. |
| Public API | Contract tests for input validation, Turnstile adapter, total tampering, duplicate order, proof token, bad file, unknown delivery area, consultation request versus booked, newsletter dedupe, and safe errors. |
| Admin/API security | Access deny/allow, JWT issuer/audience/signature/expiry failure, unprotected worker-host rejection, CSRF/origin failure, all-staff common capability, stale revision, proof read authorization, and offboarding/revocation. |
| Payments | Paymob sandbox hosted redirect plus verified HMAC callback; invalid/duplicate/wrong-amount callback; manual InstaPay proof/reject/confirm and confirmation-dialog/audit tests. |
| Dashboard | No stock/products/users/settings UI; loading/error/empty states; phone customer order+call history; exact payment labels; booked only after actual time; accessible keyboard/touch review. |
| Deploy/recovery | Static asset route, API failure behavior, Worker quota alerts, DB/proof backup/encrypted restore/object inventory, and staged VPS cutover rehearsal. |

For every new regression guard, deliberately mutate the guarded behavior, observe the test fail, restore it, and retain the passing evidence.

---

## 13. Official sources to re-check on implementation day

Plans, APIs, availability, prices, and limits change. Record the date/version checked before account creation or live enablement.

- Cloudflare Workers pricing/limits/static assets: <https://developers.cloudflare.com/workers/platform/pricing/>, <https://developers.cloudflare.com/workers/platform/limits/>, <https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/>
- Cloudflare Zero Trust onboarding, Identity Providers, OTP, policies, sessions, and MFA: <https://developers.cloudflare.com/cloudflare-one/setup/>, <https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/>, <https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/>, <https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/>
- Cloudflare Turnstile and approximate Worker rate-limit behavior: <https://developers.cloudflare.com/turnstile/plans/>, <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>
- Hono portability and Node adapter: <https://hono.dev/docs/concepts/web-standard>, <https://hono.dev/docs/getting-started/nodejs>
- Drizzle PostgreSQL/Neon: <https://orm.drizzle.team/docs/connect-neon>
- Neon limits/migration: <https://neon.com/faqs/free-plan-limits-and-quotas>, <https://neon.com/docs/import/migrate-from-postgres>
- Paymob Egypt developer documentation/hosted checkout/intention/callback HMAC: <https://developers.paymob.com/paymob-docs>, <https://developers.paymob.com/paymob-docs/integration-paths/apis>, <https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback>
- OWASP password storage (only if a future VPS custom-password fallback is explicitly approved): <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>

---

## 14. Acceptance state

- [x] Defines a Cloudflare-first PostgreSQL architecture with an explicit portable Node/VPS path.
- [x] Captures the requested minimal scope: orders, calls, customers, phone list, analysis; no stock, product dashboard, customer accounts, messaging automation, or infrastructure sprawl.
- [x] Captures tax-included prices, delivery fee table requirement, phone-based customer history, all-order confirmation workflow, and simple order status model.
- [x] Captures COD, manual public-IPA InstaPay proof/review/confirmation, and Paymob hosted-card design without claiming browser redirects/self-report are payment truth.
- [x] Captures exact-email Cloudflare OTP access, shared staff permissions, no settings UI, session maximum limitation, and owner-controlled account setup.
- [x] Captures restricted indefinite private proof retention and newsletter list/export boundary without claiming legal consent/compliance.
- [x] Keeps the call request-versus-booking integrity rule.
- [ ] P0 still blocks backend implementation until delivery fees, IPA, payment onboarding, privacy/operations, session choice, and account/backup evidence are completed.
