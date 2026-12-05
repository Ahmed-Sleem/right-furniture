# Backend foundation dependency inventory

Checked from the npm registry on 2026-11-29. Keep this list small; each package has one named responsibility.

| Package | Pinned version | License | Responsibility | Why it is necessary now |
|---|---:|---|---|---|
| [`hono`](https://www.npmjs.com/package/hono) | 4.13.23 | MIT | Portable Fetch-style HTTP application | Lets one read-only foundation app run behind the Node and Worker adapter seams without duplicating routing/error behavior. |
| [`zod`](https://www.npmjs.com/package/zod) | 4.6.7 | MIT | Runtime input/config schema primitive | Provides one reusable validation boundary and structured validation errors. |
| [`typescript`](https://www.npmjs.com/package/typescript) | 5.9.3 | Apache-2.0 | Strict static checking/build | Enforces the foundation contract before runtime. Development-only. |
| [`tsx`](https://www.npmjs.com/package/tsx) | 4.23.15 | MIT | TypeScript test runner | Runs the Node contract tests without a second compile/test toolchain. Development-only. |
| [`@types/node`](https://www.npmjs.com/package/@types/node) | 22.15.3 | MIT | Node 22 development types | Types the local/test-only adapter and Node test APIs. Development-only. |
| [`@electric-sql/pglite`](https://www.npmjs.com/package/@electric-sql/pglite) | 0.6.1 | Apache-2.0 / PostgreSQL License | Embedded PostgreSQL-compatible test engine | The workspace has no PostgreSQL server or container runtime. P2 needs real SQL migration/constraint/restore proof, so PGlite is a development-only test dependency. No production `src/` import uses it; it cannot become the production database. |
| [`jose`](https://www.npmjs.com/package/jose) | 6.3.0 | MIT | Standards-based JWT/JWK/JWKS verification | P3 requires signature, `kid`, issuer, audience, time, and claim verification that works in Node and Workers. `jose` supplies the portable WebCrypto primitives so the project does not implement JWT verification itself. It receives only explicit configuration and is exercised with in-memory synthetic keys; it creates no Access account or session. |

P4 and P5 add no dependency: they reuse Hono for explicit unmounted Fetch seams, Zod for strict input schemas, WebCrypto for opaque local identifiers, the portable SQL executor, shared append-only idempotency helper, and the existing test-only PGlite harness. P5's catalog and quote-capability services are injected local/test contracts, not an external catalog, signing service, secret, or provider integration. No payment, cloud SDK, upload, queue, cache, analytics platform, email, campaign, or Turnstile SDK dependency is permitted in P4/P5. The production database remains PostgreSQL via Hyperdrive/`pg`/Neon only after P0b; Cloudflare Access and Turnstile configuration remain P0b operations. `npm audit` results must be reviewed before any dependency upgrade or later deployment use.
