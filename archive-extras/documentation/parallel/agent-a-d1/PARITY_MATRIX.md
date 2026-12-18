> **Historical worker handoff, not current leader acceptance.** Imported from immutable `99f86c418ed22cefc7ea5baf3abfcf2c38e3a0c7`. Worker counts/claims below are retained as provenance; leader independently reproduced 67 native tests, made bounded corrections and added 11 leader tests. See [leader acceptance and remaining A2/runtime gates](../leader-integration/AGENT_A_ACCEPTANCE.md). No production activation or approval is implied.

# Agent A — PostgreSQL 0001–0010 to native D1 parity matrix

This is a design/traceability matrix, not evidence that a remote migration or hosted parity test has run. `PLANNED` means the native artifact/test must still prove it; `LOCAL` is used only after a command at the current checkpoint has observed the result. `LOCAL` does not mean every boundary, distributed race, or hosted case is proved; remaining coverage is listed in section E. PostgreSQL roles and server functions are intentionally replaced by D1/SQLite mechanisms, not emulated.

## A. Schema and declarative constraints

| PG source | Required business rule | Native D1 design | Command/test owner | Status |
|---|---|---|---|---|
| 0001 customers | Unique canonical Egyptian mobile; required latest contact/activity fields | `customers` strict table, unique mobile, mobile `GLOB` check, epoch-ms activity fields | `D1BusinessRepository` create/upsert + schema tests | LOCAL |
| 0001 orders | Unique public reference; customer FK; immutable monetary/catalogue/contact/delivery snapshots | `orders` FKs, unique reference, checks, snapshot-immutable trigger | order create/detail + mutation tests | LOCAL |
| 0001 orders | Fixed fee 100000 and total = subtotal + fee; nonnegative safe integer money | column checks plus ingress/projection safe-integer guards | quote/create/aggregate tests | LOCAL |
| 0001 orders | Status and payment method/state families must agree | compound `CHECK` for COD, InstaPay, and dormant card states | schema negative tests | LOCAL |
| 0001 orders | Indexed customer and status/created-at history | customer/created-at and status/created-at indexes plus analytics leading-date covering index | keyset and query-plan tests | LOCAL |
| 0001 order_lines | Order FK; immutable product/variant/label/price/quantity/catalogue snapshots | FK, checks, append-only update/delete trigger | create/rollback/immutability tests | LOCAL |
| 0001 order_lines | Quantity 1–20 and nonnegative unit price | strict integer checks | boundary tests | LOCAL |
| 0001 order_events | Append-only order event with actor/request/note/time | FK and append-only trigger | event/audit atomicity tests | LOCAL |
| 0001 payment_attempts | Order FK; method/amount/currency/state consistency | FK, unique attempt per order, method/state checks | create and transition tests | LOCAL |
| 0001 payment_attempts | Unique manual, merchant, provider order/intention/transaction identifiers when present | unique constraints/indexes; nulls remain distinct | collision/correlation tests | LOCAL |
| 0001 payment_attempts | Capability version nonnegative; expiry/consumed metadata bounded | integer checks and command guards | capability tests | LOCAL |
| 0001 payment_callbacks | Paymob-only callback metadata, digest, verification/decision; no raw body | FK, provider check, payload digest checks, append-only trigger | dormant P7 schema tests | LOCAL |
| 0001 payment_callbacks | Unique provider/event identity when supplied | partial unique index | replay test | LOCAL |
| 0001 proof_objects | Attempt FK; metadata-only media/size/dimensions/checksum/key | FK, unique key, media/checksum/dimension/byte checks | reservation/finalization tests | LOCAL |
| 0001 proof_objects | At most one accepted proof per attempt; accepted timestamp equivalence | partial unique index and check; accepted immutable trigger | proof fault tests | LOCAL |
| 0001 consultations | Unique reference; optional customer FK; immutable source/product/contact snapshots | FK, unique reference, snapshot trigger | consultation tests | LOCAL |
| 0001 consultations | Lifecycle family and nonnegative revision | lifecycle check and revision check | transition tests | LOCAL |
| 0001 appointments | Request FK; start/end ordering; active/cancelled state | FK and check constraints | appointment boundary tests | LOCAL |
| 0001 appointments | At most one active appointment per consultation | partial unique index | concurrent booking test | LOCAL |
| 0001 activities | Append-only consultation activity | FK and append-only trigger | activity/audit tests | LOCAL |
| 0001 subscribers | Unique canonical mobile, first/last times, positive count, source/copy version | unique mobile and strict checks | subscriber/replay tests | LOCAL |
| 0001 audit | Append-only actor/action/entity/request/safe metadata | append-only trigger; JSON text safe metadata | audit atomicity/immutability tests | LOCAL |
| 0001 idempotency | Unique scope/route/key; fingerprint, safe reference, expiry; append-only | unique constraint, checks, append-only trigger | replay/conflict/rollback tests | LOCAL |

## B. PG invariant functions/triggers

| PG source | Rule that must not be lost | Native D1 replacement | Verification |
|---|---|---|---|
| 0002 append-only function | No update/delete of lines, events, activities, audit, idempotency, callbacks | SQLite `BEFORE UPDATE OR DELETE` triggers with `RAISE(ABORT, ...)` | direct SQL negative tests |
| 0002 order snapshot function | Freeze public reference, customer, method, catalogue, totals, contact and delivery snapshots | row-update trigger comparing all frozen columns with `IS NOT` | attempted snapshot mutation fails and rolls back |
| 0002 order transition | new→contacted→confirmed→completed; new/contacted/confirmed→cancelled only | `BEFORE UPDATE OF status` trigger with explicit allowed pairs | every legal/illegal pair tested |
| 0002 payment transition | Method immutable; COD, InstaPay, and card state transitions remain legal only as specified | row-update trigger; recovery extension is not enabled by A1 | state-pair matrix tests |
| 0002 accepted proof | Accepted proof cannot be updated/deleted | accepted-state immutability trigger | direct SQL negative test |
| 0002 consultation snapshot | Freeze reference/customer/source/product/contact snapshot | consultation update trigger | direct SQL negative test |
| 0002 booking | Booking requires an active appointment | consultation lifecycle trigger checks appointment existence | booking without appointment fails |
| 0004 consultation transition | Only the reviewed consultation lifecycle pairs are allowed | lifecycle update trigger | full transition matrix |
| 0005 proof transition | Proof metadata immutable; reserved→accepted/abandoned only; accepted timestamp required | proof update trigger plus checks | proof state/metadata tests |
| 0006 one attempt | Exactly one local attempt per order closes concurrent create races | partial-unique-equivalent unique index on `payment_attempts(order_id)` | concurrent creation test |
| 0006 card transition extension | Preserve dormant card recovery states without activation | same payment trigger includes card pairs | dormant state tests; no provider calls |
| 0007 transfer reference | Manual reference, attempt ID, and order ID cannot be changed after insert | payment attempt identity/reference trigger | attempted reassignment/clear fails |
| 0008 instructions snapshot | Once present, manual instructions snapshot is immutable; initial claims are bounded | snapshot/identity/capability trigger plus command validation | snapshot drift and initial-claim tests |
| 0008 manual instructions | Snapshot only for InstaPay and JSON object shape | method/JSON-type check and command validation | negative schema tests |
| 0009 review queue | Exact-code/state queue indexes support bounded staff reads | instapay state/created-at/id indexes | keyset/query-plan tests |
| 0010 reconciliation admission | Reserved proof retry timestamp may move forward only while reserved; no metadata rewrite | reconciliation field trigger/check and guarded update | retry/admission race tests |
| 0010 proof transition extension | Preserve reservation finalization/abandonment and reconciliation admission rules | combined proof trigger | induced failure and late-write tests |

## C. Atomic command and API parity

| Command / projection | Required semantics | Native implementation / test |
|---|---|---|
| `createOrder` | Atomic customer + order + lines + one attempt + event + audit + idempotency; exact replay; rollback on any failure | native batch command; concurrent same-key and induced middle-statement tests |
| `createConsultation` | Atomic customer + consultation + activity + audit + idempotency; product/source validation | native batch command; replay and rollback tests |
| `submitSubscriber` | Canonical mobile upsert, monotonic count, safe response, no campaign state | native batch/upsert command; replay and conflict tests |
| `changeOrder` | Expected revision + current state + legal action + event + audit atomically | guarded batch; stale revision and no-op CAS tests |
| `confirmCodCollection` | Separate staff collection authority; attempt/order/event/audit atomic | guarded batch; insufficient confirmation and stale revision tests |
| consultation mutations | Expected revision + lifecycle + appointment/activity/audit atomicity | guarded batch; booking/cancel/reschedule tests |
| `prepareCapability` / proof reservation | Exact version, reference, expiry, unconsumed awaiting-proof state; order revision and metadata atomic | guarded batch; concurrent reservation and replay tests |
| `finalizeProof` / `abandonProof` | Matching reserved metadata/state; accepted/abandoned transitions and order/attempt updates atomic | guarded batch; mismatch and induced failure tests |
| staff InstaPay review | Exact code + amount + current revision + awaiting-manual-check; paid/rejected only by staff command | guarded batch; wrong amount/code/revision and no-proof tests |
| order/customer detail | Immutable snapshots, bounded lines/events/history; no broad data dump | native keyset projections and shape tests |
| `aggregateOrders` | One fused aggregate, current-state cohort, zero-filled statuses, safe integers | native SQL + index/query metadata tests |
| dormant P7 callbacks | Correlated verified callback is idempotent; no raw payload or provider authority invented | schema/command tests only; provider integration remains dormant |

## D. Deliberate non-parity / separate gates

| Item | Disposition |
|---|---|
| PostgreSQL roles, grants, `SECURITY DEFINER`, search paths | Not applicable to D1; no fake roles or privilege shim. Later composition must enforce binding least privilege. |
| Interactive PG transactions, row locks, `SKIP LOCKED` | Replaced by ordered D1 batches, atomic guarded statements, unique constraints, and revision predicates; distributed concurrency still needs hosted rehearsal. |
| PostgreSQL `jsonb` operators/casts and timestamp formatting | Replaced by validated JSON text and epoch-ms integers; no regex SQL conversion. |
| Telegram delivery/receipt/recovery/handoff tables and functions | Separate A2/T0–T3 scope; no claim of completion in A1. |
| Private proof bytes, object fences, image inspection, staff file viewer | Not selected for the current Telegram target; no file store or byte persistence added here. |
| `d1-admission` request budgets | Separate existing concern; not copied into business migrations. |
| P6 confirmation HTTP adapter | Resolved in this follow-up: native and PostgreSQL HTTP/command paths require explicit exact transfer code and positive safe-integer amount, forward both fields, and bind them in the guarded update. Wrong/missing/malformed matches fail without writes; historical migrations are unchanged. |
| Mobile `CHECK` | Documented deliberate non-parity: native tables restrict Egyptian prefixes to `10`, `11`, `12`, and `15`, matching the shared validator; the historical PG table check is broader (`^\\+20[0-9]{10}$`) and remains unchanged. This draft does not claim identical PG accepted domains or owner approval; PostgreSQL tightening requires a separate forward migration and owner review. |
| Hosted Free quotas, CPU, PITR, independent encrypted backup, real provider/Telegram/owner acceptance | Explicitly unproved and gated to later A5–A9/owner work. |

## E. Current local evidence and remaining coverage gaps

The 45-test native Miniflare/D1 glob, the final 22-case native guard matrix, and the 13-case exact-match mutation matrix directly exercise the schema constraints, legal/illegal transitions, atomic commands, replay/conflict/rollback behavior, malformed-input/no-write boundaries, keyset projections, analytics, P6 reconciliation, and P7 callback cases described in [EVIDENCE.md](EVIDENCE.md). The eight boundary cases additionally cover quantity/unit-price limits, every correlation identifier, concurrent appointment/attempt winners, complete order/payment/consultation/proof transition matrices, snapshot/instruction/callback drift, and the P6 queue query plan. The earlier 21-case matrix remains valid historical evidence. These are executed local tests, not hosted assertions.

The following external items remain open or require separate authorization; they are not silently treated as complete:

- hosted/distributed concurrency rehearsal; the local concurrent tests are not hosted proof;
- owner disposition of pre-existing `runtime/` hashed-asset changes. The read-only Agent A scope review is complete, and no runtime asset was edited.

The final local completion checklist is closed: the 22-case native matrix and 13-case exact-match matrix cover the listed guards, and the direct `nativeObject` boundary test covers arrays, nulls, and primitives. No claim is made of exhaustive coverage beyond those executed matrices.

The P6 adapter forwarding item is resolved in this follow-up. The native-versus-PG mobile `CHECK` difference is intentionally documented non-parity, not an unfinished native test: the historical PG migration remains unchanged, and any PG tightening requires a separate forward migration and owner review.

Sections B and C are implementation/traceability tables; their local command coverage is summarized here, while the external gaps above remain open. Hosted D1/Worker behavior, real providers/Telegram, deployment, restore, and owner acceptance remain separate gates.
