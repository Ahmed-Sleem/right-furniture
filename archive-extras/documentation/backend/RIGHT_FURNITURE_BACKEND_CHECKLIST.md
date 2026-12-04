# RIGHT FURNITURE — portable backend and operations plan

**Version:** 2.0

**Reconciled:** 2026-11-29

**Status:** architecture plan and build gate — **no backend code, account, database, payment, DNS, or staff system has been created from this document.**

## 1. The decision in one page

RIGHT FURNITURE will start with Cloudflare's free static delivery and, when the owner authorizes backend work, use a small **Cloudflare Workers + Neon PostgreSQL** deployment for the first controlled launch. The application is deliberately designed so the same API contract, PostgreSQL schema, SQL migrations, domain rules, and most TypeScript code run later on a small VPS without a rewrite.

This is a portable application design, **not** a claim that a Docker/Node server can run unchanged inside a Cloudflare Worker:

| Layer | Cloudflare-first profile | VPS profile | Kept identical |
|---|---|---|---|
| Static storefront and staff UI | Cloudflare Pages now; Workers Static Assets when same-origin API starts | Caddy serves the built static files | Current HTML/assets, relative browser URLs, content/security headers |
| HTTP adapter | Hono Fetch handler exported by a Worker | Same Hono app served with `@hono/node-server` behind Caddy | Routes, validation, response schemas, authorization calls, domain services |
| Data | Neon PostgreSQL using the HTTP serverless driver | PostgreSQL using `pg`/a pool on private Docker network | PostgreSQL schema, committed SQL migrations, data, database constraints, repository interface |
| Admin identity | Cloudflare Access, then application verifies its signed JWT and maps identity to a staff role | Cloudflare Access remains in front of the VPS and the same JWT verifier/mapping runs in Node | Staff identity model, roles, authorization policy, audit events |
| Public write defence | Turnstile validation, bounded payloads, edge rate-limit binding, database uniqueness/idempotency | Same Turnstile validation and application limit policy; Cloudflare stays as edge proxy | Validation, anti-abuse policy, idempotency, state transitions |
| Files | None in v1 beyond reviewed static catalog media; object-storage adapter later | S3-compatible object storage or a mounted object-storage service later | Media metadata and storage-port contract |

### Non-negotiable product truths

1. Current `runtime/` is a public **static preview** published by GitHub Pages. It has no server process, database, secret storage, payment processing, or staff authentication.
2. The current dashboard is a **sample workflow preview**, not a real admin. It must never contain real customer data or grant staff access until the authenticated API and Cloudflare Access controls are live.
3. A customer submitting **Book a call** creates a `requested` consultation lead. It does **not** create a booked/scheduled appointment. Only a staff scheduling action that saves a real date/time creates a booked call.
4. Money is integer Egyptian piastres (`bigint`/integer in PostgreSQL); all timestamps are `timestamptz` in UTC. Display/business scheduling uses `Africa/Cairo`; never hard-code an Egypt offset.
5. The browser's cart, total, product label, stock indication, staff role, lead status, and payment result are all untrusted input. The server is authoritative.
6. This is one modular API and one PostgreSQL database. No microservices, Redis, message broker, Kubernetes, or background-worker fleet in v1.

### The safe interpretation of “start free on Cloudflare now”

- **Now:** keep the existing static site as-is while the owner creates/controls the Cloudflare account and domain. It may be migrated from GitHub Pages to Cloudflare Pages without changing runtime behavior, but that is an owner deployment decision, not an implicit backend launch.
- **First data-bearing launch:** Cloudflare Worker + Neon PostgreSQL is allowed only after the phase gates below, including off-site recovery proof, Access protection, and owner decisions. It is appropriate for an intentionally low-volume, monitored launch.
- **Not promised:** “forever free” or uninterrupted service. Workers Free has finite dynamic-request/CPU limits, and a Neon Free project can suspend its compute when a usage quota is exhausted. Neither condition deletes the design or data automatically, but either can make dynamic commerce unavailable. Static assets should bypass the Worker; the backend must expose a customer-safe unavailable state and keep a current export.
- **VPS trigger:** move to the VPS before traffic, payment volume, SLA expectations, storage, integrations, or monitoring indicate that a free quota is a business risk. Moving providers must be an ordinary deployment operation, not an emergency rewrite.

## 2. Current facts reconciled from this checkout

### 2.1 Runtime and deployment boundary

- GitHub Pages publishes **only** `runtime/.`; `archive-extras/` is intentionally not public.
- `runtime/index.html` is the browser storefront. Catalog, product detail, gallery, tags, model metadata, and image assets are browser-owned migration inputs today.
- `runtime/checkout.html` only preserves query parameters and redirects to `./#checkout`. `#checkout` validates UI data locally but does not create an order, reserve stock, contact a payment provider, or store personal data.
- The cart is browser `localStorage["rf-cart"]` with line intent `{productId, variantId, q}`. It is not an order.
- The checkout UI currently presents `cod`, `instapay`, and `card` choices. No real provider is selected or connected. The visible InstaPay option must not be silently replaced, removed, or represented as supported without an owner decision and provider/merchant proof.
- The newsletter is phone-only browser-local storage. It is not a subscription service and must not be treated as consent evidence.
- The Custom Furniture dialog deliberately has an empty endpoint. Its future request seam is `kind:"consultation"`, `status:"new"`, `source`, nullable `productId`, `name`, normalized `mobile`, and generic compatibility values `intent:"general"`, `projectType:null`, `brief:""`.
- `runtime/dashboard.html` now documents itself as a sample workflow only and includes Custom calls screens. Its records are generated samples and exist only in the browser tab.

### 2.2 Consequences

- Product/catalog data need a controlled import into PostgreSQL; static JavaScript/JSON does not become an editable source of truth by itself.
- The public client must keep relative `/api/v1/...` URLs. It must never call `localhost`, a Neon URL, a VPS IP, or a secret-bearing service directly.
- Existing product and variant IDs should be preserved where valid as stable external slugs/legacy IDs. Database primary keys are server-issued opaque IDs; no browser array position is authoritative.
- The frontend may show a request as received only after a successful persisted API response. It may show a call as booked only when API data contains an actual `booked` appointment.

## 3. Decisions locked by this plan

| ID | Decision | Chosen approach | Reason |
|---|---|---|---|
| A-01 | API programming model | Strict TypeScript, Hono, Web Fetch/Request/Response APIs, Zod at boundaries | Hono uses Web standards and has Worker/Node adapters; route/domain code is portable. |
| A-02 | Database | PostgreSQL from day one; Neon for the first Cloudflare profile; standard PostgreSQL on VPS | Preserves relational transactions, exports, and the requested VPS path. D1 is intentionally not used because it is SQLite, not PostgreSQL. |
| A-03 | Database access | Drizzle schema/types plus committed, reviewed SQL migrations; a tiny repository port; parameterized SQL for reports and migration-owned atomic routines | Same PostgreSQL data model across Neon and VPS, without making ORM runtime behavior the only business authority. |
| A-04 | Transaction portability | Use a single SQL statement/CTE or migration-owned PostgreSQL function for multi-step integrity operations reachable from HTTP database drivers; do not depend on a long-lived Worker TCP transaction | Keeps stock reservation, webhook idempotency, and lead creation atomic on both Worker/Neon and VPS. |
| A-05 | Browser/API origin | One public origin; `/api/v1/public/*` and `/api/v1/admin/*` are relative paths | Avoids public database URLs, CORS ambiguity, and cookie split-brain. |
| A-06 | Admin identity | Cloudflare Access is the primary identity gate. The API independently verifies the Access JWT then maps the subject to a database staff role. No browser-only login and no custom password flow on Workers Free. | Avoids insecure fake login and avoids forcing slow password hashing into the Worker Free CPU budget. |
| A-07 | Authorization | `owner`, `manager`, `staff`, with deny-by-default server enforcement and immutable audit events | Small, understandable RBAC that does not leak controls to roles that lack permission. |
| A-08 | Public form defence | Turnstile server verification, strict input limits, origin checks, Worker rate-limit binding as a coarse edge limit, and durable database idempotency/deduplication | A rate limit alone is approximate/per-location; form validation alone is not anti-abuse. |
| A-09 | Files | No customer-upload feature in v1. Keep existing catalog media static. Add a storage adapter only when a real upload workflow exists. | Avoids exposing unsafe uploads or adding R2/S3 complexity early. |
| A-10 | Admin UI | Keep the current dashboard visual language and replace only its sample `API` adapter after the authenticated API contract is tested. The real admin route is protected before it ever receives data. | Reuses useful UI without mistaking it for a secured product. |
| A-11 | Background work | No queue initially. Payment webhook handling persists work synchronously and uses bounded, retry-safe notification delivery only where required. | The shop does not need a second distributed system on day one. |
| A-12 | Data recovery | Logical PostgreSQL exports encrypted outside the primary provider before accepting customer data; restore rehearsal is mandatory. | Provider quotas/backups are not the only recovery plan. |

### 3.1 Explicitly not decided on behalf of the owner

| Gate | Owner must decide/provide | Backend behavior before an answer |
|---|---|---|
| O-01 | Public checkout: keep it unavailable, COD-only launch, or enabled order flow | Do not POST checkout details, create orders, or advertise a payment as live. |
| O-02 | Card processor and signed webhook contract, merchant account, production/test credentials | No card endpoint or payment confirmation. |
| O-03 | InstaPay: exact official provider/flow/merchant arrangement and whether it is supported at launch | Do not infer that “InstaPay” is a Paymob card flow or mark it paid from a browser return URL. |
| O-04 | Shipping regions, price rules, delivery promises, returns/warranty copy, tax/invoice treatment | Server settings are not seeded with guessed commercial rules. |
| O-05 | Newsletter channel: phone marketing consent, email double opt-in, both, or removal | Do not migrate browser-local values or create a marketing API. |
| O-06 | Privacy notice, lawful basis/consent language, retention periods, deletion/export contact, legal/tax review | Do not claim compliance or set destructive retention jobs. |
| O-07 | Staff members, roles, approved identity emails/Cloudflare accounts, MFA policy, escalation owner | No one is provisioned by a guessed email or default admin. |
| O-08 | Domain/hostnames, Cloudflare account ownership, Neon account ownership, VPS provider/budget, and independent backup destination/key custodian | No account/DNS/secret action. |
| O-09 | Consultation operating process: business-hour promise, who calls leads, assignee rules, cancellation/reschedule wording, notification channel | Store the request safely only after the team can actually handle it. |

Unanswered O-01 through O-09 items are blocking questions, not permissions for an implementation agent to choose a commercial or legal policy.

## 4. Target topology

### 4.1 Controlled Cloudflare-first launch

```text
Customer browser
  └─ Cloudflare custom domain
       ├─ static storefront/admin assets (Pages now; Worker Static Assets once API begins)
       ├─ /api/v1/public/* ── Hono Worker adapter ── Neon HTTP driver ── PostgreSQL
       └─ /admin* and /api/v1/admin/* ── Cloudflare Access ── Hono Worker adapter
                                                        └─ verifies Access JWT, role lookup
```

1. Static asset requests must be served as assets without invoking the Worker wherever possible. Do **not** enable `run_worker_first` for every path merely to add a header; reserve Worker invocation for `/api/*` and narrowly needed application paths.
2. Disable unprotected `workers.dev`/preview exposure or protect it with the same Access policy. A protected custom domain is not enough if a direct Worker hostname bypasses the policy.
3. Protect both the staff HTML route and every `/api/v1/admin/*` path with Cloudflare Access. The API also verifies the signed `Cf-Access-Jwt-Assertion` audience, issuer, signature, expiration, and identity claims. It does not trust an email header alone.
4. Configure Access as a named-user allow list, not “any valid OTP user.” Prefer Cloudflare account membership with MFA for owner/manager roles. If named-email OTP is used for a staff member, scope it to that exact approved email and require Access MFA where available. Cloudflare documents that OTPs are single-use and expire after ten minutes; that does not replace application authorization.
5. The authenticated API maps external subject + normalized email to `staff_users`. Deleting or disabling a staff row denies access even if Access authenticates the person.
6. API responses use JSON. The static dashboard calls relative paths only after the future replacement adapter is live.

### 4.2 VPS migration profile

```text
Customer browser
  └─ Cloudflare proxy / Access / Turnstile (kept)
       └─ Caddy on a small VPS
            ├─ static storefront/admin build
            └─ Node Hono adapter (same application package)
                 └─ PostgreSQL on private Docker network
```

- Caddy terminates the origin connection and routes `/api/*` to the Node process. PostgreSQL has no public port.
- Keep Cloudflare as DNS/proxy, Turnstile, and Access so public URLs, staff identity, and edge protections do not change.
- Prefer Cloudflare Tunnel or a firewall that permits only Cloudflare origin traffic; select one and document its tested break-glass method before go-live. Never expose PostgreSQL to the Internet.
- The Node service uses the same Hono `app.fetch`, validation/domain modules, OpenAPI contract, migrations, and PostgreSQL tables. Only `worker-entry.ts`, `node-entry.ts`, environment reading, database driver wiring, static serving, and deploy manifests differ.

### 4.3 Portable code boundary

The future private backend repository should use this boundary. This is a planned layout, not a directory to create in the current public static repository today.

```text
apps/
  api/
    src/app.ts                 # framework routes/middleware; no platform calls in domain
    src/entries/worker.ts      # Worker bindings and export default
    src/entries/node.ts        # @hono/node-server start/stop only
    src/http/public/
    src/http/admin/
packages/
  contracts/                   # OpenAPI/JSON schemas and generated browser client types
  domain/                      # status transitions, prices, permissions, error types
  db/
    schema/                    # Drizzle definitions
    migrations/                # generated/reviewed SQL, committed
    repositories/              # PostgreSQL ports
    functions/                 # reviewed SQL function source used by migrations
  auth/                        # Access JWT verification, actor mapping, CSRF/origin checks
  config/                      # validated settings; no secrets committed
  testkit/
ops/
  worker/                      # Wrangler configuration templates only
  vps/                         # Compose, Caddy, backup/restore runbooks
```

Allowed in portable domain code: Web `Request`, `Response`, `URL`, `crypto`, injected clock/ID/config/logger/database interfaces. Not allowed there: `process`, `fs`, Worker KV/R2/D1 bindings, `window`, direct `fetch` to payment providers, or deployment-specific environment reads.

## 5. Data model and integrity rules

All tables use opaque UUID/UUIDv7 or ULID primary keys, `created_at`, `updated_at`, and a monotonically incremented `revision` where a staff edit can race. Public-facing human references (such as `RF-...` and consultation reference) are separate, non-secret, immutable values. Foreign keys, check constraints, unique indexes, and database transactions are part of the business rules, not optional ORM decoration.

### 5.1 Staff and audit

| Table | Purpose and non-negotiable fields |
|---|---|
| `staff_users` | `id`, `access_subject` unique, `email` unique normalized, `display_name`, `role` enum, `status` (`active`/`disabled`), `last_authenticated_at`. Never stores an Access token or password. |
| `audit_events` | append-only `id`, actor/role, action, entity type/id, request ID, UTC timestamp, safe before/after metadata. Never record passwords, access tokens, raw card data, Turnstile tokens, or whole address/phone fields in logs. |
| `idempotency_keys` | actor/public scope, key/hash, request fingerprint, response status/body digest, expiration. Enforces replay-safe public and staff mutations. |

Roles:

| Capability | owner | manager | staff |
|---|---:|---:|---:|
| Read products, orders, customers, consultations | yes | yes | assigned/allowed scope |
| Update product/stock/catalog | yes | yes | no unless explicitly granted later |
| Change order status / schedule calls / add notes | yes | yes | assigned/allowed scope |
| View/export customer PII | yes | justified only | only records needed for assigned work |
| Manage staff roles/settings/payment/retention | yes | no | no |
| Delete records | no normal hard delete | no | no |

Authority lives in one policy function and query scope. Pagination/filter queries are scoped before `LIMIT`, never filtered in browser or after data retrieval.

### 5.2 Catalog, pricing, and stock

| Table | Purpose |
|---|---|
| `products` | stable slug/legacy ID, title, category, descriptions, material/finish fields, visibility, publication state, source import metadata. |
| `product_variants` | immutable `id`, product FK, label, dimensions/metadata, price in piastres, availability, SKU, display order. Stock belongs here, not only on product. |
| `product_media` | product/variant FK, media role/order, asset URL/object key, width/height/alt, verified content type/hash. Existing static media is imported/referenced through this table when catalog moves server-side. |
| `inventory_movements` | append-only reason, variant, quantity delta, source entity, actor, timestamp. A current-stock projection cannot be changed without a movement. |
| `store_settings` | versioned, audited commercial settings such as shipping rules, only after O-04 is signed off. |

- Public catalog responses omit internal costs, exact stock counts, audit metadata, staff controls, and unpublished products.
- A quote/order endpoint reads current product/variant data and calculates price/shipping server-side. A client total is only a display hint.
- Reservation uses a migration-owned atomic PostgreSQL routine: lock/validate current inventory, create an order/reservation, write movements, and return the server quote/order in one transaction. It must safely reject duplicate idempotency keys and insufficient stock.

### 5.3 Customer, order, payment, and fulfilment

| Table | Purpose |
|---|---|
| `customers` | minimal contact identity; normalized E.164 mobile plus carefully normalized email when supplied. Deduplicate conservatively; do not merge people only because names match. |
| `customer_addresses` | only accepted address data, linked to customer; immutable order snapshot prevents future edits changing an old order. |
| `orders` | immutable money snapshots, payment/fulfilment state, customer/address snapshots, idempotency reference, timestamps. |
| `order_lines` | product/variant ID plus immutable name/option/price/tax/quantity snapshot. |
| `order_events` | append-only state history. Valid state transitions enforced by domain policy/database routine. |
| `payment_attempts` | provider, provider reference, status, amount/currency, redirect metadata only. Never PAN/CVV/card token values unless the selected PCI provider expressly permits a token. |
| `webhook_events` | provider event ID unique, verified signature result, raw-body hash/storage policy, processed timestamp/result. Prevents webhook replay. |

No `paid` browser boolean is authoritative. A hosted provider webhook with a verified signature is authoritative; redirect/return pages are informational only. COD payment state remains unpaid until the owner-defined operational event records collection.

### 5.4 Custom Furniture consultation domain

This replaces the vague “call lead” gap with a complete lifecycle.

| Table | Required behavior |
|---|---|
| `consultation_requests` | `id`, safe public reference, `source` enum (`custom_spaces`, `product_page`), nullable validated `product_id`, customer name, canonical mobile, nullable customer FK, `status`, `assigned_staff_id`, `next_action_at`, creation UTC, revision. Server ignores client status/assignee. New public requests always start `requested`. |
| `consultation_appointments` | `id`, request FK, `starts_at`, optional `ends_at`, `timezone` (stored as `Africa/Cairo` for display semantics plus UTC instant), `state` (`booked`, `cancelled`, `completed`), `booked_by`, timestamps. A partial unique index permits at most one active booked appointment per request. |
| `consultation_activities` | immutable stream of `request_received`, `assigned`, `contact_attempted`, `follow_up_set`, `status_changed`, `note_added`, `appointment_booked`, `appointment_rescheduled`, `appointment_cancelled`, `closed`. Internal notes are staff-only and do not appear in public responses. |

Canonical status transitions:

```text
requested -> contacting -> follow_up -> booked -> completed -> closed_won | closed_lost
             └-------------------------------> closed_lost
requested/follow_up/contacting -> booked only when an active appointment is persisted
booked -> follow_up only after the appointment is cancelled/rescheduled and the active booking is closed
```

- `requested` means contact details were persisted and need triage. It is never a booking.
- `booked` requires a non-null `consultation_appointments` record in `booked` state. Returning a follow-up date or a general promise is not a booking.
- `completed` records the call happened; `closed_won`/`closed_lost` closes the lead. The owner can add later commercial conversion rules, but staff must not fabricate an order from a consultation.
- Each staff status/schedule/assignment/note mutation checks role, scope, allowed transition, entity revision, and writes one activity plus audit event atomically.
- The first version accepts no design uploads. If photos/documents become necessary, introduce a separately reviewed upload policy, malware scanning decision, object key authorization, type/size limit, deletion schedule, and signed URL workflow.

### 5.5 Newsletter data is intentionally excluded

Do not create `newsletter_subscriptions` until O-05/O-06 are decided. Once authorized, it needs subject, channel, locale, consent text/version, consent timestamp/IP policy, confirmation state, unsubscribe event, suppression state, and export/deletion workflow. Browser-local entries are not backfilled as consent.

## 6. API contract baseline

All endpoints are versioned under `/api/v1`. Contracts are validated with JSON schema/Zod on input and output, documented in OpenAPI, contract-tested, and generated into the dashboard adapter. Typical error shape:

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

- No stack trace, SQL message, provider secret, or staff existence detail is sent to public clients.
- List endpoints use validated limit + opaque cursor and return `{data, nextCursor}`. No unbounded all-order/all-customer loads.
- Unsafe mutations require `Idempotency-Key`; staff mutations also require current `If-Match`/revision where relevant.
- All unsafe admin requests require an allowed `Origin`, a short-lived actor-bound CSRF header token acquired through authenticated bootstrap, and the Access actor. A browser cookie/Access session alone is not enough.

### 6.1 Public APIs — implement only when the matching phase is authorized

| Endpoint | Contract / authority |
|---|---|
| `GET /public/catalog` and `GET /public/products/{slug}` | Published catalog/media only, cacheable with ETag. |
| `POST /public/consultations` | Turnstile token + `{name,mobile,source,productId?}`. Server normalizes Arabic/Western digits, validates source/product, ignores client status/intent/brief compatibility fields, persists `requested`, writes activity, and returns a minimal receipt reference. |
| `POST /public/checkout/quote` | Later only: validates cart intent and calculates current server quote. It does not create a paid order. |
| `POST /public/orders` | Later only after O-01/O-04: durable idempotency, quote freshness, stock reservation, trusted payment-mode selection, and no browser price/status trust. |
| `POST /webhooks/{provider}` | Separate raw-body signature verification, provider event unique constraint, idempotent transition. No Access requirement; no normal CORS; exact provider IP rule only if provider documents a stable trustworthy source. |

### 6.2 Admin APIs — direct dashboard replacement seam

| Endpoint | Minimum response/guard |
|---|---|
| `GET /admin/bootstrap` | authenticated staff identity, allowed capabilities, actor-bound CSRF token; no broad customer dump. |
| `GET /admin/consultations?status=&assignee=&cursor=` | staff-scoped lead queue with request time, source/product label, status, next action, appointment summary, revision. `appointment: null` is the explicit “not booked” representation. |
| `GET /admin/consultations/{id}` | request, customer contact only if allowed, safe activity stream/internal notes, current appointment, revision. |
| `PATCH /admin/consultations/{id}` | allowed status/assignment/follow-up change, `If-Match`; writes activity/audit event. It cannot set `booked` by status text alone. |
| `PUT /admin/consultations/{id}/appointment` | `{startsAt, endsAt?, timezone}`; creates/reschedules the active appointment, changes status to `booked`, records activity/audit event. |
| `POST /admin/consultations/{id}/notes` | bounded plain text internal note; role/scoped, audited. |
| `GET /admin/orders`, `GET /admin/orders/{id}`, `PATCH /admin/orders/{id}` | later, paginated/order policy controlled. |
| `GET/PATCH /admin/products...` | later, server validates variant/media/inventory changes and records movements/audit. |
| `GET /admin/analytics` | later server aggregates date ranges; it never asks the browser to download all orders to calculate revenue. |

The current static dashboard’s `API.consultations()`, `consultation(id)`, `updateConsultation(id, patch)`, and `addConsultationNote(id, body)` are visual replacement seams only. The real adapter must map them to the authenticated endpoints above and remove every sample record before real use.

## 7. Security and privacy baseline

### 7.1 Authentication and authorization

1. Cloudflare Access is an outer identity gate, **not** the only authorization decision. Validate its JWT on every admin request, including `aud`, signature from the published key set, issuer, `exp`, `nbf`, subject, and the expected application audience.
2. Map the verified subject to an active `staff_users` row. Apply domain permission checks once in shared policy code; do not duplicate role checks in each route.
3. Worker Free is not the place to invent custom username/password/TOTP handling. If a future VPS-only password fallback is required, use Argon2id after target-hardware benchmarking and current OWASP guidance, unique salts, MFA, throttle/lockout, secure HttpOnly `__Host-` session cookies, CSRF defence, and session revocation. Do not store plaintext/reversibly encrypted passwords or use SHA-256 for passwords.
4. Disable dashboard controls in the real UI only for missing prerequisites; controls permanently forbidden by a role are hidden. Server authorization remains authoritative.

### 7.2 Public endpoints

- Validate content type and JSON body size before parse; public consultation input has explicit min/max name/mobile length, canonical Egyptian mobile validation, allowed source enum, product existence/visibility check, and no free-form rich text in v1.
- Verify Turnstile server-side with its secret. A browser token/site key proves nothing by itself.
- Apply a conservative application policy (for example, per identity-derived/risk key + route window) and a separate Worker rate-limit binding. Treat Worker rate limits as approximate and per-edge-location; database dedupe and abuse review remain necessary.
- Return neutral responses for abuse/duplicate cases where detailed feedback would help enumeration.
- Use strict `Content-Security-Policy`, `frame-ancestors 'none'` for admin, `nosniff`, `Referrer-Policy`, HTTPS-only, and a narrow `Permissions-Policy`. Review existing third-party font/script use before final CSP; self-host where practical.

### 7.3 Payments and webhooks

- Hosted payment pages only. No card number, CVV, or raw payment credentials traverse the storefront/API.
- Verify raw webhook signatures before parsing business meaning; record the provider event ID and atomically reject duplicates.
- Never mark payment successful from a browser redirect, query parameter, or dashboard button.
- Payment logs retain provider reference/status and correlation ID, not secrets or full sensitive payloads.

### 7.4 Secrets, logs, and backups

- Cloudflare Worker secrets use Cloudflare secret storage; VPS secrets use a root-readable deployment secret file/manager outside the repository. `.dev.vars`, `.env`, database URLs, webhook secrets, backups, and encryption keys are ignored and never committed.
- Validate config at startup; production fails closed if a required secret, Access audience, allowed origin, or payment webhook secret is missing.
- Structured logs contain request ID, route, status, duration, actor ID (where allowed), and error class. Redact Authorization, cookies, Turnstile tokens, mobile/address/email content, raw webhook bodies, and database URLs.
- Encrypt logical backups before leaving the database provider. Restore them into an isolated database on a regular schedule; a backup not restored is unproven.

## 8. Free-tier controls and exit plan

The architecture does not depend on artificial traffic generation or quota anxiety. It does reserve capacity deliberately:

1. Dynamic Worker routes are only `/api/*`; static catalog/photo/model requests remain static assets and do not need a database query.
2. Keep Worker handlers small: parse a bounded body, validate, perform one/few parameterized database operations, return. Network wait is not CPU time, but expensive synchronous parsing/hashing is unsuitable for the Worker Free CPU budget.
3. Do not run a database keep-alive. Neon automatically resumes a scaled-to-zero compute; periodic pings waste its compute allowance.
4. Turnstile and rate limits protect expensive public writes. Published catalog data is cacheable; sensitive/staff responses are `no-store`.
5. Monitor Worker dynamic requests, CPU-limit errors, 429/1027/1102 rates, Neon compute/storage/network usage, failed webhooks, API p95 latency, and database connection/query errors. Define alert recipients before accepting orders/payments.
6. Provide an owner-approved static fallback contact method for an API outage. Do not silently cache or queue payment/order submissions in a browser. A customer must know whether a request was accepted.
7. Migrate to the VPS when an alert is triggered, at a planned monthly threshold below provider hard limits, before adding recurring jobs/uploads, or before a commercial launch requires guaranteed dynamic availability. The exact threshold is a documented operational setting, not a guessed number in source code.

### 8.1 VPS migration runbook

1. Freeze public writes with a truthful maintenance response; leave static catalog/read-only pages available where safe.
2. Verify a fresh logical PostgreSQL export, encrypted off-site copy, schema version, and restore rehearsal result.
3. Deploy the identical tagged application/migrations to staging on the VPS; restore a sanitized copy and run the API contract suite.
4. Take a final export, restore into VPS PostgreSQL, compare row counts/checksums/schema migration table, and smoke test protected admin/public endpoints.
5. Change only the database/runtime routing behind the existing Cloudflare origin. Browser URLs and API contracts remain relative/same-origin.
6. Validate Access JWT, Turnstile verification, payment test webhook, backup schedule, health/metrics, and rollback plan before reopening writes.
7. Retain the source database read-only for a bounded owner-approved rollback window. Record final migration IDs, timestamps, and restore evidence.

## 9. Build phases and stop gates

Each checked task needs a focused commit, tests, evidence in the future private backend repository, audit/log update, and a deliberate negative test where feasible. Do not start the next phase early.

### P0 — Ratification and service ownership

- [ ] Owner answers O-01 through O-09 or explicitly removes the affected feature.
- [ ] Confirm who owns Cloudflare, Neon, domain, repository, backup destination, and emergency contacts; no personal account is a single point of failure.
- [ ] Decide current static dashboard exposure: keep the clearly labelled workflow preview or remove it from public publishing before a real admin exists.
- [ ] Confirm a private backend repository and access model. Do not put secrets or production backend source in a public static artifact by accident.
- [ ] Record decisions, risks, data-flow diagram, external provider terms/date checked, and go/no-go signature.

**Done when:** all remaining unknowns are tracked with an owner, date, and phase; no commercial/security assumption is hidden.

### P1 — Contract-first foundation

- [ ] Pin supported TypeScript/Node/tool versions after reading current official documentation; enable strict TypeScript, lint, formatting, secret scan, dependency audit, tests, and source maps.
- [ ] Create Hono portable `app` with Worker and Node entries; define typed validated config and structured logger interfaces.
- [ ] Define OpenAPI/error/pagination/idempotency conventions and generate contract types for the dashboard.
- [ ] Add no-secret example config with descriptions only; verify it cannot connect to production.
- [ ] Test Worker and Node adapters against the same route-contract suite.

**Done when:** a health/readiness endpoint, controlled error handling, request IDs, CI, and adapter parity tests pass without a database or staff data.

### P2 — PostgreSQL foundation and migration discipline

- [ ] Create a local PostgreSQL integration environment and owned Neon development/staging project only after O-08.
- [ ] Define schema/migration conventions, migration lock, `schema_migrations`, UTC/money/ID rules, and PostgreSQL roles with least privilege.
- [ ] Implement and test migration application/rollback policy. Production migrations are forward-only unless an owner-approved recovery plan exists.
- [ ] Create staff/audit/idempotency/catalog/variant tables and atomic routine framework; test constraints in PostgreSQL, not mocks.
- [ ] Import the static catalog into staging with a manifest, checksum/count report, and owner review. Do not hand-edit production data as the migration method.

**Done when:** fresh database creation, migration, seeded catalog import, constraint failure tests, and `pg_dump`/restore all pass.

### P3 — Cloudflare boundary and admin protection

- [ ] Configure the custom domain/Pages or Worker route with static assets separate from `/api/*`; prevent unprotected preview/worker hostnames.
- [ ] Configure named-user Cloudflare Access policies for `/admin*` and `/api/v1/admin/*`, MFA requirement, session duration, and explicit deny/allow tests.
- [ ] Implement Access JWT verification, staff mapping, role policy, origin/CSRF checks, `no-store` admin responses, and audit event middleware.
- [ ] Add protected bootstrap endpoint and a minimal real dashboard shell only after all protection tests pass.
- [ ] Test unauthenticated, wrong audience, expired JWT, disabled staff row, wrong role, cross-origin mutation, and stale revision cases.

**Done when:** a public browser cannot see admin HTML/API data and a valid Access identity still cannot exceed its database role.

### P4 — Consultation intake and Custom calls dashboard

- [ ] Add Turnstile verification, public payload schema, canonical mobile normalization, body limits, database dedupe/idempotency, and abuse/audit logging policy.
- [ ] Persist only a `requested` consultation plus `request_received` activity; validate optional `productId` against published product data; ignore client status.
- [ ] Implement scoped admin queue/detail/status/assignment/follow-up/note endpoints and revision protection.
- [ ] Implement appointment creation/reschedule/cancel through the dedicated appointment table. Require a real agreed `startsAt` before status can be `booked`.
- [ ] Replace the storefront’s empty endpoint and its disabled copy only after successful persistence, error/retry state, authorization, dashboard visibility, and staff operating process are proven.
- [ ] Replace dashboard samples with real endpoint adapters only behind Access; remove sample data path from the real artifact.

**Done when:** an automated public request is rejected, a valid request is visible only to authorized staff, no booking is implied until an appointment exists, and every staff change has activity/audit proof.

### P5 — Server-authoritative catalog and inventory

- [ ] Build public catalog/product endpoints and admin product/variant/media/inventory endpoints with pagination and ETags.
- [ ] Reconcile all current runtime catalog/gallery/model metadata with database fields and stable identifiers.
- [ ] Replace static catalog reads gradually behind feature flags; preserve SEO/media URL behavior and the required PDP 480w → 800w → full-quality progression.
- [ ] Add inventory-movement and concurrent-reservation tests.

**Done when:** browser data cannot alter price/stock/visibility and catalog migration parity is reviewed by the owner.

### P6 — Order/checkout truthfulness

- [ ] Resolve O-01/O-04 and revise the static checkout UI before collecting any checkout data.
- [ ] Implement quote, durable idempotency, server total, address validation, stock reservation/expiry policy, order/line snapshots, and order events.
- [ ] Replace dashboard order/customer sample adapter with protected paginated endpoints; server computes analytics.
- [ ] Test price tampering, stale quote, duplicate submission, oversell race, unauthorized order view/update, and crash/retry behavior.

**Done when:** a successful UI message corresponds to a persisted server order and no unavailable payment/order action is shown as available.

### P7 — Payments and fulfilment

- [ ] Resolve O-02/O-03; read the selected provider’s current official integration/webhook documentation and use test credentials in staging.
- [ ] Implement hosted-payment initiation and signed webhook processing before enabling any card/InstaPay UI option.
- [ ] Complete payment/retry/failed/expired/refund/COD state rules, staff permissions, reconciliation view, and provider incident handling.
- [ ] Perform provider test transactions and signed replay/duplicate webhook tests; obtain owner financial sign-off.

**Done when:** no browser redirect can mark an order paid, provider events reconcile exactly once, and staff can explain each payment/order state.

### P8 — Notifications and newsletter (only approved scope)

- [ ] Select notification provider/channel, message templates, consent language, unsubscribe/opt-out, retries, delivery event policy, and failure alerts.
- [ ] Implement newsletter only if O-05/O-06 are signed off; no migration of local browser values as consent.
- [ ] Add consultation/order notification policy that does not disclose sensitive data in third-party logs or unauthenticated links.

**Done when:** test sends, unsubscribe/consent evidence, provider failure behavior, and privacy review pass.

### P9 — Reliability, recovery, and security review

- [ ] Configure health/readiness checks, request/error metrics, quota alerts, webhook failure alerts, audit review, and incident runbook.
- [ ] Automate encrypted logical backups to an independently controlled destination; rehearse a restore into isolation and record recovery time/objective evidence.
- [ ] Run dependency, secret, SAST, API authorization, CSP, rate-limit/Turnstile, backup/restore, and load/smoke suites.
- [ ] Complete real desktop/mobile keyboard, screen-reader, touch, console/network, PDP photo progression, 3D/AR, checkout, custom-call, and admin acceptance matrix.

**Done when:** a release candidate has recovered from backup, passed attack/authorization tests, and has documented alerts/owners/rollback.

### P10 — Controlled launch and VPS readiness

- [ ] Deploy staging then production with separate accounts/secrets/database branches and written change approval.
- [ ] Verify Cloudflare quota dashboards and Neon limits/costs on the current day; set an owner-approved early warning threshold and fallback contact copy.
- [ ] Run live smoke tests: static routes, Access deny/allow, staff role boundaries, public lead, booking transition, payment test (if enabled), logs, alert, backup.
- [ ] Prepare P8.1 VPS migration package and execute a timed staging migration rehearsal before the first trigger.

**Done when:** owner accepts launch evidence and the VPS move can be performed from a rehearsed document rather than memory.

## 10. Verification matrix

| Area | Required proof |
|---|---|
| Domain rules | Unit tests for state transitions, money, mobile canonicalization, permissions, appointment semantics, idempotency key behavior. |
| Database | PostgreSQL integration tests for constraints, FKs, unique webhook event, appointment uniqueness, migration-owned atomic routines, race/oversell cases, and restore. |
| HTTP/API | OpenAPI contract tests for Worker and Node adapters; auth/role/CSRF/origin/validation/error/pagination tests. |
| External providers | Test-provider webhook signature/replay tests, Turnstile verification fake at adapter boundary, never in production code. |
| Dashboard | Browser-level tests for empty/loading/error/forbidden states, request vs booked text, role-hidden controls, note/schedule flow, no sample data in real artifact. |
| Deployment | Staging smoke for Access deny/allow, secret absence, public endpoint, static asset route, Worker fail-closed behavior, Node/VPS migration rehearsal. |
| Recovery | Encrypted backup creation plus restore into isolated PostgreSQL and checksum/schema/version comparison. |

No test is accepted merely because it ran. For each new guard, deliberately mutate the guarded behavior, observe the targeted test fail, then restore and rerun it.

## 11. Official references to re-check at implementation time

Provider plans and APIs change. Re-read the current primary sources and record the exact date/version before opening an account or pinning a package:

- Cloudflare Workers pricing/limits/static assets: <https://developers.cloudflare.com/workers/platform/pricing/> and <https://developers.cloudflare.com/workers/platform/limits/>
- Cloudflare Workers static-assets migration guidance: <https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/>
- Cloudflare Access identity and OTP policies: <https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/> and <https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/>
- Cloudflare Turnstile plans and server validation: <https://developers.cloudflare.com/turnstile/plans/>
- Cloudflare Worker rate-limit behavior: <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>
- Hono portability/Node adapter: <https://hono.dev/docs/concepts/web-standard> and <https://hono.dev/docs/getting-started/nodejs>
- Drizzle PostgreSQL/Neon drivers: <https://orm.drizzle.team/docs/connect-neon>
- Neon Free limits/scale-to-zero/export/migration: <https://neon.com/faqs/free-plan-limits-and-quotas> and <https://neon.com/docs/import/migrate-from-postgres>
- OWASP password storage guidance if a VPS fallback identity system is approved: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>

## 12. Plan acceptance checklist

- [x] Reconciles current `runtime/` layout, checkout bridge, cart seam, catalog/media sources, newsletter boundary, Custom Furniture request seam, and dashboard sample state.
- [x] Defines Cloudflare-first and VPS target profiles without claiming the runtimes are identical.
- [x] Keeps PostgreSQL/migrations/data/application rules portable and excludes D1 as the primary database.
- [x] Defines a complete Custom Furniture consultation/request/appointment lifecycle and dashboard/API contract that distinguishes requested from actually booked.
- [x] Makes Cloudflare Access + server JWT validation the staff-auth plan; rejects the old public fake login.
- [x] Includes payment/newsletter/checkout decisions as explicit owner gates instead of inventing them.
- [x] Defines security, recovery, free-tier limits, monitoring, and a rehearsable VPS migration path.
- [ ] Owner ratification and Phase P0 completion are still required. **Do not begin P1 until then.**
