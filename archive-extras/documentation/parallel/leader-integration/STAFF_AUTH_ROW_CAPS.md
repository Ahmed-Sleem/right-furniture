# Hidden native staff-auth row ceilings — Chunk57

## Status: source safeguard, not a live migration

**GAP-STAFF-AUTH-ROW-CAPS-SOURCE** closes only the native schema source prerequisite. A new forward-only `backend/parallel/agent-b-auth/0002_staff_auth_row_caps.sql` adds three INSERT triggers after immutable `0001_staff_auth.sql`. The existing command store, OAuth/session/allowlist rules and cleanup command are unchanged. No active Worker import, route, selected-profile configuration, cloud migration, provisioning or deployment. A/C paths untouched; A handoff remains awaited.

The extension is registered in a Node-only local source reader and used by local test fixtures. **Reading this list does not execute it or attest that a remote database has it.** The selected runtime must later prove the approved schema/migration state before exposure. The old base-only schema and a database missing the triggers are not capped by an application fallback; do not mount that incomplete profile.

## Proposed source policy and limits

| Existing table | Proposed total ceiling | What counts |
|---|---:|---|
| `rf_staff_actors` | 64 | All retained immutable historical numeric GitHub identities, not 64 approved/current staff. Current allowlist remains exactly three IDs. |
| `rf_staff_login_attempts` | 256 | Every retained attempt, including expired and claimed attempts. |
| `rf_staff_sessions` | 1,024 | Every retained session, including expired, revoked, idle/version-denied and offboarded sessions. |

These are **conservative source proposals, not owner-approved live settings, measured traffic capacity or provider quotas**. They give finite growth refusal if cleanup has not run. They do not guarantee availability, prevent incoming Worker/counter requests, bound total database bytes/pages/backups/CPU, prove global Free capacity, or select a retention interval. An attacker may exhaust login budgets or attempt slots and deny later login; existing sessions can still resolve, but no availability promise follows. Operational policy, cap approval and separately approved migration remain release gates. No new owner setup request now.

One source owns each threshold: the new SQL extension. Tests independently state the expected contract. No runtime-configurable/browser-controlled cap, extra policy/counter table, duplicate TS ceiling, scheduler, new dependency or new cloud provider.

## Native enforcement and failure behavior

- Each trigger runs `BEFORE INSERT` and checks the existing table using `EXISTS (SELECT 1 ... LIMIT 1 OFFSET ceiling_minus_one)`. The presence probe traverses at most the threshold's rows even if an old database is oversized; this is not an exact CPU/page/latency guarantee.
- A full table raises a fixed nonprivate `RAISE(ABORT, ...)`, not a silent ignored insert. This enforces the boundary in the same native statement, not an application SELECT-then-INSERT race. Concurrency must still be measured in the eventual approved topology; local workerd tests are not distributed hosted proof.
- The actor trigger excludes an already-present numeric account ID. An existing actor's `INSERT ... ON CONFLICT DO NOTHING` therefore works at actor capacity. New historical identities are rejected; append-only actor triggers remain intact. No actor deletion, identity rewrite or automatic slot recycling.
- At attempt/session capacity, all inserts are rejected, including raw duplicate/replacement/ignore conflict modes. Do not replace retained authority to make room. Existing read, claim, touch, revoke and account/global offboarding commands remain available under their existing guards; revocation alone does not remove a row or reopen capacity.
- Session creation still uses the existing native D1 batch: optional rotation revoke → actor upsert → session insert. A cap error in the last step makes **the batch roll back**, preserving the prior session and avoiding an orphan new actor. Detecting zero inserted rows only after a silently successful batch would be unsafe; the trigger deliberately throws.
- The existing store maps native capacity failures to generic `StaffAuthStoreError`; HTTP returns generic **503**, without a new session cookie or login redirect/binding cookie. No private native details or row values are added to responses or logs.
- Budget admission and callback attempt claim occur in earlier, separate commands. A rejected callback can still consume budget and permanently claim the attempt; this change does not make the whole OAuth handshake a transaction or safely replay a failed code/state. The old session's rotation update within the failed create-session batch is rolled back.
- No native transaction-control statements. **Caller cancellation still cannot undo an entered statement/batch**, nor prove rollback or exactly-once. A native batch failure and a caller abandoning an operation are different outcomes.

## Upgrade, cleanup and restore

`0001_staff_auth.sql` is byte-identical (SHA256 `ef748dfce6c227af63e929c8dae277593fa47965028b58230902477918623bcf`). The extension creates only three triggers: no table rewrite, row deletion/update, column change, historical data eviction, policy/counter reset or changed auth clock. Applying it to a populated oversized database preserves all rows and rejects further growth. It **does not shrink old data to the proposed ceilings**. Existing actor upserts remain possible even above the actor ceiling; new identities need an explicitly reviewed policy/lifecycle decision, not removal of immutable history.

[Chunk56 cleanup](STAFF_AUTH_CLEANUP.md) is still explicitly invoked and bounded to 1–100 expired rows per table per call. It can reopen attempt/session slots; retained live/unexpired-revoked rows remain, and budgets/actors/business data are untouched. Merely expiring or revoking does not reclaim capacity. No automatic cleanup, maintenance trigger, cron, hard deletion SLA, secure erase or backup/Telegram/device deletion is implied. A restored older snapshot can omit the cap extension or reintroduce sessions/data; exact migration state, external sessionVersion/current allowlist and independent encrypted recovery acceptance remain required.

## Reader and fixture contract

`backend/src/parallel/agent-b-auth/schema.ts` adds frozen ordered `STAFF_AUTH_SCHEMA_FILES` and `readStaffAuthMigrationStatements()`. Reuses the original single-file reader/parser; concatenation is in registry order and fails rather than omitting a missing file. The original `STAFF_AUTH_SCHEMA_FILE`, `defaultStaffAuthSchemaPath()` and `readStaffAuthSchemaStatements(path?)` retain their original base-file behavior. No active request code imports this Node-only module. The new API is a fresh-database **source list**, not migration history tracking, a production runner or automatic application.

`backend/test/parallel-agent-b/support.ts` initializes fresh local D1 with the full registered list, so existing B/shared-boundary/cleanup tests run with the extension too. Reopened persisted fixtures use `initialize:false`, never silently reapply migrations. Native base→extension upgrade tests deliberately use the original base-only API before applying the new trigger file.

## Tests and fault evidence

`backend/test/staff-auth-row-caps.test.ts`: **11 tests**, included by the existing central glob:

1. Frozen exact ordered registry, byte-identical base, original base-only API, exactly three extra triggers, no destructive/table/transaction SQL, bounded probe source shape and no active imports (structural, not deployed activation proof).
2. Attempts: 255 retained rows, four concurrent creators, exactly one winner at 256; expired rows still count and an existing live attempt can still be claimed.
3. Sessions: 1,023 rows, four concurrent creators, exactly one winner at 1,024; no actor growth; read/revoke still work and revoke does not free a slot.
4. Full sessions: failed rotation preserves all original rows and unrevoked old session; failed new-account session rolls back its actor upsert.
5. Actor boundary: exactly 64 historical identities; known actor session upserts continue, 65th/new identity rejected by commands and raw insert.
6. Raw attempt/session inserts using normal/OR IGNORE/OR REPLACE modes, duplicate and new hashes: no cap bypass or retained-row replacement.
7. Multirow insert at one remaining slot: overflowing statement rejects without retaining the first partial row, for both attempts and sessions.
8. Populated base→extension upgrade, including already-oversized actors/attempts/sessions: byte-value snapshots unchanged and growth refused, no history deletion.
9. Full tables → explicit bounded cleanup → successful new insert, with retained live authority and budget/actor snapshots preserved.
10. Same on-disk native D1 reopened after workerd restart: full-table refusals and original session state persist, no reseeding.
11. Actual hidden HTTP login/callback with synthetic injected provider and native D1: generic 503 and no new session/binding redirect on capacity refusal. No real OAuth/Cloudflare/provider/phone proof.

Final campaign: **28/28 intended ERR_ASSERTION failures**, disposable copies restored byte-exact in `finally`, original workspace unchanged, followed by **11/11 green**. Local case logs/results under `/tmp/rf57-faults`; durable index:

| Cases | Deliberate faults |
|---|---|
| 01–07 | Omit extension; mutable registry; reverse migration order; change immutable base; mutable full list; change the specified single-row source probe shape; active schema import. |
| 08–11 | Off-by-one upper/lower attempt and session ceilings. |
| 12–15 | Split rotation batch; silently ignore full session insert; allow a 65th actor; block existing actor upserts. |
| 16–19 | Silent attempt/session conflict handling and overflowing multirow partial-fill behavior. |
| 20–24 | Destructive upgrade; legacy oversized growth; exclude expired attempts/sessions; cleanup fails to reclaim slots. |
| 25–28 | Missing restart guard; HTTP session or attempt cap bypass; fixture omits the extension. |

Initial campaign: 25/28 intended assertion failures. Two proposed substitutions (`RAISE(FAIL)` instead of ABORT) were behavior-equivalent under native D1's transaction wrapper: it also rolled the failed operation back. They were **not accepted as caught faults or evidence of an unsafe D1 path**; replaced with genuinely silent-ignore faults against the multirow checks. The third proposal lowered capacity so far that fixture construction failed before its intended assertion; replaced with a cleanup-reclamation fault. Repeated all 28. Production behavior/tests were not weakened to satisfy probes. The SQL comment no longer claims FAIL differs from ABORT on D1.

## Two ordinary leader reviews

1. **Source/invariant review:** read the new triggers against unchanged STRICT schema, immutable identity/claim/revocation rules, actual command ordering, budget/claim separation and cleanup. Checked off-by-one boundaries, known-actor upsert behavior, all-retained-row accounting, raw conflict modes, native batch failure vs silent success, oversized upgrades and no automatic deletion. Compared alternatives: application count checks race; silent INSERT SELECT refusal commits earlier batch effects; extra counters/policy tables introduce consistency state. Native triggers reuse the database boundary without those forks.
2. **Final integration/evidence review:** reread final reader/list/SQL/fixture/tests and original reader callers. Confirmed base-only API compatibility, stable list order/freeze, no file-discovery or skipped-migration fallback, new fixture default and persisted reopen behavior, old-session/actor rollback and actual HTTP denial. Investigated equivalent/misplaced initial fault proposals instead of counting arbitrary failures. Checked source freeze, original schema/owner22 hashes, A/C/active-entry/config/dependency isolation and retained release gates. Full combined regressions/exact CI are required below, not a sum of prior worker runs. These are ordinary self-reviews, **not independent external review or the owner's formal prelaunch audit**.

## Research and reuse

Official [Cloudflare D1 SQL statements](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/sql-api/sql-statements.mdx) and the existing D1 batch documentation confirm native transaction ownership and ordered batch commit/rollback, without user transaction commands. SQLite's [trigger3.test](https://github.com/sqlite/sqlite/blob/master/test/trigger3.test) distinguishes RAISE behaviors in ordinary SQLite; native workerd tests determine the additional D1 wrapper outcome rather than assuming all SQLite transaction details transfer unchanged. Reused existing schema parser, local D1 fixture, command store, generic HTTP/error owners and bounded expiry cleanup. No package, provider, policy service or license/attribution file added.

## Remaining integration and owner gates

Actual A handoff/invariant review, complete A+B selected no-file runtime and exact installed schema, approved thresholds/maintenance/retention, ingress/global admission and measured Free/primary-authority capacity, independent encrypted restore and restored-session safeguards, approved IDs/session/MFA/recovery/OAuth/secrets/deploy/hosted tests remain OPEN. This is neither a global byte quota nor a complete cleanup/availability policy.

Full receipt/details acknowledgements, manual staff/history actions, no file/viewer/download dashboard and independent established-phone/actual-funds verification still precede C exposure. C remains hidden until runtime gates; then actual storefront/menu/catalogue/native browser/physical-phone acceptance before owner22 tests → notes/fixes → explicitly authorized formal audit → approved late real products → delta/full regression → separate launch/domain. Owner22 SHA256 remains `10106ce183bdc8a2081bbf48c76365ac51d2431ee86188fdd559ceb67dfb538a`.

No new owner setup now. Cloudflare+GitHub, $0/NO payment method/no paid fallback, Repository-only secrets, Telegram narrow notification/receipt exception, two separate free public/staff origins, phone-only support, COD/manual InstaPay/Paymob future-only, one-year warranty and bed-only assembly claims retained. No cloud/security/secrets/provision/migrate/deploy/billing/real-provider/main-merge/formal-audit/launch action.

## Final combined verification/publication

### Chunk57 final combined proof and request comparison

Final frozen-source `python3 archive-extras/development/scripts/verify_project.py` (`/tmp/rf57-central-final.log`) exited **0**: **202 project + 619 backend tests**, TypeScript, build/offline Worker dry-run, dependency audit **0 vulnerabilities**, public browser **1/1**, checkout browser **11/11**, package browser **3/3**, final project-contract and JavaScript parse checks PASS. Final focused B/C/shared-security/native-browser/cleanup/row-cap run **114/114** and planning/layout/Free-feasibility **50/50** PASS. Final **28/28** meaningful assertion faults/exact copy restoration/original workspace unchanged, then new **11/11** green. Four changed SQL/source/test files remained hash-frozen throughout the accepted full run.

Original0001 and owner22 hashes unchanged; whitespace, scope and A/C/active-entry/config/dependency isolation PASS. Built Worker and22public text assets exclude the new caps/schema reader. Added-line/new-file credential-pattern scan PASS; a broad whole-file scan matched the fixture's unchanged deliberately synthetic provider token, independently confirmed byte-present in the published baseline, not a new credential. No real secret inspected/requested. Scope is the new auth-only extension/test, existing Node-only reader/fixture and documentation, not active cloud/runtime wiring. Publish only current branch, then independently verify exact remote and exact-head backend CI before reporting; a skipped read-only metadata job is not hosted acceptance.

Seven-item request comparison: actual rules/records/plan/store/schema/fixture/cleanup inspection and native research; explicit provisional ceiling/failure/availability/legacy policy; forward-only native source plus ordered local reader/fixture without original schema/API/A/C/active drift; real native tests/faults/exact restoration/green rerun; two ordinary reviews and four records/map/contracts/plan with all gates retained; full combined/security/scope and current-only exact publication; post-push exact-CI comparison and temporary scaffold removal. A's handoff remains external, not silently omitted or duplicated. Live policy/installed-schema/maintenance/retention/primary/Free/restore/full selected runtime/no-file history/full receipt/manual actions/independent phone/hosted/owner22/C integration/owner fixes/explicit audit/late products/regression/separate launch remain OPEN. Not newly owner-test-ready; no full-readiness, perfection, formal-audit or deployment claim. No new owner setup now.

Local/native/synthetic tests do not establish hosted OAuth/MFA/phone/Free/backup acceptance. Exact published CI receipt: `gh api "repos/Ahmed-Sleem/right-furniture/actions/runs?head_sha=$(git rev-parse HEAD)"`.
