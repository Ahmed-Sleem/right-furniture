# Right Furniture backend foundation and persistence

This package contains **P1/P2/P3 code-only** work. It has no public listener, payment, cloud provider configuration, storage bucket, staff login, deployment, or real database connection. P2 adds portable SQL migrations plus a test-only PostgreSQL-compatible engine to prove synthetic constraints/recovery. P3 adds an unmounted protected-admin Fetch shell using local synthetic Access assertions; it does not configure Cloudflare Access or create a staff session. P0b in [`../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md) must be complete before any real-world activation.

## Local setup

```bash
npm ci --prefix archive-extras/backend
cp archive-extras/backend/.env.example archive-extras/backend/.env
npm --prefix archive-extras/backend run verify
```

`backend/.env` is ignored. The P1 code does not read a production secret and `.env.example` contains only fail-closed, non-secret values.

## Current behaviour

- `GET /api/v1/health` is the sole route and returns a safe, read-only health response plus request ID.
- Any other path/method returns the same safe `not_found` error envelope.
- Both the local Node and Cloudflare Worker adapter seams use the same request handler.
- `DELIVERY_FEE_PIASTRES` must be exactly `100000`; public writes, InstaPay, Paymob, and proof storage must all be `disabled`.
- P2 stores portable forward-only SQL in `migrations/`; `PERSISTENCE_RUNBOOK.md` explains synthetic migration/restore proof and the deferred P0b production procedure.
- P3 provides an unmounted `GET /api/v1/admin/bootstrap` handler only through explicit Node/Worker adapter seams. It verifies an Access assertion before issuing a host-only CSRF cookie, has no staff UI or workflow route, and is not part of the default Worker export. `ACCESS_RUNBOOK.md` distinguishes local synthetic evidence from the deferred P0b Access/offboarding rehearsal.

Do not point this package at a customer/staff database, add a secret, configure an Access application, start a public listener, or wire `runtime/` to it before P0b.
