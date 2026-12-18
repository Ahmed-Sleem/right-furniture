# Agent B — GitHub staff authentication — CONTRACT (design before source)

Status: **source design, hidden and unmounted**. No live account, real GitHub
OAuth app, secret, Cloudflare resource, remote migration, deploy or active route
is created or changed by this package. Everything lives under Agent B owned
paths and is not imported by active composition (`src/composition.ts`,
`src/routes.ts`, `src/adapters/worker.ts`, `src/adapters/worker-package.ts`,
`src/security/*`, `src/admin-site/*`, `wrangler.jsonc`, `worker-configuration.ts`).

Source of requirements: `archive-extras/documentation/CLOUDFLARE_GITHUB_ONLY_PLAN.md`
§8 (staff authentication without Access/card), §9 port map row "Staff identity",
§10 phase **A3 — Request-aware GitHub staff identity and sessions**, §12 gaps
(`GAP-GITHUB-STAFF-AUTH`); AGENT_RULES §0.2/§8.2/§10; existing P3 identity/CSRF
contracts (`src/security/admin-*.ts`), admin site/CSP (`src/admin-site/*`) and
`src/admin/session.ts`.

## 1. Goal and non-goals

Goal: a no-card staff sign-in replacing Cloudflare Access, with:

- GitHub OAuth **authorization-code flow with S256 PKCE** (GitHub added PKCE
  support in July 2025; the token endpoint requires `code_verifier` when a
  challenge was sent). No email/username admission, no "first user becomes
  owner", no invented real identities, no password/shared-secret fallback.
- An immutable numeric GitHub account-ID allowlist of **exactly three**
  owner-approved IDs.
- Opaque, cryptographically random server sessions (≥256 bits) persisted in
  D1 with only their hash stored, carried in a `__Host-` cookie.
- Real logout, revocation, offboarding and recovery semantics whose effect is
  observable on the next request.

Non-goals: customer accounts (checkout never needs GitHub), repository
permissions, email scope, admin/password/settings UI, provisioning, secrets,
deployment, active mounting. The package is deliberately **hidden**: a
`createStaffAuthRequestHandler(...)` factory and library commands exist but
nothing calls them.

## 2. Threat model

| Threat | Defense in this package |
| --- | --- |
| Login CSRF / forged callback injecting attacker's GitHub identity | Unguessable ≥256-bit `state`; server-side attempt row keyed by state hash; one-time atomic claim; `state` and `code` must match the same pending attempt; callback must be an exact top-level navigation. |
| Authorization-code interception / code injection | S256 PKCE: `code_verifier` (43–128 chars, generated server-side) never leaves the server; `code_challenge` is sent to GitHub; token exchange sends `code_verifier` and the exact fixed `redirect_uri`. |
| Cross-browser callback replay of a valid code+state | Attempt row also binds an opaque, `__Host-`-scoped, 10-minute browser-binding cookie hash; callback requires state row + matching binding cookie, both claimed atomically. |
| Duplicate/replayed callback (race or refresh) | Single guarded `UPDATE ... WHERE claimed_at IS NULL AND expires_at > unixepoch() ... RETURNING code_verifier`; only one caller receives the verifier; the trigger makes a claim permanent. |
| Open redirect / arbitrary return URL | No `return_to`/`redirect` input anywhere; authorize URL and callback path/redirect URI are fixed constants + validated admin host. |
| Broad or reused OAuth grant | No `scope` parameter is sent (public profile only); the token response is rejected if it reports any non-empty granted scope; token is used only server-side for one `/user` lookup then discarded. |
| Token theft from browser/logs/DB | Token never goes to the browser, cookie, URL, D1, logs or responses; only a server-side in-memory value between token exchange and `/user`. |
| Username/email rename or account switch admits wrong person | Allowlist compares only the immutable numeric GitHub `id` from `GET /user`; `login`, `name`, `email` are never used or stored. |
| Session fixation | Login always mints a brand-new random session token and ignores/overwrites any presented staff-session cookie; no pre-existing session row is ever adopted. |
| Session token theft / DB read | ≥256-bit random token; D1 stores only SHA-256(token); cookie `HttpOnly; Secure; Path=/; SameSite=Lax`; `__Host-` prefix forbids `Domain` and non-root path. |
| CSRF on staff mutations and logout | Existing contract preserved: `__Host-rf-csrf` JS cookie + `X-RF-CSRF` header equality, exact `Origin`, `Sec-Fetch-Site` null/same-origin, JSON content type, exact host — logout reuses `validateAdminMutationRequest` unchanged. |
| Unbounded session lifetime / silent renewal | Absolute lifetime capped at 30 days and never extended; idle timeout; optional owner `sessionVersion` outside DB state; no refresh token; every request re-checks expiry, idle, revocation, version and current allowlist. |
| DB restore resurrecting an old session | An older snapshot can contain a formerly unrevoked row. Before restoring service, external `sessionVersion` bump/current allowlist policy must deny restored authority. SQL triggers/CHECK constrain ordinary writes, not physical snapshot restoration; expiry alone is not restore-denial evidence. |
| Spoofed identity headers (Access JWT, `X-User`, email) | Identity port reads only the hashed session cookie; `Cf-Access-Jwt-Assertion`, `X-User`, email headers are ignored and explicitly denied as substitutes (no fake Access wrapping). |
| Resource exhaustion / brute force | Atomic D1 fixed-row hourly budgets for login start, callback and session checks; bounded state/code/body/UTF-8/JSON/response sizes and total request deadline; no caller-supplied bypass (no request-ID/IP bypass). |
| Provider/DB outage or hung response | Every failure path is fail-closed (`undefined` identity / generic error); bounded provider deadline cancels fetch/body; no fail-open on `undefined`. |

Residual, explicitly **not** proven here (tracked as gaps): real GitHub login /
MFA / recovery rehearsal, real Cloudflare D1 account behavior/CPU/Free quota,
operator-facing UI for logout/offboarding/version bump, session cleanup schedule
(expired rows are denied but not automatically deleted), Owner-approved
session/MFA/recovery policy. No private GitHub MFA status is inferred from the
public-profile scope.

## 3. Fixed protocol constants

All fixed in `src/parallel/agent-b-auth/protocol.ts`; tests assert them and a
static guard asserts no other GitHub URL appears in the package.

- Authorize: `https://github.com/login/oauth/authorize`
- Token: `https://github.com/login/oauth/access_token`
- User: `https://api.github.com/user`
- Callback path: `/staff/auth/callback` (on the validated admin host)
- Login start path: `GET /staff/auth/login` (303 redirect to GitHub authorize)
- Logout path: `POST /staff/auth/logout`
- Browser-binding cookie: `__Host-rf-staff-oauth` (10 min, `HttpOnly`)
- Session cookie: `__Host-rf-staff-session` (`HttpOnly; Secure; Path=/; SameSite=Lax`, no `Domain`)
- Requested scope: none (public profile). Any returned non-empty `scope` is rejected.
- API: `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: right-furniture-staff-auth`.
- No `client_secret` in source/config: confidential-client secret is an explicit
  injected runtime binding (`RF_GITHUB_CLIENT_SECRET` in the future Worker
  adapter); the code sends it only in the token POST body. Package rejects an
  empty/oversized secret and never logs it.

Allowed input sizes: state/code `1..128` of `[A-Za-z0-9_-]`; token body ≤4096
bytes; `/user` body ≤8192 bytes; total handler deadline 10 s, identity-resolution deadline 2 s. Both reuse the existing shared withinReceiptLifetime owner, with pre-entry/post-await store-step fences. Native D1 work already entered may still commit after interruption; no rollback/cancellation guarantee.

## 4. Allowlist

`validateStaffAuthConfig` requires `approvedGithubAccountIds` to contain
**exactly three distinct positive safe-integer GitHub account IDs** (no `0`, no
negative, no floats, no strings like usernames, no emails). Matching is exact
numeric equality against `/user`'s `id`. Username renames cannot affect
membership; a different account's ID is denied. Adding/removing an ID is the
only admission/offboarding control; no code path admits an unknown account.

## 5. D1 persistence — `rf_staff_*` tables only

Separate D1 schema file `archive-extras/backend/parallel/agent-b-auth/0001_staff_auth.sql`,
isolated from the PostgreSQL `migrations/` directory and from the existing
`d1-admission/` file. No cross-domain tables; no D1 transaction control
(`BEGIN`/`COMMIT`); every mutation is an explicit command/batch.

- `rf_staff_actors` — append-only stable mapping `github_account_id → actor_id`
  (`github:<id>`, generated stored column), unique. Triggers forbid UPDATE/DELETE.
- `rf_staff_login_attempts` — `state_hash` PK (64 hex), `binding_hash` (64 hex),
  `code_verifier` (43–128 safe chars), `created_at`, `expires_at`
  (`created_at < expires_at ≤ created_at + 600`), `claimed_at` nullable;
  triggers forbid identity updates and any change after claim; index on expiry.
- `rf_staff_sessions` — `session_hash` PK (64 hex), `github_account_id` FK →
  actors, generated `actor_id`, `session_version` (>0), `created_at`,
  `last_seen_at ≤ expires_at`, `expires_at ≤ created_at + 2_592_000`, nullable
  `revoked_at`; triggers forbid identity/session_hash/created_at updates and
  forbid clearing/changing `revoked_at`; indexes on expiry and account.
- `rf_staff_auth_budgets` — three fixed rows (`login_start` 30/h,
  `login_callback` 60/h, `session_check` 6000/h) consumed by one atomic
  `UPDATE ... RETURNING admitted` statement using DB time (`unixepoch()`).

D1 adapter (`d1-staff-auth-store.ts`) reuses the existing `worker-handoff-budget.ts`
atomic budget SQL pattern and validates every D1 result shape; any
missing/malformed/error/threw result fails closed.

## 6. Request flows

**Login start** `GET /staff/auth/login` (admin host only):
validate exact host + config → budget `login_start` → generate `state`
(≥256 bits, base64url) and PKCE `code_verifier`/S256 `code_challenge` →
generate browser-binding token (≥256 bits; cookie) → insert attempt row
(hash(state), hash(binding), verifier, `unixepoch() + 600`) → `303` to fixed
authorize URL with `client_id`, fixed `redirect_uri`, `state`,
`code_challenge`, `code_challenge_method=S256` (no `scope`, no `return_to`) and
`Set-Cookie` for the binding cookie.

**Callback** `GET /staff/auth/callback` (admin host only, exact top-level GET):
reject any query parameter other than a single `code` and `state` (both
bounded). GitHub's redirect is a cross-site top-level GET navigation, so
`Sec-Fetch-Site: cross-site` is expected; when `Sec-Fetch-Mode`/`Sec-Fetch-Dest`
are present they must be `navigate`/`document` (never `cors`/`no-cors`/
`same-origin` script or fetch modes); missing Sec-Fetch headers are tolerated
for older clients. Reject an `Origin` header that is not the admin origin.
→ read the binding cookie (`SameSite=Lax` is required so it is sent on this
cross-site top-level GET) and hash it → budget `login_callback` →
**atomic claim** of attempt by `(state_hash, binding_hash)`: unclaimed, unexpired
→ only one winner gets `code_verifier`; losers fail closed → exchange `code` +
`code_verifier` + fixed `redirect_uri` at fixed token endpoint (bounded, no
redirect follow, strict JSON, reject error fields, reject non-empty `scope`) →
`GET /user` with `Authorization: Bearer <token>` (bounded, strict JSON) → token
is dropped after this call → require numeric immutable `id` ∈ allowlist (else
fail; no actor/session created) → batch: upsert actor (`ON CONFLICT DO NOTHING`)
+ insert new session row (new random ≥256-bit token; hash stored; `expires_at =
created_at + configured lifetime ≤30d`; `session_version = configured version`)
→ clear binding cookie, set session cookie (`HttpOnly; Secure; Path=/;
SameSite=Lax`), `303` to fixed `ADMIN_SITE_ROOT` (`/staff/`) with `no-store`.

**Every protected request** (`resolveStaffIdentity(request)`):
exact admin host → session cookie (exact single cookie, 64-hex-encoded token not
required; token itself base64url ≥ 43 chars) → hash → budget `session_check` →
one D1 read joining session + actor by hash under the DB clock; accept only if:
`revoked_at IS NULL`, `expires_at > unixepoch()`, idle
(`unixepoch() - last_seen_at <= idleTimeoutSeconds` using DB clock), actor
exists, `github_account_id` ∈ current allowlist, `session_version ===
configuredSessionVersion`; otherwise fail closed. Optionally guarded CAS touch
(`last_seen_at = unixepoch()` only when `revoked_at IS NULL AND unixepoch() <
expires_at AND expires_at - unixepoch() >= minimumRemaining` and only if idle
needs refresh) that never extends `expires_at`. Returns the existing shared
`AdminIdentity { actorId, capability: "staff" }`. Spoofed
`Cf-Access-Jwt-Assertion`/`X-User`/email headers never substitute.

**Logout** `POST /staff/auth/logout` (admin host): first resolve identity (must
be live staff) and validate the existing shared `validateAdminMutationRequest`
(Origin, `Sec-Fetch-Site`, JSON content type, `__Host-rf-csrf` == `X-RF-CSRF`,
host) plus bounded `{}` body; then revoke **this** session row (`revoked_at =
unixepoch()` guarded by `revoked_at IS NULL`) and clear the session cookie; a
DB failure returns 503 without claiming sign-out; afterwards the same cookie is
denied on the next request.

**Offboarding/recovery library** (no HTTP/operator UI in this package):
`revokeStaffSessionsForAccount(store, accountId)` (revokes all live rows of an
account), `revokeAllStaffSessions(store)` (recovery kill-switch), and
config `sessionVersion` bump (operator-managed outside DB restore state:
`validateStaffAuthConfig` rejects `<1`/non-integer; a bump invalidates all
existing rows on the next request without touching D1). Allowlist removal is
the config-level offboarding and takes effect on the next request. Restored old
session rows may exist only with their old `expires_at`/`revoked_at`; they are
denied by expiry, version bump, allowlist, or revocation.

## 7. Request-aware identity boundary (leader integration proposal)

Current `security/admin-shell.ts` authenticates from header string only
(`AccessAssertionVerifier.verify(assertion: string)`), which cannot express a
cookie/session lookup. This package provides:

```ts
export interface StaffRequestIdentityPort {
  resolve(request: Request): Promise<AdminIdentity | undefined>;
}
export function createStaffSessionIdentityPort(store, config, options?): StaffRequestIdentityPort
```

It returns the existing `AdminIdentity` shape so a future leader change can
accept a request-aware port in `AdminShellOptions` (proposed replacement/addition
to `assertionVerifier`, keeping `AccessAssertionVerifier` intact for the old
profile). Because shared modules are not owned by Agent B, the exact shared
edit is drafted only in `HANDOFF.md` and **not applied**.

## 8. Error, logging and header policy

All handler responses use `applyAdminResponseHeaders(headers, "workspace" | "api")`
(no-store, CSP sandbox/workspace, HSTS, nosniff, frame-deny, referrer-policy) plus
`X-Request-ID` from `requestIdFromHeader`. Errors use `safeErrorEnvelope` with
generic messages (`unauthorized`, `not_found`, `bad_request`, `too_many_requests`,
`service_unavailable`, `internal_error`). Optional injected
`onSafeRequestLog` receives only `createSafeAdminRequestLogRecord` records
(path/method/status/duration/actor/error category); never headers, cookies,
query, body, code, state, verifier, token or provider data. The package itself
contains no `console.*`, `process.env`, `Deno.env` or ambient configuration.

## 9. Tests and evidence plan

- `test/parallel-agent-b-protocol.test.ts` — config validation, protocol/static
  guards (fixed URLs, cookie flags, no secrets/logging/browser storage, no
  active wiring), PKCE S256 computation, entropy/format, schema statement
  splitting.
- `test/parallel-agent-b-d1.test.ts` — real local workerd D1 through Miniflare
  `d1Databases` + `getD1Database`: apply the owned SQL, prove atomic claim
  (wrong binding / expired / replay), triggers, CHECK bounds, FK, batch
  rollback, budgets, liveness boundary (expiry/idle/revoked/version/allowlist),
  revocation permanence.
- `test/parallel-agent-b-handlers.test.ts` — real handlers + real local D1 +
  injected synthetic GitHub fetch (no real network): full A3 negative matrix
  and positive login → callback → protected resolve → logout flow, replayed or
  duplicate callback, expired attempt, state/binding mismatch, broad scope,
  error response, oversized/slow/redirected/non-JSON provider, account switch
  and username rename, disallowed ID, fixation (attacker cookie replaced),
  rate budget exhaustion, D1 failure, spoofed headers, logout CSRF matrix and
  logout failure, offboarding/version bump/allowlist change, restore-denial.

Every guard gets a deliberate fault: break it, observe the right failure,
restore byte-exactly (`FAULTS.md`). Outcomes, two reviews and the final
comparison go to `REVIEWS.md` and `HANDOFF.md`.

## 10. Leader-only integration steps (not performed here)

1. Register the dedicated GitHub OAuth app (callback
   `https://<admin-host>/staff/auth/callback`), approve client ID/secret and the
   three numeric account IDs; no repo/user:email/admin scopes.
2. Add D1 binding + apply `0001_staff_auth.sql` with a separate approved
   migration step (never the PG migrations directory).
3. Refactor shared identity seam to accept the request-aware
   `StaffRequestIdentityPort` and mount `/staff/auth/*` + protected `/staff/`
   through it; keep `__Host-rf-csrf`, CSP/no-store/exact-host, and admin logging.
4. Owner approves session lifetime/idle/version policy, MFA/recovery rehearsal,
   real login/logout/offboarding/restore-denial acceptance, and Free-tier budgets.

## Leader Chunk53 contract correction / remaining integration boundary

See [leader acceptance review](../leader-integration/AGENT_B_ACCEPTANCE.md). The corrected source requires dense numeric allowlists, integer session timestamps and matching presented/read/reread hashes, explicit bearer/empty scope provider metadata, shared8192character cookie-header bound, and parent-bound2s identity plus10s handler lifetime. Shared staffAuthStep fences late store continuations; already-entered D1 statements/batches cannot be physically cancelled or undone. Cookie clearing only confirms acknowledged revoke; interrupted writes remain uncertain. Existing jose base64url primitive reused without dependency changes. Primary-authority D1 only; replica/cache/session topology must not permit stale revocation decisions.

600seconds is attempt validity, NOT at-rest retention. Claimed/expired attempts (including verifier), revoked/expired sessions remain until explicit cleanup. Cleanup/row bounds/Free thresholds and external sessionVersion+allowlist restore policy remain required before exposure. A restored older unrevoked snapshot can revive sessions unless external policy denies it. Budget writes themselves are not bounded by admitted-operation counters, and global limits permit malicious denial of staff access. Numeric IDs/session/MFA policy and30/60/6000hourly defaults require explicit owner/native acceptance. No fullruntime/Auth readiness from source acceptance; no silent fallback to Access on missing selected GitHub config.


## Leader Chunk55 compatibility addition — hidden boundary only

See [STAFF_ADMIN_BOUNDARY.md](../leader-integration/STAFF_ADMIN_BOUNDARY.md). `StaffRequestIdentityPort.resolve(request, parent?)` now accepts an optional child lifetime while old one-argument calls default to request.signal; forwards to the same resolveStaffSession owner. STAFF_SESSION_RESOLVE_DEADLINE_MS aliases shared ADMIN_IDENTITY_RESOLVE_DEADLINE_MS (2000ms). adminMutationConfigFor returns host/origin only after shared mutation validator's type narrowing; no fake Access fields remain. Hidden leader factory composes auth paths, shared request-aware pipeline and bootstrap, but no active business/runtime route or configuration is changed. No A/realOAuth/cleanup/Free/restore/owner acceptance is inferred.

## Leader continuation — Chunk56 expired-row command

[Leader cleanup contract](../leader-integration/STAFF_AUTH_CLEANUP.md) now provides hidden explicitly invoked bounded deletion of absolutely expired attempts/sessions only, using unchanged schema/native atomicbatch/shared10sauthlifetime and existing strict changes parser exported as `staffAuthD1Changes`. No route/job/schedule/default invocation. Operational cleanup/retention/rowcaps/primary/Free/restore and parent selectedruntime gates remain OPEN; unexpired revoked sessions and live claimed attempts retained, actors/budgets/business untouched. Cancellation cannot roll back enterednativeSQL; logicaldeletion is not secureerase. Historical missing-command statements are superseded only for this narrow source prerequisite.

## Leader continuation — Chunk57 native row-ceiling extension

[Leader row-ceiling contract](../leader-integration/STAFF_AUTH_ROW_CAPS.md) adds hidden forward-only0002 after byte-identical0001, with proposed64 historical actor/256 retained attempt/1024 retained session ceilings. Native INSERT triggers include expired/claimed/revoked rows, allow existing-actor upserts and make failed session creation abort its existing native batch. Old command/auth contracts and base-only schema-reader API unchanged; new frozen full-source reader is used by local fixtures only. No active route/import/automatic cleanup/cloud migration. Older oversized rows are preserved and refuse growth; missing extension does not acquire an application fallback. Operational approval/installed-schema proof/cleanup/Free/primary/restore/full-runtime gates remain OPEN.
