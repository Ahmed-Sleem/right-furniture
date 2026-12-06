# Right Furniture backend foundation and persistence

This package contains **P1–P6 code-only** work. It has no public listener, payment, cloud provider configuration, storage bucket, staff login, deployment, or real database connection. P2 adds portable SQL migrations plus a test-only PostgreSQL-compatible engine to prove synthetic constraints/recovery. P3 adds an unmounted protected-admin Fetch shell using local synthetic Access assertions; it does not configure Cloudflare Access or create a staff session. P4 adds unmounted synthetic Custom-call/mobile-list Fetch seams, protected appointment/follow-up/search/export workflows, and a local Turnstile-verifier interface; it does not contact Turnstile, accept a public form, or create a real record. P5 adds unmounted synthetic server-catalog quotes, COD order/customer snapshots, protected lifecycle/COD-collection seams, and a test-only opaque quote-capability interface; it does not enable checkout, payment collection, a real catalog, or a real record. P6 adds a library-only HMAC capability, binary proof validation, random-key private-object contract, SQL reservation/reconciliation, and protected staff proof-read/confirm/reject seams; it does not create a proof route, bucket, recipient/QR, credential, or payment authority. P0b in [`../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](../documentation/backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md) must be complete before any real-world activation.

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
- P4 provides separate unmounted public Custom-call/mobile-list and protected staff-workflow seams. The public seams require an exact host/origin, bounded JSON, idempotency, and an injected action/hostname Turnstile verifier; the staff seam reuses the P3 Access/host/CSRF/logging boundary for follow-up, concrete Cairo appointment, cancellation, search, bounded CSV, and server aggregate operations. `P4_WORKFLOW_RUNBOOK.md` records the local trace and deferred P0b procedure. None of these P4 routes is part of the foundation Worker/default export or `runtime/`.
- P5 provides separate unmounted public quote/COD-order and protected order/customer seams. An injected reviewed synthetic catalog performs integer piastre calculation plus exactly one `100000` delivery fee, while an injected opaque quote capability binds a current catalog version/line set. The order seam permits only COD and emits a submitted receipt with `pay_on_delivery`; protected P3 staff actions enforce contact before confirmation, explicit COD collection, expected revisions, append-only order/audit events, bounded cursors, and aggregate-only analytics. `P5_ORDER_COD_RUNBOOK.md` records the local trace and deferred P0b/P8 procedure. None of these P5 routes is part of the foundation Worker/default export or `runtime/`.
- P6 provides a library-only synthetic single-image proof workflow and a separate unmounted protected P3-admin review/read seam. HMAC capability claims are attempt/version/24-hour bound and never stored raw; only detected JPEG/PNG/WebP metadata, checksum, and an opaque private key can be reserved. The store interface has only keyed `put/get/delete`; no public URL/list/presign/browser credential/provider adapter exists. Reservation/reconciliation reaches `awaiting_manual_check`, never `paid`; protected staff must explicitly externally reconcile then confirm/reject with expected revision. `P6_INSTAPAY_PROOF_RUNBOOK.md` records the local trace and deferred P0b/P8 storage/risk/rehearsal procedure. There is no P6 public upload route, foundation mount, or runtime/UI change.

Do not point this package at a customer/staff database, add a secret, configure an Access or Turnstile application, start a public listener, or wire `runtime/` to it before P0b.
