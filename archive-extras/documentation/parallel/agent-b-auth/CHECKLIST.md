# Agent B — GitHub staff authentication — atomic checklist

Ticked only when a command proved the item. Owned paths only: this directory,
`archive-extras/backend/src/parallel/agent-b-auth/**`,
`archive-extras/backend/parallel/agent-b-auth/**`,
`archive-extras/backend/test/parallel-agent-b-*` and `archive-extras/backend/test/parallel-agent-b/**`.

## Baseline and rules

- [x] 1. Authorized fast-forward only to `4544bf0e2a715b0ffbffe3e2b5aa2e6f34a0fc54` on `arena/74329e5e-right-furniture`; clean tree; `main` untouched.
- [x] 2. `npm ci --prefix archive-extras/backend` (0 vulnerabilities) and `npm run check --prefix archive-extras/backend` pass on the new baseline.
- [x] 3. Re-read AGENT_RULES, CHUNKING_MECHANISM, AGENT_FAILURE_AVOIDANCE_PLAYBOOK tails, current plans (`CLOUDFLARE_GITHUB_ONLY_PLAN.md` §7–§10/A3/§12, Telegram plan, product-discovery plan), active shared security/admin-site/worker modules and existing hidden D1/handoff patterns; reconciled the earlier design with the current baseline.
- [x] 4. Reading coverage recorded in `CONTRACT.md` §12 (files read, date read, skipped-with-reason).

## Design record

- [x] 5. Atomic checklist persisted (this file).
- [x] 6. `CONTRACT.md` written before source: threat model, fixed GitHub endpoints/callback path, state+PKCE S256+browser binding, atomic one-time callback claim, exactly-3 immutable numeric GitHub account-ID allowlist, hashed opaque ≥256-bit sessions, `__Host-` cookie attributes, rotation/fixation, logout POST+CSRF, revocation/offboarding/restored-session denial, per-request allowlist+expiry+idle+version check, rate limits, `rf_staff_*` D1 tables only, request-aware identity port, leader-only integration steps.
- [x] 7. `IMPLEMENTATION_PLAN.md` with exact owned files and order.

## Schema and persistence

- [x] 8. `parallel/agent-b-auth/0001_staff_auth.sql` — isolated D1 schema, `rf_staff_actors`, `rf_staff_login_attempts`, `rf_staff_sessions`, `rf_staff_auth_budgets` only; STRICT tables; CHECK bounds; append-only actor; immutable session identity; permanent revocation; short-lived attempt.
- [x] 9. D1 repository/admission adapter: atomic single-statement state/binding claim with expiry; actor+session creation batch; per-request liveness lookup from DB clock; guarded touch CAS; session revoke; revoke-all-for-account; fixed-row atomic budgets; every malformed/error result fails closed.
- [x] 10. Local real workerd D1 test proves schema apply, claim atomicity/replay/expiry, triggers, CHECK bounds, FK, batch rollback, budgets, liveness boundaries, revocation/version/allowlist effects.

## GitHub OAuth protocol

- [x] 11. Fixed authorize/token/user endpoints and fixed callback path; exact admin host; no open redirect, arbitrary return URL, or caller-selected redirect.
- [x] 12. CSRF state (≥256-bit) + S256 PKCE verifier/challenge + browser binding cookie, one short-lived attempt (10 min), atomic one-time claim before code exchange.
- [x] 13. Bounded token exchange and `/user` fetch: strict framing/JSON/UTF-8/size/time/redirect handling, no scope requested, reject broad granted scopes, immutable numeric GitHub `id` only (never login/name/email), token server-side only, discarded, never persisted/logged/echoed.
- [x] 14. Allowlist is exactly three distinct positive safe-integer GitHub account IDs; usernames/emails rejected; no auto-admission; denied account creates no actor/session.

## Sessions and identity

- [x] 15. ≥256-bit opaque session token; only SHA-256 hash stored in D1; no token in URL/localStorage/logs; cookie `__Host-rf-staff-session` with `Secure; HttpOnly; Path=/; SameSite=Lax`, no `Domain`; SameSite=Lax justified and tested for the cross-site top-level OAuth callback.
- [x] 16. Session fixation prevention/rotation: login always mints a fresh random session independent of any presented cookie; pre-existing/attacker-chosen cookie is not reused.
- [x] 17. Absolute lifetime ≤30 days (never extended), idle timeout, owner-managed `sessionVersion` outside DB restore state, current allowlist membership, expiry and revocation evaluated on every request by one shared predicate.
- [x] 18. Request-aware identity port `resolve(request): Promise<AdminIdentity | undefined>` (keeps shared `AdminIdentity`), denies spoofed `Cf-Access-Jwt-Assertion`/`X-User`/email headers, rate-limited, fails closed.
- [x] 19. Logout: authenticated `POST /staff/auth/logout` + shared CSRF/Origin/Fetch-Metadata/host/content-type validation, bounded `{}` body, revokes current session, clears session cookie; failure never claims sign-out.
- [x] 20. Offboarding/recovery library: revoke-all-for-account, allowlist removal and `sessionVersion` bump take effect on the very next request (proven latency = immediate); restored old session rows denied.
- [x] 21. Existing `__Host-rf-csrf` JS CSRF cookie contract preserved and kept distinct from the HttpOnly session cookie.

## Handlers and boundary

- [x] 22. Hidden/unmounted handlers only (`createStaffAuthRequestHandler`, `createStaffSessionIdentityPort`, library commands); no shared security/active wiring/dependency/config/route/runtime changes; no ambient secrets; no provisioning/deploy/remote migration/real network.
- [x] 23. All responses no-store with shared admin response headers + safe envelope messages + safe request log record (no headers/cookies/query/body/token/code/state/verifier), generic failures.

## Tests and evidence

- [x] 24. Protocol/config/static tests: config matrix, PKCE S256 recomputation, entropy/uniqueness, cookie flags, endpoint/static source guards (fixed URLs, no console/process.env, no token logging/storage, no Access fake, unmounted).
- [x] 25. Handler tests with real local D1 + synthetic injected GitHub fetch (never real network) covering A3 negative matrix: wrong state/cookie/origin/callback/PKCE/duplicate/replayed/expired code, duplicate/extra/oversized query, denied/oversized/malformed/non-JSON/redirected/scope-broad provider data, account switch and username rename, disallowed/string/zero id, fixation, logout CSRF matrix and revoke, offboarding, allowlist removal, sessionVersion bump, expiry, idle boundary, revoked, spoofed headers, rate-limit exhaustion, D1 failure, provider timeout/ignored abort, logout failure.
- [x] 26. Deliberate fault matrix: break every new guard, observe the right failure, restore byte-exactly; log in `FAULTS.md`.
- [x] 27. Two documented manual reviews (`REVIEWS.md`).
- [x] 28. `npm run check`, focused tests, full `npm test`, `verify_project.py`, `npm audit` observed; outcomes recorded in `HANDOFF.md`.
- [x] 29. `HANDOFF.md` with leader-only integration steps and drafted permanent-record updates (not applied to shared records).
- [x] 30. Final line-by-line checklist comparison; commit own paths only on the current branch; push only the current branch after validation; exact remote SHA and CI observed; no merge.

## Explicitly NOT in scope (recorded, not silently dropped)

- Live GitHub OAuth app registration, client secret creation/writes, Cloudflare/D1 provisioning or remote migrations, deploys, DNS, binding/config edits in `wrangler.jsonc`/`worker-configuration.ts`, active route mounting, shared security module refactor (leader-owned; proposed in HANDOFF), real GitHub login/MFA/recovery rehearsal, operator UI, customer accounts, paid providers.

## Proof notes (commands run on `arena/74329e5e-right-furniture` at `4544bf0e` + owned changes)

- Item 7: `IMPLEMENTATION_PLAN.md` written after `CONTRACT.md`; files created in its order.
- Items 8–10: `parallel/agent-b-auth/0001_staff_auth.sql`; `d1-staff-auth-store.ts`; `test/parallel-agent-b-d1.test.ts` 5/5 pass on real local Miniflare/workerd D1.
- Items 11–14: `protocol.ts`/`github-oauth.ts`/`config.ts`; `test/parallel-agent-b-protocol.test.ts` + handler provider matrix (broad scope, error field, non-JSON, redirected, oversized, string/float/zero/missing ID, disallowed ID, rename, account switch).
- Items 15–21: cookie builders + handler/D1 tests; `policy.ts` single liveness predicate; `identity-port.ts`; logout CSRF matrix and cookie clear only on success; offboarding/allowlist/version/restore denial; `__Host-rf-csrf` left on the shared contract.
- Items 22–23: static guard test asserts no active-wiring import and no ambient env/console/browser storage; every response asserted for `no-store`, shared admin headers, `X-Request-ID`, safe envelope; log records asserted free of secrets.
- Items 24–25: 22 focused tests pass (`npm test` 518/518; see `HANDOFF.md` §2).
- Item 26: `FAULTS.md` — 26 deliberate faults, all detected, all restored byte-exact (`cmp` + SHA-256).
- Item 27: `REVIEWS.md` — two reviews, no blocking defect.
- Item 28: `npm run check` exit 0; focused 22/22; full `npm test` 518/518; `npm run build` exit 0; `npm audit` 0 vulnerabilities; `verify_project.py` exit 0 (recorded in `HANDOFF.md` §2).
- Item 29: `HANDOFF.md` — evidence, leader-only integration steps, drafted shared-edit proposal and permanent-record drafts (not applied).
- Item 30: committed owned paths only (`537da8a5b6bcef225c2fe959f652ff5d6d674ee4`), pushed only `arena/74329e5e-right-furniture`; GitHub Actions run 50198592749 workflow `Backend foundation checks`, job `Verify backend foundation` concluded `success` for that exact SHA; read-only Cloudflare staging metadata job skipped as designed; no PR opened, no merge. Final docs commits `46d53ad…` and `dd572551b1a73f16ad6ffc02751ddad643d9c817` pushed to the same branch; GitHub Actions run `50199494079` for `dd57255` concluded `success` (read-only Cloudflare staging metadata skipped by design).
