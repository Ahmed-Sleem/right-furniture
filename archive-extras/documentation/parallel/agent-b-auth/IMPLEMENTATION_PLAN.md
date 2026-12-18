# Agent B — GitHub staff authentication — IMPLEMENTATION_PLAN

Status: executed on `arena/74329e5e-right-furniture` at `4544bf0e`. Hidden and
unmounted; every file below is inside Agent B owned paths.

## Owned files (creation order)

| Order | Path | Purpose |
| --- | --- | --- |
| 1 | `archive-extras/documentation/parallel/agent-b-auth/CHECKLIST.md` | atomic checklist |
| 2 | `archive-extras/documentation/parallel/agent-b-auth/CONTRACT.md` | design before source (threat model, constants, flows, persistence, port, evidence plan) |
| 3 | `archive-extras/documentation/parallel/agent-b-auth/IMPLEMENTATION_PLAN.md` | this file |
| 4 | `archive-extras/backend/parallel/agent-b-auth/0001_staff_auth.sql` | isolated D1 schema: `rf_staff_actors`, `rf_staff_login_attempts`, `rf_staff_sessions`, `rf_staff_auth_budgets` |
| 5 | `archive-extras/backend/src/parallel/agent-b-auth/protocol.ts` | fixed endpoints/paths, cookie names + builders, bounded shapes, base64url, entropy, SHA-256, PKCE S256 |
| 6 | `archive-extras/backend/src/parallel/agent-b-auth/config.ts` | config validation (exactly 3 distinct numeric IDs, host, bounds), allowlist test, mutation-config adapter |
| 7 | `archive-extras/backend/src/parallel/agent-b-auth/policy.ts` | pure `staffSessionIsLive` / `staffSessionNeedsTouch` / actor-ID derivation |
| 8 | `archive-extras/backend/src/parallel/agent-b-auth/store.ts` | store port + error type + budget kinds |
| 9 | `archive-extras/backend/src/parallel/agent-b-auth/schema.ts` | Node-only schema statement reader/splitter (tests + future migration step) |
| 10 | `archive-extras/backend/src/parallel/agent-b-auth/d1-staff-auth-store.ts` | D1 command adapter with strict result validation and fail-closed error mapping |
| 11 | `archive-extras/backend/src/parallel/agent-b-auth/github-oauth.ts` | bounded token exchange + `/user` lookup over injected fetch |
| 12 | `archive-extras/backend/src/parallel/agent-b-auth/identity-port.ts` | `resolveStaffSession`, request-aware port, offboarding library commands |
| 13 | `archive-extras/backend/src/parallel/agent-b-auth/handlers.ts` | fixed-path login/callback/logout handler, safe errors and safe log hook |
| 14 | `archive-extras/backend/test/parallel-agent-b/support.ts` | real local Miniflare D1 fixture + synthetic GitHub fetch + request builders |
| 15 | `archive-extras/backend/test/parallel-agent-b-protocol.test.ts` | config matrix, protocol constants/PKCE/cookies, liveness, static guards, schema statements |
| 16 | `archive-extras/backend/test/parallel-agent-b-d1.test.ts` | real local D1 schema/claim/rotation/liveness/revocation/budget tests |
| 17 | `archive-extras/backend/test/parallel-agent-b-handlers.test.ts` | full handler/port/provider matrix over real local D1 + synthetic provider |
| 18 | `archive-extras/documentation/parallel/agent-b-auth/FAULTS.md` | deliberate-fault matrix with byte-exact restore |
| 19 | `archive-extras/documentation/parallel/agent-b-auth/REVIEWS.md` | two documented manual reviews |
| 20 | `archive-extras/documentation/parallel/agent-b-auth/HANDOFF.md` | evidence, leader-only integration steps, drafted permanent-record updates |

## Order of work

1. Baseline: `npm ci` + `npm run check` on `4544bf0e`.
2. Schema first (constraints express the invariants), then pure modules
   (`protocol` → `config` → `policy` → `store` → `schema`), then I/O
   (`d1 store` → `github-oauth`), then composition-free HTTP (`identity-port` →
   `handlers`).
3. Tests: protocol/static → real local D1 → handlers/provider.
4. Deliberate faults → reviews → full verification → commit own paths only.

## Non-owned paths that remain untouched

`src/composition.ts`, `src/routes.ts`, `src/app.ts`, `src/adapters/*`,
`src/security/*`, `src/admin-site/*`, `src/admin/*`, `src/worker-configuration.ts`,
`wrangler.jsonc`, `package.json`, `package-lock.json`, existing migrations,
all existing tests and all pre-existing documentation.
