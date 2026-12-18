> Historical worker self-reviews, superseded by [leader Chunk53 findings/corrections](../leader-integration/AGENT_B_ACCEPTANCE.md). In particular, “up to ten minutes” below described validity, not retention: rows/verifier remain until explicit cleanup. Source defects were found/fixed during leader review; neither worker review is final combined approval.

# Agent B — GitHub staff authentication — REVIEWS

Two manual reviews of the hidden package, the isolated schema and the tests.
Scope: `src/parallel/agent-b-auth/*.ts`, `parallel/agent-b-auth/0001_staff_auth.sql`,
`test/parallel-agent-b-*`, `test/parallel-agent-b/support.ts`.
Nothing here is mounted by active composition; live GitHub/Cloudflare behavior
is explicitly out of scope and listed as residual in `CONTRACT.md`.

## Review 1 — security and contract conformance (2026-12-17)

Method: line-read each module against `CONTRACT.md` §2–§8 and the checklist,
then ran the three focused suites (`npx tsx --test test/parallel-agent-b-*.test.ts`:
6 + 5 + 11 = 22 passing) and re-ran two negative probes by hand.

| Area | Finding | Disposition |
| --- | --- | --- |
| Fixed endpoints/paths | `protocol.ts` holds the only three GitHub URL literals; `/staff/auth/{login,callback,logout}` are constants; authorize URL has no `scope`, `return_to` or caller redirect; `redirect_uri` is validated against a fixed `https://<host>/staff/auth/callback` pattern. | Pass. Static guard in protocol test asserts no other URL literal and no active-wiring import. |
| PKCE/state/binding | `state` 32 bytes random, `code_verifier` 48 bytes random (`A-Za-z0-9._~-`, 64 chars), S256 challenge sent, method fixed to `S256`; binding token 32 bytes in `__Host-rf-staff-oauth`, `HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=600`; attempt row stores only SHA-256 of state and binding plus the verifier. | Pass. Faults F01/F02/F20/F25 prove the tests fail if method, `HttpOnly`, navigation/Origin checks or fresh-token minting are weakened. |
| One-time claim | `CLAIM_ATTEMPT_SQL` updates only `claimed_at IS NULL AND expires_at > unixepoch()` and returns the verifier via `RETURNING`; trigger makes claim permanent; 8-way concurrent claim on real local D1 yields one winner. | Pass. Faults F09/F10. |
| Provider client | Token + `/user` over injected fetch only; fixed URLs; `redirect: "error"`; rejects non-200/non-JSON/redirected/opaque, strict fatal UTF-8 JSON, size limits 4 KiB/8 KiB, rejects any error field, non-bearer token type, non-empty `scope`, invalid `expires_in`, non-string/non-positive/non-integer/float `id`, and allowlist failure; one 10 s `withinReceiptLifetime` budget per call; token never stored, logged or returned. | Pass with one observation: the package holds the verifier at rest in `rf_staff_login_attempts.code_verifier` for up to 10 minutes per CONTRACT §5 (server-side only, never in URLs/cookies/logs). This is the intended PKCE design, not a leak; the handler test asserts the verifier is present in the attempt row and absent from every other table/response/log. |
| Sessions | ≥256-bit random token; only SHA-256 hash in `rf_staff_sessions`; `__Host-rf-staff-session` cookie with `Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=<lifetime>` and no `Domain`; absolute lifetime ≤30 days, never extended (CHECK + immutable `expires_at`); rotation revokes only the same account's prior live session; a pre-existing attacker cookie is never adopted. | Pass. Real-D1 and handler tests seed old rows directly because `created_at`/`expires_at` are trigger-immutable. |
| Liveness predicate | One `staffSessionIsLive` checks hash shape, actor-ID derivation, allowlist, `sessionVersion`, `revoked_at`, DB clock validity, lifetime cap, expiry boundary (`now >= expires_at` denies), `now < created_at`, `last_seen_at` bounds and idle cap (`now - last_seen_at > idle` denies). Identity port re-reads after a lost CAS touch race. | Pass. Faults F04/F05. |
| Logout | POST only, exact path, no query; resolves live session first; reuses shared `validateAdminMutationRequest` (Origin, `Sec-Fetch-Site`, JSON content type, `__Host-rf-csrf` == `X-RF-CSRF`, host); bounded `{}` body (`LOGOUT_BODY_LIMIT_BYTES=64`, strict JSON); revokes only this session; clears the session cookie only on success; store failure returns generic 503 and leaves session/cookie intact. | Pass. Faults F16/F21. |
| Headers/envelope/logging | Every response uses `applyAdminResponseHeaders` (`workspace` for redirect, `api` for JSON/errors) plus `X-Request-ID`; generic `safeErrorEnvelope` messages; optional `onSafeRequestLog` receives only `createSafeAdminRequestLogRecord` (route/method/status/duration/actor/error category). No `console.*`, env read, browser storage or token/code/state/query logging in the package. | Pass. Fault F22. |
| Schema/limits | Only `rf_staff_actors`, `rf_staff_login_attempts`, `rf_staff_sessions`, `rf_staff_auth_budgets`; all `STRICT, WITHOUT ROWID`; 3 budget rows (30/60/6000 per hour); no `BEGIN`/`COMMIT`/`SAVEPOINT`; no cross-domain table or PG migration. | Pass. Faults F06/F07/F08. |
| Boundary | Nothing in `src/composition.ts`, `src/routes.ts`, `src/app.ts`, `src/adapters/*`, `src/security/*`, `src/worker-configuration.ts`, `wrangler.jsonc`, `package.json` or existing tests mentions this package (protocol test asserts it). `schema.ts` is the only Node-only module and is never imported by request code. | Pass. No shared/dependency/config file modified (`git status` shows only untracked owned paths). |

Review 1 outcome: **no blocking defect**; two test-coverage gaps found and fixed
during the fault matrix (F21 cookie-clear assertion; F24 independent deadline
guard). Residual risks are the explicit out-of-scope items in `CONTRACT.md` §2
and `FAULTS.md`.

## Review 2 — failure modes, test quality and maintainability (2026-12-17)

Method: adversarial re-read of every failure branch and D1 result parser, plus
running the full fault matrix (`FAULTS.md`, 26 faults, all detected after the
two fixes, all restored byte-exactly), `npm run check`, and the three suites
twice to check for timing flakiness.

- **Fail-closed coverage.** Every store method rejects malformed inputs before
  SQL and maps any missing/error/malformed D1 result to one `StaffAuthStoreError`;
  `parseSessionRow` requires the exact nine columns in sorted order and re-checks
  every type. Handlers catch unknown errors into a generic `service_unavailable`
  and never echo `Error.message`. Verified by the malformed-store and
  forging-store tests in `parallel-agent-b-d1.test.ts` and the throwing-store
  test in the handler suite.
- **Boundary conditions.** Expiry (`now == expires_at` denies), idle
  (`now - last_seen == timeout` live, `+1` denies), attempt expiry, attempt TTL
  `600` allowed / `601` rejected, session lifetime `2_592_000` allowed /
  `2_592_001` rejected, budget allowance (`used < allowance` admits exactly 30
  login starts, 60 callbacks, 6000 session checks) are each asserted on real
  local D1. The 5-second leeway that once existed in the liveness helper was
  removed; the predicate is exact.
- **Concurrency.** 8 concurrent claims → one verifier; 5 concurrent identical
  callbacks → one 303 and four 401s; re-login while presenting a live session
  rotates it; lost touch CAS re-reads instead of failing a live session.
- **Timing tests.** The provider deadline test uses `t.mock.timers` for the
  10 s budget and then restores real time; it now races the mocked promise
  against an independent real 1 s timer so a doubled deadline fails loudly
  (previously F24 slipped through). The hanging-provider handler test uses
  mocked timers from the start so the outer 10 s handler budget is deterministic.
  Full handler suite runtime ≈19 s; no sleeps or real network.
- **Determinism.** All synthetic IDs, tokens and secrets are constants; local
  D1 is a fresh Miniflare instance per test and disposed in `finally`; no
  shared mutable state between tests; no randomness asserted except length/
  uniqueness/character-class.
- **D1 specifics learned and encoded.** `db.batch` is transactional and
  ordered; `RETURNING` reports the current statement's rows; triggers are
  needed for "claim permanent"/"revocation permanent"/"identity immutable"
  because CHECK applies only to the new row; `WITH t AS MATERIALIZED (SELECT
  unixepoch() AS db_now) ... CROSS JOIN t` is accepted while `t.now` as a CTE
  column alias was rejected by local D1; one statement per `prepare` and
  multiple-row `INSERT` seed rows only in the schema file.
- **Maintainability / scope.** Modules are small and single-purpose (protocol,
  config, policy, store, schema, D1 adapter, provider client, identity port,
  handlers); shared security helpers are imported, not forked; the only
  production-facing integration (request-aware `StaffRequestIdentityPort` in
  the shared admin shell, D1 binding, `/staff/auth/*` routes, GitHub OAuth app
  and allowlist provisioning) is drafted in `HANDOFF.md` and not applied.
- **Observations carried to `HANDOFF.md`.** (1) Expired rows are denied but not
  auto-deleted — a cleanup step is a leader/owner decision. (2) Logging
  duration uses the injected `now` hook only for duration; all auth decisions
  use the DB clock, so the hook can never affect an auth outcome. (3) The
  future Worker adapter must supply a D1 binding + explicit `StaffAuthConfig`
  and mount the handler only on the admin host; the package itself has no
  ambient config.

Review 2 outcome: **no blocking defect**. Recommended owner acceptance steps
(real GitHub OAuth app, D1 provisioning/migration, MFA/recovery rehearsal,
Free-tier quota check) are listed in `HANDOFF.md`.
