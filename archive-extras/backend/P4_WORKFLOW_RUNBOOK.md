# P4 Custom calls and mobile-list runbook

## Scope and boundary

P4 is **repository-local, synthetic code evidence only**. Its public and protected Fetch handlers are exported only through explicit Node/Worker test seams under `src/adapters/p4-*.ts`; they are not composed into `src/app.ts`, `src/adapters/worker.ts`, the Worker default export, `runtime/`, or Pages. Nothing in this runbook authorizes a public form, database account, Cloudflare Turnstile/Access configuration, message delivery, deployment, or real record.

P4 reuses the existing P2 PostgreSQL schema and P3 protected-admin boundary. No package was added: Hono, Zod, WebCrypto, the portable SQL executor, and test-only PGlite are sufficient for this phase.

## Local synthetic trace

Run:

```bash
npm --prefix archive-extras/backend run verify
```

`test/p4-workflows.test.ts` creates a fresh in-memory PGlite database, applies checked SQL migrations (including `0004_consultation_workflow_invariants.sql`), creates local signed Access-style assertions, and injects an in-memory Turnstile verifier. It makes no network request.

The exercised trace is:

1. A synthetic public `POST /api/v1/public/consultations` on the exact synthetic HTTPS host/origin uses a bounded JSON body, synthetic Turnstile action/hostname result, and high-entropy idempotency key. It returns only an opaque reference plus `requested`; forged booking fields fail schema validation. Exact duplicate and near-concurrent retries return one request/reference only within the configured replay window; a changed key use or a retry at/after expiry conflicts. The immutable key record is never recycled into a second write.
2. A synthetic staff assertion plus exact host/Origin/Fetch-Metadata/CSRF material performs `contact → follow_up → appointment → booked`. Follow-up and appointment input require a civil-calendar-valid explicit-offset timestamp; appointments also require `Africa/Cairo` and a concrete future time. Calendar rollovers such as February 30 are rejected rather than normalized to another date. A generic `status` route does not exist; an early booking attempt is rejected.
3. The same synthetic staff actor cancels the appointment; its request becomes `follow_up`, with append-only activity and safe audit entries. The trace then books again, completes, and closes won with expected-revision checks.
4. A synthetic public mobile-list submission normalizes Egyptian mobile input, deduplicates by canonical mobile, records source/copy-version/submission count, and exposes only protected bounded search/CSV. CSV requires a bounded date range and fixed maximum row count; over-limit exports fail rather than silently truncate, and formula-like cells are hardened.
5. The test verifies Node/Worker seam parity, redacted admin logs, and that the current public Worker still returns `404 not_found` for P4 public paths.

## Deferred P0b enablement procedure — not authorized

Before any P4 handler can be mounted or browser UI can call it, record and obtain owner approval for all applicable P0b evidence:

1. Owner-reviewed privacy, retention/deletion, contact, and public wording decisions; map the deployed newsletter text to one explicit reviewed copy-version and approved source value.
2. Owner-controlled public/admin hostnames and same-origin Worker route plan; verify direct-origin rejection, cache/CSP behavior, and that static storefront paths remain intact.
3. Cloudflare Turnstile site/secret configuration, separate `consultation_request` and `newsletter_subscribe` actions, expected hostname, bounded body/abuse/rate controls, and observed failure behavior. Implement the provider verifier only after this evidence; P4 currently has an injected interface and no Siteverify request.
4. Three exact approved staff emails, Access application/session/offboarding evidence, and a live revocation rehearsal. P4 routes reuse P3 verification but create no Access application/session.
5. Owner-controlled PostgreSQL/backup/recovery evidence and a direct migration/restore rehearsal before any durable customer/subscriber record.
6. Explicit public dashboard-shell isolation decision and separate launch authorization. The static dashboard remains a zero-record disconnected shell; P4 does not adapt or mount it.

Do not add a campaign, sender, message route, public booking, generic status-to-booked action, payment/order workflow, product/inventory/settings/role surface, or browser-local-data migration as part of P4 activation.
