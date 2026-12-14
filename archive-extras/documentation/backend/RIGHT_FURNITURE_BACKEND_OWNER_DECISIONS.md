# RIGHT FURNITURE — Backend Owner Decisions and Launch-Evidence Ledger

## Latest owner deployment decisions — overrides older sequencing

Use free `workers.dev` hostnames for pre-launch testing; the owner has a custom domain but defers it to final launch. Finish preparation → explicitly approved staging deploy → deployment smoke/security checks → owner tests/notes → fixes/retests → owner-authorized formal audit → separately approved custom-domain launch. Do not start the next formal audit phase now.

One user API token named `right-furniture-github`; `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` are **Repository secrets**, NOT Environment secrets. Latest consent supersedes the old ask-before-every-use rule: Routine safe read-only Cloudflare discovery is authorized without repeated confirmation. Big/risky changes still require explicit owner confirmation: deployment/upload, resource provisioning/deletion, database migrations, DNS/routing, Access/security-policy changes, secret rotation, paid plans/billing and live activation. No secrets in chat/sandbox/source/logs. The narrowly gated manual metadata job may use Repository secrets for fixed GET calls now. Secret-name listing403 only established a GitHub metadata permission limit; read-only discovery will establish what actually works. See [current Workers staging runbook](../CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md).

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
