# One-Worker package — build/local rehearsal only

This is a real opt-in Worker artifact over the existing application, **not deployment authorization**. P0b still blocks connected deployment, bindings/accounts/secrets, public writes, real customers and payments. Legacy Pages and `src/adapters/worker.ts` are unchanged. No deployment script, connected binding ID, recipient, staff identity, hostname, or enabled variable is supplied.

## Build and artifacts

Requires Node `^22.19.0 || ^24.0.0 || >=26.0.0` for pinned development-only Wrangler/Miniflare. Runtime dependencies are unchanged. From the repository root:

```sh
npm ci --prefix archive-extras/backend
npm run build --prefix archive-extras/backend
cd archive-extras/backend
npx tsx --test test/worker-package.test.ts test/source-boundary.test.ts
```

The existing build runs TypeScript, the shared private/public browser builders, runtime preflight and `scripts/build-worker.ts`. That script uses **Wrangler `deploy --dry-run` only**, with metrics disabled, to bundle Node-compatible pg and the existing Hono composition without an account. Do not substitute a connected deployment command. `wrangler.jsonc` is the one canonical project configuration; its generated copy only rebases artifact paths.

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

This is local module/binding rehearsal—not Cloudflare edge/account or real PostgreSQL/provider acceptance. Existing signed-Access/SQL/order/proof/browser tests still own their integration proof. Complete packaged customer/staff browser journeys, authenticated package rehearsal, reconciliation entry necessity, cleanup/measured optimization/full audit and all22 owner checks remain pending before complete L8/L9/launch acceptance. No owner task is requested now, and this package does not authorize another order/transfer after an unknown outcome. Paymob last/disabled; approved1year warranty, bed-only assembly, EGP1000 shipping,14day support and phone-only policy unchanged.
