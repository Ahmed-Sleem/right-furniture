# P7 Paymob Hosted/Unified Checkout runbook

## Scope and hard boundary

P7 is **local, synthetic contract evidence only**. It creates no Paymob merchant, key, HMAC secret, card integration, notification URL, return URL, account, provider request, customer/order/payment record, Worker binding, public card route, return route, webhook route, dashboard control, `runtime/` change, listener, or deployment.

The foundation remains fail-closed with `RF_PAYMOB_MODE=disabled`. `src/app.ts` and `src/adapters/worker.ts` still expose only the P1 health route. `P7_PUBLIC_ROUTE_MANIFEST` and `P7_PROVIDER_ROUTE_MANIFEST` are both intentionally empty. `P7PaymobHostedCheckoutWorkflow` and `createP7PaymobWebhookHandler` are isolated dependency-injected test seams; neither is imported by the foundation Worker/default export. A browser redirect is not implemented and has no payment authority.

P7 accepts no PAN, CVV/CVC, embedded card field, saved token, provider secret, raw callback body, or EasyKash configuration. The local callback parser temporarily contains only the documented transaction-callback field family required for canonical fixture tests. Its canonical order and any expiry-event resolver are **not a production promise**: P0b requires owner-provided current official merchant test/live samples and exact revalidation before a callback handler can be mounted.

## Local synthetic trace

Run:

```bash
npm --prefix archive-extras/backend run verify
```

`test/p7-paymob.test.ts` creates a fresh PGlite database and a synthetic card order. It injects a deterministic merchant-reference factory, a fake Paymob client, local HMAC key material, and local signed callback fixtures. It opens no network connection and has no provider host, SDK, credential source, or account.

The exercised flow is:

1. `validateP7WorkflowConfig` accepts only a local `test` or `live` label when credential environment and card-integration environment match exactly. This validator reads no environment variable or secret and cannot activate the foundation configuration.
2. `P7PaymobHostedCheckoutWorkflow.start` first commits one card `gateway_initializing` `payment_attempts` row with a random opaque merchant reference, event, and audit record. Only after that transaction completes does it call the injected `P7PaymobClient.createIntention` contract. A coherent synthetic order/intention response binds both IDs and moves to `awaiting_gateway`; only a safe hosted continuation is returned.
3. An injected ambiguous-create error moves the existing local attempt to `gateway_unknown`, returns `recovery_required` without a continuation, and forbids a blind second create. An injected inquiry can bind a matching provider order/intention and move only to `awaiting_gateway`, or establish `failed`. Inquiry correlation is deliberately not card-payment authority; even an inquiry reporting paid remains `awaiting_gateway` until a verified callback.
4. `P7PaymobCallbackVerifier` strictly parses the bounded fixture shape, creates the documented field-order concatenation, verifies SHA-512 HMAC through Web Crypto constant-time comparison, and returns only a SHA-256 digest plus correlation fields/outcome. It stores no raw callback object, source fields, or HMAC value.
5. The explicit callback seam checks one `hmac` query value, bounded JSON, HMAC, provider order plus local merchant reference, exact integer piastre amount, `EGP`, configured integration, legal state, and provider-event replay identity. A valid matching callback atomically updates the local payment/order state and appends callback/event/audit evidence. Invalid HMAC, wrong amount/currency/integration/order/reference, malformed body, duplicate HMAC parameter, browser return, and the foundation’s unmounted webhook path cannot mark a card payment paid.
6. The default local fixture maps documented pending/failed/void/refund flags. A separately injected expiry fixture proves the legal `expired` transition without claiming that the temporary field list establishes Paymob’s current expiry semantics. P0b must confirm the actual test/live event mapping. A later refund event retains the original purchase transaction on `payment_attempts` while the append-only callback table deduplicates the separate provider event.

Checked migration `0006_p7_card_gateway_invariants.sql` tightens recovery to `gateway_unknown → awaiting_gateway|failed`; it does not permit unknown directly to paid, expired, or voided. The same migration also permits only one `payment_attempts` row per order, closing a concurrent hosted-create race before a provider client can run. Existing method immutability, provider-ID uniqueness, callback replay uniqueness, append-only records, and card state guards remain in force.

## Deferred P0b/P8 activation procedure — not authorized

Before a Paymob request, account/onboarding action, secret/integration creation, card option, callback/return route, or real payment can exist, obtain and record all of the following:

1. Owner-controlled Paymob merchant onboarding, billing/recovery/MFA ownership, intended payment methods, test versus live integration identifiers, current hosted/Unified Checkout creation contract, and exact notification/redirection hostnames. Test credential/integration and live credential/integration must be matched and separately evidenced.
2. Current official merchant-specific Paymob test and live callback samples plus documentation version/date: exact HMAC query extraction, field list/order, boolean/null/numeric rendering, SHA-512 secret encoding, callback variants/retries, provider transaction/order/intention/merchant-reference semantics, success/failure/pending/expiry/void/refund/reversal events, and expected HTTP acknowledgements.
3. Current official inquiry/recovery procedure verified in the merchant test environment. Rehearse timeout/ambiguous intention handling from local merchant reference through provider dashboard/inquiry/callback correlation without creating a second charge. If reliable recovery evidence is absent, cards remain disabled.
4. Owner-approved payment, refund/reversal, settlement, dispute, support, privacy/retention, customer messaging, accounting, and incident procedures. There is no staff card-paid/refund/void control; any later support surface must preserve provider-authoritative callbacks and immutable evidence.
5. Owner-controlled production database migration/backup/isolated restore, public/admin host/domain routing, Access/offboarding, Turnstile/abuse controls, and P8 checkout/dashboard integration review. Mount only a reviewed adapter that uses this bounded correlation flow; do not add direct browser card collection or raw callback persistence.
6. Sandbox success/failure/cancel/return/callback/replay and reversal rehearsal, then explicit owner launch authorization. Keep GitHub Pages/static checkout non-persistent until the separate deployment and P8 decisions are complete.

## EasyKash evaluation — deferred

EasyKash may be an Egypt-focused alternative worth commercial comparison, but P7 does not select or implement it. Publicly discoverable material was insufficient to freeze one safe, universal callback/HMAC/inquiry contract; merchant/product/version fields may vary. Before changing provider, the owner must choose it and supply current official per-merchant hosted-checkout, test/live callback-signing/canonicalization, inquiry/recovery, reversal/refund, settlement, supported-method, ownership, and sandbox evidence. Do not add EasyKash routes, secrets, SDKs, or generic verifier code before that decision.

## Deliberate guard-mutation evidence

On 2026-11-29, the local SHA-512 constant-time comparison was deliberately replaced with unconditional success. The focused altered-HMAC test failed with `200 !== 401`; the verifier source was then restored byte-for-byte. The checked `0006` recovery trigger was separately mutated to allow `gateway_unknown → paid`; the focused SQL guard test failed with `Missing expected rejection.` and the migration was restored byte-for-byte. These are local regression proofs only, not Paymob sandbox evidence.
