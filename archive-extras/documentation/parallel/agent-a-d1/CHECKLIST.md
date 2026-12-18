> **Historical worker handoff, not current leader acceptance.** Imported from immutable `99f86c418ed22cefc7ea5baf3abfcf2c38e3a0c7`. Worker counts/claims below are retained as provenance; leader independently reproduced 67 native tests, made bounded corrections and added 11 leader tests. See [leader acceptance and remaining A2/runtime gates](../leader-integration/AGENT_A_ACCEPTANCE.md). No production activation or approval is implied.

# Agent A native D1 — atomic implementation checklist

This is the permanent checklist. The temporary thinking copy is deleted only after verified publication and the final request comparison.

Baseline: branch `arena/19f379d0-right-furniture`, commit `6ade86e8718888949d8b181eebeba3462ad4bdee`.

- [x] Read the actual general rules and chunking/reuse rules before implementation.
- [x] Verify the current branch/base and native migrations `0001`–`0010`; the broader worktree contains pre-existing unrelated changes, so this is not a clean-tree checkpoint.
- [x] Read the current P4/P5/P6/P7 repositories, policies, Telegram contracts, runbooks, and A1/A2 scope records.
- [x] Read current official Cloudflare D1 API, transaction, constraint, migration, retry, limits, and pricing documentation.
- [x] Keep all changes inside the Agent A exclusive source, schema, test, and documentation areas.
- [x] Do not edit the historical PostgreSQL migrations or pretend they are D1-compatible.
- [x] Create separate source-only D1 migrations for the PG `0001`–`0010` business schema.
- [x] Represent UUIDs as bounded text, money/counts/revisions as safe integers, JSON snapshots as text, and timestamps as UTC epoch milliseconds.
- [x] Enforce canonical Egyptian mobile, money, currency, state, quantity, revision, expiry, and foreign-key constraints in SQLite.
- [x] Enforce one payment attempt per order and uniqueness of all supplied reference/correlation identifiers.
- [x] Enforce immutable order/contact/delivery snapshots and append-only lines, events, audit, idempotency, consultation activities, and callbacks.
- [x] Enforce legal order, payment, consultation, and proof state transitions in SQLite triggers.
- [x] Require an active appointment for consultation booking and at most one active appointment per request.
- [x] Require accepted proof metadata to have an accepted timestamp and at most one accepted proof per attempt.
- [x] Preserve dormant P7 card states and provider callback persistence without enabling card payment or provider I/O.
- [x] Keep proof persistence metadata-only in A1; do not add image bytes, image inspection, a file store, or staff file delivery.
- [x] Keep Telegram delivery/recovery persistence in the separate A2 work rather than claiming it in A1.
- [x] Keep the separate `d1-admission` request budgets separate from business records and file storage.
- [x] Implement a structural native D1 binding interface; do not implement or import a `SqlExecutor` compatibility shim.
- [x] Use bound parameters for every external value and do not interpolate request data into SQL.
- [x] Use ordered `D1Database.batch` calls for atomic multi-statement commands; never issue interactive `BEGIN`/`COMMIT`/`ROLLBACK`.
- [x] Make every expected zero-row compare-and-swrite an explicit guarded failure so it cannot commit a partial command.
- [x] Roll back the idempotency claim with the business writes when any statement or postcondition fails.
- [x] Bind idempotency keys to scope, route, normalized fingerprint, safe response reference, expiry, and append-only history.
- [x] Return the original safe result for an exact live replay and reject changed or expired fingerprints without a second write.
- [x] Allocate order, consultation, customer, event, audit, attempt, and proof IDs with bounded opaque native identities.
- [x] Generate public references and transfer codes without treating them as credentials or public lookup authority.
- [x] Retry transfer-code uniqueness collisions only for the intended unique conflict, with a bounded attempt count.
- [x] Recompute catalogue prices and totals on the server using integer piastres and the exact `100000` delivery fee.
- [x] Reject stale quotes, unknown/duplicate cart lines, unsafe money, disabled card creation, and invalid state transitions before persistence.
- [x] Create order, customer, lines, one initial attempt, event, audit, and idempotency outcome atomically for COD and InstaPay.
- [x] Preserve immutable per-order snapshots and bounded customer/order/event history projections.
- [x] Implement revision-protected order contact/confirm/complete/cancel and COD collection commands with event/audit atomicity.
- [x] Implement P4 consultation creation, subscriber upsert, lifecycle transitions, appointments, notes, and bounded queries natively.
- [x] Implement P6 capability-version reservation, metadata reservation/finalization/abandonment, review, and exact-code/amount staff reconciliation natively.
- [x] Do not let proof upload or Telegram evidence mark an order paid; require staff external exact-code and amount confirmation.
- [x] Implement one fused order-analytics aggregate with stable inclusive-start/exclusive-end UTC bounds and zero-filled statuses.
- [x] Add a leading `created_at` covering index and verify its query plan and actual local D1 `rows_read` metadata.
- [x] Preserve the meanings and limits of order/workflow analytics; do not add tracking, polling, cron, rollups, or automatic retries.
- [x] Bound analytics result integers and report scan/write metadata without returning customer/order rows.
- [x] Add native Miniflare/D1 tests for schema, constraints, commands, rollback, replay, collisions, revisions, and concurrency.
- [x] Include negative and boundary tests, malformed binding results, zero-row CAS cases, and induced mid-command failures.
- [x] Break every newly added guard/check, observe the intended failure, restore it byte-for-byte, and rerun the focused suite. The final isolated matrices caught **22/22 native** and **13/13 exact-match** mutations; a direct `nativeObject` array/null/primitive test closes the initially indirect coverage gap.
- [x] Run TypeScript, focused tests, the central verification command, and relevant existing regression checks at the final checkpoint. Final shared-worktree central result: **202/202 project**, **498/498 backend**, **1/1 public-browser**, **11/11 checkout-browser**, **3/3 package-browser**, and npm audit **0 vulnerabilities**, exit `0`; the isolated final tree also passed **48/48 focused**, **45/45 native**, **4/4 browser**, and TypeScript gates.
- [x] Perform a whole-diff and requirement-by-requirement review; record any unproved hosted/runtime/owner gate explicitly. All local completion-checklist items are closed, the read-only runtime scope review is complete, P6 adapter parity is implemented, and mobile-CHECK is a documented deliberate non-parity.
- [x] Update the permanent audit, implementation log, changelog, roadmap, and repository map with evidence rather than overclaiming.
- [x] Scan changed text for credentials and verify no secrets, real customer data, provider calls, remote migrations, deployment, or unauthorized push occurred. The Agent A scan found no findings; pre-existing unrelated worktree changes remain outside this draft.

## Full completion comparison

- [x] P6 exact-code/amount parsing, admin/P8/workflow forwarding, SQL binding, and negative no-write coverage.
- [x] Mobile prefix boundaries and preservation of the historical PostgreSQL migration.
- [x] Order-line, correlation, concurrency, transition, snapshot/instruction/callback, and P6 review-queue boundaries.
- [x] Final native, focused, browser, TypeScript, central verification, and byte-for-byte mutation restoration.
- [x] Permanent records, repository map, credential/scope review, and current-branch publication handoff.

External gates not claimed complete: hosted D1/Worker behavior, distributed concurrency, real providers/Telegram, deployment/remote migration/restore, and owner acceptance. PostgreSQL mobile-`CHECK` tightening requires a separate forward migration and owner review.
