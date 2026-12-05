# Right Furniture backend foundation

This package is **P1 code-only**. It is deliberately unable to activate a public write, payment, cloud provider, database, storage bucket, staff login, or deployment. P0b in [`../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md) must be complete before any real-world activation.

## Local setup

```bash
npm ci --prefix archive-extras/backend
cp archive-extras/backend/.env.example archive-extras/backend/.env
npm --prefix archive-extras/backend run verify
```

`backend/.env` is ignored. The P1 code does not read a production secret and `.env.example` contains only fail-closed, non-secret values.

## P1 behaviour

- `GET /api/v1/health` is the sole route and returns a safe, read-only health response plus request ID.
- Any other path/method returns the same safe `not_found` error envelope.
- Both the local Node and Cloudflare Worker adapter seams use the same request handler.
- `DELIVERY_FEE_PIASTRES` must be exactly `100000`; public writes, InstaPay, Paymob, and proof storage must all be `disabled`.

Do not point this package at a customer/staff database, add a secret, start a public listener, or wire `runtime/` to it during P1.
