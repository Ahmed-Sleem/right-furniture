# Native Telegram delivery ledger — A2a source checkpoint

## Scope and owners

Chunk59 continues from leader `4033856dd71a4687121fe090028fd9f89d069c8b` (exact CI50347348527 succeeded). This completes the hidden native **delivery ledger**, not A2 receipt/recovery/runtime acceptance.

- `backend/parallel/agent-a-d1/extensions/0011_telegram_delivery_ledger.sql`: explicit opt-in forward source extension. The ten immutable A1 migrations and their existing exact Wrangler replay/schema attestation stay unchanged. This extension is applied explicitly in new local tests, not silently added to the A1 fixture, installed remotely or advertised as a complete deployment migration registry.
- `backend/src/parallel/agent-a-d1/telegram-ledger.ts`: native D1 commands, bound parameters and in-batch assertions. `telegramEnqueueStatements` participates in a caller-owned native business-event batch; `enqueue` is the standalone atomic ledger command. Neither performs network work. Automatic native P5/P6 event capture is still integration work.
- `backend/src/notifications/telegram-delivery-policy.ts`: one shared finite policy/outcome validator: group spacing3100ms, five attempts,60s lease,10s retry floor,64total/63text parts. Reused by PG and D1 rather than a second retry implementation. Existing spacing export remains backward compatible.
- `backend/src/notifications/telegram-ledger.ts`: existing PG implementation uses the shared policy and acknowledgement validator; `TelegramDeliveryPort` is a structural selection of its existing claim/finish contract. Existing `deliverTelegramPart` accepts either ledger; no new provider sender or PG SQL compatibility shim.
- `backend/test/native-telegram-ledger.test.ts`:17 real-native/contract tests in the central top-level glob. `test/support/d1.ts` adds explicit persistence/reopen test options; default A1 fixture behavior unchanged.

No route/profile/config/dependency/secret/provider activation. The installed schema still permits only the old `private` payment-attempt mode. `telegram_sendable_events` explicitly excludes receipt-forwarding events until a forward migration supplies current-generation receipt authority. Claim filtering and a database trigger reuse that same view; merely toggling an application option cannot bypass it.

## Command and consistency contract

The schema translates PG0011 metadata into STRICT SQLite tables with integer epoch milliseconds, relational checks, due/exhaustion indexes, immutable payload/manifests and terminal evidence. There is no byte/base64/bot-token column. Application values are bound, including the JSON manifest. One `json_each` multirow insert avoids a statement per part: maximum manifest enqueue **4 statements**, claim **3**, finish **2**; status/retry use one query each. These are command counts, **not complete-route Free/CPU/row-budget acceptance**.

Enqueue atomically inserts destination, manifest, parts and a guard comparing exact existing content/kind/cardinality. Exact replay preserves attempts/acknowledgements; changed content/count fails without partial additions. The statement builder must be appended to the same batch as its real server-owned business event; never execute its statements piecemeal or claim that a later separate enqueue is an event-atomic integration.

Claim uses one ordered D1 batch: bounded lazy terminalization, one eligible row `UPDATE ... RETURNING`, then destination pacing update. Independent callers cannot acquire overlapping destination slots. No PostgreSQL `FOR UPDATE`, data-modifying CTE, application read-then-write lock, transaction-control SQL or fake SQL rewriter. Native lazy exhaustion maintenance changes at most64rows per command (intentional bounded divergence from old PG's unbounded sweep); status projects expired fifth leases dead immediately even before maintenance. Native indexes filter active/exhausted parts by destination/due order.

Finish fences both provider cooldown and part acknowledgement by event/destination/part/kind/current lease in one batch. A stale sender cannot overwrite newer evidence or impose a rate-limit delay. A failing second statement rolls back the first cooldown update. Accepted/dead evidence and payload cannot be reset through ordinary commands. An expired unfinished lease projects uncertain, not successful; retries may duplicate an externally accepted message. A fifth failed/unknown attempt is terminal. A malformed native result or acknowledgement fails closed rather than returning idle/success.

Document metadata and the shared live-byte sender contract are tested independently, including original2MiB transient bytes and file ID acknowledgement. Background claims skip documents; a document requires an explicit event and live caller bytes. The native receipt-forwarding event remains blocked. A generic ledger's acknowledged document is **not** a receipt-generation record, bank confirmation or payment transition.

Use the existing `withD1BusinessRequest` for the shared30s request-owned lifetime. Late provider completion cannot start another acknowledgement batch after scope retirement. Already-entered D1 writes or provider requests may still commit/accept; no distributed cancellation, guaranteed delivery, exactly-once send or physical erase claim.

## Research, alternatives and reviews

Read-only official source inspected: [Cloudflare D1 ordered atomic batch](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/worker-api/d1-database.mdx) and [SQLite RETURNING regression](https://github.com/sqlite/sqlite/blob/master/test/returning1.test). Tests exercise actual pinned local workerd D1, not SQLite/PG syntax assumed portable. Existing policy, outcome type, sender, formatter, native binding/guard/shape/ID/time helpers, real order repository and request-lifetime adapter are reused. No SDK/new dependency/provider, no permanent bytes, no migration rewrite.

Ordinary review1 traced actual PG0011–0015 functions, native private-only CHECK, immutable A1 migration attestation, native SQL candidate/slot order, payload comparison and schema checks. Kept the extension opt-in rather than breaking the frozen A1 migration directory/ledger. Full receipt mode requires a reviewed native table-rebuild/foreign-key/trigger strategy; a superficial ALTER does not replace a CHECK. No private-mode history deletion or disabling constraints to hurry integration.

Ordinary review2 checked final shared policy dependencies (native has type-only PG port import), command counts/indexes/bounds, current-send fail-closed view+trigger, all scope/ack/terminal paths, persisted reopening and actual injected failure rollback, source isolation, estimates and retained gates. These are engineering self-reviews, not the owner-gated formal audit.

## Evidence

New suite **17/17 PASS** after faults. Final **23/23 meaningful source faults** hit intended assertion failures, copies restored byte-exact, original files not mutated: manifest content; destination race; stale finish; retry floor; fifth retry; payload mutation during a legal transition; receipt view; false provider acknowledgement; malformed message ID; missing claim index; malformed-row-to-idle fallback; fake persistence; late acknowledgement; background document admission; unbounded maintenance; non-atomic finish; receipt trigger; provider cooldown; sixth attempt; retry ceiling; missing file ID; legacy shared-validator bypass; extra query count. Initial payload mutation was not observable because another transition guard correctly refused a pending self-update; test strengthened to mutate payload during an otherwise legal sending transition, then all final faults repeated.

Native positive evidence includes real order/event+ledger capture, content replay conflicts, injected event/ledger rollback, concurrent independent ledger instances, exact pacing boundaries, expiry/lease theft, cooldown rollback, terminal/retry/exhaustion, raw mutation denial, fail-closed receipt event, accepted-but-unrecorded provider uncertainty, malformed inputs/results, maximum64part manifest/index metadata, independent on-disk D1 restart, request abort/late provider, live document metadata without payment authority, and shared legacy validation. Full central/focused/planning/browser/audit/current-only publication evidence follows in the four working records after observed results.

## Explicit remaining gates

**GAP-A2-NATIVE-TELEGRAM remains OPEN.** Next: forward native receipt-mode/history-preserving schema migration plus single current-generation completion/sendability predicates, native receipt reserve/accept/replay, staff-authorized recovery/history/handoff/admission, and complete registration/upgrade/replay/drift attestation. Then opt-in native event capture and cohesive selected P6 code+amount/manual bank-match chain; no-file DTO/UI/customer sending/status/retry/reselection/phone support; actual native A+B profile and later C exposure.

Full native resource/primary/cleanup/retention/independent encrypted business restore/free-capacity/hosted auth+phone gates remain. Cloudflare+GitHub,$0/no payment method/no paid fallback; Telegram only the selected narrow exception. No owner setup now, no bot/group value requested/read, no cloud/security/secret/migration/deployment/real provider/main merge/formal audit/launch action. Owner22 unchanged/pending. Owner tests/notes/fixes then explicit audit, late approved products/recommendations/Collections-compatible grouping and delta/full regression then separate launch. See [remaining-work estimate](REMAINING_WORK_STATUS.md); it is not a completion guarantee or percentage.

### Final combined verification

Central202project+714backend, TypeScript/build/offline Worker/audit0/publicbrowser1/checkoutbrowser11/packagebrowser3 PASS. Focused136/136; planning50/50. Six implementation/schema/fixture/test files hash-frozen through accepted full run, fault copies restored exactly; ten original A1 migrations/B0001/owner22 and active/config/dependency/CI boundaries unchanged. Actual packaged artifacts exclude native ledger/extension. Exact current-branch publication/CI is checked after push and reported with the actual commit/run, not predicted here.


## Chunk60 successor (historical scope above retained)

[Native receipt/recovery + safe schema contract](NATIVE_TELEGRAM_RECEIPT_RECOVERY.md) completes the next requested local rules/schema milestone:0012–0015forward reconstruction/current+complete authority/recovery/handoff/admission, Node-only checksum/checkpoint/receipt/drift/replay/atomic upgrade runner and21new real-native tests/31meaningful faults/two reviews. Ledger finish now also fences superseded receipt acknowledgement/cooldown. The earlier claims that receipt authority is absent describe Chunk59, not the current source. Full runtime/automatic capture/initial continuation/no-file/manual/operations/Free/restore/hosted/owner gates remain open; no remote installation/active exposure.
