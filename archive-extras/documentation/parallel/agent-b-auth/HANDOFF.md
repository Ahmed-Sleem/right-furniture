> **Leader review supersedes original status/integration advice:** [Chunk53 review](../leader-integration/AGENT_B_ACCEPTANCE.md) records independently found/fixed lifetime, validation and test defects. This is corrected hidden source only, not mounted auth. The draft Access fallback/unawaited identity snippet below is NOT accepted; incomplete selected GitHub configuration must fail closed. Original worker evidence below describes worker bytes, not final combined leader proof. Attempt validity is not physical retention; no automatic cleanup exists.

# Agent B — GitHub staff authentication — HANDOFF

Status: **complete for the hidden, unmounted package**. Branch
`arena/74329e5e-right-furniture`, based on `4544bf0e2a715b0ffbffe3e2b5aa2e6f34a0fc54`.
Nothing is mounted by active composition. No live GitHub OAuth app, secret,
Cloudflare resource, remote migration, deploy, binding/config or shared
security module was created or changed. Not merged.

## 1. What was built (all inside Agent B owned paths)

- `archive-extras/backend/parallel/agent-b-auth/0001_staff_auth.sql` — isolated
  D1 schema (4 `rf_staff_*` tables, 6 triggers, 3 indexes, 3 budget rows; all
  `STRICT, WITHOUT ROWID`).
- `archive-extras/backend/src/parallel/agent-b-auth/` — `protocol.ts`,
  `config.ts`, `policy.ts`, `store.ts`, `schema.ts`, `d1-staff-auth-store.ts`,
  `github-oauth.ts`, `identity-port.ts`, `handlers.ts`.
- `archive-extras/backend/test/parallel-agent-b/` — `support.ts` (real local
  Miniflare/workerd D1 + synthetic injected GitHub fetch; no real network).
- `archive-extras/backend/test/parallel-agent-b-protocol.test.ts` (6 tests),
  `parallel-agent-b-d1.test.ts` (5 tests), `parallel-agent-b-handlers.test.ts`
  (11 tests) — **22 tests, all passing**.
- `archive-extras/documentation/parallel/agent-b-auth/` — `CHECKLIST.md`,
  `CONTRACT.md`, `IMPLEMENTATION_PLAN.md`, `FAULTS.md`, `REVIEWS.md`, this file.

Public surface (hidden, unmounted):
`createStaffAuthRequestHandler(configInput, store, options?)`,
`createStaffSessionIdentityPort(store, config)` (`resolve(request)` +
`hasSpoofedIdentityHeaders(request)`), `createStaffOffboardingCommands(store)`,
`createD1StaffAuthStore(db)`, `createGithubStaffIdentityClient(config, fetch?)`,
`validateStaffAuthConfig`, `resolveStaffSession`, `staffSessionIsLive`.

## 2. Verification evidence (observed on this branch)

| Command | Outcome |
| --- | --- |
| `npm run check` (`tsc --noEmit`) | exit 0, no errors |
| focused `npx tsx --test test/parallel-agent-b-protocol.test.ts test/parallel-agent-b-d1.test.ts test/parallel-agent-b-handlers.test.ts` | 22 tests, 22 pass, 0 fail (≈32 s) |
| full `npm test` | 518 tests, 518 pass, 0 fail (≈9 min 11 s) — includes the 22 new tests |
| `npm run build` | exit 0; compiled `dist/parallel/agent-b-auth/*` is not referenced by `dist/adapters/worker.js` |
| `npm audit --audit-level=high` | `found 0 vulnerabilities` |
| `python3 archive-extras/development/scripts/verify_project.py` | exit 0, `PASS: runtime, archive, storefront, and local backend-contract project checks complete` |
| deliberate faults (`FAULTS.md`) | 26/26 detected; all restored byte-exact (`cmp` + SHA-256); `git status` shows only untracked owned paths |
| reviews (`REVIEWS.md`) | 2 reviews, no blocking defect |
| remote push (`git push origin arena/74329e5e-right-furniture`) | commit `537da8a5b6bcef225c2fe959f652ff5d6d674ee4` observed at `refs/heads/arena/74329e5e-right-furniture` on origin; GitHub Actions run `50198592749` completed `success` for that exact SHA (job `Verify backend foundation` success; read-only Cloudflare staging metadata skipped by design); no PR, no merge |

Baseline on `4544bf0e` before any change: `npm run check` exit 0; full `npm test`
exit 0 (496 tests); `build_public_styles.py --check` PASS; `verify_project.py`
PASS. No tracked file existed at the owned paths before this work; the final
diff adds only the paths in §1.

Local environment notes recorded from testing (also in `CONTRACT.md` §5 and
`REVIEWS.md`): local D1 (Miniflare 5.20261208.1 / workerd) — `batch` is
transactional and ordered; `RETURNING` reports the current statement's rows;
`WITH t AS MATERIALIZED (SELECT unixepoch() AS db_now) ... CROSS JOIN t` works
while `t.now` as a CTE column alias raises `no such column`; `STRICT` rejects
text/real into `INTEGER` (`SQLITE_CONSTRAINT_DATATYPE`); triggers enforce
"claim permanent"/"revocation permanent"/"identity immutable"; `db.exec` splits
on lines, so the schema is applied statement-by-statement through
`readStaffAuthSchemaStatements()`; hosted D1 account behavior, CPU and
Free-tier quotas are NOT proven.

## 3. Leader-only integration steps (NOT applied here)

1. **Owner approvals first:** explicitly approve the three immutable numeric
   GitHub account IDs, the session lifetime/idle timeout, the initial
   `sessionVersion`, and the GitHub OAuth app setup scope (D02–D05 remain
   unapproved). No setup write happens without that consent.
2. **Register the GitHub OAuth app** (owner, outside code): callback URL
   `https://<admin-host>/staff/auth/callback`; no `repo`, `user:email`, admin
   or org scopes; store client ID/secret as Worker secrets injected explicitly.
3. **Provision D1 + apply schema** through a separately approved migration step:
   apply `archive-extras/backend/parallel/agent-b-auth/0001_staff_auth.sql`
   (never the PostgreSQL `migrations/` directory, never the existing
   `d1-admission/` file); add the D1 binding in `wrangler.jsonc` and the binding
   type in `worker-configuration.ts` only when that setup is approved.
4. **Shared identity seam refactor** (drafted in §4): add a request-aware
   identity option to `AdminShellOptions` while keeping `AccessAssertionVerifier`
   intact for the old profile; mount `/staff/auth/*` on the admin host only in
   front of the protected admin shell; keep `__Host-rf-csrf`, CSP/no-store/
   exact-host headers, and safe admin logging unchanged.
5. **Worker adapter** (new file, e.g. `src/admin/staff-auth.ts`): construct
   `validateStaffAuthConfig` from explicit env bindings + a D1 binding, build
   `createD1StaffAuthStore(db)`, `createGithubStaffIdentityClient(config)`,
   `createStaffAuthRequestHandler`, `createStaffSessionIdentityPort`, and wire
   `onSafeRequestLog` to the existing safe log sink. Explicitly scope the
   handler to the admin host; do not mount on the public origin.
6. **Operator procedure** (owner-facing, no UI built here): login/logout
   rehearsal with a real approved account, MFA/recovery steps, offboarding via
   `createStaffOffboardingCommands(store).revokeAccount(id)` + allowlist removal
   + `sessionVersion` bump (stored outside D1 restore state), and restore
   drill confirming old rows deny. Record real evidence for
   `GAP-GITHUB-STAFF-AUTH`.
7. **Cleanup decision:** expired attempt/session rows are denied but not
   auto-deleted; decide whether a bounded scheduled cleanup or manual retention
   step is needed on the Free plan.
8. **Route authority:** when mounted, update `APPLICATION_ROUTE_AUTHORITY`
   (`src/routes.ts`) and its guards/tests for the three `/staff/auth/*` paths in
   the same approved change (not done here).

### Drafted shared edit for step 4 (do not apply from Agent B)

`src/security/admin-shell.ts` (proposal only, exact shape to be reviewed by
the leader):

```ts
// add to imports
import type { StaffRequestIdentityPort } from "../parallel/agent-b-auth/identity-port.js";

// extend AdminShellOptions
export interface AdminShellOptions {
  readonly assertionVerifier?: AccessAssertionVerifier;
  /** Request-aware staff identity; when provided, replaces header-only Access verification. */
  readonly requestIdentityPort?: StaffRequestIdentityPort;
  readonly csrfTokenFactory?: () => string;
  readonly now?: () => number;
  readonly onSafeRequestLog?: (record: SafeAdminRequestLogRecord) => void;
}

// inside the authentication middleware, replace the header-only block
const actor = options.requestIdentityPort !== undefined
  ? await options.requestIdentityPort.resolve(context.req.raw)
  : (() => {
      const assertion = context.req.header(ACCESS_ASSERTION_HEADER);
      return assertion === undefined ? undefined : assertionVerifier.verify(assertion);
    })();
if (actor === undefined) {
  context.set("errorCategory", "access_denied");
  return safeAdminError(context, "unauthorized", "The request is not authorized.", 401);
}
```

`src/composition.ts` / `src/adapters/worker-production.ts` (proposal only):
construct the staff port when the admin host and D1 binding are configured,
and pass `requestIdentityPort` into `AdminShellOptions`; keep Access behavior
when the binding is absent. `StaffAuthConfigInput` needs
`expectedAdminHost`, `githubClientId`, `githubClientSecret`,
`approvedGithubAccountIds` (exactly 3), `sessionLifetimeSeconds`,
`idleTimeoutSeconds`, `sessionVersion`.

## 4. Drafted permanent-record updates (NOT applied)

The shared permanent records were intentionally not edited. Draft text for the
leader to place in the approved session's permanent-record update:

**IMPLEMENTATION_LOG.md / CHANGELOG.md draft entry:**

> Agent B (parallel, unmounted): implemented hidden GitHub OAuth staff
> authentication package for the Cloudflare-only, $0, no-card target —
> authorization-code flow with S256 PKCE, 256-bit CSRF state + browser-binding
> cookie, atomic one-time attempt claim, exactly-3 immutable numeric GitHub
> account-ID allowlist, hashed opaque 256-bit sessions in an isolated
> `rf_staff_*` D1 schema (`STRICT, WITHOUT ROWID`, append-only actors, permanent
> revocation, immutable session identity, 3 hourly budgets), request-aware
> `StaffRequestIdentityPort` returning the existing `AdminIdentity`, shared
> CSRF-validated POST logout, offboarding/kill-switch commands, fail-closed
> D1/provider adapters. 22 new tests pass against real local workerd D1 +
> synthetic provider; full suite 518 pass; 26 deliberate faults detected and
> restored; `npm run check`, `npm run build`, `npm audit`, `verify_project.py`
> pass. Everything is hidden/unmounted: no live OAuth app, secret, Cloudflare
> resource, remote migration, deploy, binding, route or shared security module
> changed. `GAP-GITHUB-STAFF-AUTH` remains open until approved setup and real
> GitHub login/offboarding/restore rehearsal (A5/A6).

**CLOUDFLARE_GITHUB_ONLY_PLAN.md §10 A3 status note draft:**

> A3 implementation (hidden package + local evidence) complete on branch
> `arena/74329e5e-right-furniture`; entry gate D04/session policy approval,
> live OAuth/D1 setup (A5) and real manual rehearsal remain open. Route
> authority, shared admin-shell identity seam and Worker adapter wiring are
> leader-only steps listed in
> `archive-extras/documentation/parallel/agent-b-auth/HANDOFF.md`.

**GAP-GITHUB-STAFF-AUTH residual note draft:** implementation and local
automated proof now exist; gap stays OPEN for owner-approved session/MFA/
recovery policy, real GitHub OAuth app/D1 provisioning and real login /
logout / offboarding / restore-denial evidence.

**CHECKLIST / OWNER_REVIEW_CHECKLIST:** no shared checklist rows were ticked;
the owner-review items remain unchecked until the leader applies the A3
evidence.

## 5. Explicitly not done / residual risks

- No active wiring, route mounting, D1 binding, config/secret, dependency or
  shared-module change; no provisioning, remote migration, deploy or live
  GitHub call.
- Hosted Cloudflare D1 Free-tier behavior, CPU time and quotas are unproven;
  only local workerd D1 was exercised.
- Real GitHub OAuth app behavior (PKCE enforcement, scope handling, callback
  headers, MFA/recovery, username rename) is unproven beyond the official docs
  and the synthetic provider.
- The PKCE verifier is valid for at most 10 minutes, but remains stored server-side in `rf_staff_login_attempts` until explicit cleanup (no cleanup exists in this package); it never appears in URLs, cookies,
  responses, logs or any other table. This should be confirmed acceptable in
  the owner's session-policy review.
- Expired attempt/session rows are denied but not automatically deleted.
- No customer accounts, operator UI, analytics or paid provider was added.
