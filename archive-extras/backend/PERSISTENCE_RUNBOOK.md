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
