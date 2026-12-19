# Combined native business + staff-auth schema prerequisite

## Scope and permission

`src/persistence/native-application-schema.ts::upgradeNativeApplicationSchema` is an **explicitly invoked Node-only** entry point for the fixed local Telegram business + GitHub staff-auth schema. It is not imported by an active application/Worker, called on startup/request, or permission to provision, migrate a remote database, configure credentials or deploy. No new owner setup is requested. Production/hosted engine compatibility, primary topology, backup/independent encrypted restore, resource limits and release/rollback remain separate gates.

Customers still use guest checkout. These staff-auth tables do not create customer accounts/login. Schema success does not verify an actual staff identity, human phone contact, received funds, provider delivery or the complete selected application.

## Fixed sources and shared authority

- Business: the existing15 immutable checked A migration/extension sources. The original business-only `upgradeNativeBusinessSchema` API still accepts `a1` or `telegram` and **refuses** co-resident auth/unknown objects. Its four existing migration metadata objects and receipt format remain byte-compatible.
- Staff auth: the existing2 immutable B sources, `0001_staff_auth.sql` and `0002_staff_auth_row_caps.sql`. Source hashes and exact local SQLite object checkpoints are pinned in `persistence/native-staff-schema-{manifest,checkpoints}.ts`. Existing source order/parser/store/session/cleanup/cap rules are reused, not replaced.
- `native-schema-registry.ts` is the one shared owner for registry metadata, exact full schema/receipt/FK guards and atomic source batches. Separate append-only `native_schema_history` and `staff_schema_history` record their fixed source prefixes; neither history can be updated/deleted by normal commands. No ignored `rf_staff_*` wildcard, editable source checksum receipt, arbitrary path/SQL exclusion or automatic profile inference.

## Local invocation contract

Use an already-authorized local native D1 fixture/binding and explicitly supply `{ profile: "telegram" }` to `upgradeNativeApplicationSchema`. This source helper performs no binding discovery, network request or migration scheduling. It accepts no request/env configuration or arbitrary migration plan. Do not run it against a hosted binding merely because local checks pass.

- Empty database: creates both metadata registries and applies the ordered15 business +2 staff sources, each with its own receipt in the **same native atomic D1 batch** as the source and full pre/post checks.
- Existing business migration receipts: exact schema/receipt prefix must match; forward sources can resume. The existing standalone business metadata is recognized, not dropped/recreated or silently expanded beyond ordinal15.
- Existing **unreceipted** source history requires explicit exact-prefix adoption: `adoptBusiness: "a1"` (10 sources) or `"telegram-ledger"` (11), and independently `adoptStaffAuth: "base"` (1) or `"row-caps"` (2), only where that component is present. Adoption asserts known source history; do not guess it. A missing/different/partial/custom schema is refused, never normalized or erased. No arbitrary unreceipted intermediate business prefix is adopted.
- Existing completed unreceipted staff-only databases can be adopted while installing business, and existing business registries can gain the fixed staff registry. Populated actors/sessions/claimed attempts/budgets and business history are preserved, not reseeded or pruned. Oversized historical auth tables are not shrunk; source caps retain their existing semantics.
- Result: per-component `adopted`, `applied`, `installed`, exact component checkpoint digest, plus the sorted **union** business/auth object digest excluding only separately checked registry metadata. This is installed schema/source evidence on the pinned local engine, **not a hash of customer data**, a backup or runtime readiness token.

## Failure and recovery

Exact full objects and **both** receipt sets are checked inside bootstrap/adoption, every source batch, and no-op replay, with foreign-key checks. Unknown objects, custom indexes/triggers, partial/tampered ledgers, forged/nonprefix receipts, downgrade, source checksum/checkpoint drift and a competing schema/receipt change fail closed. No explicit transaction-control, foreign-key-disable, destructive downgrade or fake PostgreSQL executor.

A single failed source rolls back that source, its metadata receipt and staged changes together. The **whole sequence is not one transaction**: earlier fully receipted sources may remain committed. Reinvoke against the same verified local database to resume from that exact prefix; do not edit receipts, rewrite old sources or pretend a global rollback. A no-op replay still performs the atomic checks; it is not just a successful return based on preflight reads.

If interruption leaves an unknown result, inspect the installed source/schema evidence through the same guarded entry point after reconnecting. A receipt is not substitute business-data verification. Restoring independent encrypted business records and authorized release rollback require their own still-open proof; no restore command is introduced here.

## Evidence and next gate

See [contract, tests, faults and ordinary reviews](../documentation/parallel/leader-integration/NATIVE_APPLICATION_SCHEMA.md). Tests use real local workerd D1, real native business/auth commands and independent process reopen, with test-only injected competing changes/batch failures. They are not hosted migrations, real GitHub OAuth, global-primary/resource/Free/restore or complete customer/staff application acceptance.

Next: selected runtime/request-aware GitHub identity + native business route composition, shared admission/error/lifetime wiring and full customer/staff navigation/lifecycle/localization. Keep defaults unchanged until the selected path is coherent. Then gated simple owner Collections/recommendations/P4/analytics, operations/$0/restore, separately approved hosted/device/owner tests→fixes→explicit formal audit→late approved catalogue→regression→separate launch. All22 owner checks remain pending; no readiness countdown or additional owner task.
