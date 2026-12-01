# Right Furniture — archive and development material

`runtime/` is the complete static document root for the storefront, checkout bridge, dashboard, and all browser assets. Deploy **only** that directory to a VPS/static host.

Everything in this directory is intentionally excluded from runtime deployment:

- `pre-edit-snapshots/` — the Cairo-timestamped, SHA-256-verified baseline made before this reorganization.
- `version-snapshots/` — earlier immutable implementation snapshots.
- `source-reference/legacy-site/` — the preserved original storefront download, its asset inventory, and source-reference tooling.
- `development/tests/` — Node regression tests for the runtime site.
- `development/scripts/verify_project.py` — the central integrity, structure, syntax, snapshot, and test runner.
- `development/working-docs/` — project governance, audit, changelog, implementation log, and roadmap records.
- `documentation/` — repository and backend planning documents.

## Local verification

Run from the repository root:

```bash
python3 archive-extras/development/scripts/verify_project.py
```

## Local static smoke test

```bash
python3 -m http.server 4173 --directory runtime
```

The dashboard is currently a frontend-only mock. A real VPS must protect `/dashboard.html` with server-side authentication and connect it to a real backend before staff use.
