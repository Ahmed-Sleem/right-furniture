# Explicit bound Worker application — code contract, not deployment authorization

**Latest remaining-work/evidence:** [chunk36 free-tier feasibility and remaining plan](../documentation/FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md). Launch COD/InstaPay only, Paymob future-only. D1 private bytes remain CPU-risky; SQLiteDO candidate is explicitly unapproved and not integrated here. This package still uses PG/R2/Access, no deployment or new profile inferred from local experiments.

**Deployment planning:** [Cloudflare + GitHub only/no-card target](../documentation/CLOUDFLARE_GITHUB_ONLY_PLAN.md) supersedes the [historical external-storage proposal](../documentation/ZERO_COST_DEPLOYMENT_PLAN.md). Below describes CURRENT SOURCE (PG/Hyperdrive/private-r2/Access), not a D1/GitHub-session implementation. New persistence/private-chunk/auth/topology profile requires explicit implementation decisions and parity tests. No current binding/default changed by planning.

`src/adapters/worker-application.ts:createBoundWorkerApplication` is the single explicit enabled binding constructor over the existing Hono composition. `src/adapters/worker.ts` still exports the inactive P1/default adapter; importing the new module alone performs no I/O. No real hosts, staff list, recipient, binding IDs or secrets belong in this file. The opt-in build/entry/environment parsing, CSP/cache/static package and local workerd rehearsal are now implemented separately in [WORKER_PACKAGE.md](WORKER_PACKAGE.md), reusing this constructor; full integrated release acceptance is still pending.

## Two deliberate configuration paths

- `validateWorkerApplicationConfig` / `createDisabledWorkerApplicationConfiguration` retain the strict disabled-only profile. New secret/rate bindings, like the existing DB/storage/provider/assets bindings, must be absent there.
- `createBoundWorkerApplication` alone constructs the complete enabled COD + staff-checked manual InstaPay profile. It calls `validateEnabledWorkerApplicationConfig` (mode/metadata validation only) **and** validates every dependency and cross-owner input before exposing a handler. That lower-level config validator is not a substitute for complete binding construction. Partial enabled profiles are rejected, never silently degraded. There is no card/Paymob profile here.

`source` uses the existing `WORKER_APPLICATION_CONFIG_KEYS` authority:

| Source fields | Required contract / decision owner |
|---|---|
| `RUNTIME_ENV` | `test`, `development` or `production`; test public/admin/Access hosts must be `.test`, production rejects any `.test` public/admin/Access host. Actual account/host selection is P0b owner evidence. |
| `RF_PUBLIC_HOST`, `RF_ADMIN_HOST` | Distinct normalized DNS hosts; exact HTTPS request URL + Host checks, no direct-origin alias. Domain/Access/routing owner at P0b. |
| `RF_CATALOG_VERSION`, `DELIVERY_FEE_PIASTRES` | Same approved server catalogue version as P5; delivery exactly `100000` piastres. Catalogue/pricing approval remains owner work, never browser authority. |
| `RF_TURNSTILE_HOST` | Exactly public host. Widget hostname allowlist/account owner at P0b. |
| `RF_TURNSTILE_CONSULTATION_ACTION`, `RF_TURNSTILE_NEWSLETTER_ACTION`, `RF_TURNSTILE_ORDER_ACTION` | Valid distinct actions, additionally distinct from shared `instapay_proof`; order must satisfy the existing browser adapter bounds. Deployment/widget configuration must match. |
| `RF_ACCESS_ISSUER`, `RF_ACCESS_AUDIENCE`, `RF_ACCESS_JWKS_URL`, `RF_APPROVED_STAFF_EMAILS`, `RF_ACCESS_SESSION_SECONDS` | Existing P3 validator: HTTPS issuer/JWKS, bounded AUD, exactly three distinct approved emails, 60 seconds–30 days. Staff/Access/session/offboarding owner at P0b; real values stay outside Git. |

| Feature field | Enabled profile value | Disabled profile value |
|---|---|---|
| `RF_ENABLE_PUBLIC_WRITES` | `true` | `false` |
| `RF_INSTAPAY_MODE` | `manual` | `disabled` |
| `RF_PAYMOB_MODE` | `disabled` | `disabled` |
| `RF_PROOF_STORAGE_MODE` | `private-r2` | `disabled` |
| `RF_DATABASE_TRANSPORT` | `worker-hyperdrive-pg` | `disabled` |
| `RF_STATIC_ASSETS_MODE` | `worker-assets` | `disabled` |

## All enabled bindings are required

| Binding | Contract / decision owner |
|---|---|
| `HYPERDRIVE` | `connectionString`: bounded PostgreSQL URL, application username `rf_app` (not migration role), no fragment/raw controls. No connection until SQL. One lazy invocation-scoped session, never per-statement clients for repository transactions or a global pool. P0b database/Hyperdrive/app-role owner; migrations use the separate direct Node path. |
| `RF_PRIVATE_PROOFS` | Private R2 `put/get/delete` capability; put must support atomic `onlyIf.etagDoesNotMatch:"*"` and return an object on success/null on precondition failure; get absence may be real null or synthetic undefined. No listing, object URL or browser storage credential. Private bucket/access/retention/restore owner at P0b. |
| `RF_TURNSTILE_SECRET` | Bounded nonempty secret, server only; passed only into the existing fixed Siteverify adapter. Production rejects all three officially documented dummy secrets. Provider/widget/account owner at P0b. |
| `RF_QUOTE_SIGNING_KEY`, `RF_PROOF_SIGNING_KEY` | Independent, unequal, canonical unpadded base64url encodings of 32–64 cryptographically random bytes, server only. No source/default key. Owner-managed secret storage/rotation/recovery; changing keys invalidates outstanding original continuations, so rotation is an operating decision, never an automatic customer reissue. |
| `RF_WRITE_RATE_LIMIT` | Cloudflare-compatible `limit({key}) → {success:boolean}`. Required fail-closed workflow admission, no request-ID/client-identity bypass. Configuration/namespace/thresholds and additional edge abuse controls require P0b operational evidence. |
| `ASSETS` | Public assets fetch capability only. Built private staff JS/CSS must never be copied there. Package/static-host behavior remains L8 + P0b evidence. |

The rate key is `rf:public:` plus a fixed configured workflow action (or `quote`). Proof uses its existing pre-body limiter seam exactly once per submission, not a second outer debit. These are approximate per-Cloudflare-location workflow admission budgets, **not** exact global limits, per-person identity, quotas or accounting. No phone, address, transfer code, capability, assertion, file name or request ID is sent to the rate binding. Provider throws/malformed results return generic 503; explicit deny returns 429. All route/provider/SQL validation still applies independently.

## Explicit build-owned/approved inputs

- `p4`, `p5`: existing fully validated policy/catalogue configuration. Hosts/actions must equal metadata, P5 catalogue version/fee must match, P4 allowed product IDs must exist in that catalogue. These are snapshotted; never derive server prices from runtime product scripts or customer requests. Policy/consent/catalogue approval is still end-only owner work.
- `workspace`: actual validated private `buildAdminSite().bundle`; package must embed it in Worker code, never publish to ASSETS. Every read uses P3 Access, including code/CSS.
- `sitekey`: existing shared public checkout validator. Production rejects all five officially documented dummy sitekeys. No key is supplied by default.
- `instapayInstructions`: shared strict version/label/recipient plain-text shape, reviewed and injected by the owner-controlled configuration. The explicit `manual` receipt mode validates initial and immutable stored snapshots with this shape. The separate `synthetic` library mode keeps its `.test` recipient gate. This is not recipient approval or bank verification; proof upload remains awaiting staff verification.

Only the frozen `publicCheckout` projection is public: enabled COD/InstaPay, version, HTTPS origin, public sitekey and order action. Reuse `publicCheckoutMetadata` when assembling HTML; do not serialize bindings/input/environment/recipient/staff/connection data. The factory returns `{fetch, publicCheckout}`; foreign/direct hosts are denied before public static fallback. API/staff/admin-host paths reuse the existing reserved-path dispatcher and one application root. API/staff auth/CSRF/domain transactions stay in their existing owners.

`BoundWorkerInfrastructure` is an explicit infrastructure-test/logging seam, not deployable/browser configuration: injected pg clients, server fetch, local JWKS resolver and existing safe-request-log callback. Defaults use real pg/Siteverify/rotating JWKS. It exposes no actor, decoded JWT, clock, fake receipt, repository or verification-success switch. Tests use only synthetic infrastructure, real signatures/validators/SQL/domain state machines and generated private bundle bytes.

## Proof and remaining release gates

`test/worker-bound-application.test.ts` proves configuration/failure matrices, no startup SQL/provider/storage I/O, correct host/static/private-code fences and snapshots, signed quote/COD/original replay, one SQL client per request transaction, manual receipt/proof/retry/staff verification, explicit COD collection/lifecycle, existing P4 paired routes, Access/CSRF and redacted logs. The source-boundary suite guards the single real owners and inactive default graph. These are code/local proofs, **not** real PostgreSQL, live provider, Cloudflare deployment/emulation, real account/device/AT/owner acceptance.

Next: GAP-LAUNCH-PACKAGE integrated packaged customer/staff browser/authenticated rehearsal and reconciliation scheduling necessity, then cleanup/measured optimization/full audit. Actual entry/build/delivery/configuration/static CSP/cache/exclusions/final staged inventory and local module rehearsal now exist in chunk19. All22 owner checks stay pending at the end; no account/payment/deployment action is requested now. Paymob last/disabled; approved warranty1year/bed-only assembly/EGP1000 shipping/14day support/phone-only rules unchanged.

Official research and exact source blobs: repository map§§3.38–3.41. Revalidate current provider/runtime contracts again for L8 and before P0b. Do not use documented dummy-key behavior to relax exact Siteverify hostname/action verification.


## Bounded upstream reads (chunk18)

Siteverify uses the fixed endpoint, POST FormData, redirect:error, a total10s deadline spanning fetch and body read, and a16KiB decoded-byte ceiling with strict UTF8/JSON/content-type/status validation. Late/invalid bodies are cancelled; all errors return failed verification, without retry or raw diagnostics. Repository exact action/hostname checks remain required. R2 `get` uses the official object `size` plus `body: ReadableStream<Uint8Array>` contract, not arrayBuffer. Reads enforce the single P6_MAX_PROOF_BYTES (2MiB) both before and during consumption, check actual bytes, cancel denied/late bodies and throw only generic unavailable. Resource/transport corruption defers reconciliation, never authorizes replacement, marks paid or abandons an original reservation. Null/undefined still mean absent; media-type mismatch preserves existing domain behavior. The deadline cannot undo or cancel a platform R2 get already in flight; late bodies are disposed of when it settles. Create-once image puts and missing-fence write/recognition now share that total10s adapter deadline. A write timeout leaves its outcome unknown and cannot cancel a native R2 operation; only confirmed durable fencing permits abandonment. Legacy delete remains an awaited binding operation but is never used by submission/recovery.

`npm run build` also runs `scripts/verify-worker-assets.ts`: runtime-only measured preflight for20000 files/25MiB individual Free-plan limits, regular files/directories only, no symlinks/case/Unicode path collisions. Chunk19 now reuses `inspectWorkerAssets` on the final staged directory; runtime-only preflight by itself still is not package/header/emulation evidence. No account/credential/activation is added.

Chunk20 packaged verification now exercises this same constructor inside the unmodified bundled workerd module with real bundled pg/local Hyperdrive/TCP PGlite and remote signed synthetic JWKS, not injected pg/auth functions. The shared private/public native HTTPS browser fixtures use only synthetic external authorities and local R2/rate/ASSETS; actual production infrastructure/provider/role/pool/offboarding/owner acceptance is not claimed. Canonical package compatibility opts into `fetch_redirect_error` so the existing no-follow Siteverify policy actually runs. GAP-LAUNCH-RECONCILIATION remains required before L8 exit; no schedule/account/default activation is provided. See WORKER_PACKAGE.md/map§3.42.

Proof recovery foundation now uses create-once image puts and durable same-key zero-byte fences before abandoning missing expired reservations. No automatic proof/fence deletion is authorized; never lifecycle-delete fences while unresolved writes may exist. All writers must obey create-once (drain any old unconditional writer on future upgrade). Matching objects still require full shared validation/SQL finalization; no payment confirmation. Same-Worker scheduling and total/fair retry bounds remain GAP-LAUNCH-RECONCILIATION, not enabled here. See map§3.43.

### Scheduled repair boundary (L8 chunk22)

`BoundWorkerApplication.reconcileProofs` uses the existing P6 workflow/repository and a fresh signal-fenced invocation SQL/R2 session. `worker-package.ts` alone interprets the separate default-off `RF_PROOF_RECONCILIATION` binding; fetch configuration and the inactive foundation entry stay unchanged. Strict shape/batch/budget and complete app validation occur before I/O; scheduled connections reject arbitrary pg startup `options` and force bounded connect/query/server/lock/idle settings. Durable admission migration0010 must accompany any later owner-authorized rollout; do not back-edit old migrations. See WORKER_PACKAGE.md chunk22 for exact policy/aggregate statuses, late-commit limitations, native packaged evidence and unfulfilled operational gates. No real binding/cron/account or public repair route is added.
