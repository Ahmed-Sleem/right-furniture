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
- `frontend/` — canonical public CSS and font provenance; [offline asset workflow](frontend/README.md). Checked-in immutable CSS/local fonts deploy from runtime only; no new frontend dependency.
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
