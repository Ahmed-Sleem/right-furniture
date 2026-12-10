# P6 private InstaPay proof/review runbook

## Scope and hard boundary

P6 is **local, synthetic code evidence only**. It introduces no business IPA, recipient name, QR, bucket, provider account, storage credential, public upload endpoint, public object URL, database account, real transfer/proof/customer/order, listener, deployment, or `runtime/` wiring.

`src/workflows/p6-workflow.ts` is a library-only contract. It is deliberately **not** a Hono public multipart handler and is not imported by `src/app.ts` or the current Worker default entrypoint. The only P6 Fetch seams are protected review/read seams in `src/adapters/p6-*.ts`; they reuse the P3 host, Access assertion, exact mutation Origin/CSRF/Fetch-Metadata, redacted logging, no-store, and security-header boundary. P0b and the later P8 route-wiring decision remain mandatory before any proof submission can be publicly reachable.

## Local synthetic proof flow

Run:

```bash
npm --prefix archive-extras/backend run verify
```

`test/p6-proofs.test.ts` creates a fresh PGlite database, a synthetically seeded InstaPay attempt/reference, a local HMAC key, locally signed Access-style assertions, and an in-memory private-object adapter. It makes no network request and stores no real image/transfer information. The seed is a fixture only: **P6 does not create an order, issue a customer transfer-note code, provide a public manual-transfer order flow, or expose a staff code-search queue.** L4 first chunk generates and freezes an internal code during P5 InstaPay creation. Its second chunk optionally initializes the initial claims/instruction snapshot in that same transaction and returns a library-only continuation usable by this P6 workflow; existing HTTP receipts remain code/capability-free. The legacy P6 prepare method refuses attempts bearing the L4 snapshot marker, including after interrupted recovery, so it cannot silently reissue a managed capability. The missing connected capabilities are still later L4/L5 work and remain unmounted.

The tested flow is:

1. `P6ProofCapabilityService` issues a compact HMAC-authenticated claim bound to the pre-existing attempt UUID, opaque order reference, incremented capability version, and an exact 24-hour expiry. The raw capability is never persisted. Guessed, altered, wrong-attempt, expired, stale-version, and used claims fail closed.
2. `P6ProofWorkflow.submitProof` accepts exactly one byte array and detects JPEG, PNG, or WebP from binary structure instead of a supplied filename or declared MIME type. It rejects multiple inputs, unknown signatures, structurally incomplete/truncated containers (including malformed WebP chunk framing), sizes above 2 MiB, dimensions above 4096 on either axis, and more than 12 million pixels. This is strict framing/type/dimension control, **not** full codec decoding, malware scanning, or re-encoding.
3. The repository atomically changes only `awaiting_proof → proof_reserved`, consumes the matching capability version, creates one opaque application-owned random object key, and saves metadata/checksum only. It records no original filename, proof bytes, raw capability, object URL, or customer claim of payment in PostgreSQL/logs.
4. The injected private store offers only `put`, keyed `get`, and keyed `delete`: no listing, URL, presigning, browser credential, or provider implementation. A matching object finalizes `proof_reserved → awaiting_manual_check`; a missing/corrupt/mismatched known reservation is purged/abandoned and returns to `awaiting_proof` for a future newer capability. The bounded reconciler never lists objects and never replaces an accepted proof.
5. Protected staff can read an accepted proof only through the unmounted admin seam. The response uses `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, the inherited restrictive sandbox CSP, and a generated fixed attachment name. There is no public read route.
6. A protected staff member must explicitly supply external reconciliation confirmation to transition an accepted `awaiting_manual_check` attempt to `paid`, or supply a bounded reason to transition it to `rejected`. Neither operation changes order status. Both append order/audit events; rejection retains the accepted private proof metadata/object mapping.

### L4 chunk 3 — optional library submission retry context

`submitProof(capability, files, { orderReference, idempotencyKey })` optionally binds the expected reference and existing bounded high-entropy key validator. The old two-argument form stays one-shot. HMAC/expiry and strict image validation still precede reservation/replay; no public parser/handler/composition is added.

`reserveProof` reuses P2 `claimIdempotency` in the same transaction as capability consumption, proof reservation, order/attempt transition and evidence. Its internal scope/route are `p6-proof-submission` / `instapay-proof`. The append-only fingerprint contains only verified claim fields and detected image metadata/checksum; the safe response reference is an opaque proof UUID, never a token/object key/filename/byte payload. Its replay window ends at the original capability expiry, with no renewal. Changed keys cannot bypass the consumed capability; changed content/claims under the same key fail closed; transaction faults leave no key or partial reservation.

- An exact accepted retry returns only the original `{ paymentState: "awaiting_manual_check" }` acknowledgment. It does not read/write/delete the private object, append evidence, advance state, or disclose later paid/rejected staff status.
- An exact reserved retry **never puts, deletes or abandons**. A matching existing keyed object may pass the existing finalizer. Missing/corrupt/unavailable objects fail/defer without changing reservation state. Only the bounded reconciler retains cleanup authority; do not reinterpret an in-flight retry as a replacement or reissue flow. Abandoned/expired managed claims remain support-only.
- P5 order-receipt retry after consumption still returns `support_required`; this does not redistribute the capability. Upload replay requires the original still-live in-memory capability, original reference/key and identical image. DEC-01 is not silently resolved.

`test/p6-submission.test.ts` covers the eight positive/adversarial cases, including rollback and an overlapping retry while the original private put is paused after reservation commit. The managed L4 receipt test proves that original initial claims participate without legacy reissue. These are local PGlite/in-memory tests, not real multi-connection PostgreSQL contention, store consistency, browser, retention/policy or production evidence. Multipart parsing and the full host/origin/rate/Turnstile/receipt bundle remain required later L4 work.

The checked `0005_p6_proof_invariants.sql` migration requires accepted timestamps and legal `reserved → accepted|abandoned` proof transitions while freezing proof metadata. Existing P2 partial uniqueness and accepted-proof immutability remain in force.

## Deferred P0b/P8 activation procedure — not authorized

Before creating a storage account/bucket, issuing a real capability, exposing recipient information, mounting a public proof route, or collecting a real proof, obtain and record all of the following:

1. Owner-approved official business InstaPay IPA, recipient display name, approved QR, and exact current public amount/code presentation. L4 must issue one server-persisted unique non-sequential human-readable transfer-note code per attempt and tell the customer to enter it in transfer notes. Before enablement, DEC-11 requires a controlled real-InstaPay rehearsal proving the final code alphabet/length can be entered and exactly searched in collected-payment history. A browser "I paid" signal remains awaiting review only.
2. Owner-approved image-risk, privacy/retention/deletion/payment-review policy, **named review owner/cadence**, unmatched/aged-transfer escalation, and support wording. DEC-12 must also name tax/invoice, cancellation/refund/reversal, consumer-support, and payment/data-incident ownership. If malware scanning/re-encoding becomes a policy requirement, select and test an approved mechanism before launch; do not claim the P6 structural checks provide it.
3. Owner-controlled private object storage, billing/recovery/MFA, least-privilege application access, non-public/no-list policy, encrypted backup retention/cost, and failure/recovery ownership. The production adapter must retain P6's narrow keyed `put/get/delete` contract and must not expose browser credentials, public URLs, broad/permanent presigns, or listing.
4. Owner-controlled PostgreSQL/migration/backup evidence, a fresh production migration, and an isolated encrypted restore rehearsal containing a representative private object plus its database checksum/key mapping. Verify authorized read, checksum/metadata match, retention handling, RPO, and RTO; PGlite and the in-memory test adapter are not production evidence.
5. Separate approved public/admin hosts, P3 Access exact emails/session/offboarding rehearsal, public body/rate/Turnstile rules, a reviewed Worker multipart streaming/body-limit implementation, and P8 UI wording/accessibility/error-state review. The public route must call the existing bounded workflow rather than add direct storage access.
6. Explicit owner staging/production launch authorization after a staff reconciliation rehearsal. Keep the static checkout/dashboard and Pages site disabled/non-persistent until that decision.

Do not add a second-proof/replacement UI, arbitrary uploads, proof-byte/original-filename persistence, direct bucket browser access, a public object listing/link, recipient settings UI, inventory/shipping features, or any implication that proof upload marks an order paid.
