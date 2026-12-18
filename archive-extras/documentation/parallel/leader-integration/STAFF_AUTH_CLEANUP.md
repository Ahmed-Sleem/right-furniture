> Subsequent Chunk57: [native row-ceiling source](STAFF_AUTH_ROW_CAPS.md) now exists as a separate forward-only local extension. This supersedes only the missing source-cap prerequisite, not operational cap approval/installed-schema/cleanup/Free/primary/restore/full-runtime gates. No automatic invocation or remote migration.

# Hidden expired staff-auth cleanup — Chunk56

## Status and ownership

A leader-owned, opt-in source prerequisite, **not an activated maintenance job**. `backend/src/adapters/staff-auth-cleanup.ts` exports `createExpiredStaffAuthCleanup(database)`; the returned command requires explicit `{ loginAttempts, sessions }` and a parent AbortSignal. No Worker import, HTTP endpoint, cron, scheduler, implicit default, schema migration, remote deletion, business-table access, or change to A/C. The existing B schema remains unchanged. This closes only **GAP-STAFF-AUTH-EXPIRED-COMMAND**; operational cleanup/retention, row caps and the parent **GAP-GITHUB-STAFF-AUTH** remain OPEN.

## Contract

- Each limit is an own required field, safe integer **1–100**, with no extra own string/symbol keys. Scalar limits are captured before asynchronous work. The ceiling is bounded work per invocation, **not a storage cap, retention interval, request/scan/CPU limit or Free-tier guarantee**.
- The database binding must supply callable `prepare` and `batch`; both methods are captured at construction. Fixed, internal table/key pairs only; caller supplies no timestamp, table, SQL, projection or identifier.
- One native D1 batch contains exactly two DELETE statements, in order: `rf_staff_login_attempts`, then `rf_staff_sessions`. Each selects only primary hashes where `expires_at <= unixepoch()` and the database clock is positive, ordered by `(expires_at ASC, primary_hash ASC)`, with its independently bound LIMIT. Existing expiry indexes are reused. No explicit SQL transaction commands or PostgreSQL adapter.
- Delete only absolutely expired rows, including expired claimed attempts/revoked sessions. Preserve live attempts even when claimed, all unexpired sessions even when revoked/idle/version-denied/offboarded, append-only actors, auth budget counters and every business/history/receipt/outbox row. The command is not an alternative revocation mechanism.
- Return a frozen **count-only** `{ loginAttemptsDeleted, sessionsDeleted }`. Reuse the existing strict affected-row parser, now exported as `staffAuthD1Changes` from B's D1 store; existing callers retain the same semantics. Require exactly two successful results, empty result-row arrays, nonnegative safe-integer counts and each count no greater than its requested limit. Never RETURNING/project a verifier, token, identity, hash or session row to the caller; no logging or raw native error text.
- Invalid limits reject with RangeError before database work. Binding/native/malformed-result/cancellation failures use the existing generic StaffAuthStoreError. An invalid parent signal fails inside that generic boundary.
- Reuse `withinReceiptLifetime` with the existing **10,000ms** auth budget and `staffAuthStep` pre-entry/post-completion fences. Already-aborted work does not enter D1; disconnect/deadline returns finitely and late counts are not published. **An entered batch may commit after cancellation.** Interruption is not rollback or exactly-once; malformed metadata can be detected after commit. Retry is bounded and expiry-selective, but can delete the next eligible rows rather than reproduce a previous report.
- Native D1 atomic batch failure rolls back both statements, unlike aborting a caller after entry. Logical deletion is **not secure erase** of pages, backups, replicas, Telegram or device copies. A restore can reintroduce old state; independent version/allowlist/revocation/recovery acceptance remains required.

## Research and reuse decision

Read the existing auth schema/store/identity/lifetime contracts and current selected-runtime plan. Official [Cloudflare D1 batch documentation](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/worker-api/d1-database.mdx) (read via GitHub API) states that batch statements execute in order in one transaction, commit together and all roll back if a statement fails. Use that native primitive rather than two independent `run()` calls, a fake transaction executor, a new ORM or a scheduler dependency. The custom code is limited to this project's fixed expiry/bounds/report policy; count validation, lifetime and error owners are reused. No new dependency, license/attribution file or infrastructure permission.

## Verification and deliberate failures

`backend/test/staff-auth-cleanup.test.ts` adds **10 tests**, included by the existing central `test/*.test.ts` glob:

1. Actual local workerd D1 expired-only deletion, live/claimed/revoked preservation, actor/budget byte-value snapshots, count privacy/freeze, repeat zero result and successful live identity resolution after cleanup.
2. Native independent limits, oldest-expiry priority and deterministic hash tie-breaks, including a high hash with earlier expiry that must be selected first.
3. Four concurrent native invocations over five eligible rows: no double-counting, each bounded, total exact, tables empty afterward.
4. Native second-DELETE failure via test-only trigger: first deletion rolls back; removing trigger permits both deletions. No production trigger/schema change.
5. Missing/invalid database methods, missing/inherited/extra/symbol limit fields, fractions/nonfinite/string/zero/negative/over-ceiling values, no database work on invalid input, valid maximum 100 binding.
6. Malformed cardinality/holes/success/projection/count metadata in either result position and native exception sanitization.
7. Preabort, prompt in-flight abort, unresolved native batch and late completion rejection.
8. Fake-clock expiration at the existing ten-second auth budget, without waiting ten real seconds.
9. Binding-method capture plus scalar snapshot and result-bound enforcement after caller mutation.
10. Structural fixed expiry/no-business/no-active-import guard. This is a source guard, not deployed activation evidence.

Final isolated campaign: **26/26 intended ERR_ASSERTION failures**, every modified copy restored byte-exact in `finally`, original workspace bytes unchanged, followed by **10/10 green**. Local logs `/tmp/rf56-faults/{01..26}.log` and results.json; durable case index:

| Cases | Deliberate faults |
|---|---|
| 01–07 | Delete live rows; ignore oldest expiry; reverse hash ties; exceed limit; use wrong table's limit; undercount concurrent deletes; split native batch into independent statements. |
| 08–12 | Accept extra keys/fractional/zero/101 limits or missing batch method. |
| 13–18 | Accept excessive counts/private result rows/extra batch results/failed success flag/fractional metadata; expose native errors. |
| 19–23 | Ignore parent abort; double deadline; reread changed batch/prepare methods; return mutable report. |
| 24–26 | Add active Worker import; select private verifier rather than primary key; reread mutable caller limits. |

The initial campaign caught 24/25: changing the batch method was masked by the test's deliberately excessive count result, so rejection alone was insufficient. Strengthened the test to assert the captured batch actually ran exactly once, kept the rejection assertion, added the scalar-snapshot mutation and repeated the complete campaign. No production guard weakened. An earlier fixture used a claimed time outside the schema window; fixed the fixture. Async test outcomes are caught immediately and gates released in `finally`, avoiding leaked promises on failed assertions.

## Two ordinary leader reviews

1. **Contract/source review:** checked the two fixed SQL owners against STRICT schema, primary hashes/expiry indexes, claimed and revoked preservation, append-only actors and fixed budget rows; reviewed database-clock authority, limits before I/O, native batch atomicity and strict count reuse. Strengthened mixed-expiry ordering and both-result-position tests. No automatic sweep on login/session resolution or new scheduler was added.
2. **Final integration/evidence review:** reread final adapter, changed parser export/callers and all ten tests; checked captured method/scalar behavior, preabort/hung/late result paths, uncertain post-entry commit, report privacy, fixture cleanup and assertion-fault masking. Confirmed active entries and A/C isolation, unchanged schema/dependencies/workflow/owner checks. Full combined regressions and exact publication still required; green new tests alone are insufficient. These are ordinary self-reviews, **not the owner's gated formal audit or independent external review**.

## Operational gates still OPEN

A handoff must be supplied and independently reviewed before actual business route wiring. Full selected A+B native D1/GitHub/no-file profile, request-owned SQL lifetime, authoritative primary session reads/offboarding, enforced table/admission caps, measured global/Free capacity, approved maintenance entry/schedule/concurrency/retry policy and retention decisions, independent encrypted restore and restored-session safeguards remain open. An idle database retains expired rows until this command is explicitly invoked; TTL alone does not delete anything. No hard deletion SLA or resolved growth bound is claimed.

Full receipt/details acknowledgements and manual staff actions/no-file history/independent established-phone and actual-funds verification are still required. C remains hidden until runtime gates, then actual storefront/menu/catalogue/browser/physical-phone acceptance before owner testing. Owner notes/fixes → explicitly authorized formal audit → approved real final products → delta/full regression → separate launch/domain. Owner22 unchanged (SHA256 `10106ce183bdc8a2081bbf48c76365ac51d2431ee86188fdd559ceb67dfb538a`).

No new owner setup/content request now. Cloudflare+GitHub, $0/NO payment method/no paid fallback, Repository-only secrets, Telegram narrow receipt/notification exception, two free public/staff origins, phone-only support, COD+manual InstaPay/Paymob future-only, one-year warranty and bed-only assembly claims remain. No cloud/security/secrets/provision/migrate/deploy/billing/real-provider/main merge/formal-audit/launch actions.

## Combined verification and publication

### Chunk56 final combined proof and request comparison

Final frozen-source `python3 archive-extras/development/scripts/verify_project.py` (`/tmp/rf56-central-final.log`) exit **0**: **202 project + 608 backend tests**, TypeScript, build/offline Worker dry-run, dependency audit **0 vulnerabilities**, public browser **1/1**, checkout browser **11/11**, package browser **3/3**, final project-contract and JavaScript parse checks PASS. Final focused combined **103/103** (new cleanup plus existing B/C/shared security/native browser regressions) and planning/layout/Free-feasibility **50/50** PASS. Final **26/26** meaningful assertion faults, exact copy restoration, unchanged original workspace, then new tests **10/10** green. All three changed production/test files stayed hash-frozen throughout the accepted full run.

Changed-file credential-pattern scan, owner22 SHA256, source freeze, whitespace and scope/isolation checks PASS. Built Worker plus 22 public text assets exclude hidden cleanup. No A/C, schema, dependency/lock, workflow, runtime asset or active-profile drift. Source scope: one new adapter, one new test and the existing parser export/rename only; permanent documentation records the narrow result and retained gates. Current-branch-only publication is allowed; exact remote and exact-head CI success must be independently confirmed after push and before reporting. Use the published commit's backend-foundation workflow receipt, not the skipped read-only metadata job, as CI evidence.

Seven-item request comparison covers: actual rules/records/plan/schema/owners and native batch research; narrow expiry-only count/bounds contract; complete hidden command reusing shared owners without A/C/active wiring; native tests plus meaningful faults/exact restoration and two ordinary reviews; four records/map/contracts/selected plan with all gates retained; full combined/security checks and current-only exact publication; post-push exact-CI comparison and temporary scaffold removal. A's handoff is still an external prerequisite, not silently dropped or duplicated. Operational scheduling/retention/row caps/primary/Free/restore/full selected runtime/no-file history/full receipt/manual actions/independent phone/hosted/owner22/C integration/owner fixes/explicit audit/late products/regression/separate launch remain OPEN. Not newly owner-test-ready; no perfection, formal-audit, full-feature, deployment or launch claim. No new owner setup now.

Local/native/synthetic evidence is not hosted OAuth/MFA/physical-phone/Free/backup acceptance. The exact published CI receipt is discoverable with `gh api "repos/Ahmed-Sleem/right-furniture/actions/runs?head_sha=$(git rev-parse HEAD)"`.
