# P5 authoritative quotes, orders, customers, and COD runbook

## Scope and boundary

P5 is **repository-local, synthetic code evidence only**. Its quote/order and protected order/customer Fetch handlers are exported only through explicit Node/Worker seams in `src/adapters/p5-*.ts`. They may be composed only by explicit synthetic dependencies in the shared composition seam. The default Worker injects none; `src/app.ts`, `runtime/`, Pages and listeners do not activate them. This runbook does not authorize a public checkout, a real database/customer record, Cloudflare configuration, payment collection, provider call, storage, deployment, or staff session.

P5 uses the P2 PostgreSQL schema, shared append-only idempotency helper, and P3 protected-admin boundary. It adds no dependency and no real catalog reader: a bounded, reviewed **synthetic** catalog is injected into the test seam. A future production catalog configuration must be separately owner-reviewed under P0b; the browser catalog remains non-authoritative.

## L3 catalogue and transaction evidence

`src/workflows/l3-catalog.ts` is the versioned seven-product/eleven-variant candidate authority, not an owner-approved production price list. Its deterministic display projection is generated from the same input; nothing imports the runtime browser catalogue. `test/l3-catalog.test.ts` exhaustively checks labels, IDs, integer prices, fee, projection, and quoting. `test/l3-order-factory.test.ts` covers COD/InstaPay/card-disabled receipts, exact attempts/totals, idempotency/concurrency, forged price/fee/version rejection, and complete rollback after line and audit faults. Historical migrations are unchanged; their existing constraints suffice. No production reader, route, transfer code, proof workflow, or payment is activated.

## L4 first chunk — internal transfer-code persistence only

`src/workflows/l4-transfer-code.ts` now inserts each newly created synthetic InstaPay attempt with one native-Web-Crypto random transfer reference. The conservative candidate format is `RF-` plus 12 unambiguous base32 symbols (60 random bits), **not DEC-11-approved production policy**. `P5OrderRepository.createOrder` calls it inside the existing order transaction after idempotency/quote validation; COD/card and exact replay do not allocate codes. The existing unique index arbitrates collisions with targeted `ON CONFLICT (manual_reference) DO NOTHING RETURNING id`; at most five candidates are tried. Exhaustion or malformed/failed generator returns generic unavailable and rolls back the entire order/idempotency/customer update. Other SQL constraint failures propagate, not retry.

Only `payment_attempts.manual_reference` persists the code. Existing receipts, general order/customer/analytics reads, event/audit and idempotency records expose none of it. Forward migration `0007_l4_transfer_reference_immutable.sql` freezes reference changes/clearing/late assignment and attempt/order identity changes on UPDATE while leaving capability/state updates legal; `0001`–`0006` remain unchanged. Upgrade tests preserve an older differently formatted synthetic code without backfill.

**L4 is not complete:** chunks2–4 below now supply synthetic receipt/upload code; protected queue/search/detail, P8 models and the full fake storyboard remain later chunks. No production recipient, default/public operational route activation, recovery/reissue or payment is enabled. DEC-01/02/11 and P0b remain open.

## L4 second chunk — opt-in library receipt, not an HTTP payment option

`P5RepositoryOptions.instapayReceipts` may explicitly inject `L4InstapayReceiptService` in a local test fixture. Its strict `mode: synthetic` configuration accepts only bounded version/label/test-domain-address instructions, never a real business IPA, QR, URL, recipient, secret or deployment setting. Fresh P5 creation initializes version 1/expiry/public-instructions snapshot inside the same order transaction and calls the existing P6 HMAC signer before commit. The library continuation contains only `awaiting_proof`, the persisted code, exact attempt/order total in EGP, the instruction snapshot, and the short-lived capability/expiry. Signing failure rolls back the entire order/evidence/idempotency, not just receipt metadata.

Same-key normalized-fingerprint/TTL validation precedes replay. While original claims are still live, unconsumed and version 1 with both records awaiting proof, replay signs exactly those persisted claims and returns the original instructions, even if injected configuration has changed. It does not call P6's legacy incrementing issuer. Expired/consumed/state-changed or legacy/uninitialized claims yield only `support_required`, with no token/code/new transfer instruction or replacement. An expired idempotency key still conflicts. Keep the original signing key for its capability lifetime under the later approved operational key-retention policy; this chunk does not configure keys or rotation.

Forward-only `0008_l4_manual_instructions_snapshot.sql` adds the missing immutable instruction snapshot so retries do not pick up a changed recipient. It permits initial assignment only with fresh version-1 claims and blocks snapshot mutation/clearing. Historical snapshots remain NULL. P6's legacy prepare path refuses receipt-managed attempts, including after interrupted reservation recovery. P6's existing reserve/private-put/finalize algorithm accepts the generated capability exactly once and ends awaiting manual check, never paid.

**Receipt injection alone is not HTTP opt-in:** even an explicitly receipt-enabled repository has its continuation omitted by that handler's explicit safe projection unless the complete chunk4 `instapayProof` option is supplied. No default Worker capability, public lookup or runtime UI is added. DEC-01/02/03/11 and P0b remain unresolved activation gates.

## L4 fourth chunk — explicit synthetic HTTP receipt/proof bundle

`P5PublicHandlerDependencies.instapayProof` must supply literal `mode: synthetic`, the existing P6 workflow and a functioning injected limiter. Construction also requires the repository's synthetic receipt service and `.test` public host. Composition requires a complete protected P6 capability with **the identical workflow object**; otherwise the whole P5 quote/order/upload bundle is generic unavailable. The normal P5 bundle without the option keeps its minimal old receipt. The default Worker/L2 modes/runtime remain unchanged.

Original eligible InstaPay order receipts use `projectL4InstapayContinuation`'s explicit snake-case allowlist: `kind`, `transfer_code`, `expected_total_piastres`, `currency`, bounded `instructions` and `proof_upload` capability/expiry. No object spread, customer detail, private object mapping or live staff state is added. Exact eligible order retry returns that same continuation; after expiry/consumption it returns only `{ kind: support_required }`. COD has no continuation; card still rejects before persistence.

P5 delegates the one P6 public manifest path to `p6-public.ts`, not to direct object storage or duplicated upload logic. See the P6 runbook for exact multipart/security bounds. `test/l4-public-proof.test.ts` covers complete Node/Worker receipt/upload/retry, incomplete/malformed/protected-pair gates, default/COD/card omission, and safe failures. Chunk5 adds the bounded protected review queue/exact-code/state search/detail in the existing P6 seam; chunk6 completes P8 models and the whole fake storyboard locally (see P8 runbook). P5’s shared lifecycle transaction now also prevents unpaid prepaid confirm/complete, while contact/cancel and COD remain available. This is no operational public transfer option or approved recipient/provider/rate policy.

## Local synthetic trace

Run:

```bash
npm --prefix archive-extras/backend run verify
```

`test/p5-orders.test.ts` creates a fresh in-memory PGlite database, applies the checked migrations, injects local catalog configuration, a synthetic quote-capability service, a local Turnstile-result verifier, and locally signed Access-style assertions. It makes no network request.

The exercised trace is:

1. `POST /api/v1/public/checkout/quote` receives exact-host/origin, bounded strict JSON with 1–30 distinct server-recognized product/variant lines and 1–20 quantities. It calculates tax-inclusive integer piastres from the injected server catalog, adds exactly one `100000` piastre delivery fee, and returns a short-lived opaque quote capability. Browser price, fee, subtotal, total, status, and payment fields are rejected rather than trusted.
2. `POST /api/v1/public/orders` requires the exact current quote capability with a valid, strictly future expiry, a high-entropy idempotency key, exact host/origin, and an injected `checkout_order` Turnstile result. A malformed or expired verified-capability expiry fails closed as `quote_stale`. The L3 local/test factory accepts `cod` and `instapay`, with required `cardPaymentMode: disabled` configuration. The response is a non-PII submitted-for-contact receipt with `status: new` and `payment_state: pay_on_delivery`; it never says paid, confirmed, or completed. InstaPay instead returns `payment_state: awaiting_proof`. It exposes code/capability only through the explicit synthetic chunk4 bundle above, never by default and never a paid claim. Card returns unavailable before idempotency or transaction work.
3. The transaction canonicalizes the primary Egyptian mobile, upserts only that customer, freezes submitted contact/delivery/catalog/line snapshots, creates exactly one method-specific payment attempt, and appends order-event/audit evidence. Same-key retries return the original safe receipt only within the configured replay window; changed requests and retries at/after expiry conflict. The append-only key record is never recycled into a second order. A different spare mobile does not merge a customer or alter history.
4. A synthetic P3-protected actor performs `new → contacted → confirmed`, then explicitly records a real COD collection. Collection alone changes only COD payment state to `paid`; it does not complete the order. Completion remains a separate protected action. Cancellation is rejected after completion and every mutation uses expected revision, append-only event/audit records, host/origin/Fetch-Metadata/CSRF checks, no-store, and redacted logs.
5. Protected order/customer reads use opaque cursors and limits. Customer detail returns only the selected primary-mobile customer’s current convenience values and bounded order/consultation history; **P5 alone owns** `GET /api/v1/admin/analytics/orders`, which returns fixed order aggregate counts/money only. P4 separately owns `GET /api/v1/admin/analytics/workflows`; the ambiguous shared analytics path does not exist. Public order-reference lookup does not exist. Node/Worker seam parity is tested and the default L1 composition returns generic `503 service_unavailable` for known P5 paths with no injected capability.

## Deferred P0b/P8 enablement procedure — not authorized

Before any P5 handler can be mounted or `runtime` checkout wording/form behavior can change, record and obtain owner approval for all applicable P0b evidence:

1. A reviewed production catalog/version input with every allowed product/variant label and tax-inclusive integer piastre price, plus an explicit validation/deploy/recovery owner. It must be server-readable only; it may not scrape or trust browser `product-catalog.js` data. Confirm the exact one-per-order `100000` delivery fee and failure behavior for missing/invalid configuration.
2. Owner-reviewed privacy, retention/deletion, contact, consumer, delivery, returns/warranty, and COD-collection operating policy. The receipt/UI must remain truthful about a submitted request until staff has actually contacted, confirmed, and separately collected COD.
3. Owner-controlled public/admin hostnames and same-origin Worker route plan; verify direct-origin rejection, cache/CSP behavior, exact public Turnstile `checkout_order` action/hostname, abuse limits, and static storefront routes together.
4. Three approved staff emails, Cloudflare Access application/session/offboarding evidence, and live revocation rehearsal before any protected mutation. P5 creates no Access application/session.
5. Owner-controlled PostgreSQL/migration/backup/restore evidence before any durable customer/order record. Perform a production fresh-migration and isolated encrypted restore rehearsal before collection.
6. Explicit P8 checkout/dashboard replacement and launch authorization. The public static checkout remains disabled/non-persistent and the public dashboard remains a zero-record disconnected shell. No browser-local cart/newsletter/shell data is migrated as business history.

Do not add inventory/reservation/availability, shipping/carrier state, zone/per-item/free delivery, public order-reference lookup, card intention, proof upload, provider request, settings/products/roles UI, or a payment claim before the owning P6/P7/P8 phases and their gates.
