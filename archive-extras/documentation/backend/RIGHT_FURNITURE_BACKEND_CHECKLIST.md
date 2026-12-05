# RIGHT FURNITURE — Minimal Backend Delivery Checklist

**Version:** 2.2 — flat delivery ratified; contract split from the operating checklist

**Status:** Design and contract only. No backend repository, provider account, database, payment setup, DNS record, secret, storage bucket, or customer data has been created.

**Companion contract:** [`RIGHT_FURNITURE_BACKEND_CONTRACT.md`](RIGHT_FURNITURE_BACKEND_CONTRACT.md) is the precise implementation contract. This file records the product boundary, ownership, stop gates, and build order so the contract is not implemented prematurely.

---

## 1. What is being built — and what is not

### Customers

Customers will eventually be able to submit a guest order, select COD, manual InstaPay, or Paymob-hosted card payment, submit a Custom Furniture call request, and submit the existing mobile-number newsletter form. Every order remains a request for staff confirmation; customers do not receive accounts, stock promises, or automatic delivery tracking.

### Staff

One shared staff workspace will eventually provide overview, orders, phone-keyed customers, Custom calls, phone-list search/CSV export, and small server-side analytics. It will be protected by Cloudflare Access exact-email OTP and server-side JWT verification.

### Explicitly excluded

Do **not** add stock, availability, reservations, restock, warehouse, carrier, supplier, procurement, catalog/product dashboard CRUD, customer accounts, staff roles/users UI, payment/delivery/secrets settings UI, automatic messaging, campaigns, a custom password system, Redis, queues, microservices, or a separate analytics platform. The public `runtime/dashboard.html` remains labelled sample material, never staff software or a source of real data.

---

## 2. Ratified business rules

| Area | Locked rule |
|---|---|
| Platform | Static storefront with a small TypeScript/Hono API on Cloudflare Worker + Neon PostgreSQL first; retain the same contracts, migrations, PostgreSQL data, and business logic for a later Node/Caddy/PostgreSQL/S3-compatible VPS. |
| Catalog | Products and prices are reviewed deployment configuration. The browser never supplies an authoritative product price; there is no catalog dashboard. |
| Tax | Displayed product prices already include tax. No tax is added at checkout. |
| Delivery | **EGP 1,000 flat delivery per order** for every currently offered delivery address and every product/quantity combination. The server stores and calculates this as `100000` Egyptian piastres. It is not a per-item fee, zone table, or staff override. |
| Total | Exact total = server-calculated catalog subtotal + EGP 1,000 delivery only. Missing/invalid delivery configuration fails closed; it never becomes free delivery. |
| Order lifecycle | `new → contacted → confirmed → completed`, with cancellation before completion. No shipping, warehouse, or carrier state. |
| Customers | Canonical primary Egyptian mobile is the only automatic matching key. Names, email, address, and spare phones are immutable order/request snapshots and never merge profiles automatically. |
| Checkout data | Name, primary mobile, email, governorate/city, area/district, and full address are required. Delivery notes and up to two spare mobiles are optional. |
| COD | Staff contact every order. COD is not marked paid merely by order confirmation; staff record the real collection event. |
| InstaPay | The public IPA, recipient name, and approved QR are public configuration. A server amount/reference plus one private proof image produces an awaiting-review claim only; staff must independently match and explicitly confirm payment. |
| Cards | Paymob Hosted/Unified Checkout only after merchant onboarding. Card data never enters RIGHT FURNITURE; a verified provider webhook is the only card-payment authority. |
| Custom calls | A public request is `requested`. It becomes `booked` only when staff persist a concrete agreed Cairo appointment. |
| Phone list | Keep the current mobile-only wording and no checkbox. Persist source/time/displayed-copy version; provide staff search and CSV export only, with no automatic sending. |
| Staff access | Cloudflare Access exact approved-email allow list plus email OTP. All approved staff have the same operational capability. No normal staff Cloudflare-account membership. |
| Sessions | A permanent browser login is not possible with this Access model. The owner must approve a session of at most one month, or shorter, before setup. |
| Proof retention | Keep final InstaPay proof images indefinitely in private validated storage. This requires an approved privacy/retention process and does not promise unlimited or free storage. |
| Ownership | The business owner controls recovery, MFA, billing, and backup ownership for Cloudflare, domain/DNS, database, Paymob, proof storage, and any later VPS. |

---

## 3. Architecture boundary

```text
Customer browser
  └─ static storefront through Cloudflare
       └─ same-origin /api/v1/public/* ─ Hono Worker ─ PostgreSQL
                                                  └─ private proof storage

Staff browser
  └─ admin.rightfurniture.com ─ Cloudflare Access exact-email OTP
       └─ protected admin assets + /api/v1/admin/* ─ Hono Worker ─ PostgreSQL

Paymob (only when enabled)
  └─ signed callback ─ /api/v1/webhooks/paymob ─ Worker ─ PostgreSQL
```

- Static catalog/media remain cacheable static assets; normal browsing does not call the database.
- The browser uses relative same-origin API paths only. It never calls a database URL, private Worker origin, VPS address, `localhost`, or a payment-secret endpoint.
- Access protects the admin hostname and admin paths; the API independently validates the Access JWT and fails closed. A hidden URL or the public dashboard preview is never authorization.
- The VPS move keeps the HTTP contract, PostgreSQL schema/migrations, private-object-storage interface, and domain rules. Only the deployment adapter changes.

---

## 4. Owner-controlled configuration

Configuration is validated during deployment, outside the dashboard, and never placed in public JavaScript unless intentionally public.

| Configuration | Rule |
|---|---|
| Catalog and price version | Reviewed deployment configuration; public read fields only. |
| Flat delivery | `DELIVERY_FEE_PIASTRES=100000`; a positive integer only. Any other/missing value disables quote/order creation. |
| InstaPay IPA, recipient, QR | Public business configuration, supplied and approved by owner. |
| Paymob credentials/integration IDs/HMAC secret | Worker secret storage only. |
| Access allow-list/session policy | Owner-controlled Cloudflare Zero Trust configuration; no app UI. |
| Turnstile/database/proof-storage/backup credentials | Secret storage only. |

---

## 5. P0: required before data-bearing work

The flat EGP 1,000 delivery decision resolves the former delivery-fee-table blocker. It does **not** authorize implementation or live checkout.

- [x] Minimal system boundary, tax rule, common staff access, phone-keyed customers, payment intent, proof retention, and call-booking truth recorded.
- [x] Flat EGP 1,000 per-order delivery ratified.
- [ ] Official business InstaPay IPA, recipient display name, and approved QR supplied.
- [ ] Paymob merchant decision, onboarding, and verified test/live callback requirements supplied before cards are enabled.
- [ ] Privacy, retention/deletion/contact, consumer, returns, warranty, and delivery operating policy approved by the business after appropriate review.
- [ ] Owner confirms one-month-or-shorter Cloudflare Access session choice and offboarding/revocation procedure.
- [ ] Business-controlled account, recovery, MFA, billing, backup, and future-VPS ownership checklist evidenced.
- [ ] Owner decides whether the public labelled dashboard preview remains publicly reachable or is removed before the real protected admin launch.

**Hard stop:** Until every open item has owner/date/evidence, do not create an account or accept/persist order, payment, proof, subscriber, consultation, or staff data. Do not enable a real checkout or payment control.

---

## 6. Build order after P0 approval

1. **Foundation:** private backend repository; strict TypeScript; Hono Worker/Node adapters; schema validation; no-secret configuration example; contract tests only.
2. **PostgreSQL:** migrations, catalog/delivery validation, primary-mobile normalization, immutable snapshots, events/audit/idempotency, backup/restore test. No inventory tables.
3. **Protected admin:** separate admin hostname; Access policy; JWT verification; common staff shell; no Products/stock/users/settings screens.
4. **Custom calls:** public request, protected follow-up/appointment workflow, and proof that text alone cannot create `booked`.
5. **Orders/customers/phone list:** server quote and order creation, flat delivery calculation, customer history, lifecycle, newsletter search/export, basic analytics.
6. **Payments:** private proof storage and manual InstaPay review; Paymob hosted checkout only after its separate test/live gate succeeds.
7. **Launch/recovery:** abuse tests, accessibility/manual device review, Access revocation, payment rehearsal, encrypted database/proof restore, and VPS migration rehearsal.

Each phase needs focused tests, a deliberate failing mutation of its new guard, passing verification, documentation, and owner approval for the next phase.

---

## 7. Required launch evidence

| Area | Required proof |
|---|---|
| Money | Integer-piastre calculations; tax-inclusive catalog subtotal plus exactly `100000` delivery; browser totals rejected as authority. |
| Data | Fresh migration, canonical Egyptian mobile uniqueness, immutable order/contact/address snapshots, customer/call linking, idempotency, revision conflict, backup and isolated restore. |
| Orders/calls | Only allowed transitions; staff contact before confirmation; no appointment means no `booked`; no shipping/inventory state. |
| Payments | Proof type/size/private-read tests; manual confirmation audit; Paymob valid/invalid/replayed/wrong-amount webhook tests; browser redirect never marks paid. |
| Security | Turnstile and body limits; Access allow/deny/expiry/revocation; direct-origin denial; JWT/origin/CSRF failure; secret/log redaction; proof authorization. |
| Dashboard | No stock/product/users/settings UI; accessible loading/error/empty states; only sample data on the public preview; protected real admin uses no-store responses. |
| Operations | Owner account control, delivery/policy review, provider limits re-check, backup cost/retention confirmation, and tested offboarding/runbook. |

---

## 8. Implementation-day source re-check

Before accounts or live payments are created, re-check current official Cloudflare Workers/Access/OTP/session/Turnstile documentation, Neon PostgreSQL limits and backup practice, Paymob Hosted/Unified Checkout and callback-HMAC documentation, InstaPay business-operating requirements, and the actual provider pricing/limits. Record the date/version checked with the release evidence; no permanent-free or permanent-session claim is permitted.

---

## 9. Acceptance state

- [x] A minimal portable architecture and detailed implementation contract exist.
- [x] The business rules include the new EGP 1,000 flat delivery fee.
- [x] The contract preserves no-stock/no-catalog-dashboard scope, server-only price authority, tax inclusion, payment truth, phone-keyed snapshots, real appointment semantics, exact-email Access OTP, private proof retention, and owner-controlled accounts.
- [ ] P0 evidence is incomplete, so backend implementation has not started and remains blocked.
