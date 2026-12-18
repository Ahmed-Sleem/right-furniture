# No-file staff review — bounded local profile (Chunk62)

## Scope and activation boundary

This closes only the **local metadata-only staff review DTO/UI/HTTP library slice**, not selected application readiness. Explicit `receiptProfile:"telegram"` in the protected P6 handler and third `AdminOrdersController` constructor argument `"telegram"` select it. They are injected server/build choices, never a request query, browser storage setting or mode inferred from one record. Invalid profiles fail closed. The existing admin browser entry, application/default composition, Worker packaging profile, route manifest, auth selection and deployment configuration do not select it. Default private proof behavior remains available only with its complete legacy file reader.

The no-file branch registers only existing protected list/detail/confirm/reject routes. It does **not register** `/attempts/:id/proof`, and list/detail contain no `proof_path`, `has_proof`, file IDs/URLs, object locators, provider metadata, upload capabilities, recipient configuration or document bytes. Guessing/retaining a legacy proof path returns protected404. This is not merely hiding a button in front of a working file endpoint. It requires no `readPrivateProof`/object-store dependency. Existing protected host, identity, no-store/nosniff/no-referrer, bounded JSON, CSRF/Origin and generic error middleware remain single-owned. The P6 handler's legacy response/error conventions are retained rather than introducing a separate HTTP framework.

## Owners and contract

| Owner | Responsibility |
|---|---|
| `workflows/p6-review.ts` | One profile parser, no-file allowlist, evidence labels and projection/parser consistency rule. Native/PG databases remain actual review authority. |
| `workflows/p6-admin.ts` | Explicit profile gate, narrow four-method review port, protected metadata routes, absence of file route in no-file mode. Default private profile requires its reader. |
| `adapters/d1-p6-review-port.ts` | Hidden structural native four-method port; translates only known review errors to shared P6 vocabulary, all unknown/native SQL failures to generic503. No SQL shim, file access, auth policy or payment rule. Caller must supply a repository owned by `withD1BusinessRequest`. |
| `admin/instapay-model.ts` | Strict no-file wire validation/profile mismatch rejection, identity/cursor/cardinality and action intent. Legacy parser behavior retained for private records; no-file input never silently becomes private. |
| `admin/orders-controller.ts`, `orders-view.ts` | The existing UI owner, explicit profile injection, evidence text, no file request/image/blob/link/control even for direct stale proof callbacks, privacy retirement and deliberate manual actions. Session proof method is optional for no-file dependency injection. |
| `test/no-file-review.test.ts`, `test/support/no-file-review-fixture.ts` | Real local D1 full-manifest/history/atomic review and signed protected HTTP; existing DOM owner; real HTTPS/Chromium same-origin session/cookies/CSRF/keyboard/narrow-screen flow. No provider/object-store requests. |

The no-file response preserves common attempt/order/reference/status/revision/code/expected amount/currency/state/created-at and `can_confirm`/`can_reject`, replacing private proof fields with:

- `receipt_profile:"telegram"` — the explicit no-file workspace contract, not the individual attempt's storage mode.
- `receipt_evidence:"telegram_forwarded"` — current whole-manifest receipt accepted by the existing native/PG authority. Does not mean staff read it, money arrived or delivery was exactly once.
- `receipt_evidence:"telegram_unconfirmed"` — Telegram attempt whose full persisted delivery evidence is not confirmed. No eligible manual decision is invented from this label.
- `receipt_evidence:"legacy_private"` — historical accepted private evidence preserved as metadata, unavailable to view/download through this profile. Existing actual-funds/revision/evidence authority may still allow manual review; no history conversion or destructive deletion.
- `receipt_evidence:"none"` — no accepted evidence recorded. No mutation eligibility is invented.

Contradictory flags/evidence, mixed private+Telegram evidence, unknown/file-bearing fields, wrong selected attempt and mismatched profile fail closed. List pages remain bounded50 and existing filter-bound keyset cursors are reused. These labels are not a new business state machine and cannot authorize a write. The strict confirmation still carries expected revision, literal external-funds acknowledgment, exact persisted code and positive safe-integer piastre amount through existing P6/P8/admin and native predicates. Rejection keeps bounded reason/audit/history; neither decision advances order lifecycle.

No new recovery/reconcile/handoff controls are displayed: their selected staff/customer workflow and history-aware action/phone procedure are still separate gates, not dead controls. Unconfirmed delivery guidance explicitly avoids claiming definite failure or requesting another transfer. Staff must independently verify actual funds; screenshots and Telegram acknowledgments are insufficient.

## Research, reviews and verification

Reviewed the official OWASP REST Security Cheat Sheet via its GitHub source (`OWASP/CheatSheetSeries/cheatsheets/REST_Security_Cheat_Sheet.md`): authorize every endpoint, explicit safe content types and no-store for sensitive responses. Reused the existing protected shell, JSON/CSRF/error policy, formatter/evidence authority, P8 command mapper, native request lifetime, DOM/forms/theme/session and HTTPS test bridge rather than copying authorization or UI. This follows endpoint access control while deliberately **omitting** the unwanted file endpoint; no backend file content/type/signature inspection is introduced into the selected profile.

Ordinary review1 traced profile selection, strict allowlists, default compatibility and real complete-manifest versus historical private evidence. Ordinary review2 traced file-request/blob suppression and stale callbacks, flag consistency and exact manual commands, request-owned native SQL/error mapping, auth/CSRF/no-store, uncertain/denied responses and privacy clear. Tests initially corrected an assumption that the existing shared paid label said “Paid” and a test-only browser fixture missing the existing protected bootstrap handler; reused the real presentation label and bootstrap, not a fake login or relaxed authority. These are ordinary engineering self-reviews, **not formal audit**.

New tests deliberately fault production logic in isolated copies, require intended assertion failures and exact restoration, then rerun ordinary/full gates. Final observed counts/results/publication are appended to the four working records after observation. The browser alternate entry is test-only and reuses the production controller/session/view; it is not an active selected build. Its signed Access identity fixture is not proof of selected GitHub-auth activation or a hosted/physical phone review. Existing broader legacy workspace CSP is reused for that test, not claimed to be a final selected no-file CSP profile.

## Remaining gates and owner boundary

Selected customer receipt sending/status/unknown/retry/reselection, transient browser-secret phone handoff, history-aware staff recovery/reconcile actions and independent established-customer-phone procedure remain OPEN. So do actual native A+B combined installed schema/composition/GitHub identity/error/lifetime/admission, selected native whole-request/hosted CPU/row/primary/Free resource proof, notification/metadata retention+cleanup, independent encrypted business backup/restore and separately approved hosted+phone verification. Gated C/P4 follows, not exposed by this slice.

Cloudflare+GitHub/$0/no payment method/no paid fallback, actual received funds, Repository secrets/single Cloudflare token and all22 pending owner checks are unchanged. No new owner setup, secret value or real Telegram call. No cloud/security/secrets/provision/remote migration/deploy/main merge/formal audit/launch. Not newly owner-test-ready. Owner testing → notes/fixes → explicit formal audit → late approved products/simple recommendations/Collections-compatible grouping → delta/full regression → separately approved final launch remains the sequence.


### Ordinary review refinements

Default private UI injection still requires its file-capable session, while explicit no-file injection accepts a session with no proof method at all. Invalid profile configuration is rejected even for an empty page; no data-dependent activation. New12tests include these constructor/parser checks. The initial disposable Chromium fault run hit the existing browser-build dependency isolation check because a symlink resolved Zod outside the copied package. That is **not counted** as an intended fault: the disposable copy now has its own unchanged Zod directory, leaving the production build guard intact, and the intended assertion fault is rerun.


### Chunk62 observed fault result and ordinary-review exit

Final **17/17intended assertion faults**, exit0 in disposable copies, exact8backend-file restoration/unchanged originals. Faults: projection private-proof leakage, strict unknown-field rejection, profile inference/fallback, empty-page invalid profile, unwanted proof route registration, missing default private reader, missing private session, native exact confirmation field corruption/error vocabulary, stray proof prefetch/image viewer, manual revision, uncertain outcome/late-read retirement, actual HTTPS rendered receipt label, historical evidence confusion, wrong HTTP profile projection. Initial browser-fault infrastructure failure was excluded; unchanged Zod copied locally in disposable package so existing build dependency-isolation guard remains intact. All12new tests passed in focused restored runs (31including affected private/orders tests) with TypeScript; two ordinary reviews and their refinements documented. Not formal audit. Full central/focused/planning/build/browser/audit/publication evidence follows after observation.


### Chunk62 ordinary-review configuration correction

A final explicit-profile review added a genuine red regression: a runtime `receiptProfile:null` must not fall through `??` into private mode when a legacy reader is present. The new assertion observed “Missing expected exception” on the previous source. Corrected defaulting to **undefined only**, all other values pass the one shared profile validator;12/12new tests+TypeScript now PASS. Earlier combined runs were stopped, not counted as final green;8file hashes refreshed and full gates restarted. Isolated fault campaign extended with this exact null-downgrade regression. No production security/default allowance weakened.


### Chunk62 corrected-source final fault campaign

Final **18/18intended assertion failures**, including the runtime-null profile downgrade, campaign exit0; exact8backend-file SHA256 restoration/unchanged originals. This supersedes17fault checkpoint. All12restored new tests+TypeScript passed before this isolated campaign; final frozen-source central/focused/build/browser/audit and publication follow only after observation.


### Chunk62 shared-boundary test migration

Broad focused run observed139/140 PASS; sole failure was the existing structural test requiring the old two-argument `adminInstapayAttempt(result.data,id)` call. Runtime new-profile/legacy tests were green. Updated that source boundary to **require** the explicit third profile argument, and strengthened it to require the same profile on page parsing, rather than making the selector optional or deleting the check. Observed21/21new+boundary tests and TypeScript PASS. Added two isolated faults for lost detail/page profile propagation. The in-progress central run was stopped on this known test-contract mismatch, not counted green. Final freeze now9backend files; full/focused and extended20fault campaign rerun.


### Chunk62 final extended fault result

Final **20/20intended assertion faults**, campaign exit0; exact9backend-file restoration/unchanged originals including the strengthened shared-boundary test. Includes explicit null-profile refusal and mandatory detail/page profile propagation. This supersedes17/18fault checkpoints, not counted as additional tests. Two ordinary reviews plus their corrective regressions remain separate from formal audit. Final frozen-source central/focused and publication evidence follows after observation.


### Chunk62 full-source projection guard migration

The later full run caught a second existing structural contract requiring `page.items.map(projectP6Review)`/`projectP6Review(detail)` directly. Updated that guard to require (1) explicit profile selection between the two shared allowlists, (2) queue use of that selected projection and (3) detail use of the **same** projection. No allowlist check removed; raw-summary or mismatched projection remains forbidden.37/37new+both-boundary tests and TypeScript PASS. Three separate disposable native-layout faults (lost selection, raw queue, raw detail) each hit the intended source assertions; originals exactly restored. Combined final evidence is **23/23meaningful assertion faults** (20runtime/UI/shared-boundary +3profile projection), final10backend-file freeze. Earlier full run stopped on known obsolete assertion, not green; final central and broadened focused runs include both source-boundary suites.


### Chunk62 final combined verification and scope comparison

Observed final central `python3 archive-extras/development/scripts/verify_project.py` exit0 (`/tmp/rf62-central-final.log`): **202project +763backend tests**, TypeScript/build/offline Worker dry-run, dependency audit **0 vulnerabilities**, public browser **1/1**, checkout browser **11/11**, package browser **3/3**, final runtime/contracts/JavaScript checks PASS.763=751previous+12new (including real local HTTPS Chromium/native no-file review), focused runs not added again. Final broadened staff/P6/native/order/private/browser/both-source-boundary regression **156/156** and planning/layout/Free-feasibility **50/50** PASS. Final **23/23meaningful assertion faults**, exact10backend-file SHA256 restoration/freeze through accepted gates, ordinary reviews and corrective red regressions. Obsolete two-argument/legacy-projection source checks were strengthened for both explicit profiles and fully rerun, never deleted or relabeled green; interrupted runs are not accepted full evidence.

Protected305tracked migration/native B+C/runtime/default entry/composition/config/dependency/CI/owner files unchanged versus531b4da. All native schema sources/registry unchanged. Owner22SHA`10106ce183bdc8a2081bbf48c76365ac51d2431ee86188fdd559ceb67dfb538a`. Actual27packaged `.js/.ts/.map/.json/.css/.html` text artifacts exclude the new native review adapter/schema; shared UI/DTO support intentionally changes bundle bytes but **default entry/profile selection is unchanged**. Whitespace/added+new-text credential-signature scan PASS; no generated artifacts committed or real secret values requested/read.

Final comparison of all8checklist groups: current branch/baseline/rules/records/plans/research/reuse; complete hidden narrow no-file HTTP port/profile/absent file route/default compatibility; one shared allowlist/evidence/profile/label/consistency policy; strict existing controller/view metadata mode with no file/image/blob/request from direct/stale callbacks; unchanged exact external-funds/manual/revision/auth/CSRF/lifecycle and no dead recovery controls; actual native/protected HTTP/history/audit/DOM/HTTPS keyboard/cookie/CSRF/narrow/privacy tests plus23faults/exact restore/ordinary reviews; four records/map/selected+Telegram+Free/backend/canonical contracts and precise remaining gates; full frozen-source verification followed by current-branch-only publication/exact remote/exact-head CI checked independently afterward. Temporary untracked checklist removed only after verified publication/CI/final comparison; final SHA/run outcome reported in handoff, not predicted here.

**Bounded local no-file staff-review slice complete; selected app/owner readiness remains OPEN.** Customer send/status/unknown/retry/reselection/transient-secret phone handoff, history-aware staff recovery/reconcile controls and independent established-phone procedure, native A+B combined schema/runtime/GitHub identity/admission/lifetime, C/P4 later, whole-profile/hosted CPU/row/primary/retention/cleanup/Free/independent encrypted business restore and approved hosted+phone acceptance remain. Synthetic signed Access/alternate-entry desktop Chromium is not selected GitHub auth, hosted or physical phone proof. No new owner action/setup; all22pending/unmodified. No cloud/security/secrets/provision/remote migration/real Telegram/deploy/main merge/formal audit/launch. $0/no payment method/no paid fallback/actual funds and owner tests→notes/fixes→explicit audit→late products/recommendations/Collections→delta/full regression→separate launch preserved; no fixed countdown.
