# Agent A native D1 — local verification evidence

**Status:** source-only, unmounted native D1 draft on branch `arena/19f379d0-right-furniture`; base HEAD `6ade86e8718888949d8b181eebeba3462ad4bdee`. Current-branch publication is a separate handoff action; no remote migration, secret access, deployment, provider activation, or owner acceptance is claimed.
**Evidence date:** 2026-12-17.
**Authority and limits:** this is local Miniflare/D1 and TypeScript evidence, not hosted D1/Worker behavior, distributed concurrency, a real provider/Telegram integration, or formal audit acceptance.

## Executed native gates

- `npm ci --no-audit --no-fund` in `archive-extras/backend` installed the locked **161 packages** after the sandbox dependency directory was absent. The pre-existing `package.json`/`package-lock.json` edits were retained.
- `npx tsx --test test/parallel-agent-a/*.test.ts` — **44/44 passed**, exit `0`, in the isolated checkpoint-plus-follow-up tree.
- `npx tsx --test test/parallel-agent-a/orders.test.ts test/parallel-agent-a/consultations.test.ts` — **11/11 passed**, exit `0`.
- `npm run check` (`tsc --noEmit -p tsconfig.json`) — exit `0`.
- `npx tsx --test test/parallel-agent-a/card.test.ts` — **6/6 passed**, exit `0`.
- A direct local Miniflare diagnostic confirmed that a zero-row `UPDATE` reports `changes() = 0` and a one-row update reports `changes() = 1`, including `UPDATE ... RETURNING`. This explains the immediate CAS guards; it is not hosted concurrency evidence.

## Replay, race, and projection coverage

The native suite executes deterministic same-timestamp competing-revision cases for P5 orders and P4 consultations, P6 reservation/revision races and concurrent reservations, and P7 callback cases. The P7 cases now cover:

- exact pending-callback replay at `Number.MAX_SAFE_INTEGER` order revision, with unchanged event/audit/callback counts;
- rejection of a changed payload or changed resolver outcome using the same provider event identity and digest;
- exact replay of a transition-rejected callback remains read-only, while a different outcome fails closed;
- two concurrent pending callbacks producing one fresh transition and one replay, with one callback row and no duplicate order events or audit rows;
- concurrent callbacks with the same event/digest but different outcomes producing one accepted transition and one `correlation_rejected`, without duplicate evidence;
- fresh callback overflow failing without persisting callback evidence.

The P6 private proof projection remains metadata-only: `getPrivateProof` returns the attempt ID and validated proof metadata, not an object locator, bytes, URL, or capability material. P4 public references remain opaque identifiers rather than lookup credentials.

The P4/P5 malformed-input regressions cover arrays, nulls, and missing fields in public submissions, plus non-string cursor/search inputs. They require stable `invalid_submission` domain errors and verify that the affected tables remain unchanged. Native and PostgreSQL P6 confirmation paths now require explicit exact transfer-code and positive safe-integer amount data, forward it through the HTTP/command adapters, and bind it in the guarded update. Wrong, missing, and malformed matches fail without writes.

## Deliberate mutation evidence

The earlier focused mutation matrix reported **21/21 mutations caught**. The follow-up exact-match matrix reported **13/13 mutations caught**: optional code/amount parsing, wrong-code/wrong-amount workflow guards, both SQL predicates, positive-amount validation, HTTP/workflow forwarding, admin missing-code/amount handling, and P8 code/amount forwarding. Every mutation was restored byte-for-byte and the focused suite was rerun green. The earlier covered guards were:

1. `oneRow` ambiguity;
2. native object shape;
3. P6 capability increment;
4. P6 reservation revision predicate;
5. P6 proof-transition revision predicates;
6. P6 private-proof locator exposure;
7. P6 acceptance audit metadata;
8. P4 original subscriber replay result;
9. P4 subscriber zero-row guard;
10. P5 fixed delivery-fee guard;
11. P5 immediate order CAS guard removal;
12. P4 immediate consultation CAS guard removal;
13. P7 safe revision guard;
14. P7 persisted-replay check before the revision guard;
15. P7 callback outcome/decision binding;
16. P4 consultation malformed-shape guard;
17. P4 subscriber malformed-shape guard;
18. shared cursor runtime type guard;
19. P5 order-search runtime type guard;
20. P5 customer-search runtime type guard;
21. P4 subscriber-search runtime type guard.

The P5/P4 CAS mutations remove the actual guard, the P7 replay mutation removes the early persisted-event path, and the outcome mutation removes the decision-code check; the tests fail for the intended race/replay behavior rather than merely changing a test label. The new malformed-input mutations remove the corresponding shape checks and fail with the intended non-domain error. Source hashes were checked after restoration. The updated matrix log is `/tmp/agent-a-final-mutation-results-v4-run.log` (exit `0`).

## Scope and review scans

- Native migrations `0001`–`0010` are present under `backend/parallel/agent-a-d1/migrations/`; the tracked historical PostgreSQL migration diff is empty.
- No Agent A import occurs from the active backend composition, and the native layer contains no provider client, interactive transaction statements, ambient environment access, or production logging.
- The schema retains append-only history, immutable snapshots, legal state families, one attempt per order, accepted-proof uniqueness, and metadata-only private-proof storage. Telegram and `d1-admission` concerns remain separate.
- Follow-up central verification `python3 archive-extras/development/scripts/verify_project.py` completed **exit `0`** in the shared worktree: **202/202 project**, **498/498 backend**, **1/1 public-browser**, **11/11 checkout-browser**, **3/3 package-browser**, and npm audit **0 vulnerabilities**. Log: `/tmp/agent-a-followup-central.log`; exit sentinel: `/tmp/agent-a-followup-central.exit`. The isolated scoped tree separately passed **48/48** focused tests, **44/44** native tests, **4/4** browser tests, and TypeScript. These are local verification results, not hosted acceptance.
- Final scans covered **32 Agent A text files** with **0 credential/private-material findings**, no debug markers or mutation sentinels, no active Agent A imports outside the native layer, no native ambient/provider/interactive-transaction statements, no tracked historical migration diff, no unrelated staged files, and a clean `git diff --check`. Publication remains a separate gate; the broader pre-existing worktree is not represented as clean.
- The P6 exact-code/amount adapter item is implemented and covered by focused HTTP/Worker/browser tests. The native mobile `CHECK` is intentionally stricter than the unchanged historical PostgreSQL constraint and is recorded as deliberate non-parity, not owner-approved schema parity; any PG tightening requires a separate forward migration and owner review. Pre-existing `runtime/` asset changes are outside this Agent A patch and remain a separate ownership review.
- Hosted D1/Worker behavior, distributed concurrency, real providers/Telegram, deployment, restore, and owner acceptance remain unproved.
