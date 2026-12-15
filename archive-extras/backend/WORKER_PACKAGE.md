# One-Worker package — build/local rehearsal only

**Latest remaining-work/evidence:** [chunk36 free-tier feasibility and remaining plan](../documentation/FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md). Launch COD/InstaPay only, Paymob future-only. D1 private bytes remain CPU-risky; SQLiteDO candidate is explicitly unapproved and not integrated here. This package still uses PG/R2/Access, no deployment or new profile inferred from local experiments.

**Deployment planning:** [Cloudflare + GitHub only/no-card target](../documentation/CLOUDFLARE_GITHUB_ONLY_PLAN.md) supersedes the [historical external-storage proposal](../documentation/ZERO_COST_DEPLOYMENT_PLAN.md). Below describes CURRENT SOURCE (PG/Hyperdrive/private-r2/Access), not a D1/GitHub-session implementation. New persistence/private-chunk/auth/topology profile requires explicit implementation decisions and parity tests. No current binding/default changed by planning.

This is a real opt-in Worker artifact over the existing application, **not deployment authorization**. P0b still blocks connected deployment, bindings/accounts/secrets, public writes, real customers and payments. Legacy Pages and `src/adapters/worker.ts` are unchanged. No deployment script, connected binding ID, recipient, staff identity, hostname, or enabled variable is supplied.

## Build and artifacts

Requires Node `^22.19.0 || ^24.0.0 || >=26.0.0` for pinned development-only Wrangler/Miniflare. Runtime dependencies are unchanged. From the repository root:

```sh
npm ci --prefix archive-extras/backend
npm run build --prefix archive-extras/backend
cd archive-extras/backend
npx tsx --test test/worker-package.test.ts test/source-boundary.test.ts
```

The existing build runs TypeScript, the shared private/public browser builders, runtime preflight and `scripts/build-worker.ts`. That script uses **Wrangler `deploy --dry-run` only**, with metrics disabled, to bundle Node-compatible pg and the existing Hono composition without an account. Do not substitute a connected deployment command. `wrangler.jsonc` is the one canonical project configuration; its generated copy only rebases artifact paths. The canonical `minify:true` uses Wrangler's official release bundler option, not manual generated-code rewriting. This removes output-root-dependent module labels; `test/worker-package.test.ts` compares exact normal-dist versus OS-temp Worker bytes. No source map is published. Historical chunk26 measurements identify their older unminified module, not this new module or new performance results.

Ignored `dist/worker-package/` contains:

- `entry.ts`: generated build inputs, embedding the original storefront document, actual fingerprinted browser entry path, private staff bundle and public CSP; never runtime settings or secrets.
- `worker/entry.js`: actual bundled Worker module. Source maps/build metadata stay outside public assets.
- `public/assets/`: only the existing runtime assets plus the real hashed checkout script. Public media JSON manifests are intentionally retained. No index/checkout/dashboard HTML, staff namespace, source, SQL, environment or private generated bundle.
- `wrangler.json`: generated path-rebased canonical config, still no connected inputs.
- `metrics.json`: final staged asset count/bytes/largest file and browser metrics.

Final staged inventory reuses `inspectWorkerAssets`: conservative 20000 files/25MiB individual ceilings, no symlinks/case/Unicode collisions/nonregular files. Package verification also rejects nonpublic file types and verifies full SHA256 content-fingerprinted assets, sharing `workerAssetSha256` with immutable-cache selection. Build byte ceilings are gates, not claimed loading-speed improvements.

## Explicit runtime inputs, no defaults

See [WORKER_APPLICATION_BINDINGS.md](WORKER_APPLICATION_BINDINGS.md) for the full existing constructor contract and owner gates. The package projects only `WORKER_APPLICATION_CONFIG_KEYS` from the invocation's `env` and passes all required real binding capabilities to that same constructor.

`RF_APPLICATION_INPUT` must be one UTF8 JSON string of at most **5120 bytes**, containing exactly:

- `p4`: existing `P4WorkflowConfigInput`.
- `p5`: existing `P5WorkflowConfigInput`, including the reviewed server catalogue and card mode disabled.
- `sitekey`: existing public sitekey input.
- `instapayInstructions`: existing explicit owner-reviewed manual instructions input.

The complete constructor remains the validation authority; this parser is not an alternative validator. No configuration is sourced from browser data, request parameters, ambient process environment, build-time test fixtures or a default catalogue/recipient. Missing/malformed/partial settings or capabilities return generic no-store503 before public fallback or I/O. API configuration errors reuse the shared safe error envelope. A complete configuration is constructed per invocation, retaining existing lazy request-scoped SQL; no global connection or hidden test bypass.

Only the constructor's validated `publicCheckout` projection is serialized with `publicCheckoutMetadata`. Secrets, connection details, staff lists and private recipient configuration are never interpolated into the public document. Recipient instructions are obtained through existing authoritative order receipts, not document bootstrap.

## Delivery and security

The canonical config sets `workers_dev:false`, `preview_urls:false`, no routes/triggers, `run_worker_first:true`, `html_handling:none`, `not_found_handling:none`. Node compatibility is enabled for pg; `nodejs_compat_do_not_populate_process_env` keeps configured secrets out of Node's ambient environment. Official process documentation blob `7a0be942ee20ee80332493a00cd6e8c95c86a92c` explains the default auto-population; the opt-out is supported by pinned Wrangler and verified by local workerd.

Existing exact HTTPS URL/Host checks and reserved admin/API dispatcher run **before** public delivery:

- `/` and `/index.html`: embedded storefront + validated metadata + deferred real browser entry after existing classic scripts. No-store/noindex; original policies and catalogue browsing are preserved.
- `/checkout` and `/checkout.html`: same-origin307 to `/?original-query#checkout`. A query cannot select an external redirect target.
- canonical `/assets/...` only: native ASSETS fetch, explicit response-header allowlist, full-digest immutable caching only; unhashed media/catalogue files remain no-store. Range/304 and HEAD handling are retained. No reflected upstream cookie/CORS/cache authority.
- missing/encoded/noncanonical/document/source/dashboard paths: fail closed; no SPA fallback.
- `/staff/` and admin APIs/assets: existing Access/CSRF/private response owners. The private generated bundle is embedded in Worker code, never ASSETS. Public policy never overwrites the stricter API/admin policies.

Public CSP derives from the existing strict local policy with only the official `challenges.cloudflare.com` script/frame allowances. No unsafe-inline/eval or external fonts. Worker responses set security/cache headers directly; `_headers` is not relied upon for generated documents. Noindex remains until controlled launch. No Paymob callback is added or enabled. No cron is invented; bounded reconciliation scheduling remains a separate explicit release check.

## What local evidence proves—and does not

`test/worker-package.test.ts` builds the actual module and staged assets, checks configuration/artifact/private exclusions/hash integrity and deliberate corruption, tests denial/header/cache/metadata/method/HEAD/range/redirect matrices, and executes the same bundled module in local workerd with real local ASSETS/R2/rate bindings. Rehearsal requests prove storefront/script delivery, missing resources, wrong host, staff/admin denial, inactive Paymob path, health, missing configuration and stateless signed quote without SQL.

Pinned Miniflare5 uses `convertV4MiniflareOptions`, its supported migration API. Explicit module contents execute the actual bundled bytes without traversing out-of-root debug-source-map paths. Its local Node HTTP bridge rewrites Host and rejects synthetic Origin, verified independently with an echo probe. A **test-only native request driver** restores the intended headers before calling the unchanged application through a service binding; mismatch denial is also asserted. This driver is not in product code/config/artifacts and is not a second production Worker. `has_user_worker:true` is required by Miniflare's assets router. These are emulator harness corrections, not relaxed production checks.

The chunk19 evidence above is local module/binding rehearsal—not Cloudflare edge/account or real PostgreSQL/provider acceptance. Chunk20 below now extends it to packaged native customer/staff/authenticated journeys and confirms reconciliation is necessary. Safe reconciliation implementation, cleanup/measured optimization/full audit and all22 owner checks remain pending before complete L8/L9/launch acceptance. No owner task is requested now, and this package does not authorize another order/transfer after an unknown outcome. Paymob last/disabled; approved1year warranty, bed-only assembly, EGP1000 shipping,14day support and phone-only policy unchanged.

## L8 chunk20 — packaged native customer/staff rehearsal

```sh
npm run test:package-browser --prefix archive-extras/backend
```

This suite is now part of `verify_project.py`/existing CI. It builds **unaltered** `worker/entry.js` in OS temp, runs that module in local workerd, and uses the shared native HTTPS/Chromium transport (also used by L5/L6). There is no application mount script, copied API/router/validation/auth rule, rewritten module or alternate SQL executor. Product default/runtime/Pages remain static/inactive.

The actual bundled `pg` client connects through Miniflare's local Hyperdrive binding to the official Electric `PGLiteSocketServer` wrapper around the existing migrated PGlite database. This exercises real PostgreSQL wire queries/transactions and the production request-scoped session, not injected pg methods. It is still **one underlying PGlite connection**, sequential stories: not real PostgreSQL multi-connection contention, role grants, remote TLS, pooling/caching or deployed Hyperdrive acceptance. A random throwaway local password satisfies emulator input, not a credential for any external system. The TCP server is loopback-only; browser sees only relative HTTPS application URLs. Fixtures close browser/HTTPS/workerd/socket/database and remove TLS/build temp files.

Local workerd uses real local ASSETS, R2 and rate bindings. A test-only outbound boundary supplies real locally signed public JWKS and synthetic Siteverify JSON, denying unexpected outbound destinations. The product verifier still performs actual signature/issuer/audience/time/approved-email checks and actual outbound HTTP/form parsing. Native HTTPS bridge strips client identity assertions and attaches a trusted synthetic signed assertion only for the admin host. The existing test-only native driver compensates Host/Origin transport rewriting, not product checks. Browser intercepts only the official widget-script response; HTML, metadata, hashed scripts, API fetch, storage, Web Locks, cookies, proof file bytes, object URLs and CSP remain native. Provider challenge, Cloudflare edge/Access login/offboarding, rate distribution, actual PostgreSQL and human/device/AT acceptance remain unproven.

Stories cover:

- Real workerd quote/order/SQL and remote-JWKS signature verification; denied/redirected verification cannot write, redirect destinations are never fetched; missing/untrusted/expired/unapproved assertions cannot get the staff workspace.
- Desktop COD truncated-response uncertainty: no immediate cart debit, explicit original-key replay returns the existing order, another tab's late addition survives, only one order/attempt and reload prohibits replacement.
- Mobile InstaPay upload/original proof recovery into local private R2: accepted proof remains `awaiting_manual_check`/`new`, not paid/fulfilled. Signed staff loads the accepted private image through the protected API, missing CSRF is refused, explicit external-match confirmation alone records paid with one event/audit and status still new; subsequent unapproved identity clears the view.
- Actual artifact hash/cache/public/admin CSP, native inline-script refusal, host separation, secure host-only Strict CSRF cookie, narrow overflow, proof decode/revocation and cart-only persistence/no private data.

### Runtime compatibility bug fixed by this rehearsal

With the existing2026-11-29 compatibility date, workerd rejects `fetch(...,{redirect:'error'})` before contacting Siteverify unless explicitly enabled. This was reproduced as422/no outbound call in the actual bundle, not a provider refusal. Canonical inactive config now includes **`fetch_redirect_error`**, preserving the adapter's no-follow policy and fixed compatibility date. Official workerd `src/workerd/io/compatibility-date.capnp` blob6d49d614a202cc937ece32d6282ec2dd8997e986 documents this flag (default enable date2026-12-22). Positive/denied/redirect-response workerd cases guard this real failure. Do not change the adapter to follow redirects to make tests green.

### Mandatory reconciliation follow-up (not waived)

Assessment is complete; implementation is **not**. SQL reservation precedes external put/finalization. An interrupted original can remain `proof_reserved`; same-key recovery is only possible while its capability remains valid. Staff cannot confirm unaccepted proof. **GAP-LAUNCH-RECONCILIATION** is therefore required before L8 exit: safely bounded same-Worker repair with stale/expiry eligibility and overlap protection, disabled by default, reusing P6/SQL/private-object authority. Existing `listReservedProofs(1..100)` has no stale-age filter, so blindly scheduling the current loop could race/delete an in-flight upload. No cron is configured here, and no customer replacement/payment/fulfilment authority is inferred. Cleanup/measured optimization/full audit and all22 end-only owner/P0b checks also remain open. Paymob stays disabled/last.

### Chunk21 recovery prerequisite

The existing packaged adapter now uses atomic create-once R2 image writes and a durable same-key missing-upload fence. Library repair requires both creation and original expiry plus15minutes; it never deletes observed image/fence objects. Source tests control late-upload/crash interleavings; a separate test-only Wrangler dry-run caller executes the unchanged production adapter against native local workerd R2 to prove conditional image/fence races. That caller is not a product endpoint or alternative application package. The actual packaged customer/staff browser suite must still regress unchanged. No scheduled handler/cron is added in this foundation checkpoint: fair persistent admission, total invocation deadline, default-off strict config/aggregate reporting and actual packaged scheduled-event proof remain mandatory next work. GAP-LAUNCH-RECONCILIATION and L8 stay OPEN. See map§3.43.

## L8 chunk22 — scheduled repair (implemented locally, default off)

The **same packaged Worker** now exports `scheduled`; it is not an HTTP route and the default foundation Worker is unchanged. Canonical `wrangler.jsonc` deliberately has no cron/trigger or enabling setting. Absent `RF_PROOF_RECONCILIATION` or its exact literal `disabled` does not construct the application or touch SQL/R2/providers. Otherwise the binding must be UTF-8 JSON <=256 bytes with exactly `version:1`, `enabled:true`, integer `batchLimit`1..20 and integer `budgetMs`1000..30000; no coercion/extra fields. The ordinary complete application config/secrets/bindings are still validated before I/O. This describes an opt-in interface, **not authorization to configure it**. No cadence/account/deployment/owner task is activated.

Forward-only migration0010 persists `proof_objects.reconciliation_after` and an indexed due order. Each one-row `FOR UPDATE OF p SKIP LOCKED` claim moves an eligible reserved/manual proof15min into the future before any object I/O; eligibility retains both original creation/expiry15min grace clocks. Due order is `COALESCE(reconciliation_after,created_at),id`. Unavailable oldest work therefore does not consume every batch; a committed claim survives interruption and becomes eligible at its exact retry boundary. Claims preserve frozen IDs/metadata, payment/fulfilment, original capability/idempotency keys and business events/audits. Existing finalization/abandonment owns the normal once-only event/audit transitions. It never marks an order paid or authorizes a replacement.

The runner reuses `P6ProofWorkflow.reconcileNextReservation`, the actual scoped pg session and R2 adapter. Batch and total cooperative wall-clock deadline include lazy connect, SQL, object reads, finalization and cleanup; no new operation can start through the retired executor/store after invocation abort. Scheduled pg uses2s connect,5s query/server statement,1s lock and5s idle-transaction timeouts; arbitrary startup `options` are rejected before I/O. At deadline the invocation returns a frozen aggregate even if native connect/object/SQL/cleanup remains unresolved. JavaScript timers do not preempt synchronous CPU or prove native/server cancellation. Already-issued SQL/conditional R2 can commit late; fence/CAS and durable admission—not timeout or the lease—protect later repair. Observed counts are not an exactly-once ledger and may undercount a late commit. A lost/unknown claim remains delayed until retry. No object purge/lifecycle is introduced; retain§chunk21 barriers/rollout constraints.

Exactly one log contains fixed `proof_reconciliation` event/status and bounded integer `examined/finalized/abandoned/deferred` observations only. Allowed statuses: disabled, configuration_error, completed (queue drained), batch_limit (limit consumed, not proof of remaining backlog), budget_exhausted, unavailable. No controller timestamp/cron, IDs/keys, raw exception, credentials, recipient/customer/proof data. Invalid settings reject with a generic error after one safe configuration report.

`test/worker-package-scheduled.test.ts` builds unchanged official Wrangler output and invokes native `getWorker().scheduled()` with real bundled pg/local Hyperdrive/TCP PGlite/private R2, not a test HTTP repair path. It proves matching finalization, missing fencing/late-write refusal, corrupt private retention, persisted two-item batches, no duplicate event/audit/key mutations and no provider calls, plus disabled/malformed native events. SQL tests prove durable crash/retry/fair unavailable work; lifecycle tests cover budget/late connect/query/object/cleanup and pre-I/O policy. PGlite is single-connection: this is NOT real PostgreSQL parallel lock/session/role/pool acceptance, real cloud cron scheduling, real provider or retention/operator acceptance. Full L8/L9/full-project audit and all22 end-only owner/P0b checks remain open; Paymob remains disabled/last.
