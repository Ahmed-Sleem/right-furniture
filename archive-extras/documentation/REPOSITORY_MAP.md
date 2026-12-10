# RIGHT FURNITURE — Repository Map

**Version:** 1.2 — living implementation map
**Last manually re-audited:** 2026-11-29, at L1 exit after focused/full verification and route-owner mutation/restoration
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
| `src/config.ts` | Narrow local/test P1 fail-closed configuration. | Not a production binding schema; L2 owns that work. |
| `src/routes.ts` | Canonical P1/P3–P8 route manifests and scope assertions. | P4/P5 analytics are now distinct `analytics/workflows` and `analytics/orders`. |
| `src/errors.ts`, `request-id.ts`, `validation.ts`, `http-host.ts`, `timestamp.ts` | Safe error, correlation ID, strict input, exact host, and calendar primitives. | Reuse; do not duplicate authority checks. |
| `src/database-boundary.ts`, `src/persistence/` | Future database boundary, migrations, and idempotency rules. | Local PGlite exists in tests only; L2 owns real adapter contracts. |

### 3.2 Protected security boundary

| Path | Responsibility | Current boundary |
|---|---|---|
| `src/security/admin-security.ts` | Exact admin-host, Access assertion, approved-email, Origin/Fetch-Metadata/CSRF validation. | Uses injected/local verifier in tests; no Access application or live identity. |
| `src/security/admin-shell.ts` | Shared protected Hono shell, headers, safe logging, P3 bootstrap. | P3 and later admin seams reuse it; do not create a second admin pipeline. |
| `src/security/admin-logging.ts` | Safe request-log projection/redaction. | No real log sink is configured. |

### 3.3 Workflow seams

| Area | Source / adapters | Current route state |
|---|---|---|
| P4 Custom calls/mobile list | `workflows/p4-*`, `adapters/p4-*` | Public synthetic writes and protected workflow reads/mutations are separate test seams. |
| P5 quotes/COD orders | `workflows/p5-*`, `adapters/p5-*` | Synthetic catalogue and COD-only order flow. P5 owns `/api/v1/admin/analytics/orders`. |
| P6 private InstaPay proof | `workflows/p6-*`, `adapters/p6-*` | Library-only proof submission and protected review/read seam for a seeded attempt; no public upload/order/code/search flow. |
| P7 Paymob | `workflows/p7-*` | Fixture/provider-contract code only; P7 public/provider manifests are empty. |
| P8 workspace/public-flow contracts | `workspace/p8-*` | Request/rendering model with injected transport only; no runtime client/mount. Its Analytics view has `order_analytics` and `workflow_analytics` reads. |

### 3.4 Current L1 route authority

`src/routes.ts` exports `APPLICATION_ROUTE_AUTHORITY`: the composition root rejects overlapping literal/parameter templates before handler construction. Host values are still injected local/test configuration, not deployment bindings. Foundation health is intentionally host-agnostic; public P4/P5 routes require their exact configured public host; P3/P4/P5/P6 admin routes require the exact configured admin host.

| Host/path family | Default Worker with no business dependencies | Complete synthetic composition owner | Boundary |
|---|---|---|---|
| `GET /api/v1/health` | `200` P1 health, no business data | `src/app.ts` | One safe foundation owner. |
| `POST /api/v1/public/consultations`, `/newsletter-subscribers` | `503 service_unavailable` | P4 public handler | Exact public host/origin; P4 public plus protected halves must be injected together. |
| `POST /api/v1/public/checkout/quote`, `/orders` | `503 service_unavailable` | P5 public handler | Exact public host/origin; P5 remains COD-only. |
| `/api/v1/admin/bootstrap` | `503 service_unavailable` | P3 protected shell | Exact admin host plus verified assertion. |
| `/api/v1/admin/consultations*`, `/subscribers*`, `/analytics/workflows` | `503 service_unavailable` | P4 protected handler | Exact admin host plus P3 security boundary. |
| `/api/v1/admin/orders*`, `/customers*`, `/analytics/orders` | `503 service_unavailable` | P5 protected handler | Exact admin host plus P3 security boundary. |
| `/api/v1/admin/instapay/attempts/*` | `503 service_unavailable` | P6 protected handler | Exact admin host plus P3 security boundary; no public proof path. |
| `/api/v1/webhooks/paymob`, P7/P8 manifests, wrong method/path | `404 not_found` | None | P7/P8 remain intentionally unactivated; no provider/internal/browser route was added. |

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

**L2 planning only:** before any L2 edit, re-read its plan card, current official dependency documentation at implementation time, the P2/P3/P6/P7 runbooks, `.env.example`, package/dependency inventory, this map, L1 evidence, and the resulting source/tests. L2 may add typed production-adapter contracts and fail-closed configuration with fakes only; it must not connect real infrastructure, serve static assets, activate a provider, or cross P0b.
