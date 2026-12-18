> **Historical worker handoff, not current leader acceptance.** Imported from immutable `99f86c418ed22cefc7ea5baf3abfcf2c38e3a0c7`. Worker counts/claims below are retained as provenance; leader independently reproduced 67 native tests, made bounded corrections and added 11 leader tests. See [leader acceptance and remaining A2/runtime gates](../leader-integration/AGENT_A_ACCEPTANCE.md). No production activation or approval is implied.

# Agent A native D1 — local verification evidence

**Status:** source-only, unmounted native D1 draft on branch `arena/19f379d0-right-furniture`; base HEAD `6ade86e8718888949d8b181eebeba3462ad4bdee`. The completed local follow-up is published on the current branch for review; no merge, remote migration, secret access, deployment, provider activation, or owner acceptance is claimed.
**Evidence date:** 2026-12-17.
**Authority and limits:** this is local Miniflare/D1 and TypeScript evidence, not hosted D1/Worker behavior, distributed concurrency, a real provider/Telegram integration, or formal audit acceptance.

## Executed native gates

- `npm ci --no-audit --no-fund` in `archive-extras/backend` installed the locked **161 packages** after the sandbox dependency directory was absent. The pre-existing `package.json`/`package-lock.json` edits were retained.
- `npx tsx --test test/parallel-agent-a/*.test.ts` — **45/45 passed**, exit `0`, in the isolated final follow-up tree.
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

The final isolated tree passed **22/22 native guard mutations** and **13/13 exact-match mutations** (**35/35 total**), with every mutation caught for the intended behavior and restored byte-for-byte. The native matrix covers oneRow cardinality, native object shape, P4/P5 malformed shape/cursor/search guards, subscriber replay/zero-row handling, P5 fixed-fee and order CAS guards, P6 capability/revision/private-proof/audit guards, and P7 safe-revision/replay/outcome guards. A direct `nativeObject` array/null/primitive test was added after an initial indirect mutation was not caught; it now catches removal of the array guard. The earlier **21/21** and **13/13** results remain historical evidence. Logs: `/tmp/agent-a-native-completion-mutation-results.log` and `/tmp/agent-a-completion-mutation-results.log` (exit `0`).

The P5/P4 CAS mutations remove the actual guard, the P7 replay mutation removes the early persisted-event path, and the outcome mutation removes the decision-code check; the tests fail for the intended race/replay behavior rather than merely changing a test label. The new malformed-input mutations remove the corresponding shape checks and fail with the intended non-domain error. Source hashes were checked after restoration. The updated matrix log is `/tmp/agent-a-final-mutation-results-v4-run.log` (exit `0`).

## Scope and review scans

- Native migrations `0001`–`0010` are present under `backend/parallel/agent-a-d1/migrations/`; the tracked historical PostgreSQL migration diff is empty.
- No Agent A import occurs from the active backend composition, and the native layer contains no provider client, interactive transaction statements, ambient environment access, or production logging.
- The schema retains append-only history, immutable snapshots, legal state families, one attempt per order, accepted-proof uniqueness, and metadata-only private-proof storage. Telegram and `d1-admission` concerns remain separate.
- Final completion central verification `python3 archive-extras/development/scripts/verify_project.py` completed **exit `0`** in the shared worktree: **202/202 project**, **498/498 backend**, **1/1 public-browser**, **11/11 checkout-browser**, **3/3 package-browser**, and npm audit **0 vulnerabilities**. Log: `/tmp/agent-a-full-completion-central.log`; exit sentinel: `/tmp/agent-a-full-completion-central.exit`. The isolated final tree separately passed **48/48** focused tests, **45/45** native tests, **4/4** browser tests, and TypeScript. These are local verification results, not hosted acceptance.
- Final scans covered **32 Agent A text files** with **0 credential/private-material findings**, no debug markers or mutation sentinels, no active Agent A imports outside the native layer, no native ambient/provider/interactive-transaction statements, no tracked historical migration diff, no unrelated staged files, and a clean `git diff --check`. Publication is limited to the current branch and does not imply merge or deployment; the broader pre-existing worktree is not represented as clean.
- The P6 exact-code/amount adapter item is implemented and covered by focused HTTP/Worker/browser tests. The native mobile `CHECK` is intentionally stricter than the unchanged historical PostgreSQL constraint and is recorded as deliberate non-parity, not owner-approved schema parity; any PG tightening requires a separate forward migration and owner review. The read-only runtime ownership review found only pre-existing storefront/intro/product-checkout hashed-asset and index changes with no Agent A reference; all runtime files were left untouched, and owner disposition remains external (`/tmp/agent-a-runtime-review.log`).
- Hosted D1/Worker behavior, distributed concurrency, real providers/Telegram, deployment, restore, and owner acceptance remain unproved.
