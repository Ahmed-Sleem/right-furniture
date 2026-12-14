# RIGHT FURNITURE — Backend Owner Decisions and Launch-Evidence Ledger

## Latest owner deployment decisions — overrides older sequencing

Use free `workers.dev` hostnames for pre-launch testing; the owner has a custom domain but defers it to final launch. Finish preparation → explicitly approved staging deploy → deployment smoke/security checks → owner tests/notes → fixes/retests → owner-authorized formal audit → separately approved custom-domain launch. Do not start the next formal audit phase now.

One user API token named `right-furniture-github`; `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` are **Repository secrets**, NOT Environment secrets. Latest consent supersedes the old ask-before-every-use rule: Routine safe read-only Cloudflare discovery is authorized without repeated confirmation. Big/risky changes still require explicit owner confirmation: deployment/upload, resource provisioning/deletion, database migrations, DNS/routing, Access/security-policy changes, secret rotation, paid plans/billing and live activation. No secrets in chat/sandbox/source/logs. The narrowly gated manual metadata job may use Repository secrets for fixed GET calls now. Secret-name listing403 only established a GitHub metadata permission limit; read-only retry49191924455 confirms corrected Repository account ID used directly/no fallback, Workers/Hyperdrive success and persistent R2/Access403; see latest outcome below for blockers, not deployment readiness. See [current Workers staging runbook](../CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md).

Do not change the agreed Workers/PostgreSQL/Hyperdrive/private-R2 design merely because the token also permits Pages/D1. Distinct exact public/admin hosts and signed Access/CSRF remain mandatory. GAP-STAGING-HOST-MAPPING and GAP-STAGING-DATABASE are OPEN; safe read-only account lookup is authorized; no substitute backend, paid plan, DNS change, resource write or deployment is authorized by that read permission. A free hostname does not establish free infrastructure/billing. All22 owner checks remain pending; no payment/fulfilment approval, cron or Paymob activation.


**Version:** 1.4 — L0 reconciliation ledger
**Recorded:** 2026-11-29
**Status:** P0a code-only authorization complete; P0b live-launch evidence remains deliberately open.

This is a non-secret decision record. It deliberately contains no password, API key, customer information, payment credential, personal email address, domain name, or private account-recovery detail.

---

## 1. Owner direction that authorizes repository work now

| Decision | Owner direction / current status | Consequence |
|---|---|---|
| Responsible business owner | The requester has declared that they are the business owner. Personal identity is intentionally not stored in this repository. | The owner is the source of future launch approvals and account/policy evidence. |
| Code-only authorization | The owner expressly authorizes building and testing the backend repository now, before purchasing a domain or creating Cloudflare/payment/database accounts. | P1 and later code-only work may use local/synthetic/test fixtures only. It may not deploy, provision an account, accept public input, persist business records, or enable a payment path. |
| Repository-first delivery order | Finish, test, GitHub-merge, and manually review every P1–P8 code-only phase before any owner Cloudflare, Paymob/EasyKash, database, storage, DNS/domain, billing, recovery, or deployment action. | P0b evidence/account setup is deliberately deferred to final P9 launch work; no credential/account request is an earlier code-phase prerequisite. |
| Deployment timing | After P8, the owner may specifically authorize one temporary Cloudflare Pages static review host before buying a custom domain; domain, operational backend, database, storage, provider, DNS, billing, recovery, and production configuration remain final P9/launch work. | The temporary Pages release may serve only the noindex static runtime and cannot enable a staff surface, customer data, payment, public write, provider, database, or production launch. P0b remains a hard gate for those operational actions. |
| Static review staging | A temporary `*.pages.dev` static staging review may proceed after P8 only when the owner specifically authorizes that P9 review step, before purchasing a custom domain. | Use the repository’s runtime-only artifact, staging `noindex`, no production canonical/sitemap, and owner-controlled Access for private review. This is not a production hostname or a P0b completion; it may not mount a backend, form, database, staff workspace, provider, or payment path. |
| Initial staff model | One owner plus two staff members; all approved staff have the same operational capability. | No staff email addresses, role hierarchy, password login, users page, or role-management UI is created now. Exact allow-list emails and offboarding evidence are a P0b/launch item. |
| Intended payment scope | COD, manual InstaPay review, and Paymob hosted card payment are all intended. | Code may model these contract paths, but manual transfer/public recipient details remain disabled until owner-approved, and card payment remains absent/disabled until Paymob onboarding/configuration proof is complete. |
| Public policy/copy | The owner approves these public claims: fixed shipping of EGP 1,000; inspection before accepting shipment; no change-of-mind/free-reason return; 14 days for repair, replacement, or refund when there is damage or another issue; a 1-year warranty; premium solid natural wood. The later owner correction removes tool-free/self-assembly as a universal feature; retain only the bed-specific description. The approved policy contact is +20 1222290290 only; no public email is approved. Terms/Privacy may identify only the RIGHT FURNITURE brand until legal details are confirmed. | Publish this wording consistently and do not add eligibility conditions, exclusions, delivery windows/coverage, procedures, privacy/retention terms, payment-review claims, legal identity/address/jurisdiction, or other unapproved promises. This approval does not activate a customer-support, payment, or backend workflow. |
| Existing business contract | Retain the reviewed minimal scope and locked rules in the checklist/contract unless the owner explicitly changes them. | In particular: no inventory/products/settings/roles expansion; integer server authority; EGP 1,000 delivery once per order; truthful states; manual staff contact; no automatic campaigns. |

---

## 2. P0a — code-only gate: complete

The owner direction above is sufficient **only** for repository-local implementation and synthetic/test verification.

P0a permits:

- source code, unit/contract tests, test fixtures, static analysis, CI, documentation, and local/test-only adapters;
- local development configuration that contains no secret and cannot enable public writes, payment, provider access, or production deployment;
- interfaces/adapters whose production configuration fails closed until P0b evidence exists.

P0a does **not** permit:

- buying/configuring a domain or DNS, creating/provisioning cloud/payment/storage/database accounts, adding secrets, or deploying;
- importing browser-local/static samples as business records;
- accepting a real customer request, writing real staff/customer/order/subscriber/proof data, or presenting a live admin/payment/booking flow;
- enabling Turnstile, Cloudflare Access, InstaPay recipient/QR, Paymob, storage, migrations against a business database, or a public API route.

**P0a exit evidence:** this record plus the owner’s explicit code-only authorization in the task conversation. P1 may begin under these limitations.

---

## 3. P0b — live-launch gate: still required later

After P8 code is complete and merged, and before **operational** staging or production activation—real staff access, public submissions, customer records, payment enablement, or a connected backend—record an owner/date/evidence reference/outcome for every item below. The narrowly scoped static noindex Pages review release in §1 may occur only after the owner specifically authorizes that review step, and it never substitutes for any row below. Do not put secrets in this repository; store them only in the selected provider’s secret facility.

| Required later evidence | Why it is needed before activation |
|---|---|
| Owner-controlled public/admin hostnames, DNS, billing, recovery, and direct-origin denial test | Ensures the application cannot be orphaned or bypassed. |
| Reviewed production catalog/version and exact `DELIVERY_FEE_PIASTRES=100000` configuration | Prevents incorrect price/fee behavior. |
| Official InstaPay IPA, recipient display name, approved QR, and staff reconciliation procedure | Required before manual transfer is shown or proof is accepted. The owner must also approve a final non-sequential transfer-note code format only after a controlled payment-note/search rehearsal proves staff can find the exact code; name the reviewer, cadence, unmatched/aged escalation, and truthful customer wording. |
| Paymob merchant onboarding, matching environment/integration details, notification/return URLs, callback HMAC/inquiry/recovery evidence | Required before hosted cards are offered. |
| Three exact approved staff emails, Cloudflare Access OTP/session policy, and tested offboarding/revocation procedure | Required before real admin access. |
| Turnstile, rate/body-limit, and public-write abuse controls | Required before public forms are reachable. |
| Database/storage ownership, cost/retention, backup/restore/RPO/RTO, private-proof risk decision, and future VPS account path | Required before durable customer/payment/proof records exist. |
| Owner-reviewed operating text for privacy, retention/deletion, contact, and payment review, plus customer-support procedures for the approved shipping, warranty, and issue-resolution policy | Required before operating live customer support. It must name tax/invoice record handling, cancellation/refund/reversal ownership, consumer-support escalation, and payment/data incident ownership; the application may not promise an unapproved handling time or outcome. |
| Production frontend CSP/font decision and Worker static-asset evidence | Required before production frontend release. Self-host approved font files by default; any external font processor requires an explicit privacy/security decision. Record the CSP/header rehearsal and current Worker asset size/count/budget check for the packaged release. |
| Public staff-workspace isolation decision | The zero-record public staff-workspace shell must never become the production admin surface; a protected P8 workspace remains required before staff use. |
| Separate explicit launch authorization | Confirms that the owner accepts the tested launch configuration and operational responsibility. |

P0b does not block local/test code. It blocks real-world activation.


## 4. Owner implementation/review direction — L6 code-only continuation (2026-11-29)

The owner instructed: continue building and keep one file listing everything they need to test/review at the end. [The final owner review checklist](../OWNER_REVIEW_CHECKLIST.md) is that single queue; no item is accepted on their behalf and no credentials/account setup are requested now.

The owner clarified the business workflow, not a new automation scope: COD customers place an order, staff see it, then staff call and continue fulfilment outside the checkout. InstaPay customers transfer and upload proof; staff see the order, exact code and proof, manually verify payment and mark it checked, then continue normal order handling. The existing external-code+amount reconciliation requirement remains: a proof upload is not payment confirmation and payment checking does not automatically advance fulfilment.

This direction authorizes L6 synthetic code-only work while outstanding L5 human/device/AT/bfcache acceptance is deferred to final review. It does not mark L5 fully accepted, waive release evidence, authorize live deployment/payments, approve recipient details, or resolve P0b/operating-policy decisions. Use simple truthful receipt copy derived from the clarification; final owner wording review remains on the checklist, with no invented timing or success promises. Paymob is last; implementation precedes the full-project audit plan, complete map and part-by-part audit.

Owner correction (2026-11-29): warranty is now **1 year**, superseding the earlier duration on all active public surfaces and current policy requirements. No other warranty eligibility, exclusions or operating promises approved.


### Chunk29 published discovery outcome — configuration blocked, not Cloudflare rejection

Published implementation3c0a0aeb62b3cf7228a4139830abe3256dd95ed1 exact ordinary CI49181071396success; initial authorized discovery49181497006 revision preflightPASS/metadataFAIL with inaccessible external logs. Sanitized notice correction24d4974ab797e542ace7acad7f5cd4dc06e166de exact ordinary CI49182503416success. Authorized second read-only dispatch [49182987583](https://github.com/Ahmed-Sleem/right-furniture/actions/runs/49182987583) matched that exact reviewed SHA; check151300046534 notice confirms “Reviewed revision matched; no Cloudflare credentials used.” then “Read-only discovery refused: check reviewed revision and Repository secret configuration. Values are not logged.” Job correctlyFAILS; not a successful inventory or token-scope test. Client checks the two Repository inputs before its first request: at least one input is absent/malformed under its strict account32lowercasehex/token20–512letters-digits-underscore-hyphen validation. No Cloudflare endpoint was called by this attempt; neither which input nor its value is exposed. Do not infer Cloudflare denial/absence of services, Neon readiness or successful credential validation. No secret values retrieved, printed or stored.

Next unblock: owner checks/adds/corrects the exact Repository secret names CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (not Environment secrets; raw32hex account ID and raw same right-furniture-github user token, no label/URL/Bearer prefix/extra whitespace), without sending their values to chat. Integration cannot list Repository secrets (previous403). Secret changes require owner action/confirmation; no extraction, rotation or permission escalation attempted. Once owner confirms configuration corrected, re-run this fixed safe-read workflow on an exact reviewed successful-CI SHA without asking again for routine read consent. Only then inspect sanitized metadata; host mapping/Neon budget+actual staging DB/protected two-host Access+Turnstile deployment preparation remain OPEN. Deployment/resources/migrations/DNS/Access/security/secret/paid changes still require confirmation. No deployment/merge/cloud write/formal audit occurred; all22 owner gates remain unchecked.

Final verification remains central183project/378backend/strictTS/build/audit0/public browser/native11/packaged3; focused106/106,8client;43earlier+4notice faults caught/restored; fresh locked install and two manual reviews plus notice follow-up reviews. Immutable secret-job action refs are intentionally retained; runner emitted a Node20 action-runtime deprecation/forced24 warning, not a failure cause (project script uses Node22 and preflight passed). Updating those reviewed action pins is separate maintenance, not a reason to weaken the exact-job guard. Final documentation-only publication CI/clean state checked after this receipt.


### Chunk30 — safe configuration diagnosis after owner settings-page confirmation

Owner copied GitHub settings listing CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN under Repository secrets, no values. This confirms placement/names only. Authorized retry49186869082 at59be46dd3a82e753822fe8b4cecc89d47b621d5c (exact successful ordinary CI49183107612) passed revision preflight then refused configuration again before any Cloudflare request. The existing Node client now reuses one unchanged strict validator to report only fixed account_id/api_token states absent/invalid/format_valid on configuration refusal, after revision check; no values/lengths/prefixes/normalization, permissions changes, secret extraction/rotation, dependency/workflow changes or new endpoints. Format-valid never means authenticated. Direct discover remains fail-closed. See mapv1.51§3.52 for sources/design and subsequent actual verification/outcome. Safe use remains authorized; risky writes/deployment/provision/migration/DNS/Access/security/secrets/billing require confirmation. All22 gates remain unchecked; no formal audit.


### Chunk31 — bounded safe follow-through from the exact account-input blocker

Chunk30d7b63036bfe1d071f616e78291ef3ff9453414cb exact ordinary CI49188048846success; safe diagnostic49188644122/preflightPASS reports account_id:invalid/api_token:format_valid (check151318296716). Not token authentication. Continue owner's authorized safe reads: one conditional fixed GET accounts?page=1&per_page=5 using existing8s/256KiB/no-redirect/no-retry/strictJSON transport, only after revision validation and only for absent/invalid account ID with format-valid token. Only a complete singleton page may supply a transient read-only candidate for the existing five metadata GETs. No guessing from partial/multiple/empty/denied accounts; no secret writes/rotation/permission expansion. No ID/name/settings/raw body printed or persisted. Format validity/singleton discovery are not intended-account approval, deployment/security/budget/Neon acceptance. Supersedes only initial chunk30's no-network-on-bad-account boundary; malformed token/stale revision still zero network. Canonical workflow/config/dependencies/application/owner22 gates unchanged. Source https://developers.cloudflare.com/api/resources/accounts/methods/list/; current mapv1.52§3.53. Actual verification/connected outcome follow.


### Chunks30–31 actual connected result and next gates

- Chunk30d7b63036bfe1d071f616e78291ef3ff9453414cb/ordinaryCI49188048846success; diagnostic49188644122 confirms stored account_id invalid, token format_valid. No secret values obtained.
- Chunk318de3d496b7bdc1172c99878d35f31ed73d1d741b/ordinaryCI49190002756success; authorized [read-only run49190531086](https://github.com/Ahmed-Sleem/right-furniture/actions/runs/49190531086) SUCCESS, exact SHA/event checked. Check151324354098 sanitized notice confirms a complete-singleton account lookup supplied a transient read-only candidate. Not yet the owner's intended-account approval; stored account secret remains invalid/unchanged.
- Observed: Workers subdomain configured; Worker metadata observed_page_count1; Hyperdrive observed_page_count0; R2 bucket listing HTTP403; Access organization HTTP403. inventory_complete:false. Token authentication works for account-list/Workers/Hyperdrive reads, not universally validated scopes. Partial discovery succeeded honestly with both denied reads visible. First-page counts are not full inventory, selected-worker identity, DB connection/Neon absence, billing/free tier, deployment/security acceptance or permission audit. No raw errors/IDs/names/hostnames/settings/token/connection strings exposed or persisted; no Cloudflare writes.

**Current blockers / next safe continuation:**

1. Owner securely corrects CLOUDFLARE_ACCOUNT_ID in the SAME Repository secret using intended Cloudflare account's raw32lowercasehex Account ID (dashboard account overview/Workers & Pages Account details; not account name, URL or Zone ID). Do not send it in chat. Candidate account from read-only singleton is not authority to repair secrets or deploy. Same right-furniture-github token stays; no token rotation requested by these findings.
2. Owner checks that same token covers the intended account and the documented read permissions for the denied endpoints: `Workers R2 Storage — Read` and `Access: Organizations, Identity Providers, and Groups — Read`. Official sources: https://developers.cloudflare.com/api/typescript/resources/r2/subresources/buckets/methods/list/ and https://developers.cloudflare.com/api/resources/zero_trust/subresources/organizations/methods/list/. These are diagnostic minimum read scopes, NOT approved automatic scope changes or deploy permission requirements.403alone cannot distinguish scope/resource coverage/account service restrictions; if permissions already exist, investigate account service availability safely rather than asking for a Global API key/broad access or silently activating R2/billing/Zero Trust.
3. Then rerun already-authorized fixed safe discovery on an exact successful-CI revision; no repeated read-consent question. Resolve remaining intended-account/two-host Access/Turnstile mapping and actual Neon staging project/branch/region/free-budget/application-vs-migration roles before a protected executable deployment proposal. Hyperdrive0observed does not supply or disprove a Neon database. No account/policy/database/resource creation until specific risky setup is described and confirmed.

**Not finished:** GAP-STAGING-HOST-MAPPING/GAP-STAGING-DATABASE/GAP-OWNER-REVIEW-ENV, real R2/Access/security/billing/Neon acceptance, fullL8/L9 and all22 owner gates. No owner-accessible protected checkout/staff URLs yet. No deploy/merge/provision/migrate/DNS/policy/secret/cron/payment/formal-audit change. Keep free-host deployment→smoke→owner tests/notes→fixes→authorized audit→custom-domain launch; Paymob disabled/last. Next operational steps genuinely require corrected intended-account configuration/denied read access and later separate risky-setup approval; no speculative scaffold/job or fake readiness claim replaces these inputs.

Verification receipts: chunk30central186project/378backend/focused109/client10,31faults; chunk31central189project/378backend/focused112/client12,40faults; strictTS/build/audit0/publicbrowser/native11/packaged3PASS, freshlockedci162audited/0vulnerabilities, two manual reviews per chunk,979textfile credential pattern scan0new/changed candidates, protected product/config/deps/workflows unchanged and all22unchecked byte-identical. The total_count test gap found during mutation was repaired before final verification. Final outcome publication exact CI/remote/clean state is verified after this documentation-only receipt.


### Chunk32 — corrected Repository account ID verified; remaining reads denied

Owner reported updating CLOUDFLARE_ACCOUNT_ID. Reused unchanged reviewed client/workflow, no new code or endpoint. Exact e8700b3a8a2e3bb368cc732007dcac36c6e103d7 ordinaryCI49190734007success was checked before authorized [retry49191924455](https://github.com/Ahmed-Sleem/right-furniture/actions/runs/49191924455). Manual event/SHA/preflightPASS/runSUCCESS verified; check151328915678 sanitized notice has NO account_selection fallback. The corrected Repository account ID passed strict validation and was used directly for five fixed metadata GETs; account-input blocker RESOLVED. No secret/account identity retrieved or stored by the agent. Historical invalid-account receipts above describe earlier runs only, not current configuration.

Actual current observations: workers_subdomain ok/configured:true; workers ok/observed_page_count:1; hyperdrive ok/observed_page_count:0; r2_buckets http_403; access_organization http_403; inventory_complete:false. Partial discovery success does NOT close denied read access, prove service absence, complete inventory/Neon/billing/security/permission acceptance or make staging deployable. Account repair did not repair the two403s. No need to correct the account ID again based on this run; do not rotate the working token solely for these results.

Next real blocker: owner checks the SAME right-furniture-github token's intended-account coverage and documented `Workers R2 Storage — Read` plus `Access: Organizations, Identity Providers, and Groups — Read`. If these already exist, report that fact for safe diagnosis of service/account restrictions;403alone does not prove missing permissions or justify broadening access. No Global API key/new token/Environment-secret move/billing or product activation requested. Scope/security changes stay owner-controlled, not silently performed. Once access is repaired, reuse exact-reviewed successful-CI safe discovery without repeated read-consent questions. Current preparation is still blocked on those reads and safe public/admin Access+Turnstile host mapping/actual Neon staging database/region/budget/roles before a concrete separately approved protected setup/deploy. No unblocked connected write is inferred from successful ID validation; do not add placeholder deployment scripts or change topology/backend. GAP-STAGING-HOST-MAPPING/GAP-STAGING-DATABASE/GAP-OWNER-REVIEW-ENV remain OPEN.

All22 owner checks remain unchecked. No deploy/merge/provision/migration/DNS/Access/security-policy/secret/cron/payment/formal-audit change by the agent. Preserve free-host deployment→smoke→owner tests/notes→fixes→authorized audit→custom-domain launch, Workers/PostgreSQL/Hyperdrive/private R2, real verification/distinct exact hosts and Paymob disabled/last. This finishes the corrected-ID verification task, not the full launch task. Validation/two reviews/publication evidence follows when observed.


### Chunk33 — updated-token retry, current Cloudflare API research and bounded diagnostics

Owner reports extending same-token permissions. Unchanged5908c6879a8ff219931f50ca7735949ebbcea108 exact ordinaryCI49193056072success was verified before authorized retry49194199203 (check151336207933): SHA/event/preflight/runSUCCESS/no fallback; Workers subdomain configured/Worker observed1/Hyperdrive observed0, R2 and Access stillHTTP403. Do not simply repeat a request for more permissions: HTTP status alone cannot distinguish scope, resource coverage or product entitlement.

Fresh official-page research found a real compatibility update: old GET workers/scripts now redirects to a Deprecated legacy operation; current GA list is GET workers/workers?page=1&per_page=50 with result array and per_page1–100. Change only this fixed metadata path, no runtime/deploy API migration or old-path retry. Bearer token/APIv4/account ID and R2/Access/Hyperdrive/subdomain GET paths remain current; current R2 also accepts Workers R2 Storage Metadata Read. Documentation URLs now redirect to new short canonical API paths; that does not change the APIv4 wire endpoints. Current Cloudflare CI example uses checkoutv6/wrangler-actionv4; our fixed built-in-fetch metadata reads need neither a Wrangler deploy action nor login. Keep reviewed pinned action job/token isolation/Repository secrets/one owner-chosen user token; do not rotate/split/switch credentials merely for a doc recommendation. Account tokens are now recommended durable CI principals, but current compatibility matrix still excludes Turnstile, so preserve the user's one-token decision.

Related diagnostic gap fixed in existing transport: parse only bounded JSON error envelopes under SAME8s/256KiB/strictUTF8 rules to emit at most5unique integer error_codes1000–999999 from at most20errors on explicit success:false. No message/source/URL/body/identity/token/error object output. Malformed/oversized/nonJSON error bodies preserve HTTP failure status; stalled headers/body stilltimeout/abort/no cleanup wait. Success/failure/job semantics unchanged; codes are diagnostic, not proof of absent products or security acceptance. No extra requests/arbitrary URL/retry/write/dependency/workflow/application/default/config change. Offline tests cover error statuses/codes/filter/caps/privacy/invalid bodies/bytes/UTF8/deadline/abort;20source faults observed/restored, one initial abort fault required successful-error completion signal assertion (timeout alone already aborted).

Full source research matrix/current next gates in Workers staging runbook/mapv1.54§3.55. Previews are now recommended for isolated branch testing; aliased Version URLs share version resources, stop on version retention and lack normal logs. Neither is silently selected as our exact public/admin two-host solution; GAP-STAGING-HOST-MAPPING/GAP-STAGING-DATABASE/GAP-OWNER-REVIEW-ENV remain OPEN. No provider/DB/Access/R2 provisioning, token/scope change, deployment/merge/cron/domain/formal audit; all22 owner gates unchecked/Paymob disabled-last. Exact CI and post-change credentialed diagnostic outcome must be observed before final findings.
