# Leader review of Agent A — native business source, not selected runtime acceptance

> Chunk58 historical acceptance boundary below. Chunk59 adds the [native delivery-ledger prerequisite](NATIVE_TELEGRAM_LEDGER.md); full A2 receipt/recovery/runtime gates remain open.

## Provenance and disposition

Reviewed immutable worker `99f86c418ed22cefc7ea5baf3abfcf2c38e3a0c7` from `arena/19f379d0-right-furniture`, based on `6ade86e8718888949d8b181eebeba3462ad4bdee`, against leader `0009c43f262aa64c9e5aff5bd57f5b2107ac934a`. No worker/main merge or wholesale shared-file replacement. Adopted only **37 previously absent owned files**: eight native modules, ten SQL sources, twelve nested native suites, two native test supports, five historical worker documents. Leader separately owns the new lifetime adapter, central suite registrar and acceptance tests. No dependency/configuration/default application changes.

Worker shared PG/P6/P8/UI/tests/global records were **not adopted**. In particular the worker's manual InstaPay confirmation patch changes validator, admin, workflow and PG repository together; the leader's legacy three-argument API has not silently become the worker's code-and-amount contract. **Historical GAP-A-P6-CONFIRM-CONTRACT (local contract closed by Chunk61 below):** cohesively inspect and implement explicit code/amount confirmation in the selected manual-payment chain, including malformed/stale/wrong-code/wrong-amount/CSRF/state/replay cases, rather than porting one signature. Native A already has its own explicit-match tests; this is not proof that the unmounted selected HTTP path is complete.

The original worker evidence is historical (some pages still describe 45 native tests). Leader independently reproduced **67/67 native tests**, zero failures, and TypeScript against current leader before fixes. Those tests were previously outside central `test/*.test.ts`. New `test/parallel-agent-a.test.ts` explicitly imports all twelve suites. There is no production import of the test registrar.

## Ordinary source reviews and corrections

Review 1 traced actual native bindings/errors/IDs/cursors, schemas/invariant triggers, idempotency/claim-only writes, consultations/subscribers/appointments, catalogue/order snapshots/COD, private metadata/reservations/reconciliation/manual review, analytics and dormant card callback/correlation paths against the shared validators and immutable worker diff. Native D1 uses bound values, integer piastres/epoch time, static SQL, ordered atomic batches and in-batch guard assertions, not a PostgreSQL executor shim. Historical source migrations are retained byte-exact; none applied remotely.

Corrected findings:

- Sparse arrays could bypass `.some`/`.every`. Materialized iteration now rejects missing batch entries and row holes; invalid/empty input batches fail before I/O. Result rows remain objects, never primitive/array rows.
- Native error text could become an arbitrary supposedly safe domain code or arbitrary identifier pair. `errors.ts` now owns frozen closed runtime domain and retry-constraint sets. Only `orders.public_reference`, `payment_attempts.manual_reference`, and `payment_attempts.order_id` are recognized collision/race identities. Unknown native text/typed error identities become generic unavailable errors, not SQL/private details.
- Missing/malformed result count metadata could normalize failure into zero. Count helpers now strictly reject missing/negative/fractional/nonfinite/non-number values and malformed metadata; row counts use the same validated row owner. These helpers do not assert database commit cancellation.

Review 2 checked final request ownership, capture/escape/cross-scope behavior, abort and deadline semantics, actual one-database A+B/native rollback test, test registration, active entry-point isolation, immutable schema/owner checklist boundaries, and retained A2/runtime/operational gates. Fault review rejected one behavior-equivalent binding-validation mutation and improved the statement-ownership test so an assertion inside a sanitized callback could not masquerade as the intended assertion evidence. Repeated accepted final faults afterward. These are **two ordinary engineering self-reviews**, not the later explicitly authorized formal audit.

## Hidden integration contract

`src/adapters/d1-business-request.ts::withD1BusinessRequest` accepts the native structural D1 port. It reuses `withinReceiptLifetime` and its **30-second maximum** for the complete callback. A child signal is retired on success/error/parent abort/deadline. Database methods and prepared-statement methods are captured once. Entry/completion checks fence queries/batches and continuation results. A request-local WeakMap owns prepared/bound statements; forged, sparse, raw-native or cross-request statements cannot enter a batch through this port. Escaped ports/statements cannot execute after callback retirement.

No SQL translation, `BEGIN`, interactive transaction emulation, PG cast rewriting or new business authority. The existing repositories use the same narrow port. **An already-entered native SQL operation can still commit after abort/deadline.** The adapter does not isolate a hostile callback retaining the original database binding or arbitrary other side effects. Generic failure is not rollback proof; retry must read authoritative state and use existing idempotency/revision guards. No global/client cache, route registration, environment discovery or profile activation.

The combined local test applies actual A schemas and the complete ordered B schema to one Miniflare D1, creates a real native COD order through the scoped port, runs synthetic-provider login through real B session persistence and the protected staff boundary, rejects bad CSRF, projects the authenticated `github:` actor into native audit, proves a deliberately failed audit aborts the whole native command, then proves a successful order contact and stale revision rejection. Test-only route registration is not an application route. This is bounded coexistence/command proof, not full receipt/business workflow acceptance.

## Verification evidence

- Independent original A baseline: TypeScript and **67/67 native** PASS (123296.7 ms).
- Corrected native registrar + leader suite: **78/78**, zero failures (118505.5 ms); leader suite **11/11**.
- **14/14** final deliberate source faults made the intended assertions fail: sparse batch, sparse rows, open domain mapping, open constraint mapping, missing count normalization, preabort, retirement, statement ownership, method capture, prompt abort, deadline, registrar membership, authenticated audit actor, sequential/non-atomic command execution. Disposable backend copies restored byte-exact after each; workspace source not mutated. Additional native-suite throw sentinel proved the registrar actually executes nested suites, then restored exactly. Original green rerun followed.
- Full central/focused/planning/build/browser/dependency/publication results are recorded in the four permanent working records after observation, not predicted here.

## Remaining acceptance gates — not closed

**A1 is the PG0001–0010 business source port**, including historical private proof metadata and dormant card compatibility. **A2 Telegram delivery/receipt/recovery/handoff persistence is absent.** Do not mount private-file/image processing or proof-viewer routes to pretend A1 satisfies the selected no-file target. No permanent proof bytes or staff viewer/download/proxy introduced. Backend image semantics/OCR/authenticity/malware claims remain forbidden; frontend processing only, bounded transport/auth/abuse checks. Telegram receipt acknowledgement is not payment or exactly-once delivery. Staff must independently verify actual funds.

Next engineering work: reconcile actual existing Telegram T0–T4 workflow/store/route contracts with native A2 persistence; finish explicit matched manual confirmation cohesively; then selected native A+B runtime/no-file history/full receipt acknowledgement+retry/manual actions, native resource/query/primary tests and operational cleanup/retention/Free/independent restore. C remains hidden until those gates and actual auth/hosted/phone acceptance. $0/no payment method/no paid fallback, Cloudflare+GitHub with only the narrow Telegram exception. No setup or secrets requested now.

Owner testing/notes/fixes precede separately authorized formal audit; late real product population/recommendations/Collections compatibility and delta/full regression precede a separate final launch. All 22 owner checks remain pending and unchanged. Cloud/security/secret/migration/provider/deploy/main merge/launch actions were neither authorized by this local source acceptance nor performed. Not newly owner-test-ready; no full-readiness or perfection claim.


## Chunk61 leader-owned shared contract integration

GAP-A-P6-CONFIRM-CONTRACT is locally closed: strict P6 HTTP code/amount/explicit true, shared parser, P6 admin/workflow/PG row-locked+UPDATE exact matching, P8/admin command propagation and native parser reuse, with protected malformed/missing/wrong/stale/replay/auth/CSRF/audit-rollback tests. This is a cohesive leader implementation, **not** retroactive adoption of worker-owned global changes. Native initial continuation and automatic event manifests are explicitly opt-in. Full selected no-file native runtime/UI and GAP-A2-NATIVE-TELEGRAM remain OPEN; no selected hosted/phone/owner acceptance inferred. See Chunk61 canonical contract and four records for final observed verification.
