# RIGHT FURNITURE — Egyptian Payment Provider Comparison and Decision Record

**Decision status:** comparison requested; no provider selected and no merchant account created.
**Checked:** 2026-11-29.
**Scope:** cards/wallets/payment links only. COD and manual InstaPay workflows are separate operational decisions and are not activated by this document.

## 1. Non-negotiable launch boundary

A payment account is not a shortcut around the launch controls. The static staging storefront must not create orders, take card details, collect transfer proofs, or send customer details to any provider.

Before a real payment path is enabled, the owner must complete the P0b evidence for the chosen provider: owner-controlled merchant account/billing/recovery/MFA, verified business onboarding, test and live environment separation, final hostnames, server-side payment creation, signed server-to-server notification verification, inquiry/recovery for ambiguous payments, reconciliation/refund/support procedures, database/backup evidence, abuse controls, and explicit launch authorization.

Never share a merchant password, API key, secret, webhook/HMAC key, OTP, card data, bank information, ID document, tax information, or account-recovery code in chat, source code, commits, browser code, or static files.

## 2. The decision criteria for RIGHT FURNITURE

The first live integration should satisfy all of the following:

1. **Egypt fit:** supports the payment methods the merchant is actually approved to show in Egypt, settled and contracted under terms the owner accepts.
2. **Hosted checkout:** keeps card-entry screens off RIGHT FURNITURE infrastructure. The browser should receive only a provider-hosted continuation URL after the server has created a bounded payment attempt.
3. **Test/live separation:** independent test and live credentials/integration configuration, with a verified test transaction before a controlled live rehearsal.
4. **Authoritative server notification:** a documented, signed server-to-server notification/webhook plus a documented status inquiry/recovery route. A customer redirect, browser state, screenshot, or staff action must never mark a card payment paid.
5. **Operational clarity:** public merchant onboarding requirements, settlement/fee quote, refund/void/dispute path, support escalation, and a business recovery path the owner can actually maintain.
6. **Low integration divergence:** the existing code-only P7 contracts were written for a hosted Paymob path. A different provider is possible, but requires a provider-specific design, tests, callback verifier, recovery runbook, and new owner approval rather than a renamed Paymob integration.

Price, approved payment methods, underwriting turnaround, settlement timing, limits, and required business documents are commercial, merchant-specific facts. Ask each provider for a written current quote; do not rely on marketing pages or another merchant’s rate.

## 3. Current shortlist

| Provider | Officially published path relevant to this site | Strength for RIGHT FURNITURE | Important gap / cost of choosing it | Current assessment |
|---|---|---|---|---|
| **Paymob** | Official documentation describes Payment Links, Hosted Checkout/Unified Checkout, plugins, embedded options, test/live credentials, integration IDs, webhooks and redirects. It says hosted checkout is a PCI-oriented redirect flow and merchant verification/dashboard access are prerequisites. | Best fit with the existing P7 code-only contract and the requested custom-site future architecture. Hosted checkout avoids a storefront card form. Its current docs explicitly discuss a server notification URL and redirect URL, plus transaction inquiry. | Merchant onboarding and payment-method enablement are still required. The existing P7 fixtures must be revalidated against the merchant’s current Egypt account/documentation; no card path can be turned on from a static site. | **Recommended technical default once the owner wants to proceed:** Paymob Hosted/Unified Checkout, but only after commercial comparison and P0b evidence. |
| **Kashier** | Official developer documentation describes a test/live payment-session API that returns a hosted checkout URL, server-to-server notifications, signature verification, test/live keys, payment links, and a live-mode checklist. | Strong documented alternative for a custom site. The hosted payment-session model, test environment, notification path, and inquiry/verification materials are clear enough to evaluate. | It is a **new provider integration**, not a configuration switch. The project would need a new provider contract/callback/recovery implementation and tests, including its own privacy/operations review. Its docs show some checkout fields that need reconciliation with the eventual business data-minimization policy. | **Recommended commercial/technical comparison alternative:** get a written quote and onboarding list beside Paymob before choosing. |
| **EasyKash** | Its public Egypt site promotes payment links, cards, Fawry, mobile wallets, Meeza, valU, individual/company signup, and API integration. | Potentially simple for social/manual payment-link use and appears locally focused. | In the public material reviewed, the specific hosted-checkout server flow, signed callback canonicalization, replay defense, inquiry/recovery procedure, live/test separation, and merchant-specific operational contract were not sufficient to safely freeze a production integration. | **Do not select for direct site integration yet.** Ask EasyKash to provide current official developer and merchant evidence for every open control below. |
| **Fawry Accept** | Fawry’s official business site describes online checkout, plugins, payment links, cards/wallets/installments/COD options, reporting, and onboarding. | Established Egypt-focused option worth a commercial quote if its methods/settlement terms are materially better for the furniture business. | The reviewed public material was not enough to map a full custom hosted-checkout webhook/recovery contract into the existing code without further merchant documentation. | **Commercial alternative, not the first technical recommendation.** Compare only if its business terms or accepted payment methods are compelling. |

## 4. Recommendation today

The simplest **safe** path is not to open an EasyKash account immediately and not to connect any payment provider to the temporary site.

1. Keep the temporary Cloudflare Pages release static and non-transactional.
2. Obtain comparable onboarding/fee/settlement/callback answers from **Paymob and Kashier**.
3. If their commercial terms are acceptable, choose **Paymob Hosted/Unified Checkout** as the default because it is already the provider modeled in the repository’s P7 contract. This minimizes new security design and testing work.
4. Keep cards disabled until the chosen merchant account is approved, test/live evidence is documented, P0b is complete, and a server-side callback/recovery rehearsal passes.
5. Consider EasyKash only if it supplies the missing official integration/recovery evidence and has a clear commercial advantage that justifies building a new provider path.

This is a technical-risk recommendation, not legal, banking, tax, or financial advice. The merchant agreement, fees, settlement schedule, reserves, refund/dispute obligations, permitted products, and documentation requirements must be reviewed by the owner before signing up.

## 5. Provider questionnaire to send before creating an account

Send the same questions to Paymob and Kashier first. Keep their replies and documents in an owner-controlled private place, not the repository.

1. Are you currently onboarding an Egypt-based furniture merchant selling through a custom website? Which exact documents and business verification items are required?
2. Which payments can you enable for this merchant in Egypt at launch: Visa, Mastercard, Meeza, mobile wallets, InstaPay, Fawry/kiosk, installments? Which are not available by default?
3. What are the exact per-method fees, VAT treatment, setup/monthly/minimum fees, reserves/holds, chargeback/dispute fees, and settlement timetable?
4. Is a hosted redirect checkout available for a custom website? Please send the current test and live documentation.
5. How are payment events authenticated server-to-server? Provide the current notification/webhook signing, fields/canonicalization, retry, replay, timestamp, and acknowledgement rules.
6. What is the documented inquiry/recovery route after a create timeout, a customer redirect with no notification, or a duplicate notification?
7. Which test credentials/integration IDs are available, and how is live mode activated? How are test and live keys/integration IDs separated?
8. Which hosted-return and notification URLs must be registered, and can they be changed safely during staging-to-production migration?
9. What is the current refund/void/reversal/dispute process, authority model, fee impact, and time limit?
10. What settlement bank-account ownership, account recovery, MFA, dashboard roles, audit logs, and offboarding controls are available?
11. What support channel and escalation process applies to payment incidents? Is it available in the operating hours/language the business needs?
12. Can the provider confirm in writing that the intended payment methods, integration style, and account type will be available after onboarding?

For EasyKash, add these non-optional technical questions: provide the official current hosted-checkout creation endpoint/response, callback signature and canonicalization specification, callback retry/replay semantics, inquiry endpoint/recovery flow, test/live environment documentation, and refund/void behavior. Without all of those, do not build or enable a direct integration.

## 6. What account creation will look like after provider selection

When the owner explicitly chooses a provider, the guided sequence should be:

1. Secure the owner account with unique credentials, MFA, and owner-controlled recovery. Do this privately.
2. Complete the provider’s business onboarding in the provider dashboard; submit documentation only to the provider’s own secured upload path.
3. Save only non-secret evidence in the P0b ledger: account owner/date, onboarding state, test/live mode state, enabled methods, recovery confirmation, and reference to privately stored evidence. Never record raw credentials or documents.
4. Obtain a test account/configuration. Do **not** put keys in client-side code, `runtime/`, Git history, or chat.
5. Recheck current official docs against the provider account. Update the backend provider contract and tests before mounting any route.
6. Configure final controlled staging/production callback and return hosts only after host/domain/Access/database/P0b decisions are approved.
7. Run sandbox success, failure, cancel, redirect-without-callback, callback replay, wrong-signature, wrong-amount/currency, and ambiguous-create recovery rehearsals.
8. Run one controlled live end-to-end test and the provider-approved refund/reversal/reconciliation path only after the owner’s explicit launch authorization.

## 7. Sources checked 2026-11-29

| Provider / source | Fact used in this comparison |
|---|---|
| [Paymob getting-started overview](https://developers.paymob.com/paymob-docs/getting-started/overview) | Paymob describes payment links, hosted checkout, embedded options, merchant verification/dashboard prerequisites, test/live configuration, integration IDs, a webhook endpoint, and redirect URLs. |
| [Paymob FAQ](https://developers.paymob.com/paymob-docs/need-help/faqs) | Paymob describes a server-to-server transaction-processed callback, a browser redirect callback, and status inquiry; its docs recommend Unified Checkout for new merchants. |
| [Paymob onboarding planner](https://wizard.paymob.com/) | The official planner distinguishes payment links from custom-web Unified Checkout and says selections do not activate a merchant account by themselves. |
| [EasyKash public site](https://www.easykash.net/) | EasyKash publicly markets payment links, cards, Fawry, wallets, Meeza, valU, individual/company signup, and API integration; it did not provide enough reviewed callback/recovery detail to select a direct integration. |
| [Kashier developer documentation](https://developers.kashier.io/docs) | Kashier documents hosted checkout/payment sessions, webhooks, test/live environments, payment links, and plugins. |
| [Kashier payment sessions](https://developers.kashier.io/docs/accept-payments/payment-sessions) | Kashier documents a hosted session URL and explicitly warns that browser success must be confirmed server-side through notifications or verification. |
| [Kashier go-live guide](https://developers.kashier.io/docs/get-started/going-live) | Kashier documents separate test/live keys, method configuration, live webhooks, signature verification, and end-to-end/reconciliation checks. |
| [Fawry Accept online checkout](https://www.fawry.com/business/acceptance/online-checkout/) | Fawry describes online checkout, plugins, payment methods, reporting, support, and onboarding, but more merchant/developer detail is needed before a custom integration decision. |
