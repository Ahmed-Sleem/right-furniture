# RIGHT FURNITURE — Minimal Backend Delivery Checklist

**Version:** 3.0 — pre-implementation re-audit complete

**Status:** Design, audit, and execution checklist only. No backend repository/package, provider account, database, payment configuration, DNS record, secret, storage bucket, or real customer/staff record has been created.

**Companion contract:** [`RIGHT_FURNITURE_BACKEND_CONTRACT.md`](RIGHT_FURNITURE_BACKEND_CONTRACT.md) v1.1 is the detailed, testable contract. This checklist owns the scope, stop gates, audited decisions, and release sequence. When the two differ, stop and reconcile them before building; neither document silently overrides an owner decision.

---

## 1. Product boundary — deliberately small

### Customers

Customers will eventually submit a guest order, choose COD, manual InstaPay, or Paymob-hosted card payment, submit a Custom Furniture & Spaces call request, and submit the existing mobile-number newsletter form. Every order is contacted by staff for confirmation. Customers do not receive accounts, stock promises, automatic delivery tracking, or a customer portal.

### Staff

One shared staff workspace will eventually provide orders, phone-keyed customers, Custom calls, phone-list search/CSV export, and small server-side analytics. It is protected by Cloudflare Access exact-email OTP and independently verified server-side identity checks. All approved staff have the same operational capability.

### Explicit exclusions

Do **not** add stock, availability, reservations, restock, warehouse, carrier, supplier, procurement, catalog/product dashboard CRUD, customer accounts, staff roles/users UI, payment/delivery/secrets settings UI, automatic messaging, campaigns, a custom password system, Redis, queues, microservices, or a separate analytics platform.

`runtime/dashboard.html` remains a clearly labelled **public static sample**, not staff software or an authorization boundary. It contains legacy sample Product/stock material; the protected production workspace must be built from the contract and must not adapt or revive that material. It must never contain real customer, staff, order, proof, or payment data.

---

## 2. Ratified business rules

| Area | Locked rule |
|---|---|
| Platform | Start with a small TypeScript/Hono API on Cloudflare Worker + Neon PostgreSQL. Keep HTTP contracts, domain rules, SQL migrations, PostgreSQL data, and private-storage behavior portable to a later Node/Caddy/PostgreSQL/S3-compatible VPS. |
| Catalog | Products and prices are reviewed deployment configuration. The browser never supplies an authoritative price; there is no catalog dashboard. |
| Tax | Displayed product prices already include tax. No tax line or extra tax is added. |
| Delivery | **EGP 1,000 flat delivery once per order** for every current item, quantity, and delivery place. The server stores/calculates `100000` Egyptian piastres. It is not a per-item charge, zone table, free-delivery fallback, or staff override. |
| Total | Exact total is server-calculated reviewed catalog subtotal plus `100000` delivery only. Missing/invalid delivery configuration fails closed. |
| Order lifecycle | `new → contacted → confirmed → completed`, with cancellation before completion. There is no shipping, warehouse, carrier, or inventory state. |
| Customers | The normalized primary Egyptian mobile is the sole automatic matching key. Each order/request keeps immutable submitted contact and delivery snapshots because current details can change. Matching Custom requests link to the same profile. |
| Checkout | Required: name, primary mobile, email, governorate/city, area/district, full address. Optional: delivery notes and at most two spare mobiles. |
| COD | Staff contact every order. Confirmation alone is not payment; staff records the real collection event. |
| InstaPay | The owner-approved IPA, recipient name, and QR are public configuration. Exact server amount/reference plus **one bounded proof image** means only awaiting manual review; staff independently match transfer/reference and explicitly confirm payment. |
| Card | Paymob Hosted/Unified Checkout only after merchant onboarding. Card details never enter RIGHT FURNITURE code/database. A verified provider callback is the only card-payment authority. |
| Custom calls | A public request is `requested`. It becomes `booked` only when staff save a real agreed Cairo appointment date/time. |
| Phone list | Keep current mobile-only wording and no checkbox. Persist source/time/displayed-copy version; provide staff search and CSV export only. No automated sending/campaign tooling. |
| Staff access | Cloudflare Access exact approved-email allow-list plus email OTP. Ordinary staff do not need Cloudflare-account membership. |
| Sessions | A permanent normal Access login cannot be promised. The owner must approve a session of at most one month, or shorter, and a revocation/offboarding procedure. |
| Proof retention | Accepted InstaPay proof images are kept indefinitely in private validated storage; never publish them or claim unlimited/free storage. An owner-approved privacy/retention process and backup cost are required. |
| Ownership | The owner controls recovery, MFA, billing, domain/DNS, Cloudflare, database, Paymob, proof storage, backups, and future VPS accounts. Setup is guided but owner-controlled. |

---

## 3. Architecture and deployment boundary

```text
Customer browser
  └─ public production hostname, static storefront through Cloudflare
       └─ same-origin /api/v1/public/* ─ Hono Worker ─ Hyperdrive ─ Neon PostgreSQL
                                                       └─ private proof storage

Staff browser
  └─ admin production hostname ─ Cloudflare Access exact-email OTP
       └─ protected admin assets + /api/v1/admin/* ─ Hono Worker ─ PostgreSQL

Paymob (only after its gate)
  └─ signed transaction callback ─ /api/v1/webhooks/paymob ─ Worker ─ PostgreSQL
```

1. `runtime/` is the current static-only GitHub Pages root. Its disabled checkout/local cart, Custom-call seam, newsletter seam, and sample dashboard produce **no migratable business records**.
2. Public browser code uses relative same-origin `/api/v1/...` paths only. It never calls PostgreSQL, a Worker development origin, a VPS IP, `localhost`, or a secret/payment endpoint.
3. Before any live write is enabled, the owner-controlled production host must route only `/api/v1/*` to the Worker while static paths remain intact. Test that proxying, caching, CSP, and the current storefront work together; do not assume the present GitHub Pages hostname supplies an API.
4. The protected workspace is a separate admin hostname. Cloudflare Access protects it, and the Worker also validates the Access assertion on every admin request. Production disables a public Worker development hostname where possible; regardless, the Worker rejects admin paths on an unexpected host or without the expected Access identity.
5. The Worker uses Hyperdrive with `pg` for Neon. It does **not** combine Hyperdrive with the Neon serverless driver or hold long-lived edge WebSocket pools. Migrations use a direct, separate migration connection/role, never a browser and never the request-path connection.
6. A later VPS changes deployment adapters only: Node/Caddy/PostgreSQL/S3-compatible object storage retain the same schema/migrations, request/response contract, validation, and domain rules. The move is rehearsed; it is not assumed to be runtime-identical.

---

## 4. Owner-controlled configuration and hard P0 gate

Configuration is deployment-controlled, schema-validated, and fails closed. It is never editable in the dashboard. Secrets never enter Git, public JavaScript, logs, client error reports, or screenshots.

| Configuration / evidence | Required state before P1 or live enablement |
|---|---|
| Production domains and route ownership | Owner names the public/admin hostnames, controls DNS/recovery, and approves the same-origin API route plan and direct-origin denial test. |
| Catalog and delivery | Reviewed catalog/price version plus `DELIVERY_FEE_PIASTRES=100000` validated as a positive integer. Any missing/invalid value disables quote/order creation. |
| InstaPay | Official business IPA, recipient display name, owner-approved QR asset, and staff reconciliation procedure supplied. The IPA/QR are public; no secret is invented. |
| Paymob | Merchant decision/onboarding, correct test and live credentials/integration IDs, current official callback/HMAC fields, notification/redirection URLs, and test-to-live acceptance evidence supplied before cards are enabled. |
| Access | Exact approved-email allow-list, OTP policy, session duration of one month or shorter, named owner offboarding/revocation procedure, expected issuer/team domain, and application AUD recorded outside public code. |
| Public-write defense | Per-surface Turnstile site/secret keys and expected hostnames/actions, body-size limits, abuse/rate-limit configuration/cost review, and failure behavior evidenced. |
| Data/proof storage | Owner-controlled Neon/PostgreSQL and private object-store recovery/billing. Chosen retention, backup, encryption, restoration location, RPO/RTO, and proof-storage cost are recorded; no unlimited/free claim. |
| Privacy and operations | Business-approved privacy/retention/deletion/contact, consumer, returns, warranty, delivery, payment-review, and customer-contact operating text after appropriate review. The plan does not invent legal wording. |
| Ownership/recovery | Owner evidence for MFA, recovery contacts, billing ownership, least-privilege deployment/migration access, backup ownership, and a future-VPS escape path. |
| Sample dashboard decision | Owner decides whether the public labelled `runtime/dashboard.html` remains reachable or is removed before protected-admin launch. It never becomes a live adapter. |

**Hard stop:** Until every row has an owner, date, and evidence reference, do not create a business account/infrastructure or accept/persist an order, payment, proof, subscriber, consultation, or staff record. Do not enable checkout/payment controls. The delivery decision resolves only the former fee blocker; it does not authorize implementation.

---

## 5. Build sequence after explicit P0 approval

Each phase has a focused test set, one deliberately failing mutation of its new guard, passing restoration, documentation, and owner approval before the next phase. Do not make a partial live feature look complete.

1. **Private foundation** — Create the private backend repository only after P0/explicit authorization. Add strict TypeScript, Hono, `pg`/Hyperdrive and Node adapters, schema validation, CI, secret-free configuration example, and contract tests. Do not create a public write endpoint yet.
2. **Database and recovery** — Apply reviewed PostgreSQL migrations using a migration role. Implement constraints, immutable snapshots/append-only events, idempotency/revision checks, and a clean migration plus isolated encrypted backup/restore rehearsal. No inventory tables.
3. **Identity and protected shell** — Configure Access exact-email OTP and server JWT validation; add the common staff shell, no-store admin responses, CSRF/origin defense, host enforcement, audit redaction, and revoke/offboarding rehearsal. No Products, stock, users, settings, or real data in the public sample.
4. **Low-risk public flows** — Build Custom calls, concrete appointment persistence, and newsletter upsert/search/export. Prove text/status cannot create a booking and no outbound-message feature exists.
5. **Orders and COD** — Build server quote/order creation, catalog/version validation, flat delivery calculation, customer history, contact-before-confirmation lifecycle, and COD collection record. The browser remains non-authoritative for prices/totals/status.
6. **Manual InstaPay** — Add the Worker-mediated one-image proof flow, private reads, manual staff confirmation/rejection, object/database reconciliation, retention/restore checks, and staff operating rehearsal. Do not use public or broad presigned URLs.
7. **Paymob cards** — Only after its separate merchant gate: create a server-bound Unified Checkout intention, recover safely from provider-creation ambiguity, verify documented transaction callback HMAC/correlation/idempotency, and rehearse success/failure/duplicate/refund/void paths. A redirect is status UX only.
8. **Production admin and staged launch** — Replace, do not adapt, the static sample with the protected workspace. Run accessibility/device, access, payment, backup, abuse, support, and VPS-migration rehearsals before a controlled launch.

---

## 6. Pre-use / production operational pitfalls (PUP) and controls

| Pitfall to avoid | Required control / evidence |
|---|---|
| Duplicate submission or near-concurrent Turnstile redemption | Database uniqueness, idempotency keys, conditional state updates, and transactions are correctness controls. Turnstile and Cloudflare rate limits are mitigation only. |
| A customer/browser/redirect claims payment | Only staff-recorded COD/InstaPay evidence or a verified correlated Paymob callback changes payment state. Screenshot, redirect, query string, local UI, and dashboard refresh are never authority. |
| Wrong/stale price or accidental free delivery | Server reads reviewed catalog configuration, requires matching quote/catalog version, calculates integer piastres, and fails closed if delivery config is invalid. |
| Paymob request timeout creates an unknown second charge | Persist a local `gateway_initializing` attempt and unique merchant reference before provider creation; reconcile by documented provider identifiers/inquiry before retrying or showing another checkout. Never blindly create a second intention after an ambiguous result. |
| Public proof exposure or storage abuse | Worker-mediated upload only, one accepted bounded JPEG/PNG/WebP, private random key, no original filename, no public listing/URL, short lived order-upload capability, protected no-store read, quota/body limits, and object/DB reconciliation. |
| Unsafe image handling | Validate body limit, one part, magic bytes, parser-derived media/dimensions, dimensions/pixel count, and fixed response headers. SVG/PDF/video/archive/executable inputs are rejected. Re-encoding/malware scanning is not silently promised; its residual risk and any required provider are owner-approved before proof launch. |
| Fake public dashboard becomes staff tooling | The sample stays static/demo-only. The production admin is a new protected hostname/UI with no mock product/stock code and no real data in public assets. |
| Access edge bypass, token replay, or long staff access | Verify signed `Cf-Access-Jwt-Assertion` against rotating JWKS plus exact issuer/audience/time/email; enforce host; remove Access entitlement and server allow-list on offboarding; choose session ≤ one month. |
| CSRF or cross-origin admin mutation | Admin mutations require exact expected `Origin`, Fetch Metadata checks where present, same-origin JSON/multipart plus a host-only double-submit CSRF token; CORS is not treated as CSRF protection. Webhooks are the narrow signed exception. |
| Secrets/PII leak through config or logs | Use provider secret storage/bindings per environment; reject missing production bindings; log only safe event metadata/request IDs; redact identity/contact/address/proof/token/secret/raw webhook data. |
| “Free tier”/provider behavior changes | Recheck current quotas, pricing, retention, provider documentation, and limits on implementation day and before launch. Record date/source/result; do not promise free/permanent service. |
| Backup exists but cannot restore | Restore database and a representative private-proof mapping into an isolated environment, verify checksums/metadata, and record actual evidence/RPO/RTO. |

---

## 7. Required launch evidence

| Area | Required proof |
|---|---|
| Money | Integer-piastre tests; tax-inclusive catalog subtotal plus exactly `100000` delivery; forged browser price/fee/total/status rejected; invalid delivery config fails closed. |
| Database | Fresh migration; canonical primary-mobile uniqueness; immutable order/contact/address/line snapshots; append-only events/audit; revision conflict; idempotency; active appointment/payment constraints; restore evidence. |
| Orders/calls/list | Only allowed transitions; explicit contact before confirmation; no appointment means no `booked`; no shipping/inventory state; newsletter dedupe/version/source and bounded CSV export. |
| Proofs/payments | One bounded private proof and no guessed-reference access; type/size/dimension/private-read/object-reconciliation tests; manual confirmation audit; Paymob valid/invalid/replayed/wrong amount/wrong currency/unbound/refund/void callback tests; redirect never marks paid. |
| Security | Turnstile expected action/hostname/freshness; body limits; Access allow/deny/expiry/offboarding/direct-host denial; bad JWT/origin/CSRF denial; secret/log redaction; public API CORS and admin no-store headers. |
| Dashboard | No real data or fake login in public sample; real protected workspace has no Products/inventory/users/settings UI; loading/error/empty/accessibility states reviewed. |
| Operations | Owner account control; published business-policy review; provider limit/pricing re-check; payment/support/reversal runbook; encrypted backup/restore; staff offboarding; desktop/phone acceptance; VPS migration rehearsal. |

Browser-rendered desktop/mobile accessibility, touch, focus, screen-reader, console/network, and payment-hosted-return checks are manual launch evidence. Static/source tests cannot substitute for them.

---

## 8. Research ledger and implementation-day re-check

This ledger records the source class and the decision it supports; it is not a claim that provider terms/pricing will remain unchanged. Re-check the live documents on implementation day and record the date/version/outcome with release evidence.

| Checked 2026-11-29 | Decision carried into this plan |
|---|---|
| [Cloudflare Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) and [OTP/session/policy docs](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) | Prefer `Cf-Access-Jwt-Assertion`; verify rotating JWKS signature, expected issuer/AUD, `exp`/`nbf`, subject, and exact normalized approved email. OTP code lifetime/session behavior does not imply permanent login. |
| [Cloudflare Turnstile Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) | Every public write needs server Siteverify. Tokens are short-lived/single-use but concurrent redemption can converge imperfectly, so database constraints remain mandatory. |
| [Cloudflare Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [environment bindings](https://developers.cloudflare.com/workers/wrangler/configuration/#environments), and [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) | Secrets/bindings must be deliberately provisioned per environment. Per-location Worker rate limits are approximate abuse controls, not global correctness. |
| [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) and OWASP [File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Presigned URLs are reusable bearer capabilities until expiry. Select Worker-mediated proof I/O instead of browser storage credentials/direct permanent links; validate content rather than declared MIME. |
| [Neon + Cloudflare Workers](https://neon.com/docs/guides/cloudflare-workers), [connection guidance](https://neon.com/docs/connect/choose-connection), and [PostgreSQL transactions](https://www.postgresql.org/docs/current/transaction-iso.html) | Use Hyperdrive + `pg` for the Worker and direct migration connection; choose constraints/row locks/conditional updates rather than casual cross-request checks. |
| [Paymob Create Intention](https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention), [Unified Checkout](https://developers.paymob.com/paymob-docs/developers/checkout-experiences/unified-checkout-redirection), [transaction callback](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/transaction-callbacks), and [HMAC calculation](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback) | Use server-created intention/hosted redirect. Paymob documents SHA-512 HMAC over its specified canonical callback fields; do not substitute a generic raw-body signature or trust the redirect. |
| [InstaPay official information](https://www.instapay.eg/?page_id=348&lang=en) | Research did not establish a public merchant webhook/reconciliation API for this scope. Retain manual IPA/reference/proof/staff-review flow unless the owner supplies a verified business integration. |
| OWASP [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [Webhook](https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html), [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), [Node.js](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html), and [Secrets](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) | Define explicit admin CSRF/origin controls, narrow webhook signature exception, structured redacted logging, dependency discipline, and secret handling. |

---

## 9. Acceptance state

- [x] Minimal portable architecture, scoped operating checklist, detailed contract, official-source ledger, and execution/launch gates exist.
- [x] The plan preserves flat EGP 1,000 delivery, tax inclusion, no stock/product dashboard, server-only price authority, phone-keyed snapshots, truthful booking/payment semantics, exact-email Access OTP, private proof retention, and owner-controlled accounts.
- [x] The current public runtime and static dashboard boundaries were re-audited; the sample’s legacy Product/stock mock is explicitly excluded from the real system.
- [ ] P0 owner evidence and separate explicit authorization are incomplete. Backend implementation and business-account/provisioning work remain blocked.
