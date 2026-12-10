# P8 protected workspace and public-flow contract runbook

**Status:** local/synthetic and unmounted only — 2026-11-29. This is repository evidence, not a deployment, owner-account task, staff test, payment activation, browser review, or statement that a public flow is live.

## What P8 contains

P8 adds four framework-free TypeScript contracts below `src/workspace/`:

- `p8-contract.ts` limits workspace views, safe problem shapes, opaque IDs, bounded reads, relative API paths, and display-only payment states. Its finite state set mirrors every current P2/P6/P7 order state, including transient proof/gateway states and terminal failed/expired/voided/refunded states; display never creates payment authority.
- `p8-admin-client.ts` maps only current P4–P6 protected reads and commands to same-origin request objects. Its one Analytics view uses two explicit reads: `order_analytics` maps to P5’s `/api/v1/admin/analytics/orders`; `workflow_analytics` maps to P4’s `/api/v1/admin/analytics/workflows`. It uses the P3 CSRF header convention, expected revisions, `Cache-Control: no-store`, bounded current synthetic date ranges, and the exact `Africa/Cairo` appointment field. It has no `fetch` implementation.
- `p8-public-flow.ts` maps only the existing P4/P5 public quote, COD order, Custom-call, and mobile-list paths. It represents quote-stale, conflict/idempotency, unavailable/config, payment-unavailable, and generic input-or-Turnstile rejection without claiming an unverified cause. Its only manual-transfer display state says **awaiting review**, never paid.
- `p8-workspace.ts` renders a pure accessible protected-workspace representation for Orders, Customers, Custom calls, Subscribers, and Analytics. It contains no data source, samples, browser state, products/inventory/people/settings screen, or payment command.

P8 intentionally adds no route, adapter, listener, Worker/default export import, static `runtime/` import, dashboard adaptation, provider URL, browser storage, external request, secret, credential, raw proof data, card field, payment-status override, refund/void control, or EasyKash integration. `P8_WORKSPACE_ROUTE_MANIFEST` and `P8_PUBLIC_ROUTE_MANIFEST` are both empty and their assertion must continue to pass. `runtime/dashboard.html` is a separately published zero-record staff-workspace shell; `runtime/index.html` keeps the Custom-call endpoint empty. P8 does not make either runtime document an API client.

## Local synthetic contract trace

1. Render each allowed view with `loading`, `empty`, `error`, `conflict`, and `denied` feedback. Confirm the navigation, skip link, focus target, live status, escaped message, and read-only payment-state wording in `test/p8-workspace.test.ts`.
2. Create a protected read object. It can only target the P4/P5/P6 list/detail, `analytics/orders`, `analytics/workflows`, subscriber-export, or proof paths; all reads are `Cache-Control: no-store`. The former ambiguous `/api/v1/admin/analytics` path is not a valid P8 contract. Subscriber CSV is a deliberate bounded GET with `Accept: text/csv`.
3. Create a permitted command object. Its exact body includes P5’s COD `collection_confirmed: true`, P6’s `external_match_confirmed: true` or bounded `rejection_reason`, and P4’s strict notes/follow-up/appointment/appointment-cancel/close shapes. Follow-up and appointment timestamps must be explicit-offset, bounded, and civil-calendar-valid; the appointment body always includes `time_zone: "Africa/Cairo"`.
4. Send objects only to an injected fake transport. The contract has no network implementation. A private-proof request only asks the protected P6 read path with `no-store`; it neither decodes, caches, nor persists proof bytes.
5. Create a public quote or idempotent P4/P5 submission object. The body remains in the one call; no idempotency key, Turnstile token, quote capability, raw proof, PII, or payment state is stored by P8. Convert only server-unwrapped safe data to an honest receipt. A browser-visible `paid` state has no success receipt.
6. Confirm the foundation Worker still answers `404` for the P8 protected route, proving no P8 seam is mounted.

## Deliberate local regression proof

For the P8 exit record, deliberately change the `P8_WORKSPACE_ROUTE_MANIFEST` from empty to a synthetic route, run the focused P8 test, and observe `assertP8RouteManifestIsUnactivated` fail. Restore the exact empty manifest before every final verification command. This guard proves that a P8 route cannot quietly become mounted through the manifest. The recorded outcome appears in the P8 completion record after the mutation and restoration are performed.

## Deferred L5–L11/P0b activation evidence

Do **not** perform any of these actions while P8 is code-only. They are final P9 owner-account and controlled-launch work after P8 has been merged:

1. Owner-controlled domain/DNS, Cloudflare account, billing/recovery/MFA, exact public/admin hostnames, Pages/Worker routing, and a decision to remove or permanently isolate the public zero-record dashboard shell.
2. Current Cloudflare Access issuer/AUD/JWKS, three approved staff emails, session duration, direct-origin denial, revocation/offboarding rehearsal, CSRF/origin/Fetch-Metadata browser evidence, CSP review, and approved staff/device accessibility walkthroughs.
3. Current Turnstile site/server-side configuration, action/hostname checks, public-origin/body/rate-limit evidence, idempotency/retry trace, and approved public receipt copy. A real renderer must show P8 errors, refresh/retry, focus, touch, and screen-reader behavior without exposing PII.
4. Owner-approved catalog, policy/copy, database/storage/account/backup/restore evidence, synthetic staging records, and the L0-established separate P5 order-analytics/P4 workflow-analytics route contract before any protected workspace is served.
5. Official business InstaPay recipient/QR/reconciliation procedure, DEC-11 transfer-note-code entry/search rehearsal, named payment-review queue cadence/escalation, private-object risk/retention/restore evidence, and staff denied/authorized proof-view rehearsal. No browser upload or manual-transfer receipt may be enabled without a separately reviewed server route.
6. Paymob merchant onboarding and current test/live integration, callback HMAC/canonical-field, hosted return, inquiry/recovery, payment-support/reversal, and card-disabled-on-failure evidence. EasyKash stays an evaluation-only alternative until the owner supplies current merchant-specific official integration/callback/inquiry/recovery evidence for a separate reviewed decision.

A failed P9 item is a launch blocker and must return to the owning phase; it is not a reason to create a bypass or turn an unmounted P8 object into a live feature.
