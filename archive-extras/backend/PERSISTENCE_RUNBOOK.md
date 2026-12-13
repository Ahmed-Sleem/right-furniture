# P2 persistence, migration, and recovery runbook

## Scope and boundary

P2 adds checked PostgreSQL SQL and synthetic local verification only. `@electric-sql/pglite` is a **development test engine**, selected because this workspace has no PostgreSQL server or container runtime. It executes the real migrations and constraints locally, but it is not bundled into backend source, not a production database, and not evidence that P0b production recovery is complete.

## Migration policy

- Migrations are forward-only files in `migrations/`, named `NNNN_lowercase_name.sql`.
- Never edit, delete, or rename an applied migration. Add a new file for every change; `schema_migrations` stores a SHA-256 checksum and the runner rejects both edited checksums and database history that contains an applied migration absent from the checked file set.
- The migration runner is Node-only (`src/persistence/migrations.ts`); Worker request code must not import it.
- P0b production migration uses a direct Neon/PostgreSQL migration connection and `rf_migrator`, never a browser or Worker request connection.
- There is no unreviewed destructive down migration. Recover a bad release by rolling application code back when compatible or by restoring a verified backup under an approved incident/runbook decision.

## L4 forward-only transfer-reference guard

`0007_l4_transfer_reference_immutable.sql` closes a specific schema gap: the prior transition guard freezes payment method/state rules but permits `manual_reference` reassignment. The new UPDATE trigger freezes that field (including NULL-to-code and code-to-NULL changes, plus attempt/order identity) without changing its existing unique index or imposing a guessed production format on historical data. New application codes are assigned only on attempt INSERT. No historical file is edited and there is no automatic legacy-code backfill/reissue. Existing NULLs stay NULL; any later operational legacy remediation needs its own reviewed migration/policy, not a hidden request-time update.

`test/migration-and-recovery.test.ts` upgrades an isolated six-migration fixture with an older differently formatted transfer reference, applies checked history twice, preserves the reference, rejects reassignment, and still allows capability-version updates. New-install and all P6/P7 state tests now run all eight checked migrations. These are synthetic proofs only; no production database is migrated.

## L4 immutable instructions/initial-claims metadata

`0008_l4_manual_instructions_snapshot.sql` adds only `payment_attempts.manual_instructions_snapshot`: the validated public synthetic instruction version/label/address, not a token/key/customer address or proof bytes. This column is necessary because no existing immutable field preserved the original instructions across configuration changes. There is no backfill of legacy attempts. A method/type constraint and trigger freeze the snapshot after first assignment and require the fresh version-0 → 1 initial-claims transition when assigned by UPDATE. Subsequent legal P6 capability consumption/state changes preserve the snapshot. Raw capabilities are reconstructed through the existing HMAC service, never written to database/idempotency/evidence records.

All eight migrations run in fresh local tests and in the historical upgrade test; old references are preserved and the new snapshot is NULL on historical records. `0001`–`0007` remain unchanged. No real migration/backup/storage/key/account action is authorized.

## Local synthetic proof

```bash
npm ci --prefix archive-extras/backend
npm --prefix archive-extras/backend run verify
```

The test suite creates an isolated PGlite instance, applies every migration twice, proves immutable/append-only/unique/revision/role constraints, proves idempotency replay is available only before its configured expiry while the append-only key cannot be recycled, intentionally forces a rollback, encrypts a synthetic dump with a one-time in-memory AES-256-GCM key, restores it into a separate instance, and verifies synthetic customer and proof-object metadata/checksum mapping. It creates no account, secret file, external database, or real record.

## P0b production/launch procedure — not yet authorized

Before any real database is used:

1. Record owner-controlled database/billing/recovery/backup location, encryption, retention, RPO/RTO, and migration access evidence in the P0b ledger.
2. Create separate direct migration and application roles. Confirm `rf_app` has no delete permission and relies on the migration-owned immutable/append-only guards.
3. Apply migrations to an empty staging PostgreSQL/Neon database using the direct migration connection; retain the migration version and safe command output.
4. Use only synthetic staging records. Take an encrypted database backup and a representative private-object metadata/checksum mapping backup.
5. Restore into an isolated database, verify constraints, application access, proof metadata/checksum/read authorization, and record observed RPO/RTO.
6. Repeat after any destructive migration or before launch. No customer/staff/order/payment/proof data, public route, or provider may be enabled until this procedure and all other P0b evidence are accepted.


## L2 chunk16 — production transaction-session prerequisite (2026-11-29)

Launch preparation, not a demo: real enabled-binding inspection found repositories' existing explicit BEGIN/query/COMMIT must share one session, whereas the per-operation Hyperdrive adapter creates a client for every call. `createHyperdrivePgRequestSession` in `src/adapters/worker-production.ts` now provides a reusable lazy per-invocation executor with one connected client, isolated requests, snapshotted binding, no implicit/nested transaction and no SQL/client for validation/quote/Access denial. The callback must await SQL work; executors retire on exit. Attempted clients close after success/failure; cleanup failure cannot replace a known committed receipt or original failure. Existing per-operation adapter behavior is retained, and repositories still own all transaction/state/idempotency authority. Real R2 absent-object results are now typed/normalized as null or undefined; no public storage operation is introduced. No new dependency/service/schema/provider or activation path.

No public activation: Pages/default Worker/features/configuration remain inactive. GAP-LAUNCH-BINDINGS remains open: complete enabled config/recipient/rate/Access/Turnstile/database/private-proof composition must consume this session owner before business routes can be enabled, not connect repositories to the old per-operation executor. GAP-LAUNCH-PACKAGE, empty-cart display cleanup/full integrated acceptance/measured optimization/final audit are still code-side work. Owner tasks at the end; All22 owner checks remain pending. No account/real provider/production PostgreSQL/Worker emulation or deployment evidence is claimed by local PGlite/recording pg tests. Paymob last and disabled. Approved1-year warranty/bed-only assembly/EGP1000/14day/phone-only policies, unknown-intent nonreplacement and staff external-payment authority unchanged.

Tests cover lazy no-I/O/snapshots/values/return/retirement, same-client explicit commit/rollback, concurrent request isolation and coalesced first use, connect/factory/query/cleanup/original-error paths, both private R2 miss forms, and actual signed P5 quote→InstaPay order→same-intent replay→injected atomic rollback plus P6 proof/retry/pending-manual transactions through the request-session executor. Manual review1 traced domain transaction ownership/client lifetime and denied/no-SQL paths; review2 traced concurrent session isolation, cleanup after committed outcomes, private-object absence, P6's short separate reserve/finalize transactions and default/off/live boundaries.12 meaningful source faults were detected by assertions and restored, then focused9/9+TypeScript passed. Initial test fixture short keys/unknown-error expectation and TS empty-array narrowing were corrected to existing protocol/type semantics, not altered production behavior. Full restored regression/publication evidence follows; map§3.38 records current official research/design. Complete enabled composition follows this prerequisite, not owner handoff.
