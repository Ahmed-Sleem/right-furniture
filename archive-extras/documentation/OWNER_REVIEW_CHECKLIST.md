# Your final test and review checklist

## Current chunk36 override — verified feasibility and complete remaining launch scope

[FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md](FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md) is the current evidence/remaining-work overlay: actual local workerd D1/SQLiteDO2MiB/atomicity experiments, dashboard analytics trigger/query-budget analysis, ALL inherited gaps/decisions/testing/audit phases and late additional-product intake. **Launch COD and InstaPay ONLY. Paymob is future-only, not a launch prerequisite or final task.** Older Paymob-last/merchant/sandbox instructions below are historical and superseded for this release. Existing dormant safety code remains disabled; no card/provider work required now.

D1-only private receipt storage is NOT approved by local green checks: measured binding/profiling warnings remain. Evaluate private SQLite Durable Objects as an explicit alternative before broad port; real Free CPU/no-card/recovery/resource acceptance remains unverified. No provisioning/deployment/payment method/security write/formal audit resumed. No analytics runtime change in this investigation. All22 owner checks remain unchecked; former card-setup checkbox is replaced with owner-requested late-product acceptance, other21 unchanged. Core owner tests/fixes precede explicitly authorized formal audit, then product delta/tests/owner review/audit delta before separately approved final-domain launch.

Current deployment preparation follows [the Cloudflare + GitHub only / no-card plan](CLOUDFLARE_GITHUB_ONLY_PLAN.md), not the superseded [external-storage proposal](ZERO_COST_DEPLOYMENT_PLAN.md). D1/private-receipt/GitHub-sign-in changes are proposed, not implemented or approved operational writes. No payment-method request. The22 checkboxes below remain unchecked; the obsolete Paymob setup task is now the requested late-product review task. A plan is not your testing or acceptance.

**Status:** Your testing comes before the formal audit, as you requested. Known implementation finishing and ordinary regression verification are separate from that audit. The formal audit is paused until you return and authorize it. Nothing below is approved or tested on your behalf. All your review items remain pending.

This is the single owner-facing list of22 pending checks. Technical progress lives in the [repository map](REPOSITORY_MAP.md) and [launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md). **You may review the completed catalogue/copy/style changes in the current-branch preview. No account setup is needed; checkout testing must wait for a separately configured review environment, not unfinished checkout source.** The historical Pages URL may show an older merged revision, not this branch.

**Implementation progress:** The mounted checkout/cart now has opt-in actual-catalogue synthetic proof. This is not deployed CSP or customer acceptance. Real customer entry/widget configuration, complete explicit application bindings, one-Worker packaging, native customer/staff integration and default-off repair now have local automated evidence (map§3.36–3.49). These are not only unmounted form/controller prototypes. The current static preview nevertheless does not run that application: checkout stays disabled and the public dashboard has no records. No public synthetic checkout or protected review identities have been provisioned. Passing local tests is not your acceptance or proof of real providers/cloud/PostgreSQL/device/accessibility/retention operation.

## Agreed deployed-test sequence

Finish preparation → explicitly approved deployment on free `workers.dev` hostnames → deployment smoke/security checks → your tests and notes → fixes/retests → formal audit only after your authorization → custom-domain launch at the end. No domain setup now. The [Workers staging runbook](CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md) records Repository secrets and one token. Routine safe read-only discovery is now authorized without repeated confirmation; big/risky changes (including deployment) still require explicit confirmation. No owner-accessible checkout/staff URL exists yet; the local catalogue below is optional early review, not the requested full deployed test.

## Start here — what you can test now

1. Use the current-branch catalogue preview, not a claim that the historical Pages publication contains this revision. On desktop and your phone, browse all seven current candidate products and their variants, quantity controls, search, wishlist, gallery/3D, themes and cart review. Check one-year warranty and bed-only assembly copy; shipping is an estimate until an authoritative checkout quote exists.
2. Check the intro/image loading, scrolling, keyboard focus, narrow layout/zoom and policy/contact wording. Report device/browser, exact steps, expected/actual result and synthetic-data-only screenshots.
3. Expect checkout to remain disabled and the public dashboard to have no orders. Do not send money or enter real customer details. Do not mark ordering, proof upload or protected staff checks passed from the static preview.
4. Return your findings. We fix them and retest before you authorize the formal audit. We will not automatically start audit partB or any other audit part while waiting.

## What must be ready before testing checkout and staff access

The source is packaged and locally exercised, but there is currently **no supplied owner-accessible checkout/staff test URL**. That is an environment/operational gate, not a successful test. A protected synthetic review environment requires a separate agreed setup and must use the existing real application and explicitly authorized infrastructure/identities, not fake auth or a public demo API. Its handoff must state exact revision/URLs, safe access process, enabled payment modes, synthetic fixtures, data reset/retention and limitations before requesting those tests. No connected provisioning is authorized here; no secrets belong in chat. Account setup/Paymob are not prerequisites for catalogue testing now.

Maintainers can reproduce existing offline integration evidence from the repository root with Node22 and locked dependencies: `npm ci --prefix archive-extras/backend`, then `npm run test:package-browser --prefix archive-extras/backend`. This is an automated local harness with test-only infrastructure/verification, not the owner's interactive review environment or live provider acceptance. The normal build uses Wrangler dry-run only; do not substitute a connected deploy command.

## 1. Website and checkout walkthrough — environment-dependent items remain pending

Use synthetic names, mobile numbers, addresses and proof images during review. Do not send real money for a code-only test. The checkout/staff steps below are for the separately authorized review environment, **not** the static preview.

- [ ] Browse products, select variants, change quantities and review the cart on desktop and your phone. Check images, names and prices against your intended catalogue.
- [ ] Check that shipping is EGP 1,000 once per order and that the server quote, cart review and final order total agree. Check the out-of-date-price/quote message and refresh flow.
- [ ] Place a COD order: enter customer details, submit once, see a clear order reference and “Order received” with payment due on delivery. Find the same order in the staff dashboard. Staff calling the customer and arranging fulfilment stays outside the website automation.
- [ ] Place an InstaPay order: see the correct amount, recipient instructions and exact transfer-note code; upload one valid proof. Find that order, code and proof in the staff dashboard. Uploading proof must show payment awaiting staff verification, never “paid.”
- [ ] Check missing/invalid fields, invalid/oversized images, expired upload and unavailable payment methods. Check expired, unavailable or interrupted security verification for both order and proof; it must block submission without losing the safe recovery rules. Messages must explain the next safe step without promising delivery times or payment success.
- [ ] Check slow/lost responses, repeated clicks, refresh, back/forward and stale quotes. There must be no accidental second order, repeat transfer instruction or automatic retry of a payment decision. Unknown outcomes must not claim success or failure without evidence. Check explicit same-intent recovery while valid, and switching to the payment app then returning to the original code/upload. Whole-document reload loses transient recovery details: the finished view must warn and direct support, never imply that starting another order or transfer is automatically safe.
- [ ] Review the final public wording: delivery, inspection, returns/issues, warranty, privacy, terms and phone-only contact. Existing approved policy claims stay unchanged; no additional delivery coverage/window, review deadline or legal/privacy promise is assumed approved.

## 2. Staff dashboard walkthrough — final acceptance pending

The protected workspace has synthetic automated browser evidence, not your acceptance. A protected synthetic review environment and identities must be supplied through the separately authorized setup above before these checks; none is claimed available now.

- [ ] With the intended staff access, find orders, open order details, search customers/history and check date-bounded analytics. An unapproved identity must not see the workspace, assets, proof or records.
- [ ] Check the InstaPay order's exact transfer code and expected amount against the collected-payment record. Proof alone is not verification. Confirm the payment check only after the external match; verify a visible checked/paid state and that order fulfilment status has not advanced automatically.
- [ ] Reject an unmatched proof with a reason and verify the resulting state. Try a stale review, repeated click and interrupted response: inspect the current authoritative result rather than applying another payment decision blindly.
- [ ] Walk the permitted order statuses and COD collection action. Confirm payment and order status remain separate. Customer calls, scheduling and fulfilment remain staff work; no unrequested automated calls or role/settings/product/inventory tools should appear.
- [ ] View a proof, leave the screen, switch tabs, refresh, disconnect and navigate back/forward. The old proof and private records must not reappear without an explicit authorized reload/reconnect. Actual bfcache restore still requires evidence; previous automated run observed no persisted restore.

## 3. Usability and presentation — catalogue now; protected application when available

- [ ] Use the website and dashboard using only the keyboard: labels, focus, errors, buttons, confirmation and cancel paths must be clear.
- [ ] Review on your actual phone and desktop/browser, including small screens, zoom, long names/addresses and image loading. Record device/browser and any unreadable or clipped content.
- [ ] Arrange a screen-reader/assistive-technology walkthrough if available: inputs, changing status messages, proof alternatives, errors and focus movement. Automated checks are not equivalent to this acceptance.
- [ ] Review final copy and appearance. Obsolete demo/local/preview-style product messaging must be removed after implementation; accurate technical development/security limitations must remain documented.

## 4. Decisions and setup — only at the appropriate launch stage

These are not prerequisites for continuing code-only work. Technical deployment checks remain our responsibility and must be demonstrated, not shifted to you by this list. Do not paste passwords, tokens, private keys or real customer/payment records into this file or chat.

- [ ] Approve the production catalogue/prices, final public policy/receipt wording, and operating contact/privacy/retention text. Unresolved legal/operating decisions will be explained in plain language when needed; no new policy is invented by implementation.
- [ ] Before real InstaPay use, approve recipient name/address/QR and rehearse finding the exact transfer code and amount in actual collected-payment records. Agree who reviews, review cadence and handling of unmatched/old payments. No review-time promise is implied now.
- [ ] Before real staff use, confirm the intended owner and two staff members, protected-access/offboarding policy and operational responsibilities through the approved secure configuration process.
- [ ] At the final launch stage, approve owner-controlled domains/accounts, database/private-proof retention and recovery, backup/restore and incident/support responsibilities after technical evidence is ready. No provisioning or live activation is authorized by “continue building.”
- [ ] At the end of core preparation/testing/audit, provide and approve the additional products, variants, prices and media. Review their catalogue/checkout changes after regression tests and the required audit delta, before final launch approval.
- [ ] After your tests and any fixes, authorize resuming the formal audit; review its plan, complete repository map and part-by-part results. Give separate explicit authorization before any operational launch.

## How to report a finding later

For each unchecked item you test, record **pass/fail**, the page/screen, browser/device and a short description. Screenshots should contain synthetic data only. A failure remains open until fixed and retested. Your final review does not replace security, browser, Cloudflare, database/storage or payment-provider verification.

Current finishing checkpoint (map§3.49): replaces the outdated chunk10–14 “bindings/package unfinished” notices. All22 checks remain unchecked. Known output-root build variance is addressed with official Wrangler minification and exact-dist/temp regression proof; this does not activate anything. Formal audit waits for your return/authorization. Paymob remains disabled and outside launch scope.
