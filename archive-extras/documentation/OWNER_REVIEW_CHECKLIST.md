# Your final test and review checklist

**Status:** Pending your review after implementation. You asked us to continue building now and collect your checks here for the end. Nothing below is marked approved or tested on your behalf.

This is the single owner-facing list. Technical progress and evidence live in the [repository map](REPOSITORY_MAP.md) and [launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md). We will update this file as features are finished. **You may review the completed catalogue/copy/style changes in the current-branch preview. No account setup is needed; checkout testing must wait for its completed implementation.**

**Implementation progress:** receipt messages, native transport/controller and the unmounted native form/cart handoff and operation-aware verification adapter have synthetic test coverage. Public styles, self-hosted fonts, external classic scripts and native action delegation also have static desktop/narrow/fallback browser evidence, not deployed CSP or customer acceptance. The mounted checkout/cart now has opt-in actual-catalogue synthetic proof; production configuration/widget/Worker packaging and final customer acceptance are not finished. This is not a request to test an incomplete checkout. Universal assembly marketing is removed; the bed-specific description remains. All your review items remain pending.

## 1. Website and checkout walkthrough — after implementation

Use synthetic names, mobile numbers, addresses and proof images during review. Do not send real money for a code-only test. A testable checkout URL and exact walkthrough will be supplied when that implementation is complete; the current static cart is not the completed checkout.

- [ ] Browse products, select variants, change quantities and review the cart on desktop and your phone. Check images, names and prices against your intended catalogue.
- [ ] Check that shipping is EGP 1,000 once per order and that the server quote, cart review and final order total agree. Check the out-of-date-price/quote message and refresh flow.
- [ ] Place a COD order: enter customer details, submit once, see a clear order reference and “Order received” with payment due on delivery. Find the same order in the staff dashboard. Staff calling the customer and arranging fulfilment stays outside the website automation.
- [ ] Place an InstaPay order: see the correct amount, recipient instructions and exact transfer-note code; upload one valid proof. Find that order, code and proof in the staff dashboard. Uploading proof must show payment awaiting staff verification, never “paid.”
- [ ] Check missing/invalid fields, invalid/oversized images, expired upload and unavailable payment methods. Check expired, unavailable or interrupted security verification for both order and proof; it must block submission without losing the safe recovery rules. Messages must explain the next safe step without promising delivery times or payment success.
- [ ] Check slow/lost responses, repeated clicks, refresh, back/forward and stale quotes. There must be no accidental second order, repeat transfer instruction or automatic retry of a payment decision. Unknown outcomes must not claim success or failure without evidence. Check explicit same-intent recovery while valid, and switching to the payment app then returning to the original code/upload. Whole-document reload loses transient recovery details: the finished view must warn and direct support, never imply that starting another order or transfer is automatically safe.
- [ ] Review the final public wording: delivery, inspection, returns/issues, warranty, privacy, terms and phone-only contact. Existing approved policy claims stay unchanged; no additional delivery coverage/window, review deadline or legal/privacy promise is assumed approved.

## 2. Staff dashboard walkthrough — final acceptance pending

The protected workspace has synthetic automated browser evidence, not your acceptance. We will supply a protected synthetic review environment and identities without enabling public staff data or payments.

- [ ] With the intended staff access, find orders, open order details, search customers/history and check date-bounded analytics. An unapproved identity must not see the workspace, assets, proof or records.
- [ ] Check the InstaPay order's exact transfer code and expected amount against the collected-payment record. Proof alone is not verification. Confirm the payment check only after the external match; verify a visible checked/paid state and that order fulfilment status has not advanced automatically.
- [ ] Reject an unmatched proof with a reason and verify the resulting state. Try a stale review, repeated click and interrupted response: inspect the current authoritative result rather than applying another payment decision blindly.
- [ ] Walk the permitted order statuses and COD collection action. Confirm payment and order status remain separate. Customer calls, scheduling and fulfilment remain staff work; no unrequested automated calls or role/settings/product/inventory tools should appear.
- [ ] View a proof, leave the screen, switch tabs, refresh, disconnect and navigate back/forward. The old proof and private records must not reappear without an explicit authorized reload/reconnect. Actual bfcache restore still requires evidence; previous automated run observed no persisted restore.

## 3. Usability and presentation — after implementation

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
- [ ] Paymob comes last: provide onboarding/configuration through secure setup only when the card-integration stage is ready. Card remains hidden/unavailable until its own verified gates pass.
- [ ] After implementation, review the full-project audit plan and complete repository map, then the part-by-part audit results. Give separate explicit authorization before any operational launch.

## How to report a finding later

For each unchecked item you test, record **pass/fail**, the page/screen, browser/device and a short description. Screenshots should contain synthetic data only. A failure remains open until fixed and retested. Your final review does not replace security, browser, Cloudflare, database/storage or payment-provider verification.

Current chunk10: please review the **1-year warranty** consistently in catalogue/footer/product/cart/policy copy. The official-script loader is local/unmounted preparation only; checkout testing must wait for lifecycle mounting, current-cart revision/CAS and complete customer-browser proof. All22 final owner checks remain pending.

Current chunk11: opt-in route/cart reconciliation now has native synthetic customer-browser evidence, but it is not wired into the catalogue preview. Public entry/theme/persistent multi-tab cart/Worker package and final acceptance remain; this is not a request to test unfinished checkout. All22 checks remain pending.

Current chunk12: owner review/account/operational tasks stay at the end, as requested. Native two-tab persistent cart proof is a code prerequisite, not actual catalogue checkout activation; please do not test checkout or send money yet. All22 items above remain pending. Keep the one simple application; no new owner tasks added.

Current chunk13: actual catalogue migration, cart controls, route/form/theme, desktop COD and mobile InstaPay now have opt-in native synthetic evidence. The public preview still does not call that mount. Please wait for the completed review environment; official widget/feature/Worker packaging and final audit remain, and all22 owner tasks stay at the end and unchecked.

Current chunk14: preparing for launch within the existing simple e-commerce scope, not a demo. A real browser entry now replaces test-only startup; server bindings, Worker packaging and cleanup/audit must still be finished before review/launch. No new owner task or approval checkbox added; all22 tasks remain at the end and unchecked.
