# Agent B — GitHub staff authentication — deliberate-fault matrix

Each deliberate fault was applied to an owned source file, the named test was run with `npx tsx --test`, the failure
was observed, and the file was restored and byte-compared (`cmp`) to the pre-fault copy. No fault was left in place;
`git status` shows only untracked owned paths and no modified tracked file.

Fault harness: python3 script outside the repo (`/tmp/faults/run.py`) that applies one exact string replacement,
runs the focused test, writes the original bytes back, and checks SHA-256 equality. Output of the final run:
`ALL_DETECTED True ALL_RESTORED True count 26`.

| # | File | Deliberate fault | Test that caught it | Observed failure | Restored byte-exact |
| --- | --- | --- | --- | --- | --- |
| F01 | `protocol.ts` | PKCE method forced to plain | `parallel-agent-b-protocol.test.ts` (`(whole file)`) | fixed protocol endpoints, paths and PKCE/entropy primitives are exact and unguessable: assertion failed | yes (`cmp` + SHA-256 `51e14a5047c9…`) |
| F02 | `protocol.ts` | session cookie loses HttpOnly | `parallel-agent-b-protocol.test.ts` (`(whole file)`) | cookie builders enforce __Host- Secure HttpOnly Path=/ without Domain and reject malformed tokens: assertion failed | yes (`cmp` + SHA-256 `51e14a5047c9…`) |
| F03 | `config.ts` | allowlist size relaxed to 2 | `parallel-agent-b-protocol.test.ts` (`(whole file)`) | staff auth config validates exactly three distinct positive numeric GitHub account IDs and bounded session policy: Staff auth approvedGithubAccountIds must contain exactly three distinct positive numeric GitHub account IDs. | yes (`cmp` + SHA-256 `888754db384d…`) |
| F04 | `policy.ts` | liveness ignores revocation | `parallel-agent-b-protocol.test.ts` (`(whole file)`) | staff session liveness policy is one rule over allowlist, expiry, idle, revocation and version: assertion failed | yes (`cmp` + SHA-256 `c56479a13d22…`) |
| F05 | `policy.ts` | idle boundary exclusive | `parallel-agent-b-protocol.test.ts` (`(whole file)`) | staff session liveness policy is one rule over allowlist, expiry, idle, revocation and version: assertion failed | yes (`cmp` + SHA-256 `c56479a13d22…`) |
| F06 | `../parallel/agent-b-auth/0001_staff_auth.sql` | actor append-only UPDATE trigger dropped | `parallel-agent-b-d1.test.ts` (`local D1 schema enforces`) | local D1 schema enforces CHECK bounds, foreign keys, generated actor IDs and triggers: Missing expected rejection. | yes (`cmp` + SHA-256 `ef748dfce6c2…`) |
| F07 | `../parallel/agent-b-auth/0001_staff_auth.sql` | session lifetime CHECK dropped | `parallel-agent-b-d1.test.ts` (`local D1 schema enforces`) | local D1 schema enforces CHECK bounds, foreign keys, generated actor IDs and triggers: Missing expected rejection. | yes (`cmp` + SHA-256 `ef748dfce6c2…`) |
| F08 | `../parallel/agent-b-auth/0001_staff_auth.sql` | login_start budget raised to 31 | `parallel-agent-b-d1.test.ts` (`local D1 schema enforces`) | local D1 schema enforces CHECK bounds, foreign keys, generated actor IDs and triggers: "D1_ERROR: CHECK constraint failed: (kind = 'login_start' AND allowance = 30) OR (kind = 'login_callback' A... | yes (`cmp` + SHA-256 `ef748dfce6c2…`) |
| F09 | `d1-staff-auth-store.ts` | claim drops claimed_at IS NULL | `parallel-agent-b-d1.test.ts` (`login attempt claim is atomic`) | login attempt claim is atomic, one-time, binding-bound and expiry-bounded under real D1: assertion failed | yes (`cmp` + SHA-256 `d2cf245ff387…`) |
| F10 | `d1-staff-auth-store.ts` | claim drops expiry bound | `parallel-agent-b-d1.test.ts` (`login attempt claim is atomic`) | login attempt claim is atomic, one-time, binding-bound and expiry-bounded under real D1: Staff auth persistence is unavailable. | yes (`cmp` + SHA-256 `d2cf245ff387…`) |
| F11 | `d1-staff-auth-store.ts` | revoke drops revoked_at IS NULL | `parallel-agent-b-d1.test.ts` (`session read, guarded touch`) | session read, guarded touch, revoke and offboarding use database time and fail closed on malformed input: assertion failed | yes (`cmp` + SHA-256 `d2cf245ff387…`) |
| F12 | `d1-staff-auth-store.ts` | touch drops minimum interval guard | `parallel-agent-b-d1.test.ts` (`session read, guarded touch`) | session read, guarded touch, revoke and offboarding use database time and fail closed on malformed input: assertion failed | yes (`cmp` + SHA-256 `d2cf245ff387…`) |
| F13 | `d1-staff-auth-store.ts` | budget admits one over allowance | `parallel-agent-b-d1.test.ts` (`fixed-row budgets admit`) | fixed-row budgets admit atomically from database time and fail closed on malformed store responses: assertion failed | yes (`cmp` + SHA-256 `d2cf245ff387…`) |
| F14 | `identity-port.ts` | identity port honors spoofed headers | `parallel-agent-b-handlers.test.ts` (`offboarding, allowlist removal`) | offboarding, allowlist removal, session version bump, expiry, idle timeout and spoofed headers deny on the next request: assertion failed | yes (`cmp` + SHA-256 `0d1b560707c4…`) |
| F15 | `identity-port.ts` | identity port drops exact host check | `parallel-agent-b-handlers.test.ts` (`offboarding, allowlist removal`) | offboarding, allowlist removal, session version bump, expiry, idle timeout and spoofed headers deny on the next request: assertion failed | yes (`cmp` + SHA-256 `0d1b560707c4…`) |
| F16 | `handlers.ts` | logout drops shared CSRF/origin validation | `parallel-agent-b-handlers.test.ts` (`logout requires a live session`) | logout requires a live session and the shared CSRF/Origin/Fetch-Metadata/JSON contract, and failure never claims sign-out: missing CSRF cookie: got 200 | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F17 | `github-oauth.ts` | provider token accepts non-empty scope | `parallel-agent-b-handlers.test.ts` (`callback rejects provider token/user failures`) | callback rejects provider token/user failures, broad grants, non-numeric or disallowed IDs without creating state: assertion failed | yes (`cmp` + SHA-256 `f0d6a118845a…`) |
| F18 | `handlers.ts` | callback drops allowlist membership check | `parallel-agent-b-handlers.test.ts` (`callback rejects provider token/user failures`) | callback rejects provider token/user failures, broad grants, non-numeric or disallowed IDs without creating state: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F19 | `handlers.ts` | callback drops login_callback budget | `parallel-agent-b-handlers.test.ts` (`rate limits, missing budget rows`) | rate limits, missing budget rows and D1 failures fail closed for login, callback and session checks: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F20 | `handlers.ts` | callback drops top-level navigation and Origin checks | `parallel-agent-b-handlers.test.ts` (`callback rejects wrong state`) | callback rejects wrong state, wrong or absent binding, duplicate/replayed/expired code and malformed queries: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F21 | `handlers.ts` | logout omits session cookie clearing | `parallel-agent-b-handlers.test.ts` (`logout requires a live session`) | logout requires a live session and the shared CSRF/Origin/Fetch-Metadata/JSON contract, and failure never claims sign-out: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F22 | `handlers.ts` | generic errors drop shared admin response headers | `parallel-agent-b-handlers.test.ts` (`handler rejects wrong hosts`) | handler rejects wrong hosts, unknown routes and query strings, and sets safe headers on every response: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F23 | `github-oauth.ts` | provider client accepts non-200 response status | `parallel-agent-b-handlers.test.ts` (`provider client bounds total deadline`) | provider client bounds total deadline, parent abort and response reads without leaking the token: assertion failed | yes (`cmp` + SHA-256 `f0d6a118845a…`) |
| F24 | `github-oauth.ts` | token exchange deadline doubled past the handler budget | `parallel-agent-b-handlers.test.ts` (`provider client bounds total deadline`) | provider client bounds total deadline, parent abort and response reads without leaking the token: deadline did not fire | yes (`cmp` + SHA-256 `f0d6a118845a…`) |
| F25 | `handlers.ts` | login reuses a presented session token | `parallel-agent-b-handlers.test.ts` (`session fixation is prevented`) | session fixation is prevented: login always mints a new token and rotates only the same account's live session: assertion failed | yes (`cmp` + SHA-256 `d8d2aee9de79…`) |
| F26 | `github-oauth.ts` | provider account ID accepts string/float IDs | `parallel-agent-b-handlers.test.ts` (`callback rejects provider token/user failures`) | callback rejects provider token/user failures, broad grants, non-numeric or disallowed IDs without creating state: assertion failed | yes (`cmp` + SHA-256 `f0d6a118845a…`) |

Notes:

- Test names with a leading `not ok N - ` are Node test-runner subtest numbers for a `--test-name-pattern` run; the
  full test name is preserved above after that prefix is stripped.
- F24 originally escaped detection because the mocked-deadline test had no independent timeout guard; the test now
  races the provider call against a real 1 s timer so a doubled deadline fails with `deadline did not fire`.
- F21 originally escaped detection because the logout test did not assert cookie clearing on the successful path;
  that assertion was added and the fault now fails the logout test.
- F09/F10 surface as `Staff auth persistence is unavailable.` because the store maps every D1 constraint/claim
  failure to the single fail-closed error; the test asserts the closed failure, not an internal message.
- F06/F07 surface as `Missing expected rejection.` because the test asserts that the raw SQL operation is rejected.

## Faults not exercised (with reason)

- Real Cloudflare-hosted D1, Free-tier quotas/CPU and remote migration behavior: not reachable without provisioning
  (owner action, out of scope).
- Real GitHub OAuth app / MFA / recovery / account-rename behavior: no live app or account (out of scope).
- Active route mounting / shared admin-shell refactor: leader-owned, not applied here.
