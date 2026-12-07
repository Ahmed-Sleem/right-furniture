# RIGHT FURNITURE — Backend Owner Decisions and Launch-Evidence Ledger

**Version:** 1.1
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
| Deployment timing | Domain, Cloudflare, database, storage, provider, DNS, billing, recovery, and production configuration will be completed as the final guided P9 deployment/launch activity after P8 is merged. | P0b remains a hard gate before any real hostname, staff access, customer data, payment, public write, or launch. |
| Initial staff model | One owner plus two staff members; all approved staff have the same operational capability. | No staff email addresses, role hierarchy, password login, users page, or role-management UI is created now. Exact allow-list emails and offboarding evidence are a P0b/launch item. |
| Intended payment scope | COD, manual InstaPay review, and Paymob hosted card payment are all intended. | Code may model these contract paths, but manual transfer/public recipient details remain disabled until owner-approved, and card payment remains absent/disabled until Paymob onboarding/configuration proof is complete. |
| Public policy/copy | The owner approves only these public claims: fixed shipping of EGP 1,000; a 3-year warranty; refund, repair, or replacement if a piece has an issue; premium solid natural wood; and zero-tools assembly. | Publish this clear wording consistently. Do not add eligibility conditions, time limits, privacy, payment-review, or other policy promises; this approval does not activate a customer-support, payment, or backend workflow. |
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

Only after P8 code is complete and merged, and before staging or production deployment, real staff access, public submissions, or payment enablement, record an owner/date/evidence reference/outcome for every item below. Do not put secrets in this repository; store them only in the selected provider’s secret facility.

| Required later evidence | Why it is needed before activation |
|---|---|
| Owner-controlled public/admin hostnames, DNS, billing, recovery, and direct-origin denial test | Ensures the application cannot be orphaned or bypassed. |
| Reviewed production catalog/version and exact `DELIVERY_FEE_PIASTRES=100000` configuration | Prevents incorrect price/fee behavior. |
| Official InstaPay IPA, recipient display name, approved QR, and staff reconciliation procedure | Required before manual transfer is shown or proof is accepted. |
| Paymob merchant onboarding, matching environment/integration details, notification/return URLs, callback HMAC/inquiry/recovery evidence | Required before hosted cards are offered. |
| Three exact approved staff emails, Cloudflare Access OTP/session policy, and tested offboarding/revocation procedure | Required before real admin access. |
| Turnstile, rate/body-limit, and public-write abuse controls | Required before public forms are reachable. |
| Database/storage ownership, cost/retention, backup/restore/RPO/RTO, private-proof risk decision, and future VPS account path | Required before durable customer/payment/proof records exist. |
| Owner-reviewed operating text for privacy, retention/deletion, contact, and payment review, plus customer-support procedures for the approved shipping, warranty, and issue-resolution policy | Required before operating live customer support. |
| Public staff-workspace isolation decision | The zero-record public staff-workspace shell must never become the production admin surface; a protected P8 workspace remains required before staff use. |
| Separate explicit launch authorization | Confirms that the owner accepts the tested launch configuration and operational responsibility. |

P0b does not block local/test code. It blocks real-world activation.
