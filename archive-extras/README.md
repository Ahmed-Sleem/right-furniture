# Right Furniture — archive and development material

`runtime/` is the complete static document root for the storefront, checkout bridge, zero-record public staff-workspace shell, and browser assets. GitHub Pages publishes **only** that directory; documentation/planning material below is never runtime code.

Everything in this directory is intentionally excluded from runtime deployment:

- `pre-edit-snapshots/` — the Cairo-timestamped, SHA-256-verified baseline made before this reorganization.
- `version-snapshots/` — earlier immutable implementation snapshots.
- `source-reference/legacy-site/` — the preserved original storefront download, its asset inventory, and source-reference tooling.
- `development/tests/` — Node regression tests for the runtime site.
- `development/scripts/verify_project.py` — the central integrity, structure, syntax, snapshot, and test runner.
- `development/working-docs/` — project governance, audit, changelog, implementation log, and roadmap records.
- `documentation/` — repository/backend planning documents, including the reusable [`PLAN_CREATION_PLAYBOOK.md`](documentation/PLAN_CREATION_PLAYBOOK.md).
- `frontend/` — canonical public CSS/classic scripts and font provenance; [offline asset workflow](frontend/README.md). Checked-in immutable CSS/local fonts deploy from runtime only; no new frontend dependency.
- `backend/` — P1 local/test-only TypeScript/Hono foundation. It remains excluded from runtime deployment and cannot enable public writes, storage, payments, staff access, or providers before P0b launch evidence.

## Local verification

Run from the repository root:

```bash
npm ci --prefix archive-extras/backend
python3 archive-extras/development/scripts/build_public_styles.py --check
python3 archive-extras/development/scripts/verify_project.py
```

## Local static smoke test

```bash
python3 -m http.server 4173 --directory runtime
```

`runtime/dashboard.html` is a public zero-record staff-workspace shell only. Do not place real staff/customer data in it or adapt it in place into a protected workspace. The backend plan requires a separate protected admin host, server-side Access/JWT checks, and persistent APIs before staff use.

L6 chunk6 extracts all public style elements and self-hosts the already-requested fonts. Central verification includes the separate real public Chromium smoke (`npm run test:public-browser --prefix archive-extras/backend`). Test-only style-element/font CSP is not deployed/full CSP; inline scripts/handlers/style attributes remain. Checkout remains disabled; no public API/provider activation.


## L6 chunk7 — external classic scripts (2026-11-29, current checkpoint)

Byte-exact storefront85621byte and bridge57byte bodies now live in canonical frontend/scripts and full-SHA256 runtime/assets/scripts. public-scripts.json owns order/baseline/hash and seven unchanged dependencies (six parser-loaded; Three stays lazy). The same offline build_public_styles.py command shares one emit/check/stale-removal loop for CSS/JS; no network/package/minification or module/defer/async migration. One shared test-only real-linked CSS/JS projection preserves semantic assertions; raw guards run first and backend no-API/no-mount tests include actual extracted script bytes. See frontend README/map§3.29 for research, maintenance and limits.

Real Chromium desktop/narrow/blocked-font static-subpath smoke exercises search, classic globals/handlers, product/add/cart/policy/navigation, explicit lazy3D and query-preserving bridge/Back plus JS-disabled fallback. Test-only script/style-element/font CSP blocks inline/foreign script and previous style/font probes; not deployed/full CSP. Handlers/style attributes remain unchanged and require extraction before full CSP; no unsafe-inline script exception. Checkout remains disabled; no API/default/provider/auth/SQL/dependency or operational capability activation. All22 owner checks pending; this is not customer/AT/device/native-picker/bfcache/provider acceptance or full L6 completion/deployment.

Next: handler/style-attribute extraction/full CSP, official provider bootstrap/config, storefront lifecycle mount/current-cart revision/CAS exact purchased-quantity write-back and complete synthetic customer COD/InstaPay browser flow. Unknown intent never authorizes replacement, accepted late receipts must not erase newer cart additions; COD calls/fulfilment and InstaPay exact-code+amount external verification remain staff responsibilities. Paymob last. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit after implementation.
