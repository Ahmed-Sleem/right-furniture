# RIGHT FURNITURE — Backend Contract

**Chunk38 scoped target override:** [Telegram plan](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md) records the approved replacement of website-private receipt storage/viewing with bounded Telegram group forwarding, frontend-only image-content checking, dashboard metadata/manual payment actions and no durable image bytes. Older receipt validation/store/viewer/accepted-private-proof requirements below remain current SOURCE history, not the selected future target. Implement cohesive states/contracts/UI/tests, never fake accepted proof or bypass paid authority. No runtime or deployment change made; other business/auth/release gates retained.

**Version:** 1.11 — repository-first target contract, L4 models and synthetic exit reconciled

**Status:** This is the target implementation contract, not a statement that the listed routes are mounted or live. [`../COMPLETE_APPLICATION_LAUNCH_PLAN.md`](../COMPLETE_APPLICATION_LAUNCH_PLAN.md) is the current execution roadmap and takes precedence when it records a gap or later L-phase change. [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md) records completed P0a authorization for local/test-only repository code. P0b remains a hard stop for connected infrastructure, public writes, real records, staff access, providers, payment activation, and launch; a static review host cannot mount any of those paths.

**Design rule:** Build the smallest system that enforces this contract. Reuse the same domain rules, schema migrations, PostgreSQL data model, and HTTP behavior on Cloudflare Worker/Neon first and a later Node/Caddy/PostgreSQL/S3-compatible VPS. Do not add an abstraction, table, endpoint, worker, UI page, or dependency that a rule below does not require.

### 0.1 Current source/composition boundary — 2026-11-29

The endpoint/state descriptions below are the required end state. Current source is deliberately earlier and unmounted; an implementation may not cite this target text as proof that a route, workflow, payment, or staff workspace already exists.

| Area | Current source truth | Required later work |
|---|---|---|
| Foundation | The Worker mounts only its safe health route; `runtime/` is a noindex static catalogue/cart-review site. | L1/L8 compose the one Worker and static/API routing. |
| P4 | Public and protected Custom-call/mobile-list handlers are separate synthetic test seams. | L1/L5 decide/mount only approved capabilities after their gates. |
| P5 | L3 defines a seven-product/eleven-variant repository-local catalogue candidate and one synthetic COD/InstaPay order-attempt transaction. Card rejects before persistence; L4 first chunk persists an internal immutable transfer code without exposing it by default through HTTP. Chunk 2 adds an opt-in synthetic library receipt; chunk 4 deliberately exposes its explicit allowlist only with the complete synthetic proof bundle, rate interface and protected P6 pair. No route is activated in the default Worker/runtime. | L4 chunk5 supplies protected review queue/exact-code/state search/detail in the injected P6 seam; L4 chunk6 adds P8 models/full synthetic storyboard; real UI/operational evidence remain; P0b must independently approve the production catalogue and operations. |
| P6 | A library/protected review seam accepts seeded fixtures and L4's optionally initialized claims from new synthetic orders. Chunk 3 adds optional reference/key-bound exact upload replay using P2 atomic claims; accepted retries acknowledge the original submission, reserved retries verify/finalize only, without another put or retry-owned cleanup. Chunk 4 isolates bounded multipart/host/origin/key/rate/Turnstile checks in `p6-public.ts`, delegated by the optional synthetic P5 bundle; absent/malformed/unpaired bundles fail closed. No public proof read/lookup, staff queue/code search or live manual order exists. | L4/L5 add the unique-code/manual-proof/review workflow without exposing storage. |
| P7 | Provider interfaces and callback rules are fixture-only; no transport, secret/configuration, or mounted route exists. | L7 plus P0b current merchant evidence may enable a hosted-card path later. |
| P8 | Workspace and public-flow code are request/rendering contracts with an injected fake transport; they are not runtime clients or a protected workspace. | L5/L6 build a real isolated protected workspace and public checkout after server authority exists. |

All P4–P8 seams remain local/synthetic until their owning L-phase and P0b gate pass. No current source accepts a real customer record, payment, proof, staff session, provider callback, or deployment binding.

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
| `payment_attempts` | Order FK, method, exact amount/currency, state, a unique non-sequential human-readable InstaPay transfer-note code in `manual_reference` when applicable, provider correlation IDs, token version/expiry/consumed time for manual proof, safe provider status metadata, timestamps. Never raw card data. A Paymob merchant reference, provider order/intention ID, and provider transaction ID are unique when present. |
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
| InstaPay | `awaiting_proof → proof_reserved → awaiting_manual_check → paid` or `rejected`. A failed/expired reservation returns to `awaiting_proof`; only one accepted proof is allowed. | The order transaction generates and persists one unique non-sequential human-readable transfer-note code. Only protected staff, after an external received-transfer **amount and exact-code** match, may set `paid` or `rejected`. The code is a reconciliation label, never a credential or public lookup key. |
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
- **InstaPay:** Generate/persist one unique non-sequential human-readable transfer-note code with the order transaction. Return only the owner-approved public recipient/IPA/QR, exact server amount, that code with an instruction to enter it in the transfer notes, and a 24-hour HMAC-authenticated opaque proof-upload capability bound to the payment attempt. The database stores capability version/expiry/consumed state, not a raw bearer token. It explicitly says review is pending, not paid. The final code alphabet/length is enabled only after the owner’s DEC-11 real-InstaPay entry/search rehearsal; it is not a browser-generated value, credential, or public lookup key.
- **Card:** Only exists when Paymob P0/onboarding and card configuration are complete. Persist the local `gateway_initializing` payment attempt and unique merchant reference before calling Paymob. Bind only the provider response matching local amount/currency/reference. Return a hosted continuation only after that binding. On ambiguous provider create result, return a truthful no-redirect recovery response and mark `gateway_unknown`; reconcile through the provider’s current documented inquiry/correlation path before any retry. Do not issue a second intention blindly.
- **Disabled card:** Reject with `PAYMENT_METHOD_UNAVAILABLE` before order/payment creation.

An idempotent retry returns the original safe receipt, not a duplicate order. Safe stored receipt data must not contain an unencrypted upload capability; regenerated capability is allowed only while its bound payment attempt is still active/unconsumed.

### `POST /api/v1/public/orders/{public_reference}/instapay-proof`

**Purpose:** Receive the single customer-provided InstaPay proof image for the current attempt.

**Authorization:** A valid unexpired HMAC-authenticated opaque upload capability plus the matching public reference; reference alone is never enough. The token is attempt-bound, versioned, one-use after acceptance, and expires after 24 hours. The endpoint also requires `Idempotency-Key`, exact public origin, and fresh server-validated Turnstile action `instapay_proof`.

**Body:** `multipart/form-data` with exactly one file part and required verification token material. The local synthetic seam uses exactly `proof` (file), `capability` (ASCII text, max4096 bytes), and `turnstile_token` (ASCII text, max2048 bytes). No duplicate/extra/missing parts, query credentials or replacement. It limits raw body bytes to2MiB+16KiB (including framing/preamble/epilogue), max3 parts and1024-byte part headers, rejects invalid/lying Content-Length, and validates the complete EOF/closing suffix before workflow mutation. These are current local code bounds, not production activation evidence. Browser resizing is optional only; server enforcement is authoritative: maximum **2 MiB**, detected JPEG/PNG/WebP signature, maximum 4,096 pixels on either axis and 12,000,000 total pixels. It rejects declared-type trust, SVG, PDF, video, archives, executables, multiple files, metadata-based paths, and arbitrary binary.

**Storage/atomicity:** The Worker validates bytes before private storage, allocates a random application-owned key, and records a short `proof_reserved` state. It finalizes the proof metadata/checksum and `awaiting_manual_check` state in one database transaction. If object/database completion is interrupted, the same idempotent request may verify the reserved checksum/object and finalize; a bounded scheduled reconciler examines reservations, finalizes only matching validated objects, and safely abandons expired reservations only after resolving the same-key write race. Application proof puts are create-once. A missing read alone cannot prove an in-flight put failed: a durable zero-byte private same-key fence must win atomically before abandonment; if an image wins, repair defers. Fences are retained to block late writes; corrupt committed bytes stay private rather than being deleted from a stale observation. The source library now enforces expiry-plus-grace eligibility and fencing; disabled-by-default same-Worker scheduling, fair bounded admission and total invocation bounds remain GAP-LAUNCH-RECONCILIATION before launch. It never marks payment paid and never silently replaces an accepted proof.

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
| `GET /api/v1/admin/instapay/attempts` and `/instapay/attempts/{attempt_id}` | Bounded protected payment-review queue/detail. Exact transfer-note-code search is the primary reconciliation lookup; each item exposes only safe attempt/order metadata, expected amount, payment state, code, and proof-presence state. No raw bank record or public lookup exists. |
| `POST /api/v1/admin/instapay/attempts/{attempt_id}/confirm` and `/reject` | Require expected revision and confirmation/reason. Confirmation is only after staff externally search the collected InstaPay history and match exact code **and amount**; rejection preserves proof/history. Both are atomic/audited. |
| `GET /api/v1/admin/instapay/attempts/{attempt_id}/proof` | Streams the authorized private object through the application with fixed detected type, `nosniff`, restrictive sandbox CSP/content disposition, and `no-store`. No permanent/public URL or browser storage credential. |
| `GET /api/v1/admin/customers` and `GET /api/v1/admin/customers/{id}` | Phone-keyed list/detail with matching orders/consultations, immutable history, and current convenience values. |
| `GET /api/v1/admin/consultations/{id}` and contact/follow-up/note/close actions | Queue/detail plus legal activity actions with revision checks. No generic action may set `booked`. |
| `POST /api/v1/admin/consultations/{id}/appointments` | Creates/reschedules a concrete Cairo appointment. Only this transaction may create active appointment and set linked request to `booked`. |
| `POST /api/v1/admin/consultations/{id}/appointments/{appointment_id}/cancel` | Cancels active appointment, appends activity, and restores `follow_up` unless request is closed. |
| `GET /api/v1/admin/subscribers` and `/subscribers/export.csv` | Search/filter plus deliberate bounded CSV export. Export requires a constrained date/filter range, has a fixed maximum row count, and asks staff to narrow the query rather than silently emitting an incomplete list. No send/campaign endpoint. |
| `GET /api/v1/admin/analytics/orders` | Bounded P5 order aggregates only. |
| `GET /api/v1/admin/analytics/workflows` | Bounded P4 consultation/subscriber aggregates only. |

The two named analytics routes are deliberately separate: each has one aggregate owner and they cannot collide during one-Worker composition. Neither ships raw order/customer datasets to the browser.

There are intentionally no endpoints or views for Products, stock/inventory, availability, delivery settings, payment settings, secrets, users, roles, or account management. There is no staff endpoint to mark a Paymob card attempt paid, refunded, or voided.

---

**Prepaid work boundary:** the shared protected order lifecycle transaction requires paid before prepaid confirm/complete. Contact/cancel remain available for support; COD keeps its separate collection lifecycle. Payment review never advances order status by itself.

### 5.1 L4 protected InstaPay review read shape (implemented local/test only)

Collection query accepts only one each of `state`, `code`, `limit`, `cursor`. State defaults to `awaiting_manual_check`, or explicitly `all` / one InstaPay state (`awaiting_proof`, `proof_reserved`, `awaiting_manual_check`, `paid`, `rejected`). `code` is an exact literal, case-sensitive1–128 printable ASCII characters excluding space; no trim/case/fuzzy/substring normalization. `limit` is decimal1–50 (default20). Cursor is bounded canonical base64url (≤768), bound to state/code and exact `(created_at,id)` descending position with PostgreSQL microseconds preserved. No OFFSET or unbounded count/export; maximum51 fetched/50 returned. Unknown/repeated/invalid query inputs are400 before SQL. Detail accepts only a UUID path and no query fields. Both attempt and order must be InstaPay in SQL. A cursor is not authentication or a stable snapshot: review transitions can remove rows during traversal; refresh for newly eligible rows.

Shared explicit item allowlist: `attempt_id`, `order_id`, `reference`, `order_status`, `revision`, nullable `transfer_code`, `expected_amount_piastres`, `currency:EGP`, `payment_state`, six-digit UTC `created_at`, `has_proof`, `can_confirm`, `can_reject`. Queue envelope is `{data:[...],next_cursor?:string,request_id}`; detail is `{data:{...item,proof_path:string|null},request_id}`. The path is relative to the existing authorized proof endpoint only when accepted proof exists. **List/detail never read private objects** or return contact/delivery snapshots, storage keys/checksums, instructions, raw capability, provider/bank records or direct URLs. Inconsistent amount/currency/state projections fail closed503; missing/non-InstaPay detail is404. All P3 identity/host/no-store/log redaction rules apply; neither route is a public code lookup or default activation.

Projection and atomic review share eligibility. Confirm requires accepted awaiting-review proof on matching attempt/order states and a nonempty persisted transfer code, expected revision and explicit `external_match_confirmed:true` after matching the external received transfer's exact code **and amount**. Unmatched NULL-code historical accepted evidence may be rejected with bounded `rejection_reason`, never confirmed/backfilled. Proof remains private/retained and order lifecycle does not advance. L4 chunk5 implements these reads and chunk6 implements P8 pending-review models/full fake storyboard locally; real UI and operational DEC/P0b evidence remain incomplete.

---

### 5.2 L4 P8 transient models (local/test only)

P8 initial InstaPay receipt is `manual_transfer_awaiting_proof`, with explicit safe original code/amount/EGP/instructions and caller-held capability/expiry. Upload uses native FormData, exactly3 parts, one bounded Blob, fixed filename, fresh verification and authoritative32–128 Idempotency-Key validation; no multipart Content-Type override, URL bearer, automatic retry or browser persistence. Pending-review acknowledgment binds the exact submitted reference and never says paid; missing/expired/support-only original continuation gives phone support with no reissue/another-transfer action. P8 cannot sign/renew claims or read storage. Staff reads reuse P6 query/cursor validation and confirmation requires explicit `externalMatchConfirmed:true` plus the selected attempt’s exact transfer code and integer piastre amount through P6’s same schema. Actual browser UI/transport remains L5/L6; default/runtime remain disabled. See P8 runbook and map §3.12 for the complete synthetic storyboard/local exit and independently open DEC/P0b gates.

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

1. The L3/L4 order transaction creates the attempt with exact total and one unique non-sequential human-readable transfer-note code. Database uniqueness/bounded retry is the final collision control; the code is not a credential or public lookup key.
2. Customer sees only owner-approved public recipient/IPA/QR, exact amount, the transfer-note code, and the explicit instruction to enter that code in the InstaPay transfer notes. The message says that receipt submission is awaiting review, never paid.
3. The Worker accepts at most one validated bounded proof image through the route in section 4. It writes no public URL, original filename, raw proof bytes, or browser storage credential.
4. Staff use the protected pending-payment queue to search the code, then compare the external received InstaPay record’s exact code **and amount** before the explicit protected confirmation/rejection action. A receipt image, customer assertion, browser state, or code alone is insufficient.
5. The named review owner follows the DEC-11 cadence/aged-unmatched escalation. The decision preserves accepted proof metadata and writes payment/order-event/audit records atomically; it does not advance order work automatically.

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

P0a is complete: the business owner authorized local/test-only repository development; the initial future staff model is owner plus two equal-capability staff; COD/manual InstaPay/Paymob cards remain intended; and the owner has now approved limited public policy copy: fixed EGP 1,000 shipping, inspection before acceptance, no change-of-mind/free-reason return, 14 days for repair/replacement/refund when there is damage or another issue, a 1-year warranty, premium solid natural wood. The later owner correction removes tool-free/self-assembly as a universal feature; retain only the bed-specific description. Public policy contact is +20 1222290290 only; Terms/Privacy use the RIGHT FURNITURE brand only until legal details are confirmed. The non-secret evidence is in [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md).

The following **P0b** items are deliberately deferred until the final P9 owner-account/setup and launch sequence. They are mandatory before the associated live feature or deployment is enabled; they do not block unmounted P1–P8 local/synthetic implementation. Do not collect credentials or create/configure an external account early merely to satisfy a code phase.

- Official business InstaPay IPA, recipient display name, approved QR, and a DEC-11 rehearsal that proves the final transfer-note code can be entered and searched in collected payment history before manual transfer/payment proof is public. Record the named reviewer, cadence, unmatched/aged escalation, and truthful customer wording.
- Paymob merchant/onboarding plus current test/live callback, HMAC, inquiry/recovery, integration, and hosted-checkout evidence before cards are enabled or a provider call is made.
- Owner-reviewed privacy/retention/deletion/contact and payment-review operating policy, plus DEC-12 tax/invoice, cancellation/refund/reversal, support, and incident procedures for the approved fixed-shipping, 1-year-warranty, and issue-resolution policy, before customer operations rely on it.
- DEC-13 font-delivery/privacy evidence and a production frontend CSP rehearsal with no unapproved external asset or `unsafe-inline` exception.
- Owner-controlled provider, recovery, MFA, billing, backup, proof-retention cost, and future VPS account evidence before a production account/data store is used.
- Three exact approved staff emails, owner-selected Cloudflare Access session duration of one month or shorter, and tested revocation/offboarding before real staff login.
- Owner decision on public zero-record dashboard-shell reachability before protected-admin launch and separate explicit staging/production launch authorization.

The flat EGP 1,000 delivery decision is complete. P0b blocks real-world activation, not source/test code; local fixtures may never be mistaken for records or launch evidence.


### L5 protected order detail/action projection checkpoint

Opt-in native order operations reuse the existing protected P5 routes, P3 CSRF/session and expected revision. Protected detail additionally projects `allowedActions` from the same pure policy enforced inside the mutation transaction. This is presentation, never a substitute for per-request server checks. Order event display is bounded to the latest100 chronological events with `eventHistoryTruncated`; older append-only events remain in protected records. No order/customer bulk export, generic payment override, public lookup or default activation is introduced. See living map §3.16 and P8 runbook chunk4 for synthetic proof and remaining browser/operations gates.


## Chunk40 library-only Telegram receipt contract (not mounted)

See [current receipt domain checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk40-current-checkpoint--opt-in-receipt-domain-and-p6-review-not-the-public-feature) for exact owners. New explicit P5 option may allocate Telegram-only attempts using existing initial HMAC capability/instructions; default/historical private attempts are unchanged. Metadata-only Telegram receipt reservation uses that scoped capability, idempotency and immutable full-detail/document manifest. One part per domain submit; future bounded whole HTTP session and POST-style scoped reconciliation must still be composed with public framing/CSRF/rate/deadline protections. No new public URL/response schema is activated by this work.

Whole-manifest/document persisted ack permits awaiting_manual_check only, never paid/fulfilled. Protected Telegram review projection adds `telegram_receipt_forwarded` while `has_proof=false` honestly means no private proof object; private-profile response keys are unchanged. The selected UI/projection consumer and no-viewer route composition remain unimplemented and must not be enabled partially. Manual review uses the existing authenticated/revision-protected staff action with amount/state consistency and event/audit; opt-in P6 notifications share its transaction. Length+opaque SHA-256 is transport retry identity, not backend image validation; no bytes/file/read URL are stored or returned. Expired/terminal/rejected recovery, D1/auth/profile migration and hosted acceptance remain tracked engineering gates, not implied by the PG tests.


## Chunk41 opt-in Telegram HTTP candidate (NOT in active route manifest)

See [current bounded HTTP checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk41-current-checkpoint--bounded-opt-in-http-sendstatus-seam-still-not-activated). `createTelegramReceiptRequestHandler` requires explicit rateLimiter, Turnstile verifier and generic withWorkflow(signal, callback); the latter must construct request-local workflow/SQL and retire it on abort using the existing adapter. No default application/P5/Worker/UI mounts these paths yet; recovery/no-file selected profile must be completed together before activation.

| Candidate method/path | Body/action | Result |
|---|---|---|
| POST /api/v1/public/orders/:publicReference/instapay-receipt | multipart proof(nonempty2MiB max opaque file), capability, turnstile_token; Idempotency-Key; instapay_proof action |200 only persisted all-detail+document sent;202 explicit delivery state otherwise |
| POST /api/v1/public/orders/:publicReference/instapay-receipt/status | multipart capability, turnstile_token ONLY; instapay_receipt_status action; no file | Scoped command/no send; may finalize existing acknowledgements,200 sent/202 non-sent |

Exact HTTPS host+Origin/query-free/same-origin metadata/uncompressed request, admission before body, shared bounded parser/EOF/framing/fields and Turnstile required. All operation phases and callback cleanup share30second deadline; disconnect or timeout202uncertain (no guessed counts/reference). Unknown/429/in-flight/failed do not auto-resend; pending-only work paced by ledger3.1second interval,64iteration safety cap. Provider429 delay is from durable group+part schedule, optional Retry-After. Shared explicit delivery projection contains no payment decision, provider ID, image/file/viewer/key/token URL or raw diagnostics. Generic errors400/404/409/413/422/429/503 are not successful delivery;503 must be treated as unconfirmed, not definitely unsent. Customer finite status/retry/reselect/phone-support UX is still T3. No public code-only lookup, GET reconciliation, capability renewal, automatic paid/fulfilled or persistent website image. Hosted/proxy/Free CPU/capacity/native adapter cancellation and expired/rejected/operator recovery remain OPEN.

## Chunk42 opt-in staff saved-ack reconciliation (NOT active recovery UI)

See [current recovery checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk42-current-checkpoint--staff-reconciliation-of-saved-acknowledgements-not-resubmission). Candidate POST `/api/v1/admin/instapay/attempts/:attemptId/reconcile-receipt` accepts only strict `{expected_revision}` JSON, nonnegative safe integer,1024byte actual/declared body bound, no query; reuses exact protected admin host, verified approved staff, Origin/fetch metadata/CSRF and safe no-store responses.200 returns only payment_state=awaiting_manual_check + revision + request_id.400input/401identity/403mutation/404notfound/409revision/422evidence-or-state/500internal/503unavailable. Existing Access fixture pipeline is not selected GitHub-auth activation or a new overall body-timeout guarantee.

Revision + attempt/order row locks + immutable receipt binding + existing complete-document-and-all-detail SQL predicate allow only already-saved acknowledgements to finalize receipt/awaiting_manual_check with atomic event/audit attribution. Public status and staff use one finalizer. Customer capability expiry remains enforced; staff never renews it. Accepted current-revision repeat does not write or bump revision; paid/rejected terminal records are refused. No send, provider ack creation, file read/URL, new order, paid/fulfilled transition or missing-ack reconstruction. Separate staff bank match/dedup/manual confirm remains required. No new schema/grants. Local PGlite/structural lock tests are not independent concurrency/D1/native adapter proof. Expired incomplete/terminal failed/rejected reauthorization/resubmission/operator resolution, selected no-file DTO/UI/route composition, auth/DB/Free/recovery/hosted/deploy gates remain OPEN; this handler is not mounted anywhere active.

## Chunk43 source-only history-preserving recovery contract (NO HTTP renewal)

See [current generations checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk43-current-checkpoint--history-preserving-recovery-generations-library-only). `recoverForStaff(attemptId,input,context)` is library-only and must remain absent from public/P5/Worker/admin handlers until authenticated protected recovery + secured customer handoff are composed. Strict input: expected_revision(nonnegative safe integer), reason(1–500 normalized plain-text characters), customer_contact_confirmed=true, duplicate_delivery_acknowledged=true; context existing staff actor/request IDs. Output paymentState=awaiting_proof, revision and scoped proofUpload capability/expiresAt is secret handoff material, not an ordinary dashboard DTO/public lookup. No raw capability stored, logged, notified or returned through initial checkout replay. Lost-response old-revision retry conflicts, never silently extends a lifetime; another rotation requires explicit staff action/current revision.

Only open consistent Telegram InstaPay awaiting_proof/proof_reserved/rejected may recover. Live leases (even masked by another failed part), complete-but-unfinalized evidence, paid/manual-review/closed/private records refused. Whole transaction appends immutable recovery record/event/audit/full-detail text outbox, advances capability generation/expiry and one order revision, never creates another order/attempt/code, pays/fulfils, stores a file, sends a provider request, clears an acknowledgement or reconstructs a missing file.0013preserves receipt rows and accepted evidence under composite attempt/version key. Current-generation receipt/document+all-detail evidence remains mandatory for new manual review; old-token/status/checkout replay cannot borrow new authority. Superseded event claim/housekeeping filtered plus locked SQL send fence; late old acknowledgement is history only and may still mean duplicates externally. SQL/PGlite proof is not independent PG/D1 concurrency, selected GitHub-auth/native lifetime or hosted Free/Telegram acceptance. Protected recovery transport/secure customer handoff/history DTO/UI and full selected profile remain explicit OPEN gates, not enabled by this contract.

## Chunk44 library-only customer handoff contract (NO mounted endpoints)

See [handoff checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk44-current-checkpoint--phone-codebrowser-secret-handoff-library-no-http-activation). createRecoveryHandoff accepts only syntactically valid reference and does NO order lookup; same creation shape for known/unknown reference. Returns supportCode(12grouped Crockford characters), browserSecret(32CSPRNG bytes/64hex), expiresAt(10minutes) and pollAfterSeconds(5). Store only digest+metadata in0014; short phone code is not redemption authority. No browser persistence/URL/log/Telegram/staff secret disclosure is permitted in future transport/UI. Customer retains the browser secret transiently, conveys only short code+reference by phone; staff independently verify established customer phone contact (flags alone do not prove identity).

Staff-only authorizeRecoveryHandoff reuses complete Chunk43 revision/reason/consent/business/evidence/lease authority; attempt+order then handoff locks; code/reference/expiry/pending binding validated before rotation; recovery/event/audit/outbox/bind atomically commit. Response only paymentState/revision, no capability. redeemRecoveryHandoff requires exact reference+256bit browser secret; digest-scoped query, persisted5second polling,10minute challenge expiry AND original capability expiry, current-generation/closed-order checks, post-signing expiry fence. Ready returns only reference+same original proofUpload; lost-response repeat does not extend expiry or create another recovery. One immutable staff approval, not exactly-once network delivery. Pending snapshot becoming approved is deferred instead of lock inversion. Existing consumed generation may redeem only its original status credential.

No HTTP routes/manifests/UI/config/runtime activation; direct recoverForStaff remains an internal raw-credential library seam and MUST NOT be projected by a new handler. Before exposure: public rate/Turnstile/body/host/Origin/no-store +protected staff CSRF/auth, request-owned lifetime/SQL, anonymous challenge metadata admission/retention/capacity (TTL does not delete rows), independent phone-verification procedure, finite UI/history DTO/profile/native/D1/GitHubauth/Free/independent restore/approved hosted+secrets gates. No file storage/image semantics/payment/fulfilment/account/SMS/email/customer-Telegram scope. PGlite/query-order proof is not independent PG/D1 concurrency or owner/hosted acceptance.

## Chunk45 source-only database handoff admission/retention contract

[Current policy checkpoint](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk45-current-checkpoint--database-global-handoff-admission-and-bounded-expiry-cleanup-still-hidden). Local0015forward migration is mandatory with the handoff library: every INSERT uses database-global serialized120COMMITTED creation attempts/anchored hour (including conflict no-ops, excluding rolled-back statements), capacity1000retained challenges after at-most100expired rows pruned per insert. Missing budget/full budget/full capacity fail closed with RFH01 mapped only to service_unavailable; no order lookup or per-reference quota. Window reset uses DB clock, may admit near240across a rolling-hour boundary; this is not incoming request/per-client limiting. App cannot reset/read/write budget, disable trigger or DELETE/TRUNCATE handoffs. Initial recent rows conservatively fill first window up to120; over-cap legacy rows preserved, creation refused until safe sweeps.

`TelegramRecoveryHandoff.pruneExpired()` invokes no-argument rf_prune_telegram_handoffs, one expiry-indexed100row sweep, DB statement time and SKIP LOCKED; fixed function search_path/qualified relations and revoked PUBLIC execute. rf_app EXECUTE only; live row delete remains refused even for rf_migrator; prior secret/code/reference/expiry/binding/poll update invariants retained. Only expired challenge metadata removed, NEVER recovery/event/audit/order/attempt/receipt/outbox history. Purged secret invalid, no renewal/send/payment. No automatic schedule/timer/wall-clock deletion SLA. Failed inserts roll cleanup/counter back; independent bounded sweeps can still proceed under budget saturation. Future caller MUST bind SQL/session to request/scheduled abort/deadline.5second poll pacing does not avoid SQL costs; pre-SQL public admission/Turnstile/body/host/Origin/no-store and protected staff CSRF/auth/lifetime still required.

120/hour+1000rows+100/sweep are conservative hidden-source policy, not provider quota/Free budget/traffic measurement; a forward migration and selected-runtime proof required before policy changes/exposure. Source tests=PGlite+structural, not independent PG/D1 concurrency/native/hosted/browser acceptance. No HTTP/UI/config/default activation. Parent GAP-TELEGRAM-HANDOFF-ADMISSION and recovery/delivery remain OPEN along with cleanup scheduling/per-client request budgets/transient-secret UX/history DTO/independent phone verification/selected auth+DB/native/Free/independent business restore/approved runtime secrets+hosted gates. Current app not owner-ready; owner22pending unchanged.

## Chunk46 candidate handoff HTTP contract — unmounted

[Full candidate contract](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk46-current-checkpoint--public-and-protected-staff-handoff-http-factories-not-mounted). All POST only, no queries. Public `/api/v1/public/orders/:publicReference/instapay-recovery-handoff` strict `{turnstile_token}` →201 `{data:{support_code,browser_secret,expires_at,poll_after_seconds},request_id}`; same path `/redeem` strict `{turnstile_token,browser_secret}` →202pending/retry_after_seconds+Retry-After OR200ready/reference/proof_upload(capability,expires_at), +request_id. No short-code redemption or URL credentials. Exact HTTPS URL+Host/Origin, absent/same-origin Sec-Fetch-Site;4096actual/declared byte bound, strict application/json[;charset=utf-8], UTF8, encoding absent/identity and matching decimal Content-Length if supplied. Shared readBoundedJsonBody optional strict/signal owner; legacy defaults unchanged.

Public factory requires global then trusted-client pre-body admission (strict boolean false429, malformed/error503), exact per-operation Turnstile action+hostname before SQL. Current port contract is NOT a configured client/global limiter or trusted ingress-key implementation. Selected adapter must reject spoofed identities, not use request IDs/order/code, honor signal and real resource budget. Fresh single-use verification required on each redeem; finite polling UI/token budget/accessibility still OPEN. Public safe400/404/422/429/503, lookup/scope/expiry uniformly422; all output projections explicit/no-store/no-referrer/nosniff.

Staff `/api/v1/admin/instapay/attempts/:attemptId/authorize-recovery-handoff` strict `{support_code,expected_revision,reason,customer_contact_confirmed:true,duplicate_delivery_acknowledged:true}`; existing protected verified staff/host/Origin/fetch metadata/CSRF and actor-keyed admission +UUID/recovery validator;200only `{data:{payment_state:awaiting_proof,revision},request_id}`.400input/401identity/403mutation/404missing/409revision/422state-or-code/429admission/500internal/503unavailable-or-timeout. No credential/raw recoverForStaff endpoint or alternative recovery policy. Established-customer-phone verification is independent operator work, flags alone do not prove it. Existing400framing/overflow and403staff non-JSON conventions retained instead of415/413.

Both operations share existing30second lifetime, body cancellation, late admission/verification/factory/domain guards. Staff lifetime also covers authentication. Per-request workflow/SQL/session adapter MUST retire on signal and await cleanup; current test ports do not prove selected native behavior. Timeout/disconnect503 means uncertain outcome, never permission to auto-rotate: staff refresh current revision; browser may redeem original approved capability without renewal. No active manifest/composition/config/Worker/default/UI mount or selected D1/GitHubauth activation. Actual limiter/key/provider/auth/SQL adapter wiring, native independent concurrency/lifetime/cleanup scheduling/transient-secret UI/history DTO/no-file profile/Free/independent encrypted restore/approved secrets+hosted gates remain OPEN. No browser Cache API/storage allowance inferred from no-store.

## Chunk47 hidden Worker handoff admission adapter contract

[Complete ingress/admission policy](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk47-current-checkpoint--hidden-worker-handoff-ingressadmission-adapter-not-strict-worldwide-quota). createWorkerHandoffAdmission takes validated publicHost, existing32–64byte random server signing material and four native handles publicAggregate/publicClient/staffAggregate/staffActor. Returns existing public global/client and staff consume ports. Handles configured separately; native thresholds/namespace policies are NOT selected by this source. Native provider rate limits are approximate, eventually consistent and independent per location: aggregate key is NOT a strict worldwide counter. GAP-TELEGRAM-HANDOFF-GLOBAL-BUDGET +parent admission OPEN;0015SQL committed-create quota/cap remains separate and unchanged.

Only original Cloudflare network Fetch request supported for client identity: exact HTTPS/Host, runtime cf.colo, one strict CF-Connecting-IP; no Worker/service hop/alternate forwarding/PseudoIPv4 fallback. Missing/ambiguous context fails closed. cf shape is NOT attestation: no Node proxy or reconstructed/cloned/internal request; actual hosted header trust remains acceptance gate. IPv4 decimal /32, mapped IPv6 same IPv4, other IPv6 /64 grouping. Shared-IP/prefix fairness and network rotation limitations explicit, not customer identity proof. Staff actor comes from verified middleware,1–256bounded noncontrol/unpaired-surrogate-free characters.

HKDF-SHA256 host+version domain separation and HMAC purpose isolate opaque identity keys; raw IP/staff ID/request ID/code/body never in provider keys. Nonextractable key from snapshotted material, no new secret binding/write/provider/registry/log. Rotation resets pseudonymous counters; provider retention/privacy not inferred. Bound methods preserved across configuration object mutation. Each native call1000ms parent-abort-aware wait, strict success boolean, no fallback; timed-out native calls may still count, no cancellation API/undo/exactly-once guarantee. Staff aggregate denial stops actor check. Adapter not imported by active routes/Worker; no selected binding/SQL/provider/auth/UI/Free/global-quota/hosted completion claim.

## Chunk48 strict handoff request-admission metadata contract

[Full source policy](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md#chunk48-current-checkpoint--strict-global-downstream-handoff-request-budgets-on-shared-d1-source-only). One shared D1 primary with isolated d1-admission/0001 schema,3fixed operation rows: create120/redeem3600/staff120 per DB-clock anchored3600seconds. createStrictHandoffAdmission composes native edge before atomic UPDATE...RETURNING, before body/Turnstile/business SQL; no identity/caller clocks/read-before-write/replica reads. Typed native binding result must be success/exactly1row/admitted0or1; missing metadata or execution/timeout errors503, exhaustionfalse→429.2000ms per D1 wait +parent abort, uncertain late counter write consumes conservatively/no refund or retry. Same shared-primary binding across hosts mandatory. Schema/policy source only, NO remote provisioning/migration/config/mount. Native local tests prove single-statement concurrency, not hosted geo/Free acceptance. All exhausted-edge-passing attempts may still write D1; does not cap Worker CPU/D1 quota exhaustion or guarantee availability/rolling-window quota. No paid fallback/DO/new provider. Business D1 port and selected auth/SQL/provider/UI/native/Free/independent restore/approved hosted gates OPEN.

## Chunk49 handoff provider and SQL result lifetime contract

Optional AbortSignal on existing P4TurnstileVerifier input. Hidden public handoff supplies30s operation signal to existing Worker Siteverify owner; shared lifetime wraps total10s fetch+body, pre-abort/no acquisition, parent-abort rejects ignoring native work, late response cancelled, reader cancelled, parent listener removed/child retired on completion. Legacy callers retain10s. Shared R2 deadline helper delegates same owner, native callback begins next microtask; no new storage/viewer/image path. SQL request-session adds post-query/exec/callback active fences; an aborted native result cannot trigger business continuation even when end() fails to physically cancel. End() remains once-only/bounded native timeouts unchanged, but native cleanup/connect/end may stall and neither fence nor race undoes COMMIT/provider acceptance. Outcome uncertain/no automatic retry/rollback claim.5new synthetic-provider/native-session tests +existing IO scheduling adjustment,16faults/two reviews; real provider/independent DB cancellation/concurrency/Free acceptance NOT established. Selected auth/business D1/session integration/finiteUI/history/no-file profile/restore/separately approved deploy remain OPEN, no mount.

## Chunk50 request-owned Telegram command composition and owner scope extension

Hidden createTelegramWorkflowSession constructs existing P5OrderRepository and TelegramReceiptWorkflow on same injected SQL session, within shared30s signal lifetime including acquisition/callback/cleanup. Session capability must isolate/retire native executor on that signal; factory cannot physically cancel hostile/ignoring driver or reverse committed outcomes. Validated copied target/config, captured sender methods/session, destination match, no global client/mount/env/files/auth fork. Returns only6frozen guarded commands submit/check/createRecoveryHandoff/redeemRecoveryHandoff/authorizeRecoveryHandoff/reconcileForStaff, scope retired before native cleanup; no raw recovery/payment-confirm/file exposure. submit receives owned signal (combined if caller supplied one); post-command return guard, late acquisition and escaped commands refuse work. Receipt upload/status now pass same request signal to shared Siteverify too.5new composition tests/source guard/12faults/two reviews, local real domain+PGlite/PG-adapter only. D1 batch transactions do not support existing interactive PG BEGIN/COMMIT/row-lock/function semantics; D1 atomic business-command port and GitHub staff sessions/auth remain separate required next gates, NOT established by this structural port. No native-cancellation/hosted Free/restore/deploy claim.

[Owner product-discovery/final catalogue scope](../PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md): simple anonymous user-context recommendations, curated coordinated-product Collections menu with individual purchases, both implemented/tested BEFORE final owner tests. Real final product population AFTER owner tests/fixes/explicitly authorized audit, then delta/full regression before separately approved domain launch. Three named OPEN gaps, no implemented UI/algorithm/menu/account/tracking/bundle price/cloud write inferred. Original product data authority/order snapshots/security/payment/22owner gates unchanged.

## Chunk51 finite customer handoff browser prerequisite (hidden)

TelegramHandoffClient is an unmounted caller-memory controller for existing create/redeem protocol, not authority, receipt sender or customer account. Single native HTTP owner, POST same-origin fixed paths/no-store/no-referrer/redirect:error, existing total request timeout,16KiB strict envelope cap via optional shared-parser maximum (old1MiB default unchanged). Shared browser-safe handoff action/path/TTL/poll/code/token/secret predicates preserve original server exports/validation semantics; existing signer24h maximum extracted to browser-safe contract owner.

Create-once; lostcreate→uncertain/no credentials/no automatic retry. Explicit fresh-token checks only, minimum5s+valid server longer interval,60checks total,10min from creation request start/server expiry and monotonic elapsed time; no timer/poll/retry/background storage. Invalid/reversed monotonic or nonfinite clocks fail closed; wall rollback cannot extend elapsed lifetime. Unknown check retains same private challenge,422requires support, valid ready must match original reference/expiry/bounded capability. Secret/continuation native#private, snapshots only phone code/expiry/safe phase/pacing; takeContinuation allowlisted one-time memory transfer, no claim of secure erasure/XSS resistance. Close/expiry clears retained authority, aborts native work and late completion cannot revive; route/pagehide/widget wiring NOT yet present. Ready is handoff only, NEVER delivered/paid. Staff independent established-phone/funds/duplicate checks unchanged.

9new client/protocol tests+source guard,28meaningful isolated-copy mutations exact-restored (real source untouched), two reviews; no actual provider/DB/phone/hosted browser/Free acceptance. Complete selected D1/auth/runtime/history/no-fileUI/receipt workflow/native/restore/approved hosted/owner22 gates OPEN. Current parallel workers stay separate/unreviewed.

## Chunk52 explicit handoff verification purposes (source-only)

TurnstileCheckoutVerification adds mountHandoff(container,create|redeem) to existing bootstrap-produced concrete adapter, preserving old CheckoutVerification order/proof interface. One shared private lifecycle renders fixed create/redeem protocol actions with response-field:false, retrynever/manual refresh, bounded single-use epoch token, existing age/clock/ownership/poison/reset/destroy safeguards. New purposes additionally validate shared handoff ASCII20–2048token predicate. Browser orderAction config rejects fixed handoff/proof collisions; full selected serverconfig parity remains integration gate. Local token is NOT Siteverify authority; no new provider/script/defaultsecret/config binding or active recovery mount.4new tests+source guard/18isolated assertionfaults and two local reviews, synthetic API+workflow/actual shared client+HTTP only. Full customerUI/route/pagehide/staffhistory/phoneverification/D1/GitHub/runtime/Free/native/restore/approved hosted/owner22gates unchanged.

## Chunk53 reviewed hidden staff-auth package (not selected runtime)

Leader accepted corrected B source only, not shared admin-shell/route binding. Fixed GitHub endpoints/S256/no scope request +explicit bearer/empty grant metadata, exact3numeric IDs, CSPRNGstate/binding/token, HttpOnly Secure __Host Lax cookies, one-time D1 claim, hashed opaque sessions/immutable actor/permanent revocation/DBclock expiry+idle+externalversion, shared logout CSRF and headers/logging. Identity now bound to parent+2s total, handler10s, shared async pre/post store fences; already-entered D1 write may still commit, late result cannot authorize/start another command. No physical cancellation/rollback/linearizable offboarding claim. Cookieheader shared8192cap and read/reread hash checks.47leader-reproduced assertionfaults, exact disposable restoration;22worker+12leader focused tests, final central evidence in four records. Future selected profile must have complete GitHub configuration and primary D1 authority, never implicit Access fallback/fabricated JWT; legacy explicit profile unchanged. Cleanup/retention bounds, native/Free/realOAuth/MFA/recovery/restore/A+B/no-file/history/phone/all22owner gates OPEN. C draft unavailable, A still working. No operational write or exposure.


### Chunk55 hidden staff boundary compatibility

[Leader boundary contract](../parallel/leader-integration/STAFF_ADMIN_BOUNDARY.md): explicitly selected GitHub staff session identity can now pass through the same protected middleware/bootstrap/CSRF/header/log owner without Access credentials/assertions or fallback. Host-only policy is shared, identity is awaited/validated/minimally projected and bounded to2000ms with request-owned child cancellation. Legacy Access remains a separate old profile. New factory is unmounted; existing business handlers/selected D1profile/no-filehistory/customerreceipt/cleanup/Free/primary/restore/hosted/owner tests are not completed by this prerequisite. Started native work may commit; no rollback/guaranteed delivery/payment inference. No active endpoint/schema/config/version or business contract change.


### Chunk61 strict manual confirmation wire contract

`POST /api/v1/admin/instapay/attempts/{attempt_id}/confirm` accepts exactly `{expected_revision,external_match_confirmed:true,transfer_code,amount_piastres}`. Code must be valid/exact; amount must be a positive safe-integer piastre amount. Missing/false/malformed fields do not fall back to boolean-only confirmation. P8/admin models send the selected server attempt’s exact values after staff acknowledge matching actual external received funds. PG compares both under the attempt/order row lock and repeats both in UPDATE; native reuses the same value parser plus its own guarded batch/evidence. Wrong values/stale revision/used or ineligible evidence never pay; atomic audit and notifications retain rollback. This closes the local shared signature gap, not selected no-file/native mounted application readiness. Native initial snapshot/version1/expiry and automatic manifests are hidden explicit integrations documented in `parallel/leader-integration/NATIVE_TELEGRAM_RECEIPT_RECOVERY.md` (Chunk61). No new public lookup/renewal or automatic payment.


### Chunk62 — hidden no-file staff review contract

Local metadata-only staff review DTO/UI/HTTP slice is implemented via explicit `receiptProfile:"telegram"`/controller injection. P6 lists/details expose profile+receipt evidence only (forwarded/unconfirmed/legacy-private/none), no file/path/provider/credential fields; proof route is **not registered**, no private reader dependency or viewer/blob/download/request. Existing exact code/amount/explicit actual-funds/revision/auth/CSRF and independent lifecycle persist. Historical private proof rows remain preserved metadata, not converted into Telegram evidence. Default private profile remains complete/unchanged in selection. One shared policy and existing admin owner are reused; hidden native four-method port only adapts safe errors inside caller-owned SQL lifetime.

Owners/contract and observed test/fault/review limitations: `documentation/parallel/leader-integration/NO_FILE_STAFF_REVIEW.md`, four working records.12new tests include actual native metadata/HTTP/history/audit rollback and real local HTTPS Chromium keyboard/cookies/CSRF manual review, not selected GitHub auth/hosted/phone acceptance. **GAP-A2-NATIVE-TELEGRAM/full application remains OPEN** for customer send/status/retry/reselection/transient-secret phone path, history-aware staff recovery/reconcile controls/procedure, native A+B combined schema/composition/identity/admission, C/P4 later, whole-profile resource/primary/retention/cleanup/Free/independent encrypted business restore/approved hosted+phone evidence. No active entry/profile/config/schema/dependency/remote change or new owner setup. All22pending; testing→fixes→explicit audit→late products/recommendations/Collections→regression→separate launch unchanged.


### Chunk63 hidden customer receipt client seam

[Canonical client contract](../parallel/leader-integration/CUSTOMER_TELEGRAM_RECEIPT_CLIENT.md): no new route or active selection; receipt HTTP path/action constants moved unchanged to browser-safe contract and re-exported. Existing multipart builder exported by alias with private call sites preserved. Explicit client send/check/status-first duplicate-consented retry/reselection, memory-only secret/file/key and whole-manifest acknowledgment reuse existing server authority. Not a payment decision, persistent recovery, UI/native combined/runtime or provider acceptance. Remaining customer+phone/staff recovery/native A+B/GitHub/resource/restore/approved hosted gates stay OPEN.


### Chunk64 hidden receipt presentation

[Receipt screen contract](../parallel/leader-integration/CUSTOMER_TELEGRAM_RECEIPT_SCREEN.md): existing submit/status HTTP routes unchanged and unselected; widget now uses fixed proof/status purposes and shared token framing. Client delivery/whole-manifest/capability/digest/expiry/budget authority is unchanged except safe UI projections. Subview cannot create/renew/recover order/payment authority. No provider/image inspection/persistence or active profile selection. Phone/staff recovery, selected native A+B/GitHub/runtime, resources/restore/approved hosted+phone gates remain OPEN.
