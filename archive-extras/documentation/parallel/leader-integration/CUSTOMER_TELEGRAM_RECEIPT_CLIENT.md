# Customer Telegram receipt client — hidden local slice (Chunk63)

## Activation and scope

`backend/src/checkout/telegram-receipt.ts` is an **unmounted library**, not a new checkout entry, route selection or customer-visible feature. `TelegramReceiptClient` accepts a caller-held `{reference, capability, expiresAt}` from the original order receipt or `TelegramHandoffClient.takeContinuation()`. The caller must deliberately supply this authority; no URL/storage lookup or reference-only recovery exists. Existing private-proof/default checkout, protected staff entry, route manifest, D1 schema/runtime selection and deployment are unchanged.

This closes only the bounded delivery-specific client state/HTTP glue. Customer rendering, accessible sending/status/retry/reselection/support text, fresh Turnstile action integration, route/pagehide ownership, the transient-secret phone screen, staff recovery/reconcile history and established-phone procedure, combined selected native/GitHub composition and hosted/phone acceptance remain **OPEN**. No partly working control is mounted. These library tests are not browser UI, physical-phone, real Telegram, selected native combined-runtime or hosted Free evidence.

## Reuse and contract

- `browser/http.ts` remains the single native fetch/timeout/cancellation/bounded JSON/envelope owner: same-origin credentials/mode, no-store, redirect error, no-referrer, sanitized exceptions, one active request. Default client HTTP timeout is35s, bounded by existing transport validation; this is a local conservative value, not a measured selected-host/proxy upload guarantee.
- `workflows/telegram-receipt-contract.ts` extracts the **unchanged** receipt/status paths and status verification action into a browser-safe vocabulary. The HTTP module re-exports them for compatibility and still owns host/Origin/admission/Turnstile/multipart/lifetime/domain checks. Upload action remains shared `P6_PROOF_ACTION`; status uses `TELEGRAM_RECEIPT_STATUS_ACTION`. Caller must supply fresh verification per explicit operation; no token caching.
- Existing P8 canonical multipart builder is now exported as `createP8ProofUploadBody`; both private P8 upload and the hidden Telegram client use it. No original filename/type crosses the boundary: neutral `proof`, octet-stream, one nonempty Blob <= existing2MiB ceiling. No image decoder/type/signature/content/authenticity check. Status form contains capability+fresh token only, no file or idempotency header. Browser owns Content-Type/boundary.
- Shared reference/idempotency/strict timestamp/maximum capability lifetime and delivery maximum64parts are reused. No sender/provider/token/SQL/auth policy is added to the client. No new dependency, SDK, schema or server authority.

The client requires exact reference and safe delivery-only fields. `sent` requires HTTP200 and bounded whole-manifest counters with all parts accepted and at least one text+one document (>=2parts); nonterminal/failed progress requires202. Unknown/leaked fields, mismatched references, impossible/negative/oversized counters, wrong state/status and malformed responses become `uncertain`, never paid or definitely failed. The documented interrupted202 `{delivery:{state:"uncertain"}}` without reference/counters is accepted only as uncertainty. A response may describe persisted partial progress; it does not create or verify payment authority.

## Explicit actions, memory and recovery limitations

`selectFile`, `clearFile`, `send`, `check`, `snapshot`, `close` are the only client operations. Snapshots expose phase/file-presence/counter/action availability/delay/duplicate-acknowledgment need, never bytes, filename, capability, Turnstile token or replay key. Authority, file and stable replay key use JavaScript private fields. The file is held only in page memory as a neutral sliced Blob. There is no background send, timer-driven retry/poll, object/data URL, persistence, provider lookup or receipt download.

One client/generation permits at most5explicit sends and60explicit status checks, one in flight, minimum5s between actions, with a longer valid server retry delay honored. Repeated snapshots do not issue requests. After any send, a deliberate status attempt is required before another send. Every subsequent send also requires literal duplicate-risk acknowledgment. An inconclusive status attempt does not prove failure; a consciously retried send may duplicate external posts. Persisted `sent` retires authority/file/key and prevents resend. Auth denial/conflict, server `failed`, exhausted status budget, close or expiry also retire authority/file/key. Exhausted send budget still allows bounded status reconciliation, never more sends. There is no automatic new generation/order/capability renewal or money transfer.

Reselection after `clearFile` requires an explicit new file selection while authority is still live. The stable idempotency key is reused. **The backend digest/generation fence, not a browser claim, decides whether reselected bytes match the existing receipt.** Different bytes can produce conflict/support-required; obtaining a new generation requires the separate authorized recovery workflow. No metadata can recreate lost bytes. Reload loses all memory-held authority/file/key; use the separately proven handoff/staff path, not browser persistence. No exactly-once or guaranteed recovery claim.

Wall-clock expiry and an elapsed monotonic deadline both apply; monotonic rollback/nonfinite clocks fail closed. Refreshing wall time cannot extend the elapsed deadline. Late results after close/expiry are retired. `close()` aborts native HTTP but does not undo a possible server/provider commit or prove failed delivery. The future mounted route/pagehide owner **must** call close; this library does not install global lifecycle listeners.

## Research and ordinary reviews

Read official MDN Fetch and FormData documentation via GitHub sources:
- https://github.com/mdn/content/blob/main/files/en-us/web/api/fetch_api/using_fetch/index.md
- https://github.com/mdn/content/blob/main/files/en-us/web/api/xmlhttprequest_api/using_formdata_objects/index.md

Native FormData boundary ownership, same-origin credentials and AbortController fit the existing stack. Reused the existing P8/native HTTP/handoff primitives rather than an uploader/queue/persistence SDK; only receipt-specific state glue is new. No third-party code copied.

Ordinary review1 traced authoritative server/native progress, exact wire/parser, no payment inference, P8 multipart compatibility and hidden profile. Found test fixture request IDs were UUIDs instead of the shared `rf_` vocabulary; fixed the fixtures so positive retry/failure and negative parser cases reach the intended parser. Ordinary review2 traced state/expiry/late completion, privacy, explicit retry/reselection and finite budgets. The isolated send-budget mutation initially stayed green because the test hit the status-first gate first; corrected the test to complete the status/cooldown gate before testing exhausted sends, then reran all faults. Initial invalid fixture/intermediate surviving mutation is not acceptance evidence. These are ordinary engineering reviews, **not formal audit**.

`test/customer-telegram-receipt.test.ts` has12tests, including a real shared Hono/multipart/verification/HTTP client round trip with injected workflow methods (not a native SQL/provider round trip). Positive states and strict negative contract, interrupted/network/error, memory/reselection/key, retry cooldown, independent finite budgets, wall+monotonic expiry/rollback, concurrency/close/late success, native timeout, terminal clearing and invalid verification/replay keys are covered.20isolated production faults now each hit intended assertions; exact copied-file restoration and unchanged originals verified. Final central/focused/build/audit/publication evidence is recorded only after observation in the four working records.

## Remaining gates

Full T3/T4 and GAP-A2-NATIVE-TELEGRAM application gate remain OPEN for customer UI+phone and history-aware staff recovery/reconcile/procedure; native A+B combined installed-schema/runtime/GitHub identity/admission/lifetime/error wiring; whole-profile resource/hosted CPU/rows/primary/Free/retention/cleanup and independent encrypted business restore; separately approved hosted/physical-phone proof. C/P4 follows those gates. Customer order saved, delivery accepted and actual received funds remain distinct.

All22owner checks remain pending/unmodified; no new owner task/setup or owner-test-readiness claim. Cloudflare+GitHub/$0/no payment method/no paid fallback, existing Telegram exception and testing→notes/fixes→explicit formal audit→late products/recommendations/Collections→delta/full regression→separate launch are unchanged. No secret value, cloud/security/account/provisioning change, remote schema migration, real provider request, deploy, main merge, formal audit or launch.


### Review refinement before final freeze

Broad focused regression observed298/299PASS; the sole structural boundary required the canonical private name `proofForm`. Preserved that existing internal owner/call sites and exported an alias, rather than loosening/removing the guard or changing private behavior. The in-progress full run was stopped, not counted green. Also strengthened strict counter consistency (non-sent cannot claim all parts accepted) and required a retry delay for `retry`, matching both existing server/native projections. Added negative cases and two isolated faults for these guards; final20/20intended assertions with exact restoration. Final focused/full gates restart on the corrected frozen source.


### Final observed local evidence

Corrected-source central exit0:202project+775backend, TypeScript/build/Worker dry-run/audit0, existing public1/1+checkout11/11+package3/3browser suites, final JS/contracts PASS. Focused299/299;20/20meaningful isolated faults/exact5file restoration/freeze; two ordinary reviews.351protected source/runtime/schema/config/dependency/owner files unchanged. Actual active checkout152165bytes excludes receipt/handoff clients. Standalone hidden browser compilation104287bytes has no SQL/adapters/provider/secrets/persistence; no selected-host budget or UI acceptance inferred. Publication/exact-head CI checked after these observations and reported in handoff; full remaining gates above unchanged.
