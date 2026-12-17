# RIGHT FURNITURE — Self-Contained Backend Delivery Plan

**Chunk38 scoped target override:** [Telegram plan](../TELEGRAM_NOTIFICATIONS_AND_RECEIPTS_PLAN.md) records the approved replacement of website-private receipt storage/viewing with bounded Telegram group forwarding, frontend-only image-content checking, dashboard metadata/manual payment actions and no durable image bytes. Older receipt validation/store/viewer/accepted-private-proof requirements below remain current SOURCE history, not the selected future target. Implement cohesive states/contracts/UI/tests, never fake accepted proof or bypass paid authority. No runtime or deployment change made; other business/auth/release gates retained.

**Version:** 3.3 — repository-first, final-launch-account execution plan

**Status:** P0a authorizes repository-local/test-only implementation. At the owner's direction, all P1–P8 code-only phases were completed and merged before beginning any P0b account, credential, Cloudflare, payment-provider, database, DNS, storage, or deployment task. A narrow P9 path permits a temporary noindex Cloudflare Pages **static** review host only after separate owner authorization; P0b remains the hard stop for operational activation, public writes, customer/staff data, payment, database/storage, provider wiring, and production launch.

**Companion contract:** [`RIGHT_FURNITURE_BACKEND_CONTRACT.md`](RIGHT_FURNITURE_BACKEND_CONTRACT.md) v1.4 is the precise target API/data/security contract. This plan supplies the historical P1–P8 repository-phase evidence. If the plan and contract conflict, stop; reconcile the documents and the owner decision before building. Neither document silently overrides an owner decision.

### L0 supersession note — 2026-11-29

[`../COMPLETE_APPLICATION_LAUNCH_PLAN.md`](../COMPLETE_APPLICATION_LAUNCH_PLAN.md) is the current execution roadmap for the still-unmounted application. This checklist records what prior P1–P8 local/synthetic seams proved; its old P9 numbering neither authorizes infrastructure nor means the seams form a composed deployable application. Current source and the L-plan’s L0–L11 gates control new work. In particular, P5 is COD-only today; P6 lacks checkout-issued unique-code/manual-order/code-search integration; P7 has no provider transport; P8 is not a runtime workspace; and the old shared P4/P5 analytics route is superseded by the separate named routes recorded in the contract.

**How to use this document:** Complete P0a before repository coding and P0b before any real-world activation. Then perform one numbered phase at a time. Before a phase, re-read the mandatory material named below; after it, collect the automated and manual evidence named below, deliberately break one new guard, update permanent records, and obtain the exit approval. A later phase may not compensate for a skipped earlier phase.

---

## 1. Current reality and non-negotiable boundary

1. `runtime/` is the only published static root. GitHub Pages copies only `runtime/.`; planning material is not public runtime code.
2. Checkout, Custom Furniture & Spaces, newsletter, local cart, and public dashboard values currently create **no migratable business records**. Checkout's EGP 1,000 display is a local preview only; it creates no order/payment. The Custom endpoint is empty and truthfully does not send data.
3. `runtime/dashboard.html` is a zero-record public staff-workspace shell. It is neither staff software nor authorization. The former Product/stock mock material is removed and must **never be adapted or revived**. The shell must never contain real customer, staff, order, proof, or payment data.
4. The owner has completed the documented P0a code-only authorization in [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md). P0b still prohibits operational infrastructure, public writes, real records, and payment/provider activation until its evidence and separate launch authorization exist. The only permitted exception, after the owner specifically authorizes it, is a noindex Cloudflare Pages static review host that serves the unconnected runtime artifact; it cannot activate any P0b-controlled flow.
5. The implementation must be simple, direct, secure, tested, and portable—not speculative infrastructure. Search/reuse existing suitable components first; add an abstraction, dependency, table, endpoint, or UI only when this plan/contract requires it.

### 1.1 Project reference manifest — exact material to re-read

| Path / source | Why it is mandatory |
|---|---|
| `archive-extras/development/working-docs/AGENT_RULES.md` | Production standard, temporary checklist, session-start, testing/mutation, security, documentation, and Git rules. |
| `archive-extras/development/working-docs/CHUNKING_MECHANISM.md` | Chunk-by-chunk preparation, individual recheck, cross-check, and final whole-work review. |
| `archive-extras/development/working-docs/CODE_ASSET_REUSE_MECHANISM.md` | Search/reuse/lowest-sufficient-complexity discipline before creating code/dependencies. |
| `archive-extras/development/working-docs/{AUDIT_AND_TODO,IMPLEMENTATION_LOG,CHANGELOG,NEXT_SESSIONS_ROADMAP,GUI_AND_BACKEND_READINESS_AUDIT}.md` | Active gaps, historical evidence, published state, superseded guidance, and current safe next action. |
| `runtime/index.html`, `runtime/checkout.html`, `runtime/dashboard.html` | Actual static checkout/local cart/Custom/newsletter/zero-record-workspace seams that must not be misrepresented or migrated as real records. |
| `runtime/assets/product-catalog.js`, product/gallery manifests, and current frontend tests | Reviewed catalog input/current browser assumptions and regression facts; not server/money authority. |
| `.github/workflows/pages.yml` | Proves `runtime/.` is the Pages public root and planning/docs are not deployed. |
| `archive-extras/development/tests/*.test.js` and `archive-extras/development/scripts/verify_project.py` | Existing behavioral and central-verification guards that future work must preserve/extend. |
| This checklist and `archive-extras/documentation/backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md` | The current phase/contract authority. Read the phase’s named contract sections before work. |
| Official-source ledger in §9 | Current provider/security facts; re-check implementation-day/provider-phase documentation rather than trusting this summary indefinitely. |

### 1.2 Scope that may be built after P0a (never activated before P0b)

- **Customers:** guest order request; COD, manual InstaPay, or Paymob-hosted card choice; Custom Furniture & Spaces call request; mobile-number newsletter submission.
- **Staff:** one shared protected workspace for orders, phone-keyed customers, Custom calls, subscriber search/CSV export, and small server-side analytics.
- **Explicit exclusions:** no stock, availability, reservation, restock, warehouse, carrier, supplier, procurement, catalog/product CRUD, customer accounts, staff roles/users UI, payment/delivery/secrets settings UI, custom password system, automatic messaging/campaigns, Redis, queues, microservices, or separate analytics platform.

---

## 2. Locked business and authority rules

| Concern | Rule that every phase must preserve |
|---|---|
| Platform | TypeScript/Hono on Cloudflare Worker + Hyperdrive/`pg` + Neon PostgreSQL first. Preserve contracts, domain rules, SQL migrations, PostgreSQL data, and private-storage behavior for later Node/Caddy/PostgreSQL/S3-compatible VPS. |
| Catalog/prices | Reviewed deployment configuration only; browser prices are never authority and there is no catalog dashboard. |
| Tax/delivery | Prices include tax. Delivery is exactly **EGP 1,000 / `100000` piastres once per order**; total is reviewed server subtotal plus that fee only. Missing/invalid config fails closed—never free. |
| Order | `new → contacted → confirmed → completed`; cancellation before completion only. No shipping/warehouse/carrier/inventory state. Every order is contacted by staff. |
| Customer | Normalized primary Egyptian mobile is the sole automatic profile key. Each order/request preserves immutable submitted contact/delivery snapshots; changed name/email/address/spare phones do not rewrite history or merge profiles. |
| Checkout input | Required: name, primary mobile, email, governorate/city, area/district, full address. Optional: delivery notes and at most two spare mobiles. |
| COD | Only a protected staff-recorded real collection can mark COD paid; order confirmation cannot. |
| Manual InstaPay | Target state: public owner-approved IPA/recipient/QR plus exact server amount and a unique non-sequential transfer-note code; **one bounded proof image** creates awaiting-review only. Staff search the external received-payment history by exact code, match amount, then explicitly confirm/reject payment. Accepted proof is private and retained indefinitely. Current P6 does not yet issue the code, create the manual order, or provide code-search workflow. |
| Paymob card | Use only server-created Paymob Hosted/Unified Checkout after onboarding. RIGHT FURNITURE never handles card fields/data. A verified correlated provider callback—not redirect or staff action—is card-payment authority. |
| Custom call | Public submission is `requested`; only a saved concrete agreed Cairo appointment can become `booked`. |
| Phone list | Keep mobile-only wording/no checkbox. Store source/time/displayed-copy version; staff search/CSV export only; no automated messages. |
| Staff | Cloudflare Access exact approved-email allow-list plus email OTP; normal staff need no Cloudflare membership; all approved staff have the same operational capability. Session is owner-approved at one month or less with offboarding/revocation. |
| Ownership | Business owner controls recovery, MFA, billing, Cloudflare, domain/DNS, database, Paymob, proof storage, backup, and future VPS accounts. |

---

## 3. Architecture and deployment boundary

```text
Customer browser
  └─ public production hostname, static storefront through Cloudflare
       └─ same-origin /api/v1/public/* ─ Hono Worker ─ Hyperdrive ─ Neon PostgreSQL
                                                       └─ private proof storage

Staff browser
  └─ separate admin production hostname ─ Cloudflare Access exact-email OTP
       └─ protected admin assets + /api/v1/admin/* ─ Hono Worker ─ PostgreSQL

Paymob (only after P7 gate)
  └─ signed transaction callback ─ /api/v1/webhooks/paymob ─ Worker ─ PostgreSQL
```

- Browser code uses relative same-origin `/api/v1/...` only. It never calls PostgreSQL, a Worker development origin, VPS IP, `localhost`, or a secret/payment endpoint.
- Before live writes, the owner-controlled production host must route only `/api/v1/*` to the Worker while static paths remain intact. Prove proxying, cache behavior, CSP, and storefront routes together; current GitHub Pages does not itself provide this API.
- Access protects the admin host at the edge **and** the Worker validates the Access assertion on every admin request. Production disables public Worker development access where supported; independently, the Worker rejects admin paths on unexpected hosts or without expected identity.
- Worker request code uses Hyperdrive with `pg`; it does not mix Hyperdrive with Neon serverless-driver pooling or retained edge WebSocket pools. Migrations use a direct separate migration role/connection, never a browser/request connection.
- A later VPS changes deployment adapters only. It is rehearsed rather than assumed runtime-identical.

---

## 4. P0 — split code and launch gates

P0 is a gate, not a feature phase. The owner corrected the delivery order: finish/test the repository first, then configure/deploy it. The split below preserves the former safety rules by moving no live control earlier—**P0a allows code only; P0b remains mandatory before anything touches the real world.** The non-secret source of truth is [`RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md).

### 4.0 Owner-directed repository-first sequencing (binding)

1. Complete P1 through P8 as secret-free, local/synthetic, unmounted repository work, validating and merging each phase to GitHub in sequence.
2. Do **not** ask the owner to create/configure Cloudflare, DNS/domain, Access, Turnstile, Paymob/EasyKash, database, storage, billing, recovery, or deployment resources while P1–P8 code work remains. Research/documentation review is allowed, but no account action, secret, provider call, or live credential is.
3. Keep every future integration fail-closed and injected until P9. P0b evidence collection, owner account setup, sandbox/provider exercises, deployment, staging, and controlled activation form the final P9/launch sequence after P8 is merged.
4. This postponement does not weaken any safety rule: a missing P0b item blocks only the corresponding real-world action, never the local/synthetic implementation evidence. Re-check all provider/security documentation and configuration at P9 because implementation-day facts can change.

### 4.1 P0a — code-only authorization (complete)

| Evidence | Recorded outcome |
|---|---|
| Business owner and authorization | The requester is the business owner and expressly authorizes local/test-only repository coding. |
| Delivery order | Build and verify the repository first; domain, Cloudflare, DNS, provider/database/storage accounts, and deployment happen later with guided launch steps. |
| Staff model | Owner plus two staff; the future approved staff share one operational capability. Exact emails/Access are deferred to P0b. |
| Payment intent | COD, manual InstaPay review, and Paymob Hosted/Unified Checkout are intended. No recipient/QR/card route may be enabled without P0b evidence. |
| Public policy direction | The owner approves: fixed shipping of EGP 1,000; inspection before accepting shipment; no change-of-mind/free-reason return; 14 days for repair, replacement, or refund when there is damage or another issue; a 1-year warranty; premium solid natural wood. The later owner correction removes tool-free/self-assembly as a universal feature; retain only the bed-specific description. The approved policy contact is +20 1222290290 only; Terms/Privacy use the RIGHT FURNITURE brand only until legal details are confirmed. Do not add eligibility conditions, exclusions, delivery windows/coverage, procedures, privacy/retention terms, payment-review claims, legal identity/address/jurisdiction, or other policy promises. |

**P0a exit (met):** the owner has authorized code-only work; the repository/location is approved; code/test configuration contains no secret; no cloud account, provider, DNS, deployment, public write, real business record, or payment activation is authorized. P1 may begin.

### 4.2 P0b — live-launch evidence and authorization (hard stop)

Each row needs an owner, date, evidence reference, and outcome before its matching real-world control is enabled. The full P0b table is retained in the owner-decision ledger so no launch item is lost.

| Required evidence before real-world activation | P0b completion proof |
|---|---|
| Production host ownership | Owner-controlled public/admin hostnames, DNS/recovery, same-origin API route plan, and direct-origin-denial test. |
| Catalog/delivery | Reviewed production catalog/price version and `DELIVERY_FEE_PIASTRES=100000`, validated positive/fail-closed. |
| InstaPay | Official business IPA, recipient display name, owner-approved QR, and staff transfer-reconciliation procedure. |
| Paymob | Merchant onboarding, matching environment/integration evidence, callback HMAC/inquiry/recovery details, notification/redirection URLs, and acceptance before cards. |
| Access | Three exact approved staff emails, OTP/session ≤ one month, issuer/team/AUD, and tested offboarding/revocation. |
| Public-write defense | Turnstile, expected hostname/action, body/abuse/rate-limit configuration/cost, and failure behavior. |
| Database/proof storage | Owner billing/recovery, retention, backup/encryption/restore, RPO/RTO, private-proof cost, and image-risk decision. |
| Business policy | Owner-reviewed privacy/retention/deletion/contact and consumer/returns/warranty/delivery/payment-review operating text. |
| Account/recovery | Owner MFA/recovery/billing, least-privilege deployment/migration access, backup ownership, and future-VPS route. |
| Public workspace-shell decision | Explicit isolation decision for `runtime/dashboard.html`; its zero-record shell never becomes live admin. |

**P0b exit:** permanent evidence is complete; owner separately authorizes operational staging/production activation; no secret or private owner evidence appears in source/docs/logs. Until then, no connected public form/API, real data, staff login, payment, provider, or production database/storage is enabled. A noindex static Pages review release may occur only within the owner-recorded boundary and after separate owner authorization; it does not satisfy any P0b evidence item.

---

## 5. Mandatory operating rhythm for **every** phase

This section is part of every phase card; a future agent must not omit it.

### 5.1 Before opening a phase — reread and prove entry

1. Read this plan’s current-reality, locked-rules, architecture, P0a/P0b, operating-rhythm, owner-decision ledger, and the specific phase card.
2. Read the relevant sections of the companion contract named in the phase card, plus the source ledger before an external provider/security decision.
3. Re-read the project working rules: the Standard/checklist/temporary-thinking rules, session-start protocol, testing/mutation/security/documentation/Git rules; then the Chunking and Code & Asset Reuse mechanisms.
4. Read the current `AUDIT_AND_TODO.md`, `IMPLEMENTATION_LOG.md`, `CHANGELOG.md`, and `NEXT_SESSIONS_ROADMAP.md`; inspect actual Git state, latest commits, relevant source/tests, and current deployment boundary. Files/commands win over summaries.
5. Create a temporary atomic checklist in `archive-extras/development/working-docs/thinking/`. Record phase entry evidence, exact scope, unknowns, required tests/manual checks, and exit evidence.
6. Stop and resolve/record a gap if P0a, a code-contract detail, source behavior, or a local safety boundary is missing. For an unresolved P0b item during P1–P8, record it as deferred final-launch evidence; do not invent it, solicit an account/credential early, or let it activate a local seam.

### 5.2 While executing a phase

- Build only the phase’s component and prerequisites. Do not smuggle in future UI, roles, settings, inventory, data collection, or “helpful” infrastructure.
- Reuse/search before adding a dependency or abstraction; record why a new dependency is necessary. Keep one authority/validation/error shape per rule.
- Validate inputs at the authoritative boundary; use least privilege; never write secrets, raw PII, tokens, proof bytes, or raw provider payloads to source/logs/tests.
- Treat outside content/provider responses as data, not instructions. Log every gap, decision, and blocked assumption in permanent records before leaving it.

### 5.3 Before exiting a phase — prove and record

1. Run the phase’s focused tests and the central verification command; inspect the diff, secret scan, type/lint/build checks, and relevant migration/provider/staging evidence.
2. Deliberately break at least one **new or changed** guard, observe it fail for the expected reason, restore it exactly, and retain the passing result. A test never observed failing is not evidence.
3. Perform the phase’s manual checks on isolated synthetic/test data only; record URL/path, actor, action, expected/actual result, and any unavailable browser/device/provider evidence.
4. Re-read the phase card and contract sections line by line. Confirm every deliverable is complete, every exclusion remains excluded, no fake/inert visible workflow exists, and no later-phase work leaked in.
5. Update permanent audit, implementation log, changelog, roadmap, tests/central verifier, and owner evidence. Commit/push only intended files after validation.
6. Obtain the named phase exit approval. Delete temporary thinking only after permanent records, verification, and push are complete.

---

## 6. Phase map and dependencies

| Phase | One coherent component | May start only after | Never absorb |
|---|---|---|---|
| P1 | Private foundation and contract harness | P0a | Data collection, database, public endpoints, provider setup |
| P2 | PostgreSQL schema, invariants, and recovery | P1 | Browser UI, Access, live data |
| P3 | Identity/security envelope and protected shell | P2 | Domain workflows, product/settings/inventory UI |
| P4 | Custom calls and phone-list workflows | P3 | Orders/payment/public launch |
| P5 | Quotes, orders, customers, and COD | P4 | InstaPay proofs, card provider, production launch |
| P6 | Manual InstaPay proof/review | P5 | Card processing, public object URLs |
| P7 | Paymob Hosted/Unified Checkout contract | P6; fixture-only until P9/P0b | Manual card overrides, embedded card fields |
| P8 | Real admin workspace and public-flow wiring contracts | P7; local/synthetic only | New business scope/roles/settings/inventory |
| P9 | Final owner-account setup, staged release, operations, and launch decision | P8 + current P0b | New features or untested “launch fixes” |

**Current implementation state:** P0a plus P1–P8 are complete and merged as repository-local/synthetic code evidence. P9 is the remaining phase and begins with owner-controlled P0b account/evidence work plus the potential narrow static Pages review path documented in the owner ledger. P0b remains an independent hard stop for any connected operational deployment, customer/staff data, public write, provider, storage, database, or payment activation.

---

## 7. Detailed phase cards

### P1 — private foundation and contract harness

**Purpose:** Establish a small, secret-free backend codebase that can enforce the contract without exposing a live write surface.

**Entry gate:** P0a exit evidence and explicit code-only P1 authorization in the owner-decision ledger. Re-read contract §§1, 4–6, 8–9; current runtime/deployment files; provider source ledger; working rules §0–2, §6–10; Chunking and Reuse mechanisms.

**Applicable rules:** Preserve the §2 minimal platform/scope boundary: relative same-origin browser API only, no browser/preview authority, no live write surface, no secrets in code/logs, no migrated static/mock data, and no component that blocks the planned Worker/VPS portability path.

**Build only:** private source location at `archive-extras/backend/`; strict TypeScript; Hono route composition; Worker and Node adapter seams; `pg`/Hyperdrive configuration boundary; schema validation/error/request-ID primitives; configuration validator; no-secret example config; test/CI/central verification skeleton; dependency/license/source inventory.

**Must not build:** database/account/bucket/DNS/provider configuration, any public write, real auth, dashboard, payment flow, seed of real data, `runtime` API wiring, or a pretend endpoint.

**Automated proof:** typecheck/lint/test/build; config validator rejects missing/test-live-mismatched values; API has no public data-changing route; package/dependency/secret scan; contract fixture/schema tests; Node adapter/Worker adapter parity for pure HTTP/error behavior.

**Manual proof:** inspect build artifact/config examples for secrets; trace a representative route from request to safe error and verify no browser/database/provider connection exists; review dependency necessity against Reuse mechanism.

**Exit gate and record:** owner/technical reviewer accepts the minimal foundation; focused mutation proves config/route guard fails; audit/log/changelog record exact repository boundary and unimplemented routes. P2 may begin only with clean verification.

**P1 completion record (2026-11-29):** Complete under P0a. `archive-extras/backend/` contains a strict TypeScript/Hono, Fetch-first foundation; one read-only health route; shared safe error/request-ID/schema primitives; local Node and Worker adapter seams; future Hyperdrive/`pg` and Node/`pg` type boundary with database activation disabled; fail-closed non-secret configuration; dependency inventory; GitHub Actions verification; and local tests. It has no listener, database driver/account, provider, storage, auth, public write, or deployment. Completion evidence is recorded in the permanent project records; P0b still blocks real-world activation.

---

### P2 — PostgreSQL invariants, migrations, and recovery

**Purpose:** Make persistence correct before any endpoint or UI can create data.

**Entry gate:** P1 exit. Re-read contract §§1–3, 7.3, 8–9; plan §§2–4; PostgreSQL/Neon source-ledger entries; current catalog source/config and relevant tests.

**Applicable rules:** All business history is durable and authoritative: phone is the sole automatic customer key; submitted contact/delivery snapshots never change; integer money uses tax-included reviewed catalog prices plus exactly `100000` piastres once per order; constraints/transactions—not browser checks—prevent duplicates, illegal transitions, or partial writes; backups/proofs remain owner-controlled and private.

**Build only:** reviewed SQL migrations; separate migration/application roles; customers/orders/lines/events/payment/proof/callback/consultation/subscriber/audit/idempotency models; constraints/indexes; immutable/append-only guards; transaction/revision/idempotency helpers; migration and isolated encrypted backup/restore runbook using synthetic data.

**Must not build:** inventory/stock/reservation/product-management/staff-role/password tables, browser database access, real customer records, dashboard UI, payment provider calls, or an untested destructive migration.

**Automated proof:** clean database migration; downgrade/forward policy where approved; unique canonical mobile/reference/provider-ID/active-appointment/one-proof constraints; snapshot/append-only trigger tests; transaction rollback and revision/idempotency conflict tests; backup restore/checksum test.

**Manual proof:** inspect schema against contract table-by-table; execute synthetic migration/restore into an isolated environment; verify application and migration roles have only their intended privileges; inspect backup artifact handling without exposing credentials.

**Exit gate and record:** data-model/restore evidence and reviewer sign-off; deliberate mutation of an invariant/trigger/constraint fails the focused test; P3 starts only after a clean schema and restore rehearsal.

**P2 completion record (2026-11-29):** Complete as local/synthetic code evidence only. `archive-extras/backend/migrations/0001_core_schema.sql` defines the required domain tables, checks, foreign keys, indexes, and partial uniqueness; `0002_invariants.sql` supplies immutable-snapshot, append-only, transition, accepted-proof, and appointment guards; and `0003_roles.sql` supplies the non-login `rf_app`/`rf_migrator` least-privilege baseline. The checked Node-only runner rejects checksum drift and misnamed SQL migrations. Because this workspace has no PostgreSQL daemon or container runtime, the exact test-only `@electric-sql/pglite` 0.6.1 development dependency executes the migrations and isolated synthetic rollback/encrypted AES-256-GCM dump/restore proof; it is absent from backend runtime source and is not a production/rehearsal substitute. Focused P2 tests, `npm --prefix archive-extras/backend run verify` (15 tests, type check, build, and zero high-severity audit findings), and central verification (45 static/document tests plus the 15 backend tests) passed. A temporary mutation that granted `rf_app` DELETE permission made the focused role test fail with the expected missing permission rejection; the migration was restored exactly and the focused suite passed. No P0b account, database, credential, record, public route, provider, storage, or deployment was created. P3 remains unstarted and may proceed only under its own entry/P0b gates.

---

### P3 — Access, security envelope, and protected shell

**Purpose:** Establish one secure staff boundary before staff-visible workflows exist.

**Entry gate:** P2 exit. For code-only P3, P0a authorization and the owner’s explicit direction to continue repository implementation with synthetic identities are sufficient; P0b Access evidence remains mandatory before any handler is mounted, host configured, or staff session exists. Re-read contract §§5–6, 8–9; plan §§2–5; current Access/Turnstile/Worker source ledger; current `runtime/dashboard.html` and dashboard regression tests.

**Applicable rules:** Edge Access is not enough: every admin request requires expected host, verified Access JWT and exact normalized approved email, shared approved-staff capability, and CSRF/origin/Fetch-Metadata protection for cookie-backed mutations. Admin sessions are owner-approved at one month or less and offboarding must revoke access. The public zero-record staff-workspace shell is never staff software or an authorization path.

**Build only:** separate protected admin host/shell; Cloudflare Access exact-email OTP policy; `Cf-Access-Jwt-Assertion` JWKS/signature/issuer/AUD/time/subject/exact-email validation; expected-host/direct-origin rejection; fixed shared capability; CSRF/origin/Fetch-Metadata policy; security headers/no-store; redacted logs; synthetic actor bootstrap; access/offboarding test harness.

**Must not build:** roles/users/settings screens, password login, public dashboard adaptation, real customer data, workflow-specific admin actions, inventory/product controls, or a claim that edge Access alone authorizes requests.

**Automated proof:** allow/deny/expired/wrong-AUD/wrong-issuer/bad-signature/wrong-email tests; unexpected-host/direct-origin denial; CSRF/origin/Fetch-Metadata failures; no-store/header tests; log redaction; same capability for every approved test actor.

**Manual proof:** use approved synthetic staff emails to test OTP, exact allow-list denial, session expiry setting, and full offboarding/re-login denial; attempt admin paths through public/development host; inspect browser/network headers on the protected test host.

**Exit gate and record:** for code-only P3, retain synthetic identity/offboarding/host/CSRF evidence and a deliberate guard mutation; before mounting the shell, the owner verifies the real P0b offboarding/revocation runbook. The public zero-record shell remains disconnected; P4 may use the protected API boundary only after code evidence is stored and remains unmounted until its own P0b enablement gate.

**P3 completion record (2026-11-29):** Complete as local/synthetic code evidence only. `archive-extras/backend/src/security/` contains one fail-closed security boundary: exact HTTPS host and Host-header checking; explicit normalized three-person allow-list configuration; remote-JWKS `kid`/RS256 issuer/audience/time/subject/email verification; one shared `staff` capability; a strict JSON/Origin/Fetch-Metadata/double-submit `__Host-rf-csrf` guard for future mutations; security headers/no-store; and safe log projection that omits query values, headers, cookies, assertions, emails, and bodies. The sole protected shell route is `GET /api/v1/admin/bootstrap`, through separate Node/Worker Fetch seams; it is deliberately absent from the current public foundation handler and Worker default export. P3 tests create an in-memory local key pair and signed synthetic assertions—no network request, provider setup, real email, or staff session. They prove allow/deny/expired/not-yet-valid/wrong issuer/audience/signature/email/missing claims, equal capability, simulated server-side offboarding, direct-host/header mismatch denial, CSRF failures, header/redaction behavior, adapter parity, and unmounted-public-worker denial. A temporary expected-host guard mutation changed `&&` to `||`; the focused shell test failed because a direct-origin request incorrectly returned `200` instead of `404`, then the exact source was restored and the focused suite passed. `ACCESS_RUNBOOK.md` records the local trace and deferred P0b Access/offboarding procedure. No Cloudflare account/Application, hostname, secret, browser UI, runtime wiring, public write, real record, provider call, or deployment was created. P4 may use the protected boundary only through its own unmounted synthetic seams; P0b still blocks every real-world activation.

---

### P4 — Custom calls and mobile-list workflows

**Purpose:** Deliver the two low-risk public collection workflows with truthful staff follow-up, but no order/payment functionality.

**Entry gate:** P3 code exit. Re-read contract §§1–5 and §8 items for consultations/newsletter; plan §2; `runtime/index.html` Custom/newsletter seams; the zero-record `runtime/dashboard.html` shell; navigation/dashboard tests; P0a ledger and the P0b policy/contact gate. Code may be built/tested locally; P0b policy/contact/Turnstile evidence is required before public enablement.

**Applicable rules:** A Custom public request is only `requested`; it becomes `booked` only after staff save a concrete agreed Cairo appointment. The phone list stays mobile-only with current approved wording, source/time/displayed-copy version, staff search/CSV only, and no automated messaging. Public writes require server validation, Turnstile, idempotency, bounded input, and truthful receipts—not a local/mock success claim.

**Build only:** public consultations endpoint with Turnstile/idempotency/origin/schema controls; phone-normalized customer linking; consultation request/activity/appointment persistence; protected contact/follow-up/note/close/appointment API; newsletter mobile upsert with source/time/displayed-copy version; protected search and bounded CSV export; server aggregates needed later.

**Must not build:** public booking, generic status-to-booked update, message/campaign/send tooling, consent checkbox/copy change, order/payment creation, real dashboard replacement, or automatic use of spare numbers for profile merge.

**Automated proof:** malformed/duplicate/concurrent request tests; Turnstile action/hostname/origin/body-limit failures; public fields cannot book; only appointment transaction can set `booked`; cancellation restores follow-up; newsletter dedupe/version/source/export bounds; Access/revision/audit tests.

**Manual proof:** submit synthetic Custom and newsletter entries from public staging; verify truthful receipt/no booking; as staff, create concrete Cairo appointment then cancel/reschedule it; inspect CSV range cap and redacted logs; confirm no outbound message/campaign route exists.

**Exit gate and record:** team rehearses request → contact → actual appointment with synthetic data; deliberately mutate booking/status or newsletter bound guard and observe failure; P5 begins only once P4 records/audit/retention behavior are accepted.

**P4 completion record (2026-11-29):** Complete as local/synthetic code evidence only. `archive-extras/backend/src/workflows/` now provides strict Egyptian-mobile normalization; bounded strict JSON; exact synthetic HTTPS host/origin; action/hostname-checked injected Turnstile verifier; high-entropy idempotency; phone-keyed customer linking; public Custom-call `requested` receipts; mobile-list source/copy-version upsert; protected synthetic staff contact/follow-up/note/appointment/cancellation/completion/close operations; bounded subscriber search/CSV export; and workflow-only server aggregates. `0004_consultation_workflow_invariants.sql` adds legal consultation lifecycle enforcement, while the existing appointment guard and P4 route shape ensure no generic request can set `booked`; only a concrete `Africa/Cairo` appointment transaction can do so, and cancellation returns the request to `follow_up`. P4 reuses the P3 Access/host/CSRF/no-store/redacted-log boundary through separately exported Node/Worker Fetch seams, but neither public nor admin P4 handler is mounted in the foundation Worker/default export or `runtime/`. All tests use PGlite, synthetic names/mobiles, in-memory Turnstile results, and local signed assertions; no network/provider/database account/real record exists. Focused tests cover malformed/bounded/origin/action/hostname/idempotency/conflict/near-concurrency behavior, public booking denial, revision/audit/appointment/cancellation flow, subscriber dedupe/version/source/CSV bounds, safe CSV cells, aggregate bounds, adapter parity, redaction, and public-worker `404`. A deliberate mutation that allowed `requested → follow_up` in the new SQL lifecycle guard made the invariant test fail with the expected missing rejection; exact restoration passed. `P4_WORKFLOW_RUNBOOK.md` records the synthetic trace and deferred P0b policy/contact/Turnstile/Access/database procedure. No message/campaign, public booking, orders/payment, dashboard adaptation, runtime wiring, deployment, secret, or real-world activation was created. P5 is the next permitted code-only phase; P0b remains mandatory before any P4 enablement.

---

### P5 — authoritative quotes, orders, customers, and COD

**Purpose:** Build correct money/order lifecycle and COD without exposing manual proof or card processing.

**Entry gate:** P4 code exit. Re-read contract §§1–4, §5 order/COD routes, §8 money/order tests; plan §§2–4; current checkout/cart/catalog source and checkout tests; P0a ledger and P0b catalog/delivery gate. Code may use reviewed test fixtures only; P0b is required before public checkout enablement.

**Applicable rules:** Server review is the only catalog/price/total authority. Delivery is exactly `100000` piastres once per order and invalid/missing configuration fails closed. Orders follow `new → contacted → confirmed → completed` with cancellation before completion only; each order is contacted by staff. COD is paid only after a protected staff-recorded real collection—never by creation, confirmation, browser input, or receipt text.

**Build only:** reviewed server catalog reader/version; quote endpoint; total calculation in integer piastres; customer/order/line snapshots; public order creation/idempotency; `new → contacted → confirmed → completed/cancelled` protected actions; COD collection action; order/customer list/detail/aggregate API; safe receipt states.

**Must not build:** browser price authority, free/zone/per-item delivery, inventory/reservation/shipping states, card intention, proof upload, public order lookup by reference alone, staff payment settings, or public checkout enablement before P8/P9.

**Automated proof:** forged price/fee/subtotal/total/status rejection; stale quote/config failure; `100000` fee and tax-inclusive arithmetic; cart/input bounds; canonical customer upsert/snapshot immutability; duplicate/near-concurrent idempotency; legal transitions/contact-before-confirmed/COD collection/revision/audit.

**Manual proof:** use synthetic catalog/order data to trace quote through COD order, staff contact, confirm, collection, completion/cancellation; inspect receipt language never claims paid/confirmed early; verify public static checkout remains disabled until later wiring is approved.

**Exit gate and record:** finance/owner reviewer checks a representative integer calculation; deliberate fee/state/idempotency mutation fails; P6 begins only with order history/audit correctness evidence.

**P5 completion record (2026-11-29):** Complete as local/synthetic code evidence only. `archive-extras/backend/src/workflows/` now provides a validated injected reviewed-catalog contract, exact `100000`-piastre delivery validation, closed quote/order schemas, server-only integer quote calculation, an injected opaque quote-capability interface, canonical-primary-mobile customer upsert, immutable order/contact/delivery/line snapshots, COD-only public order creation, append-only order/audit events, shared append-only idempotency claims, bounded order/customer cursor reads, aggregate-only order analytics, and protected contact/confirm/complete/cancel/COD-collected operations. P5 reuses P3 Access/host/CSRF/no-store/redacted-log protection and exports separate Node/Worker test seams only; neither the quote nor order handler is mounted in the foundation Worker/default export or `runtime/`. All data uses PGlite with local synthetic catalog/customer data, in-memory quote capabilities/Turnstile results, and local signed assertions; no server catalog, secret, provider call, real payment, record, account, listener, or deployment exists. Tests prove forged browser money/status rejection, stale quote denial, exact tax-inclusive arithmetic/fee, cart bounds, disabled non-COD no-order behavior, near-concurrent idempotency, snapshot/customer-history correctness, revision/lifecycle/contact-before-confirm/COD collection boundaries, aggregate/pagination bounds, public lookup absence, log redaction, adapter parity, and foundation `404`. A deliberate exact-delivery-fee guard mutation made the focused P5 suite fail, then exact restoration passed. `P5_ORDER_COD_RUNBOOK.md` records the synthetic trace and deferred P0b/P8 catalog/policy/Turnstile/Access/database/wiring procedure. No inventory, shipping, proof, card, public checkout activation, dashboard adaptation, runtime wiring, or P0b action was created. P6 is the next code-only phase; P0b remains mandatory before any P5 enablement.

---

### P6 — manual InstaPay proof and staff review

**Purpose:** Add the single-image private evidence flow without granting payment authority to customers or storage URLs.

**Entry gate:** P5 code exit plus P0b InstaPay/proof-storage/risk evidence **before enabling any proof route**. Re-read contract §§3–4, §5 proof/admin routes, §7.1, §8 proof tests; plan §§2–4 and PUP upload/payment rows; official R2/OWASP/InstaPay ledger entries. Local fixtures/adapter contract tests may precede P0b; no bucket, recipient, QR, or public proof path may exist.

**Applicable rules:** Target Manual InstaPay displays only owner-approved IPA/recipient/QR, a server amount, and one unique non-sequential transfer-note code. One bounded decoded image may create awaiting-review, never paid. Staff independently search the external payment history by exact code, match amount, and explicitly accept/reject it; accepted proof stays private indefinitely. Object names/capabilities are opaque and bounded; no public listing/permanent link, original filename, unverified type, or claimed unimplemented malware/re-encoding protection is permitted. The final code format and review cadence require the later DEC-11 evidence.

**Build only:** server reference/capability issue; 24-hour HMAC-authenticated attempt-bound upload capability; Worker-mediated multipart validation; random private object keys; reservation/object/database reconciler; protected no-store proof stream; manual protected confirm/reject; retention/backup mapping and staff reconciliation runbook.

**Must not build:** direct browser bucket credentials, public/broad/permanent presigned URLs, a second accepted proof/replacement UI, arbitrary file types, proof bytes/original filenames in database/logs, “I paid” → paid, or malware/re-encoding claims not actually supplied.

**Automated proof:** expired/used/guessed/wrong token denial; exactly-one-file/one-accepted-proof; 2 MiB/signature/dimension/format rejection; reservation interruption/recovery/purge; private-read authorization/no-store; external-match confirmation/rejection/audit; object checksum/restore mapping.

**Manual proof:** use a synthetic image/transfer reference, verify public response says awaiting review, inspect object cannot be listed/read publicly, have staff compare synthetic ledger/reference then confirm/reject; run a deliberate interrupted-upload/reconciler exercise; inspect retention/restore evidence.

**Exit gate and record:** owner accepts residual image-risk decision and staff rehearsal; deliberate capability/object-access/proof-count guard fails; P7 cannot start from manual proof shortcuts.

**P6 completion record (2026-11-29):** Complete as local/synthetic code evidence only. `archive-extras/backend/src/workflows/p6-capability.ts`, `p6-image.ts`, `p6-store.ts`, `p6-repository.ts`, and `p6-workflow.ts` supply an injected 24-hour HMAC attempt/reference/version capability contract, exactly-one-file JPEG/PNG/WebP binary signature/dimension/checksum validation (2 MiB, 4096px per axis, 12MP), random opaque object-key reservation, private keyed-only storage interface, bounded reconciliation, and legal proof/payment transitions. `0005_p6_proof_invariants.sql` freezes proof metadata and allows only reserved-to-accepted/abandoned transitions with an accepted timestamp. The workflow never persists raw capability, proof bytes, original filename, URL, browser credential, recipient, or customer payment claim; it ends at `awaiting_manual_check`, never paid. `p6-admin.ts` and explicit Node/Worker test seams reuse P3’s protected host/Access/CSRF/no-store/logging boundary for fixed-name private proof reads and independent explicit external-match confirmation/rejection; payment review does not change order status. There is no P6 public multipart/upload route, object provider/bucket/account, recipient/IPA/QR, real record/payment/proof, public URL/listing/presign, runtime change, foundation Worker mount, deployment, or provider call. `test/p6-proofs.test.ts` covers altered/wrong/used capability, one-file/type/size/dimension bounds, interruption reconciliation/purge, private protected read, CSRF/host denial, accept/reject audit, and foundation 404; `P6_INSTAPAY_PROOF_RUNBOOK.md` records the synthetic trace and exact deferred P0b/P8 risk/storage/restore/staff-rehearsal procedure. P7 is the next code-only phase; all P0b gates remain mandatory before activation.

---

### P7 — Paymob Hosted/Unified Checkout

**Purpose:** Add card payments through the provider while preserving local order/payment integrity.

**Entry gate:** P6 code exit plus all Paymob P0b/onboarding and current official test/live callback/HMAC/inquiry evidence **before any provider call or card enablement**. Re-read contract §§3–4, §7.2, §8 Paymob tests; plan PUP payment rows; Paymob source ledger on the implementation day. Pure fixture/contract code remains local until this gate is met.

**Applicable rules:** RIGHT FURNITURE never receives card fields/data. The server creates/correlates the provider attempt using integer EGP totals and matching test/live integration. Browser redirect is never payment authority; only a bounded, canonical-SHA-512-HMAC-verified callback with exact reference/provider/integration/amount/currency correlation may update card payment state. Staff cannot manually mark, refund, or void a card payment.

**Build only:** server-created local `gateway_initializing` attempt/merchant reference; provider Intention/Unified Checkout handoff; safe hosted return UX; provider-order/intention binding; ambiguity state/reconciliation by verified provider procedure; bounded callback route with canonical documented SHA-512 HMAC, exact EGP amount/currency/integration/reference correlation, dedupe, and reversal/refund/void event visibility.

**Must not build:** embedded card fields, PAN/CVV/token storage, redirect-as-payment-authority, staff card-paid/refund/void override, blind retry after ambiguous provider create, card enablement with test/live mismatch, or new payment-settings UI.

**Automated proof:** server-only intention; disabled-card no-order behavior; success/failure/pending/expired/void/refund mapping; failed HMAC; replay; wrong provider ID/reference/amount/currency/integration; create timeout/`gateway_unknown` reconciliation; redirect cannot change paid state; test/live config validator.

**Manual proof:** run Paymob sandbox success/failure/cancel/return/callback/replay exercises using only provider test data; induce/record safe ambiguous-create handling without a second charge; compare dashboard/provider identifiers and show staff cannot override card paid state; re-check live credentials are not used in tests.

**Exit gate and record:** owner/provider acceptance evidence, callback fixture evidence, and finance/support reversal rehearsal are complete; deliberate HMAC/correlation mutation fails; P8 starts only after cards remain disabled on every failed gate.

**P7 local code completion record (2026-11-29):** Complete as secret-free/local-synthetic contract evidence only; this is **not** Paymob onboarding or card enablement. `0006_p7_card_gateway_invariants.sql` restricts ambiguous recovery to `gateway_unknown → awaiting_gateway|failed` and allows exactly one payment attempt per immutable order payment method. `p7-config.ts`, `p7-paymob.ts`, `p7-repository.ts`, `p7-workflow.ts`, and `p7-webhook.ts` provide an injected client/inquiry boundary, environment-pair validation, local attempt/reference-before-create transaction, coherent hosted continuation binding, no-blind-retry ambiguity flow, strict bounded documented-field-family canonical SHA-512 HMAC fixture verification, exact amount/currency/integration/order/reference correlation, digest-only callback evidence, replay handling, and legal card callback outcomes. Inquiry never marks paid. The expiry resolver is explicitly a synthetic fixture pending current official Paymob test/live event evidence. Both P7 route manifests are empty; there is no provider host/fetch/SDK/key/secret source, card field/token handling, public/return/webhook route, staff override, runtime mount, account, real data, or deployment. `test/p7-paymob.test.ts` covers test/live mismatch, pre-create persistence, ambiguous recovery, altered HMAC, malformed/repeated HMAC, wrong correlation fields, replay, pending/failed/expired-fixture/void/refund mapping, SQL transition mutation, and foundation 404. `P7_PAYMOB_HOSTED_CHECKOUT_RUNBOOK.md` records the trace, P0b evidence, and why EasyKash remains evaluation-only. P8 may begin as code-only work only after this P7 branch passes and merges; every P0b gate remains mandatory before any activation.

---

### P8 — real admin workspace and audited public-flow wiring

**Purpose:** Replace the zero-record public shell with a usable protected workspace and wire completed public flows only after their server authority exists.

**Entry gate:** P7 code exit. Re-read contract §§4–6 and all relevant admin endpoint rows; plan §§1–3 and final-launch evidence; current `runtime/dashboard.html`, dashboard tests, checkout/custom/newsletter source/tests, and accessibility gaps. P8 is local/synthetic only: P0b public-shell/Access/host/provider evidence is deferred to P9, and no runtime wiring may occur now.

**Applicable rules:** This is a new protected workspace, not an adaptation of the public zero-record dashboard shell. It exposes only shared-staff operational views for completed server-authoritative flows; never Products, stock, roles/users, settings, secrets, customer accounts, or browser authority. Public UI can call relative same-origin APIs only after the matching flow is complete, and must use truthful pending/error/payment/booking wording.

**Build only:** new admin-host application using protected APIs; orders/customers/Custom calls/subscribers/analytics screens; loading/error/empty/conflict states; expected-revision UI; explicit COD/InstaPay confirmation dialogs; authorized proof viewer; CSV download flow; completed public checkout/Custom/newsletter UI integration with same-origin APIs and truthful receipts; production removal/isolation decision for the public zero-record shell.

**Must not build:** Products/stock/inventory/users/roles/settings/secrets screens, browser authority calculations, hidden bypass routes, automatic messages, customer accounts, fake data in production, or visual changes that claim an untested live feature.

**Automated proof:** UI/API contract tests for allowed/denied/loading/error/empty/conflict cases; forbidden-page/route scan; no public-shell data/live credential leakage; accessible labels/keyboard states; same-origin request/CSP/no-store checks; static zero-record shell remains disconnected if retained.

**Manual proof:** with synthetic staging data and approved staff test identities, walk every staff task and public receipt path; test keyboard, focus, touch/phone, error/retry, revision conflict, denied proof access, logout/offboarding, and public zero-record shell separation. Record browser/device/URL/action/expected/actual evidence; do not claim unavailable renderer checks passed.

**Exit gate and record:** P8’s repository contracts, static/sample separation, focused tests, source/central guards, runbook, deliberate unmounted-route mutation, and full local verification are complete. Real workflow/public-copy sign-off, browser/device evidence, staff identities, and all host/Access/Turnstile/provider evidence are explicitly deferred to P9; no real customer data is loaded before that release decision.

**P8 local code completion record (2026-11-29):** Complete as secret-free/local-synthetic/unmounted repository evidence only. `src/workspace/p8-contract.ts`, `p8-admin-client.ts`, `p8-public-flow.ts`, and `p8-workspace.ts` define a distinct accessible workspace representation limited to Orders, Customers, Custom calls, Subscribers, and Analytics; exact P4–P6 bounded same-origin reads and CSRF/revision command objects; no-store private-proof/CSV request contracts; display-only payment states; and P4/P5 public quote, COD, Custom-request, and subscriber receipt mapping. The public model represents stale quote, idempotency conflict, service/config unavailable, payment-method unavailable, and generic input-or-Turnstile rejection without falsely identifying or accepting a payment/booking. It does not expose a manual proof-upload route, card return/override/refund/void action, browser persistence, provider host/secret, `fetch` implementation, listener, Worker/default-export mount, runtime import, or dashboard adaptation. Both P8 route manifests are empty and the foundation Worker returns `404` for P8 paths. `test/p8-workspace.test.ts`, the extended source boundary, and `verify_project.py` inventory/scan prove the accessible/safe rendering, exact route/body headers (including `Africa/Cairo`), static-shell isolation, and unmounted boundary. Deliberately adding one synthetic P8 route made the focused P8 suite fail at `assertP8RouteManifestIsUnactivated`; the route file was restored byte-for-byte and passing verification resumed. `P8_WORKSPACE_PUBLIC_FLOW_RUNBOOK.md` records the synthetic trace and every deferred P9/P0b condition. No external account, credential, provider call, database/storage, DNS, Cloudflare action, deployment, live data, or live UI wiring occurred.

---

### P9 — staged release, recovery rehearsal, and launch decision

**Purpose:** Prove the completed system is operationally safe before any real public data/payment is accepted.

**Entry gate:** P8 code exit, then the owner completes every P0b evidence/account task in this final phase; no external setup is requested earlier. Re-read all contract sections, plan launch evidence/PUP/source ledger, active audit/roadmap, provider current terms/limits, deployment/backup/offboarding/payment/support runbooks, and all unresolved UI/accessibility evidence.

**Applicable rules:** No real collection is safe merely because features appear complete. Owner control of domains/accounts/billing/recovery, private proof/data restore, offboarding, payment/support reconciliation, direct-origin denial, and honest policy/copy are launch prerequisites. A new feature, bypass, or unverified assumption cannot be accepted as a launch fix; failed proof returns work to its owning phase.

**Build only:** deployment manifests/runbooks, monitoring/structured-safe-log review, owner recovery/offboarding/payment-support runbooks, synthetic staged release, backup/restore and VPS migration rehearsal, final domain/API/Access/Turnstile/Paymob configuration verification, and controlled go/no-go evidence.

**Must not build:** feature scope changes, emergency unreviewed dependencies, live data migration from browser-local mock values, bypasses for launch, permanent admin sessions, or promises about free tiers/storage/provider behavior.

**Automated proof:** full test/type/lint/build/secret/dependency scan; migration fresh install; backup/isolated restore; production configuration validator; public/admin/webhook smoke tests; direct-origin/access/CSRF/Turnstile/body-limit/paymob fixture checks; synthetic end-to-end trace for every payment method and call/list flow.

**Manual proof:** owner performs account recovery/offboarding, staff performs support/payment/proof/reversal rehearsal, reviewers inspect release diff/config bindings, and browser/device reviewers complete desktop/phone accessibility/network/hosted-checkout-return checks. Record all unverified items as launch blockers, not assumptions.

**Exit gate and record:** documented go/no-go meeting signs the launch checklist; owner accepts provider cost/limits, backup restore, policies, incident contacts, and rollback plan. Only then may controlled production collection be enabled. Any failed item returns to its owning phase.

---

## 8. Cross-phase operational pitfalls and required controls

| Pitfall | Control that must survive every phase |
|---|---|
| Duplicate/replayed writes | Database constraints, idempotency, conditional updates, and transactions are correctness controls; Turnstile/rate limits are mitigation only. |
| Browser claims money/status | Only protected staff collection/manual review or verified provider callback changes payment state. Redirect, screenshot, query string, UI, and static dashboard are never authority. |
| Stale/wrong money | Server catalog/version and integer calculation only; `100000` delivery fails closed. |
| Provider timeout duplicate charge | Persist local intent/merchant reference first; reconcile `gateway_unknown` before retry; never blindly create a second intention. |
| Proof disclosure/abuse | Worker-mediated bounded image, private random key, no original filename/listing/public URL, short capability, protected no-store read, object/DB reconciliation. |
| Unsafe image | Actual binary/type/dimension checks; reject SVG/PDF/video/archive/executables; do not claim re-encoding/malware protection not implemented. |
| Public shell becomes live | New protected workspace replaces the shell; the public zero-record shell holds no real data and has no live adapter. |
| Access/CSRF bypass | Expected host plus verified Access JWT/exact email and explicit Origin/Fetch-Metadata/host-only-CSRF rules. |
| Secrets/PII in source/log | Per-environment secret bindings and structured redacted logs only. |
| “Backup” cannot restore | Isolated encrypted database plus proof mapping restore, checksum/read test, actual RPO/RTO evidence. |

---

## 9. Research ledger and re-check rule

The original source research is retained below. It establishes implementation decisions, not permanent provider promises. Re-check these official documents on implementation day, at P3/P6/P7/P9 as applicable, and record date/version/outcome with phase evidence.

| Source class checked 2026-11-29 | Decision carried into this plan |
|---|---|
| [Cloudflare Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) and [OTP/session/policy docs](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) | Prefer `Cf-Access-Jwt-Assertion`; verify rotating JWKS signature, expected issuer/AUD, `exp`/`nbf`, subject, exact normalized approved email. OTP/session behavior does not imply permanent login. |
| [Cloudflare Turnstile Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) | Every public write needs server Siteverify. Tokens are short-lived/single-use but concurrent redemption can converge imperfectly, so database constraints remain mandatory. |
| [Cloudflare Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [environment bindings](https://developers.cloudflare.com/workers/wrangler/configuration/#environments), and [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) | Bindings/secrets must be deliberately provisioned per environment. Per-location Worker rate limits are approximate abuse controls, not global correctness. |
| [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) and OWASP [File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) | Presigned URLs are reusable bearer capabilities. Use Worker-mediated proof I/O instead of browser storage credentials/direct permanent links; validate actual content rather than declared MIME. |
| [Neon + Cloudflare Workers](https://neon.com/docs/guides/cloudflare-workers), [connection guidance](https://neon.com/docs/connect/choose-connection), and [PostgreSQL transactions](https://www.postgresql.org/docs/current/transaction-iso.html) | Use Hyperdrive + `pg` for Worker and a direct migration connection; use constraints/row locks/conditional updates rather than casual cross-request checks. |
| [Paymob Create Intention](https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention), [Unified Checkout](https://developers.paymob.com/paymob-docs/developers/checkout-experiences/unified-checkout-redirection), [transaction callback](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/transaction-callbacks), and [HMAC calculation](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback) | Server-create Intention/hosted redirect. Paymob documents SHA-512 HMAC over specified canonical callback fields; never substitute a generic raw-body signature or trust the redirect. |
| [InstaPay official information](https://www.instapay.eg/?page_id=348&lang=en) | Research did not establish a public merchant webhook/reconciliation API for this scope. Keep manual IPA/reference/proof/staff review unless owner provides verified business integration. |
| OWASP [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [Webhook](https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html), [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), [Node.js](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html), and [Secrets](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) | Explicit admin CSRF/origin policy, narrow signed webhook exception, structured redacted logging, dependency discipline, and secret handling. |

---

## 10. Final acceptance state

- [x] This plan is phase-complete: P0a/P0b plus P1–P9 state entry prerequisites, exact rereads, applicable rules, coherent scope, exclusions, automated proof, manual proof, mutation proof, records, and exit gates.
- [x] P0a owner direction authorizes local/test-only repository coding, and its non-secret evidence is permanently recorded.
- [x] P1 foundation is complete: it is source/test/CI only and fails closed against public writes, providers, storage, payment, and production configuration.
- [x] It preserves all ratified money, scope, customer, payment, call, access, proof, portability, and owner-control rules.
- [x] It explains current static runtime limitations and prevents the public zero-record shell from becoming a production shortcut.
- [ ] P0b owner evidence and separate launch authorization are incomplete. Deployment, business provisioning, public writes, real data, staff access, and payment activation remain blocked.
