# RIGHT FURNITURE — Repository Map

**Version:** 1.9 — living implementation map
**Last manually re-audited:** 2026-11-29, during L4 synthetic HTTP proof/receipt bundle design
**Update rule:** update this map in every implementation phase when a route owner, runtime boundary, source root, generated artifact, test seam, permanent record, or phase status changes. This is a navigation/evidence aid; current source and the [complete launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md) remain authoritative.

---

## 1. What is live, local-only, and planned

| Surface | Current truth | Authority / next owner |
|---|---|---|
| `runtime/` | The only published GitHub Pages document root. It is a static catalogue/cart-review site with disabled checkout and a zero-record dashboard shell. It makes no `/api/v1/` call. | Preserve until L6/L8 replace only approved disabled surfaces through the composed application. |
| `archive-extras/backend/src/{app.ts,composition.ts}` + `src/adapters/{node,worker}.ts` | L1’s one Hono composition root owns the P1 health route and the exact P3–P6 route table. The default Node/Worker adapters inject no business capability: health remains safe, known P3–P6 routes are generic unavailable, and unknown/P7/P8 paths are not found. | Only tests may inject a complete synthetic capability bundle. L2 owns real binding/configuration work. |
| P3–P8 source | P3–P6 can be composed only as complete local/synthetic Fetch bundles; P7/P8 stay unactivated with empty manifests. None imply a listener, deployment, business record, payment, provider call, or staff workspace. | L2–L8 own production adapters/features/UI after their gates. |
| Cloud/provider/database/storage | No account, binding, credential, public write, customer data, payment, or deployment action has occurred. | P0b/L10 only after code readiness and separate owner authorization. |

---

## 2. Top-level layout

| Path | Contents and role | Change boundary |
|---|---|---|
| `runtime/` | Public static storefront assets and Pages-only HTML. | Do not wire to APIs, create a fake checkout, or make the dashboard staff software outside the owning L6/L8 work. |
| `.github/workflows/` | Current GitHub Pages/static and repository CI workflows. | Pages is not the backend deployment path. |
| `archive-extras/backend/` | TypeScript/Hono backend source, local synthetic tests, migrations, and scoped runbooks. | All application authority changes begin here and require phase tests. |
| `archive-extras/documentation/` | Current plan, architecture/policy/deployment guidance, this map, and backend contract/ledger. | Record source truth and owner gates; never store secrets or private account evidence. |
| `archive-extras/development/` | Project verification script, static/document guards, permanent audit/log/changelog/roadmap records, and temporary phase checklists. | `working-docs/thinking/` is temporary only and must be deleted after a verified/pushed phase. |
| `archive-extras/pre-edit-snapshots/`, `source-reference/`, `version-snapshots/` | Historical/provenance material. | Evidence only; it cannot override current runtime/source/plan. |

---

## 3. Backend source map

### 3.1 Foundation and shared cross-cutting code

| Path | Responsibility | Current boundary |
|---|---|---|
| `src/app.ts` | P1 Hono health application, request ID, no-store response/error envelope. | It still contains no business handler. |
| `src/composition.ts` | The one L1 Hono Fetch composition root, typed injected capabilities, complete-bundle checks, host-aware dispatch, unavailable/not-found envelopes. | No globals, real bindings, static serving, provider transport, or browser UI. |
| `src/adapters/node.ts`, `src/adapters/worker.ts` | Fetch-only Node/Worker adapters that call the composition root. | The default adapters provide no business capability, so business paths fail closed. |
| `src/adapters/worker-production.ts` | L2 injected Hyperdrive/`pg`, private-R2, Turnstile Siteverify, and static-assets adapter factories. | Unmounted and fake-tested only; no binding is supplied to the default Worker, no real request is sent, and no static asset is served. |
| `src/config.ts` | Narrow local/test P1 fail-closed configuration. | It remains the default Node/Worker foundation input. |
| `src/worker-configuration.ts` | L2 explicit non-secret future one-Worker configuration/binding contract, disabled-mode guard, and synthetic test source. | Not imported by the default Worker; every feature mode and privileged binding is still rejected pending later complete adapters/P0b. |
| `src/routes.ts` | Canonical P1/P3–P8 route manifests and scope assertions. | P4/P5 analytics are now distinct `analytics/workflows` and `analytics/orders`. |
| `src/errors.ts`, `request-id.ts`, `validation.ts`, `http-host.ts`, `timestamp.ts` | Safe error, correlation ID, strict input, exact host, and calendar primitives. | Reuse; do not duplicate authority checks. |
| `src/database-boundary.ts`, `src/persistence/` | Future database boundary, migrations, and idempotency rules. | Local PGlite exists in tests only; L2 owns real adapter contracts. |

### 3.2 Protected security boundary

| Path | Responsibility | Current boundary |
|---|---|---|
| `src/security/admin-security.ts` | Exact admin-host, Access assertion, approved-email, Origin/Fetch-Metadata/CSRF validation. | Uses injected/local verifier in tests; no Access application or live identity. |
| `src/security/admin-shell.ts` | Shared protected Hono shell, headers, safe logging, P3 bootstrap. | P3 and later admin seams reuse it; do not create a second admin pipeline. |
| `src/security/admin-logging.ts` | Safe request-log projection/redaction plus bounded opaque audit records and an injected structured-sink seam. | No real log provider/sink is configured; only fake sink tests exist. |

### 3.3 Workflow seams

| Area | Source / adapters | Current route state |
|---|---|---|
| P4 Custom calls/mobile list | `workflows/p4-*`, `adapters/p4-*` | Public synthetic writes and protected workflow reads/mutations are separate test seams. |
| P5 quotes/orders + L3 catalogue + L4 internal codes | `workflows/p5-*`, `workflows/l3-catalog.ts`, `adapters/p5-*` | L3 candidate catalogue and generalized synthetic COD/InstaPay transaction; L4 inserts an internal immutable transfer code and offers explicitly injected initial receipt claims/instructions. Only the complete §3.10 synthetic proof option exposes an explicit HTTP continuation; without it receipts remain code/capability-free. Card disabled. P5 owns `/api/v1/admin/analytics/orders`. |
| P6 private InstaPay proof | `workflows/p6-*`, `adapters/p6-*` | Library submission/private store and protected review/read seams; §3.10 adds one optional synthetic multipart seam paired with the original P5 receipt. No public read/lookup/code-search or default activation. |
| P7 Paymob | `workflows/p7-*` | Fixture/provider-contract code only; P7 public/provider manifests are empty. |
| P8 workspace/public-flow contracts | `workspace/p8-*` | Request/rendering model with injected transport only; no runtime client/mount. Its Analytics view has `order_analytics` and `workflow_analytics` reads. |

### 3.4 Current L1 route authority

`src/routes.ts` exports `APPLICATION_ROUTE_AUTHORITY`: the composition root rejects overlapping literal/parameter templates before handler construction. Host values are still injected local/test configuration, not deployment bindings. Foundation health is intentionally host-agnostic; public P4/P5 routes require their exact configured public host; P3/P4/P5/P6 admin routes require the exact configured admin host.

| Host/path family | Default Worker with no business dependencies | Complete synthetic composition owner | Boundary |
|---|---|---|---|
| `GET /api/v1/health` | `200` P1 health, no business data | `src/app.ts` | One safe foundation owner. |
| `POST /api/v1/public/consultations`, `/newsletter-subscribers` | `503 service_unavailable` | P4 public handler | Exact public host/origin; P4 public plus protected halves must be injected together. |
| `POST /api/v1/public/checkout/quote`, `/orders` | `503 service_unavailable` | P5 public handler | Exact public host/origin; injected L3 factory supports COD/InstaPay only; card disabled. |
| `/api/v1/admin/bootstrap` | `503 service_unavailable` | P3 protected shell | Exact admin host plus verified assertion. |
| `/api/v1/admin/consultations*`, `/subscribers*`, `/analytics/workflows` | `503 service_unavailable` | P4 protected handler | Exact admin host plus P3 security boundary. |
| `/api/v1/admin/orders*`, `/customers*`, `/analytics/orders` | `503 service_unavailable` | P5 protected handler | Exact admin host plus P3 security boundary. |
| `/api/v1/admin/instapay/attempts/*` | `503 service_unavailable` | P6 protected handler | Exact admin host plus P3 security boundary. |
| `POST /api/v1/public/orders/:publicReference/instapay-proof` | `503 service_unavailable` | P5 public owner delegates to P6 public handler | Only complete synthetic receipt/proof option + same protected P6 workflow; exact host/origin, bounded multipart, rate interface, fresh Turnstile, HMAC/reference/key. |
| `/api/v1/webhooks/paymob`, P7/P8 manifests, wrong method/path | `404 not_found` | None | P7/P8 remain intentionally unactivated; no provider/internal/browser route was added. |

---

### 3.5 L2 dependency and configuration authority matrix — configuration chunk complete

This matrix is the required L2 design authority. The first L2 chunk now implements the explicit disabled configuration/binding interface in `src/worker-configuration.ts`; it records **interfaces and binding names only**, not a deployed `wrangler` manifest, provider account, hostname, email, secret, bucket, database, or customer record. Every value marked P0b remains absent from Git and must be documented as owner evidence before a connected runtime can be activated. L1's default Worker continues to use only `FoundationConfig` and injects no business capability.

| Concern | L2 typed configuration / binding contract to add | Runtime implementation boundary | P0b owner/evidence required before enablement | Current permitted state |
|---|---|---|---|---|
| Environment and fail-closed modes | `src/worker-configuration.ts` now supplies the separate typed Worker schema for `test`, `development`, and `production`, exact `100000` piastres, distinct public/admin/Turnstile authority, catalog version, P3 Access configuration, and disabled feature modes. Its one construction seam rejects absent/malformed/mixed-environment/wrong-host input, including synthetic/live host or Access-endpoint mixing, and any privileged binding while modes are disabled. | `src/config.ts` P1 `FoundationConfig` remains the default health/unavailable input. The L2 schema reads no ambient globals and is not imported by the default Worker. Complete enabled-mode dependencies are still later adapter work. | Owner-selected launch environment plus reviewed catalog/version and fee. | No production source value, `wrangler` file, or activation exists. |
| Exact public/admin authority | Require non-empty lower-case DNS public/admin hosts, reject equality, and reuse `normalizeExpectedDnsHost` / P3 exact-host checks. Require one catalog version and validated Turnstile hostname/actions; action names must remain distinct wherever P4/P5 require it. | Translate only validated fields into existing P3/P4/P5 configs; do not duplicate host, Access, Origin, or Turnstile decision logic. | Owner-controlled DNS/hostnames; reviewed production catalog/version; public policy/support approval. | Synthetic hosts remain test-only; no public/admin hostname is configured. |
| Cloudflare Access | Require non-secret issuer, audience, JWKS URL, bounded session limit, and exactly three approved email values only in a complete protected-admin bundle. Reuse `validateAdminSecurityConfig` and `createAccessAssertionVerifier`; no parallel identity flow. | Existing `jose` verifier continues to validate the `Cf-Access-Jwt-Assertion` header. Static-asset routing must not assume `ctx.access` reaches the Worker; retain header verification. | Three approved staff emails, Access OTP/session policy, issuer/AUD/JWKS, direct-origin denial, and offboarding/revocation rehearsal. | No Access application, actual identity, or email is configured. |
| Turnstile | A narrow Siteverify adapter now accepts an explicitly injected secret/bound fetch function, posts only secret plus token, bounds the token at 2,048 characters, fails closed for invalid/network/provider results, and exposes only `success`, `action`, and `hostname` to P4/P5. | It satisfies the existing injected `P4TurnstileVerifier`; P4/P5 do not read a secret or make provider calls. | Turnstile site/secret ownership plus abuse/body/rate policy and live hostname/action rehearsal. | Adapter is unmounted and fake-tested; no Siteverify request, widget, or secret exists. |
| PostgreSQL | Hyperdrive plus `pg` (node-postgres) is selected. `pg` 8.16.3 and types are pinned; the adapter accepts only a Hyperdrive `connectionString`, creates/ends a client per operation/transaction, and satisfies `FutureDatabaseAdapter`. | Worker request code must never import `src/persistence/migrations.ts`. Hyperdrive owns pooling; no client is retained globally. The Node migration runner remains a direct PostgreSQL migration-role command. | Database ownership/billing/recovery, separate application/migration roles, migration/backup/isolated restore evidence, RPO/RTO. | Adapter is unmounted and fake-tested; no binding, connection string, database, or migration execution exists. |
| Private proof storage | A dedicated adapter now maps one private R2 capability to only `put`, keyed `get`, and keyed `delete`, satisfying `P6PrivateObjectStore`; generated application keys stay opaque. No `list`, public URL, direct browser credential, or presign API belongs in the contract. | P6 workflow remains provider-neutral; malformed/missing object metadata fails closed as unavailable. | Bucket/retention/cost/backup ownership, private-proof risk decision, representative restore/read-authorisation test. | Adapter is unmounted and fake-tested; no bucket, binding, object, public URL, or upload route exists. |
| Static Worker assets | An injected asset handler now delegates `/api/*` to the one application handler and non-API requests to an asset `fetch` capability. One Worker serves assets and API. | The handler is unmounted: do not serve an asset or add a `wrangler` configuration in this chunk, and do not create a second Worker. Preserve the separate public runtime until later L6/L8 approval. | Frontend CSP/font decision, packaged-asset size/count/budget check, custom-host routing and browser/device rehearsal. | No asset binding, static serving, browser runtime wiring, or deployment exists. |
| Paymob | Keep `RF_PAYMOB_MODE=disabled`; P7 remains fixture-only until a separate complete provider dependency bundle and merchant evidence exist. | No provider transport, secret loader, intention call, callback mount, card field, or staff override may be added by L2. | Merchant onboarding, matched test/live credentials/integration IDs, official current callback/inquiry/recovery evidence and rehearsal. | Disabled; no account or provider request. |
| Logging | Existing request projection now shares a bounded opaque audit-record constructor and injected structured-sink seam, with fake-sink redaction tests. The record union cannot carry headers, cookies, assertions, email/mobile/address, proof bytes/URL, tokens, raw provider bodies, connection strings, or secret values. | No third-party log binding or account is selected in L2; do not add a sink outside the explicit seam. | Owner-selected operational log retention/access/incident policy before connected launch. | No real log provider/sink is configured. |

#### Official dependency sources read for this matrix (historical cutoff: 2026-11-29)

- Cloudflare Workers runtime bindings, commit [`13ae31af`](https://github.com/cloudflare/cloudflare-docs/commit/13ae31af3b1f108c06b1abb158586343866819d2), 2026-04-23: bindings are per-Worker capabilities exposed on `env`; create binding-derived clients per request rather than retaining them globally.
- Cloudflare Workers environment variables, same official historical source: plain variables are not encrypted and secrets must use the provider secret facility; environment-specific `vars` are non-inheritable.
- Cloudflare Hyperdrive/node-postgres, commit [`d324ae29`](https://github.com/cloudflare/cloudflare-docs/commit/d324ae292d0bd02b96bb3e13ab8c4987c5098008), 2026-11-10: `pg` 8.16.3+ is the recommended JS/TS driver; Node compatibility and a Hyperdrive binding are required; a new client uses `env.HYPERDRIVE.connectionString` for each request while Hyperdrive maintains the underlying pool.
- Cloudflare R2 Workers API, commit [`11cfca1b`](https://github.com/cloudflare/cloudflare-docs/commit/11cfca1bdadc6bf428ce9827ee3827682c7a5ed9), 2026-11-04: an R2 bucket is a Worker binding; `put`/`get`/`delete` are available and R2 writes/deletes are strongly consistent. The application contract deliberately excludes `list` and public delivery.
- Cloudflare Turnstile Siteverify, commit [`a7f641ee`](https://github.com/cloudflare/cloudflare-docs/commit/a7f641ee38c065133c3fa12182810a5b1df348d6), 2026-11-16: server-side Siteverify is mandatory; tokens expire after five minutes and are intended for single use; request requires secret and response (with optional remote IP/idempotency key).
- Cloudflare Workers/Access, commit [`4b000266`](https://github.com/cloudflare/cloudflare-docs/commit/4b0002669349ae5e65811bf900bb60e33729b7aa), 2026-11-02: Access protects Worker/host traffic before the Worker runs; use hostname-based Access for a specific admin hostname. `ctx.access` is unavailable in the user Worker behind static-assets internal routing, so the existing signed assertion verification remains necessary.
- Cloudflare Workers static-assets binding, commit [`f60ffc92`](https://github.com/cloudflare/cloudflare-docs/commit/f60ffc927ddfcf8223528b2236b29b5abfcdbd25), 2026-11-12: one asset collection per Worker; an optional `ASSETS` binding provides `fetch`; `run_worker_first` can select `/api/*` so API handling precedes asset fallback.

These references were read from the official `cloudflare/cloudflare-docs` source at the listed commit date. They are dependency-design evidence, not permission to provision Cloudflare resources or deploy.

---

### 3.6 L3 catalogue/order authority and gap matrix — pre-implementation baseline

This matrix records the L3 source truth after rereading the phase card, data model, P2/P5/P6/P7 code and runbooks, current runtime catalogue/display assets, L2 interfaces, contracts, and owner ledger. It authorizes local/synthetic code and **does not** turn the runtime catalogue into server authority, approve a production price list, mount a checkout, issue a customer order, or enable payment.

| Concern | Current source truth | L3 authority / implementation boundary | Deliberately deferred |
|---|---|---|---|
| Public display catalogue | `runtime/assets/product-catalog.js` visibly lists 7 products and 11 selectable price variants: `right-sofa:standard`, `flick:standard`, `right-bed:full/queen/king`, `couchy:180cm/200cm`, `ety:standard`, `drobe-3:160cm/180cm`, and `tri:standard`. Its `p` values are display data in Egyptian pounds; the static runtime makes no API call. | Create a server-readable, versioned L3 catalogue candidate with every current identifier/label/price converted to integer piastres and a generated display projection. The source will be the server/test authority only after later validated composition; browser data is never trusted. | P0b owner review/approval of the actual production catalogue/version/prices, final production display/assets, and runtime checkout wiring. |
| Existing P5 catalogue/order seam | `P5CatalogConfig` is injected and currently synthetic (2 products, 4 variants). P5 validates server lines, one exact `100000` fee, opaque quote tokens, idempotency, and immutable snapshots. L3 now generalizes creation to synthetic COD/InstaPay; card rejects before persistence. | Reuse `P5CatalogConfig`, integer quote math, P2 transaction/idempotency rules, customer/contact snapshots, and the P3/P4 Turnstile interface. Do not copy public runtime pricing into a browser request. | A mounted public quote/order route, client quote-token signing, production configuration, or any real record. |
| Orders/payment attempts | P2 schema already has immutable `orders`, append-only `order_lines/events/audit`, `payment_attempts`, and `0006` enforces exactly one attempt per order. Allowed state families exist for COD, InstaPay, and card. P6 only seeds a synthetic pre-existing InstaPay attempt; P7 persists card attempts internally before an injected provider operation. | The L3 `P5OrderRepository.createOrder` factory now makes one transaction that writes order, lines, exactly one method-specific initial attempt, idempotency response, event, and audit. Initial states: COD `pay_on_delivery`; InstaPay `awaiting_proof` without paid claim; card is disabled and must reject before persistence until L7/P0b. | L4 transfer-note code generation, proof capability, public receipt upload, and staff reconciliation; L7 provider transport/intention/callback; payment activation. |
| Migration/data constraints | `0001`–`0006` are checked forward-only history; Worker request source must not import the Node migration runner. Current `manual_reference` is unique but lacks the final L4 code format/index semantics. | Add a new migration only if a newly required invariant cannot be safely expressed in existing schema. Never edit old files. No L3 schema change is needed: existing state families and unique-attempt constraint suffice. | Any direct PostgreSQL migration, Hyperdrive connection, backup/restore, or P0b database evidence. |
| Route/composition boundary | L1 knows P5 public/admin manifests but its default adapters pass no P5 capability, producing generic unavailable. `runtime/` has no `/api/v1/` reference. | Keep new L3 catalogue/factory source unmounted and injectable. Default Worker health/unavailable behavior, static runtime isolation, and P7/P8 unknown routes remain unchanged. | Worker deployment configuration, static asset serving, browser UI, public writes, or a second Worker. |
| Owner/P0b gates | Owner approval fixes the delivery fee at EGP 1,000, but exact launch catalogue/version, public/payment operations, database/storage, hosts, Access, Turnstile, InstaPay recipient/code rehearsal, and Paymob merchant evidence remain P0b. DEC-09 does not block checkout but blocks P4 public collection reactivation. | Represent the fixed fee as exact integer authority and preserve all disabled payment modes in L2 configuration. Record only synthetic/candidate catalogue data in Git. | Names, emails, hostnames, IPA/QR, credentials, provider/account actions, customer data, and deployment. |

**First L3 chunk (verified before factory edits):** introduce only the server-readable seven-product/eleven-variant candidate and a generated non-authoritative display projection; prove exact variant coverage, integer-piastre conversion, fixed delivery fee, deterministic projection, unknown SKU rejection through existing P5 validation, and that neither default Worker nor static runtime becomes wired. The focused catalogue checks passed before changing P5 creation.

**Second L3 chunk (implemented, local/test only):** `P5OrderRepository.createOrder` replaces `createCodOrder`; `p5-public.ts` and the injected composition shape contract use that one method. `P5WorkflowConfigInput.cardPaymentMode` must explicitly be `disabled`; missing/test/live/enabled values reject. COD starts `pay_on_delivery`; InstaPay starts `awaiting_proof`, with no transfer code/proof capability until L4. Card rejects before idempotency/transaction work, even with a malformed injected configuration. Public receipts contain only reference/status/payment state; replay is an internal flag mapped to HTTP 200 rather than a second record. Existing quote/cart/version/expiry, host/origin/Turnstile, normalization, immutable snapshots, and no-lookup protections are retained.

**L3 evidence:** `test/l3-catalog.test.ts` exhaustively asserts every identifier/label/price, fee, display copy/projection, quote totals, and unknown SKU rejection. `test/l3-order-factory.test.ts` checks method receipts, exact attempt/line/order totals, same-key concurrency, changed-method conflicts, forged browser money/version, disabled card/configuration, and rollback on duplicate second-line and late audit faults. `test/source-boundary.test.ts` additionally guards against runtime catalogue imports/ambient inputs or silently composing the candidate. Historical migrations are unchanged. PGlite concurrency evidence is local only, not real PostgreSQL load/rehearsal evidence.

---

### 3.7 L4 manual-transfer authority/gap matrix — first chunk implemented

L4 owns transfer-note code generation; this first chunk implements internal allocation only, not the complete manual workflow.

L3 local/remote equality was rechecked at `f9e63c1`; required rules, plan §§6.1–6.4/L4, P2/P5/P6/P8 source/tests/runbooks, owner decisions, runtime checkout/source guards and phase records were reread. This matrix authorizes only local/synthetic code, not a public transfer option or an operational record.

| Concern | Existing authority / verified gap | First chunk / later owner |
|---|---|---|
| Code generation | Before this chunk P5 inserted null `manual_reference`; P6 fixtures seeded a code manually. Now `workflows/l4-transfer-code.ts` owns code generation/insertion in P5's existing transaction. | Implemented one Web Crypto generator with a conservative fixture-only `RF-` + 12-symbol unambiguous base32 format (60 random bits). DEC-11 must approve/rehearse the final production format; no production recipient/configuration is supplied. |
| Atomic uniqueness | `0001` already makes `manual_reference` unique; `0006` allows one attempt per order. P5 owns the creation transaction and idempotency. | `insertL4InstapayAttempt` inserts a code in that same transaction using targeted `ON CONFLICT (manual_reference) DO NOTHING RETURNING id`, retry at most five candidates. Do not catch a PostgreSQL uniqueness error inside an aborted transaction or suppress unrelated constraint errors. Replays do not allocate another code. |
| Immutable binding | The pre-chunk `0002`/`0006` guards freeze payment method and legal states but did not freeze `manual_reference`; `0007` now prevents reassignment by UPDATE. | Implemented justified forward-only `0007` freezes the reference on UPDATE (including clearing or late assignment; attempt/order identity is also frozen). Existing history `0001`–`0006` stays byte-identical; no data backfill/format constraint on historical fixtures or production migration is authorized. |
| Receipts and leakage | Default/HTTP P5 receipts expose only order reference/status/payment state, never attempt IDs or manual references. Protected P5/customer/analytics projections do not select manual reference. §3.8 now adds an explicitly injected library-only continuation. | Preserve those projections and generic errors/audit payloads in this chunk; code remains internal. Later L4 chunk must add the minimal original-receipt transfer instructions/total/capability and protected review projection together with their controls. No public code lookup or URL/log/storage exposure. |
| Proof/capability | P6 already owns HMAC/version/expiry/reservation/private put/finalize/reconciliation; it is library-only and starts from seeded attempts. | Reuse, do not replace. Multipart body limits/host/origin/Turnstile/rate gate, code-bound receipt issuance, queue/search/detail and P8 models remain later L4 chunks. No upload route or new route owner now. |
| Recovery/policy gates | DEC-01 reissue/replacement and DEC-02 proof-risk policy are unresolved; DEC-11 requires real note/search rehearsal. | Keep recovery/reissue/public upload/production recipient features unavailable; no second-proof or self-service recovery promise. Structural image checks are not codec decoding/malware scanning. P0b still blocks every account/provider/payment/deployment action. |

**First chunk proof (`test/l4-transfer-code.test.ts` and forward-upgrade coverage in `test/migration-and-recovery.test.ts`):** deterministic entropy/alphabet mapping and generator failures; collision retry then success; five-collision rollback of all new records/idempotency; non-reference constraints fail immediately; same-key replay does not regenerate, concurrent creation stays unique; code never appears in existing public/protected unrelated/analytics/customer/error/audit projections; forward migration freezes binding while legal capability/state updates remain possible. Deliberately mutate authority/retry/rollback/binding guards; restore exactly, manually trace transaction/receipt boundaries, run central verification, record/push this chunk before starting the next one.

**Reuse/reference decision:** retain native Web Crypto, existing P5/P2 SQL transaction/idempotency and P6 proof primitives; add no dependency. PostgreSQL's official INSERT reference (`postgres/postgres`, `REL_17_STABLE`, `doc/src/sgml/ref/insert.sgml`, blob `d73ff3d51f7cddb8f63a6664a0b8c8fa68836d61`, read through GitHub API) confirms targeted unique-index inference and `DO NOTHING` semantics. The unique index, not a preflight SELECT/randomness claim, arbitrates collisions. PGlite proves local SQL behavior only; real PostgreSQL concurrency/load remains a later operational gate.

---

### 3.8 L4 chunk 2 — receipt/capability authority and replay design (implemented)

The current branch/remote match `0713ac7`; rules, L4/§§6.1–6.4, DEC-01/02/03/11, P5 transaction/replay/receipt, P6 HMAC/prepare/reserve/reconcile/review, P8/default/source guards and permanent records were reread before this design. L4 is still incomplete; no new HTTP path or runtime configuration is authorized.

| Concern | Reused authority / discovered gap | Bounded implementation and proof |
|---|---|---|
| Opt-in receipt | P5 library returns only reference/status/state; its public handler explicitly projects these fields. | Add an explicitly injected `L4InstapayReceiptService` option only to the P5 repository. Without injection nothing changes. Even when injected, the existing HTTP projection must omit the internal continuation until the full upload/abuse workflow owns activation. COD/card never receive it. |
| Safe instructions | No owner recipient/wording exists; DEC-03/11 block customer instructions/real format. Reading current mutable configuration on retry would change the original receipt. | Strict synthetic-mode/test-domain instruction abstraction only, no QR or URLs. New forward-only `0008` snapshots public version/label/address alongside attempt metadata and freezes the snapshot; no historical backfill. Return only code, exact authoritative total/EGP, snapshot and bounded upload capability in the library continuation. |
| Initial claims | P6 `prepareCapability` increments the version in its own transaction; it must not be called inside P5 creation or on an exact retry. | Initialize version 1/expiry/snapshot by compare-and-set only for a fresh attempt inside the existing P5 transaction; reuse P6 HMAC `issue` for signing before commit. Signing failure rolls everything back. Persist claims only, never the raw token. |
| Exact retry, not renewal | Idempotency validates normalized fingerprint and replay TTL before returning the original order reference. | Reconstruct the same token from persisted claims/snapshot only while version 1, unconsumed, both attempt/order awaiting proof and expiry strictly future. No writes/extended lifetime on retry. Missing/expired/consumed/changed-state/legacy claims return only `support_required`, not a new token, code, amount or renewed instructions. This is a fail-closed replay result, not a status lookup or replacement capability. |
| P6 handoff/reissue | P6 reserve/put/finalize already consumes the version atomically and ends awaiting manual check. Its legacy library issuer can increment versions. | Block that legacy prepare path for receipt-managed attempts using the snapshot marker. Test the actual generated capability through P6 reserve/upload and deny reissue/replacement, including after interrupted reservation recovery. DEC-01 remains unresolved. |
| Scope and evidence | P8/runtime have no real upload transport; no production recipient, route, infrastructure or key is configured. | Focused configuration/atomicity/stable retry/config drift/expiry/consumption/concurrency/serialization/no-secret-persistence tests; deliberate mutations; migration history/upgrade; manual SQL/receipt review and central verification before commit/push. Multipart/public receipt projection/protected queue/search/detail/P8/full storyboard remain later L4 chunks, not L5. |

**Implemented evidence:** `workflows/l4-instapay-receipt.ts`, the optional `P5RepositoryOptions.instapayReceipts` path and `0008_l4_manual_instructions_snapshot.sql` implement this table. `test/l4-instapay-receipt.test.ts` covers strict synthetic config/defensive copies, binding/one-time initialization, exact total/code/claims, instruction drift and concurrent replay, no raw-token persistence, exact expiry/fingerprint/TTL conflicts, actual P6 once-only upload, signer-failure rollback, explicit HTTP omission/default gating, and interrupted-store support-only recovery. Migration tests preserve old references and NULL snapshots; source guards prohibit silent HTTP/default activation and legacy reissue/transport/secrets in the new module.

**Replay clarification:** §6.1's identical safe result is preserved for eligible in-window, still-live initial claims. After claims expire or are consumed, returning a replacement would violate DEC-01; the library instead returns a non-sensitive support-required continuation. No elapsed/consumed response claims paid or exposes current staff state. Signing-key retention for the original capability lifetime and production recipient/risk policy remain later operational gates; this chunk cannot configure them.

**Reuse decision:** use the existing P5/P2 transaction/idempotency, strict Zod/plain-text validation, and P6 SHA-256 HMAC byte format. No new signer, token format, upload algorithm, secret lookup, dependency, provider/network operation, handler or composition root.

---

### 3.9 L4 chunk 3 — proof-submission retry prerequisite (implemented, local/test only)

Local/remote `a1fbf87` and the required rules/plan/map/P5/P6/route/composition/source/test/owner evidence were reread. This matrix was recorded before source edits and reconciled with the verified implementation afterward. The contract's proof-upload endpoint requires `Idempotency-Key`, reference/capability binding and interrupted-object verification/finalization. Before this chunk the library consumed the capability then rejected **all** retries as used. Exposing the planned HTTP bundle before fixing this dependency would violate the contract. This chunk is therefore deliberately smaller than the public-route bundle: implement and verify library-level idempotent proof submission first; **no parser, route, HTTP continuation projection or default activation is added**.

| Concern | Existing authority / gap | Bounded change and proof |
|---|---|---|
| Request identity | P6 already verified HMAC/expiry and validated one image; it lacked a reference-bound upload idempotency context. | Optional library context binds the expected public reference and bounded high-entropy key. Existing no-context callers retain one-shot behavior. Invalid/wrong/expired capabilities still fail before any replay. |
| Atomic reservation | P2 already owns append-only scope/route/key/fingerprint/TTL response claims. P6 owns version consume/reservation/evidence in one transaction. | Reuse P2 in that **same** reservation transaction under an internal proof-submission namespace. Persist only safe claims/image metadata fingerprint and opaque proof ID; never raw capability/bytes/filename/code. Same key with other content/claims or an expired replay window fails closed. New keys never bypass one-use capability state. No migration/dependency is needed. |
| Accepted retry | Accepted proof metadata is immutable; before this chunk every retry tried to reserve again and failed. | Exact accepted retry returns only the original awaiting-manual-check acknowledgment, no new put/read/delete, version change, record, paid claim or live staff status. |
| Interrupted/in-flight retry | Blindly repeating private put would overwrite an existing object; immediately abandoning a missing object could race the first still-running put. | Exact reserved retry never puts or purges. If the known private object exists and matches all saved metadata, use the existing finalizer. If missing/unavailable/corrupt, fail without abandoning/replacing it; only the existing bounded reconciler owns cleanup. Abandoned reservations remain support-only, with no new capability or replacement. |
| Scope/manual proof | Multipart/host/origin/Turnstile/rate/public projection remain absent. DEC-01/02/03/11/P0b remain unresolved. | Tests cover fresh/accepted/overlapping in-flight retry, object recovery, exact binding/metadata/key conflicts, expiry, rollback and non-leakage. Deliberate mutations/manual path review and central verification precede push. Return to the complete gated public bundle only after this prerequisite is pushed; full L4/protected search/P8/storyboard remain open. |

**Reuse decision:** extend P6's existing reserve → private put → verify/finalize rather than duplicate upload logic; reuse P2 `claimIdempotency`, existing strict key validation and P6 checksum/image/HMAC primitives. No new signer, schema, store, external package or infrastructure action is required for this local transaction rule. The previously researched official PostgreSQL `ON CONFLICT` rule (§3.7) and existing P2 transaction/idempotency authority are reused, not copied. Bounded multipart parser/library selection remains a required research/design step of the next public-bundle chunk, not implemented here.

**Chunk 3 evidence:** `test/p6-submission.test.ts` adds eight cases; the existing `l4-instapay-receipt.test.ts` managed-initial-claims case now exercises exact upload replay without renewal. Focused P6/receipt/submission suite: 20/20. Central verifier: 91/91 backend tests, TypeScript/build, audit 0, plus static/docs/JavaScript checks. Eleven deliberate source mutations produced the intended failures (all eight new cases and managed receipt handoff), followed by byte-exact source restoration. Documentation guards now expect contract v1.8, preserve the public-route gap and assert this library-only retry boundary (12/12); three deliberate document mutations also failed/restored. Manually traced first/new-key/accepted/reserved/corrupt/unavailable/expired/abandoned paths and checked safe persistence/response boundaries. The overlap proof pauses the first private put **after** its reservation commits; it is not simultaneous multi-connection PostgreSQL contention, a real provider visibility test, a browser or a production rehearsal. No UI changed; browser/live deployment testing is not claimed.

---

### 3.10 L4 chunk 4 — complete injected synthetic HTTP proof/receipt bundle (implemented, local/test only)

Required rules/plan §§6.2–6.4/L4, map/current records and P2/P5/P6/default/route/composition/source/test/owner evidence were reread; branch/remote equality is `531f287`. This is local/test-only code. The existing static runtime, default Worker and disabled L2 modes must stay unchanged. Whole L4 remains open; the user's requested full-project audit plan/map and part-by-part audit follow implementation completion, not this intermediate chunk.

| Boundary | Exact design / reused authority | Proof / deferred gate |
|---|---|---|
| One opt-in bundle | Add optional `P5PublicHandlerDependencies.instapayProof` with literal synthetic mode, existing P6 workflow and required injected rate limiter. P5 must have the explicitly injected synthetic receipt service; absence/malformed dependencies rejects construction. Composition additionally requires the same workflow in a complete protected P6 bundle; missing/mismatched protection makes the **whole P5 bundle** unavailable, not a partially exposed continuation. Existing P5 without this option still omits continuations. | Runtime shape and missing/disabled/wrong-mode/rate/store/admin-pair tests. Shared injected signer/database/store remain caller-owned; no ambient/provider defaults. |
| Route ownership | One `POST /api/v1/public/orders/:publicReference/instapay-proof` in P6 public manifest; central authority delegates it to **p5-public**, because original receipt and upload must mount as one bundle. P6 handler owns parsing/security; P5 only delegates. Default known path returns generic503; wrong methods/public reads/lookups remain404. | Exact manifest/collision/default/host tests, no independent public mount in default Worker. Protected P6 owner unchanged. |
| Admission/abuse | Exact configured HTTPS URL/Host + Origin, no query credentials, bounded valid reference/key and multipart headers before parsing. Required limiter `consume({action: instapay_proof, requestId})` runs before reading bytes; denied returns429, unavailable503. It receives no capability/proof/body/reference/IP guess. Fresh verifier checks exact `instapay_proof` action and configured hostname **on every upload/replay**. | Injected limiter is an interface, not a production rate policy/identity adapter. Fail-closed rate/Turnstile/Host/Origin/key tests; no real provider/network call. |
| Multipart authority | Reuse pinned `@remix-run/multipart-parser`1.1.3 stable Web-stream/low-level parser; no custom boundary parser or Node-only busboy. Exactly three parts: file `proof`, text `capability`≤4096 ASCII, text `turnstile_token`≤2048 ASCII; reject extras/duplicates/missing/typed-as-file text. P6 owns the exported2MiB file limit,4096 axis/12m pixels. Parser max3 parts,1024-byte part headers,2MiB part, aggregate/file/text bounds. Coalesce transport fragments into fresh16KiB parser blocks (never overwrite retained memory); raw one-byte fragments must not create millions of retained parser objects. Count **all raw bytes** (including preamble/epilogue)≤file limit+16KiB, validate declared length syntax/range/actual equality, cancel/release on error. Consume through EOF and `finish()` **before** calling workflow, so malformed final framing never reserves/puts. Ignore filename/declared MIME for image authority; never persist/log them. | Native `Request.formData()` was considered but does not expose part/header limits; old `@mjackson/multipart-parser`0.10.1 and Node-only parsers were compared. Maintained package supports explicit limits, EOF validation and Web APIs; exact npm tarball/types/source inspected. Test boundary splitting/truncation/headers/part count/overhead/lying length/cancel/file/image cases. P6 structural framing is not decoding/malware scanning. |
| Domain and response | Reuse reference-bound P6 HMAC and chunk3 idempotent reserve→put→verify/finalize. No direct store access in HTTP handlers. Return only reference + `payment_state: awaiting_manual_check`; failures are generic/no-store/nosniff/no-referrer with safe request ID and no capability/reference/code/object detail. No receipt upload says paid. | Exact retry/conflict/interruption tests reuse chunk3 authority. DEC-01/02/03/11/P0b remain separate, no reissue/replacement/self-service recovery. |
| Original receipt | Explicit snake-case allowlist for the existing optional library continuation, only when the full synthetic proof option is validated. Include original code/total/EGP/instruction snapshot/capability+expiry; support-only variant has no details. Never spread a library object, put a token in a URL, or expose through public lookup/admin/general errors. | Default/COD/card/managed replay/expiry/no-leak tests, source guards updated narrowly. Later P8 models, protected queue/exact-code/state search/detail and whole fake storyboard remain L4 work. |

**Reuse research (2026-11-29):** npm metadata/tarballs `https://registry.npmjs.org/@remix-run/multipart-parser/1.1.3` and `https://registry.npmjs.org/@mjackson/multipart-parser/latest`; maintained source/docs `https://github.com/remix-run/remix/tree/main/packages/multipart-parser`. The selected package is MIT, ESM, side-effect-free; one `@remix-run/headers` transitive dependency. Stable API `MultipartParser.write()` + `finish()` exposes exactly the required bounded primitives; use its normal Web entrypoint, not `/node` or unstable `/future`. Pin lockfile and run audit/type/build/tests. No copied third-party source or new attribution file; no infrastructure action.

**Chunk4 implemented evidence:** `p6-public.ts` and shared `public-http.ts`, gated P5 allowlist/delegation/presence predicate, central route/protected-workflow pairing and generic response headers, shared exact-host port/credential hardening, one exported P6 byte bound and pinned parser/lockfile. `test/l4-public-proof.test.ts` adds nine cases; focused receipt/submission/HTTP/source25/25, docs13/13 and backend100/100/TS/build/audit0 passed. Sixteen source mutations cover all nine cases, protected workflow identity, EOF, safe projection/network boundaries, and parser block allocation/reuse; four documentation guard mutations failed/restored. Manual review corrected generic no-referrer, isolated a shape-valid mismatched protected workflow, and prevented retained-chunk amplification with fresh16KiB blocks and a multi-block one-byte-stream PNG fixture. No production memory/load, browser, Worker/R2 or PostgreSQL multi-connection evidence is claimed. Final post-coalescing central verification PASS:100/100 backend,57 static/project tests,13 documentation guards, TypeScript/build, audit0 and JavaScript checks; diff/secret review and current-branch push/equality close this chunk. No historical migration/default/runtime change. Protected review/P8/storyboard and whole L4 remain open.

---

## 4. Test and verification map

| Path | What it proves | Scope limit |
|---|---|---|
| `archive-extras/backend/test/*.test.ts` | Hono/Fetch contracts, local PGlite invariants, injection seams, host/CSRF boundaries, payment-state rules, source boundaries. | No real browser, provider, database, storage, Access, or deployment proof. |
| `archive-extras/backend/test/support/` | Synthetic database, signed Access assertion, Turnstile, quote, proof, and fixture helpers. | Test-only inputs; never business data or production configuration. |
| `archive-extras/development/tests/*.test.js` | Static runtime truthfulness, policy/UI source guards, plans/contracts/runbooks. | Source-level checks; no browser renderer or assistive-device proof. |
| `archive-extras/development/scripts/verify_project.py` | Central inventory, static tests, backend TypeScript/test/build/audit, and JavaScript parse verification. | Required before a phase exit; does not authorize launch. |
| `archive-extras/backend/package.json` | `check`, `test`, `build`, `audit`, and package-local `verify` commands. | Local only. |

---

## 5. Documentation and status records

| Path | Use it for |
|---|---|
| `COMPLETE_APPLICATION_LAUNCH_PLAN.md` | Current L0–L11 execution authority, phase gates, risks, traceability, and launch definition. |
| `backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md` | Target API/data/security contract plus explicit current-source boundary. |
| `backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md` | Non-secret owner decisions and open P0b evidence ledger. |
| `backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md` | Historical P1–P8 local evidence; see its L0 supersession note before relying on old phase numbering. |
| `backend/*_RUNBOOK.md` | Narrow local trace and deferred operational requirements for the named subsystem. |
| `development/working-docs/{AUDIT_AND_TODO,IMPLEMENTATION_LOG,CHANGELOG,NEXT_SESSIONS_ROADMAP}.md` | Current gaps, durable evidence, chronological change history, and the next permitted phase. |
| `development/working-docs/thinking/` | Mandatory temporary atomic checklist for active work. Delete it only after verification, permanent records, commit, push, and handoff. |

---

## 6. Generated and ignored material

- `archive-extras/backend/node_modules/` and `archive-extras/backend/dist/` are generated/ignored. Rebuild them through package scripts; never use them as source authority.
- `archive-extras/backend/.env` and `.env.*` are ignored. Only `.env.example` is versioned, and it must remain non-secret/fail-closed.
- Do not add production credentials, account records, customer data, payment evidence, provider screenshots, or private infrastructure details to Git or this map.

---

## 7. Current next step

**L4 chunk 4 implemented locally:** §3.10 completes the explicitly injected synthetic receipt/upload HTTP bundle; default Worker/runtime remain disabled. Next bounded chunk: fresh reread/map, then protected bounded review list/exact-code/payment-state search/detail using existing P3/P6 authority. P8 pending-review models and whole fake customer/staff storyboard remain L4 work; no L4 exit/L5 or operational/P0b activation is claimed.

**User-requested audit handoff:** after implementation is actually complete, prepare the full-project audit plan and complete repository/evidence map first, then review/audit part by part with the user. Do not start claiming whole-project audit completion from these chunk verifications. Continue maintaining this existing map rather than creating a competing map. Owner/provider/real PostgreSQL/browser/operations evidence remains explicitly separate.
