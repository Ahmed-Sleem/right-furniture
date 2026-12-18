# RIGHT FURNITURE — Cloudflare Pages Staging Runbook

> **Historical static-only recipe.** Current application staging uses the [Workers staging runbook](CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md), Actions with Repository secrets, one token and routine safe reads authorized and confirmation before big/risky changes. Free workers.dev testing comes before owner notes/fixes/formal audit; custom domain only at final launch. Do not follow this Pages Git-integration recipe as the complete checkout/staff deployment.


**Status:** Guided owner action. No Cloudflare resource has been created by this repository.
**Checked:** 2026-11-29.
**Purpose:** Publish the current static storefront to a temporary `*.pages.dev` hostname for private staging review, without treating it as the production identity or activating any backend/payment/data flow.

## Safety boundary

After the owner specifically authorizes this P9 review step and performs the dashboard steps, this runbook governs only a static staging deployment. It does **not** authorize public writes, a database, storage, staff workspace, payment collection, Paymob/EasyKash/Kashier credentials, InstaPay recipient information, customer records, or card processing. Those remain blocked by the P0b evidence ledger and explicit launch authorization in [`backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md`](backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md).

Do not share passwords, one-time codes, recovery codes, payment account credentials, API keys, webhook/HMAC secrets, identification documents, bank information, or billing details in chat or repository files.

## 1. Secure the Cloudflare owner account first

1. Confirm the Cloudflare account email address is verified.
2. In **My Profile → Authentication**, add a phishing-resistant security key and/or authenticator-app authentication. Cloudflare supports both and recommends 2FA.
3. Save Cloudflare’s one-time backup codes in a password manager or another owner-controlled secure location; do not store them only on the phone used for the authenticator.
4. Confirm the owner can sign out and regain access with a planned recovery method before relying on the account for a domain or production service.
5. Keep the account owner separate from future staff access. Do not add the future staff members to the Cloudflare account merely to review this staging site.

Cloudflare’s official 2FA guidance notes that the email must be verified before enabling 2FA and documents backup-code handling: [Two-factor authentication](https://developers.cloudflare.com/fundamentals/user-profiles/2fa/).

## 2. Create a Git-integrated Pages project

Use **Git integration**, not Direct Upload. This repository already has a GitHub history and should retain an auditable, reviewable deploy path. Cloudflare documents that a Git-integrated project cannot later be converted into a Direct Upload project; starting with Git avoids that dead end.

1. In the Cloudflare dashboard, open **Workers & Pages**.
2. Select **Create application → Pages → Connect to Git**.
3. Select GitHub and authorize the **Cloudflare Workers and Pages** GitHub App.
   - Grant access to **only** `Ahmed-Sleem/right-furniture` where GitHub presents a repository-permission choice.
   - Do not grant a broader repository scope when a narrow selection is available.
4. Select `Ahmed-Sleem/right-furniture`, then select **Begin setup**.
5. Choose a deliberate project name such as `right-furniture-staging`.
   - Cloudflare derives the temporary public hostname from this name, for example `right-furniture-staging.pages.dev`.
   - Treat that address as temporary. Cloudflare’s Pages documentation says the provided `pages.dev` subdomain cannot be renamed; choosing a different name later generally means creating a new project.
6. Use the following build configuration. It mirrors the repository’s existing runtime-only publishing contract:

   | Field | Value |
   |---|---|
   | Production branch | `main` |
   | Framework preset | None / no framework |
   | Build command | `rm -rf _site && mkdir -p _site && cp -R runtime/. _site/` |
   | Build output directory | `_site` |
   | Root directory | repository root (leave blank unless the dashboard requires it) |
   | Environment variables | none |

   The command copies only `runtime/` to the Pages artifact. `archive-extras/` remains source/documentation material and must never be public.
7. Under **Builds / Branch control**, initially disable automatic preview deployments or restrict them to a deliberately selected review branch. The `main` deployment alone is enough for the temporary staging host. This reduces the number of public transient URLs.
8. Select **Save and Deploy**. Wait for the deployment to report success, then open the generated `*.pages.dev` URL.

Cloudflare’s official Git-integration setup is here: [Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/).

## 3. Keep the staging host out of public search and casual access

The repository already supplies the application-level staging controls:

- `runtime/index.html` and the `runtime/checkout.html` bridge have `noindex,nofollow,noarchive`;
- `runtime/robots.txt` permits crawling so compliant crawlers can see the page-level `noindex`; and
- `runtime/dashboard.html` remains `noindex,nofollow` and contains no records or connection.

These are not enough for a private review link. After the first Pages deploy:

1. Open the Pages project’s **Settings** and find its **Access** option (the exact label can vary with the Cloudflare dashboard).
2. Enable an Access policy for the project’s `*.pages.dev` production and preview hostnames.
3. Use an email one-time-passcode policy restricted to the owner’s own approved address for this temporary review period.
4. Test in a private/incognito browser: the staging URL should require the Access challenge before rendering the storefront.
5. Do not publish the temporary Pages link in social profiles, ads, Search Console, a sitemap, or customer communications.

If the Pages dashboard offers only a link to Zero Trust, create the Access application there and attach it to the exact Pages hostnames shown by the project. This is staging protection only; it is not the future staff workspace design.

## 4. Owner acceptance checks for the static staging release

Run these manually after a successful deploy. Record the result outside source code; never paste secrets or private account details into the repository.

| Check | Expected result |
|---|---|
| `/` | The collection, new policy hub, and footer policy links load. |
| Footer → Delivery / Returns / Warranty / Privacy / Terms | Each link lands on the matching policy article. |
| Returns policy | Inspection before acceptance; no change-of-mind/free-reason return; 14 days for repair/replacement/refund when there is damage or another issue. |
| Contact | Only the approved phone number `+20 1222290290` is published in the policy/support content; no policy email is shown. |
| `/robots.txt` | It returns the staging file; it does not contain a production sitemap. |
| `/` and `/checkout.html` page source | Each has the staging `noindex,nofollow,noarchive` meta tag and no production canonical URL. |
| `/#checkout` | It says checkout is unavailable; inputs are disabled; nothing is transmitted or saved. |
| `/dashboard.html` | It is a noindex zero-record shell; it does not expose staff/customer/order/payment data. |
| Browser network activity | No payment-provider, backend API, customer-data, or secret-bearing browser requests are present. |
| Mobile view | Footer/policy cards remain readable and policy anchors are reachable. |

## 5. What to do when a custom domain is purchased

Do **not** add the domain directly in DNS first. Add it in the Pages project first:

1. In **Workers & Pages → project → Custom domains**, choose **Set up a domain** and enter the intended hostname.
2. Follow the on-screen DNS instructions.
3. For an apex hostname such as `example.com`, Cloudflare requires the domain to be a zone in the same Cloudflare account and its nameservers to point to Cloudflare.
4. For a subdomain such as `www.example.com`, Cloudflare can ask for a CNAME to the Pages hostname; follow the generated target exactly.
5. Wait until the custom-domain row is active and HTTPS is working.
6. Only then complete the SEO production-domain checklist in [`SEO_READINESS_AND_LAUNCH_GUIDE.md`](SEO_READINESS_AND_LAUNCH_GUIDE.md): canonicals, sitemap, removal of staging `noindex`, Search Console, and redirect checks must all name the final host.
7. Decide how to handle the `pages.dev` host after production launch. Cloudflare documents using Access over Pages hosts or a redirect to the custom domain; do not leave competing indexable identities.

Official reference: [Cloudflare Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/).

## 6. Stop conditions

Stop and resolve the issue before proceeding if any of these occurs:

- Cloudflare asks for credentials or a code that someone wants to share through chat/source control.
- The generated site serves `archive-extras/` or any non-runtime material.
- The checkout, newsletter, custom-call dialog, or dashboard begins creating/saving/transmitting real information.
- A production canonical, sitemap, Open Graph URL, payment recipient, card option, or unreviewed policy claim appears on the staging host.
- The Access policy does not reliably challenge unauthenticated visitors.
- The branch/build configuration deploys a different source tree than the runtime-only artifact.

At that point, keep the staging release static and return to the repository/P0b checklist. Do not compensate by adding a secret, turning off safeguards, or enabling a real customer flow.

## 7. Research ledger

| Source, checked 2026-11-29 | Fact used in this runbook |
|---|---|
| [Cloudflare 2FA documentation](https://developers.cloudflare.com/fundamentals/user-profiles/2fa/) | Verified email precedes 2FA; Cloudflare offers app/security-key methods and backup codes. |
| [Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/) | Pages connects GitHub repositories, uses a production branch/build output, and generates a project hostname. |
| [Cloudflare GitHub integration](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/) | Cloudflare authorization and repository installation are separate; repository access can be narrowed. |
| [Cloudflare Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) | Add the hostname through Pages before DNS; apex-zone and subdomain-CNAME paths differ. |
| [Cloudflare Pages known issues](https://developers.cloudflare.com/pages/platform/known-issues/) | A Pages `*.pages.dev` subdomain is not renamed in place; Git integration and Direct Upload are separate project types. |

## 8. L6 chunk6 static asset preflight (no Cloudflare action)

Pages still copies only `runtime/` and requires no network font build. Before assembly run `python3 archive-extras/development/scripts/build_public_styles.py --check` (also enforced by central verification). Canonical public styles/registry/pinned font provenance live in `archive-extras/frontend/`; emitted digest CSS, unmodified WOFF2 and OFL licenses are already in runtime/assets. Preserve their relative URLs for project-subpath hosting; do not deploy the source directory or edit generated CSS. Google Fonts links/preconnect are removed from the public pages.

Real `npm run test:public-browser --prefix archive-extras/backend` verifies a static subpath at desktop/narrow/blocked-font sizes with local sheets/fonts, cart/policy/navigation, dashboard/bridge fallback and test-only `style-src-elem 'self'; font-src 'self'` enforcement probes. This is not a deployed/full CSP header: inline scripts/handlers/style attributes still require migration before strict script/full CSP; do not add unsafe-inline script exemptions or claim production enforcement. Checkout remains disabled and no API/provider/account has been activated. All22 owner checks pending; production/P0b gates and separate launch authorization remain unchanged.


## L6 chunk7 — external classic scripts (2026-11-29, current checkpoint)

Byte-exact storefront85621byte and bridge57byte bodies now live in canonical frontend/scripts and full-SHA256 runtime/assets/scripts. public-scripts.json owns order/baseline/hash and seven unchanged dependencies (six parser-loaded; Three stays lazy). The same offline build_public_styles.py command shares one emit/check/stale-removal loop for CSS/JS; no network/package/minification or module/defer/async migration. One shared test-only real-linked CSS/JS projection preserves semantic assertions; raw guards run first and backend no-API/no-mount tests include actual extracted script bytes. See frontend README/map§3.29 for research, maintenance and limits.

Real Chromium desktop/narrow/blocked-font static-subpath smoke exercises search, classic globals/handlers, product/add/cart/policy/navigation, explicit lazy3D and query-preserving bridge/Back plus JS-disabled fallback. Test-only script/style-element/font CSP blocks inline/foreign script and previous style/font probes; not deployed/full CSP. Handlers/style attributes remain unchanged and require extraction before full CSP; no unsafe-inline script exception. Checkout remains disabled; no API/default/provider/auth/SQL/dependency or operational capability activation. All22 owner checks pending; this is not customer/AT/device/native-picker/bfcache/provider acceptance or full L6 completion/deployment.

Next: handler/style-attribute extraction/full CSP, official provider bootstrap/config, storefront lifecycle mount/current-cart revision/CAS exact purchased-quantity write-back and complete synthetic customer COD/InstaPay browser flow. Unknown intent never authorizes replacement, accepted late receipts must not erase newer cart additions; COD calls/fulfilment and InstaPay exact-code+amount external verification remain staff responsibilities. Paymob last. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit after implementation.


## L6 chunk8 — native action delegation (2026-11-29, current checkpoint)

All28 static +18 generated onclick occurrences now use declarative data-rf-action attributes and one native bubbling dispatcher in canonical storefront.js. Explicit switch invokes only existing functions: exact integer/index/delta/category/policy/target guards, connected/enabled control checks, closest nested/Text target handling and current variant/cart state. Product/policy/wishlist retain their opener; links retain explicit preventDefault without stopping propagation. No eval/new Function/string handler interpreter, new dependency or per-render listener churn. Compiled function-property listeners remain valid under CSP. Existing offline asset build/projection reused; no handlers reconstructed by semantic tests. handler-extraction.json records reversible substitutions and the narrow timer correction; original chunk7 baseline metadata stays immutable, all other source/markup bytes proven unchanged.

Expanded real Chromium1280/390/fonts-blocked390 subpath smoke runs search-result/card/wishlist/category/variant/quantity/custom/cart/policy/buy-now/current cart-review Back/lazy3D and bridge with test-only script-src 'self'; script-src-attr 'none'; previous style-element/font rules remain. Inline script/foreign script/inline-handler probes are denied. This is not deployed/full CSP: four static attributes + six generated style-template sites/CSSOM cleanup/full policy remain next. No unsafe-inline/unsafe-hashes script allowance, runtime header or API/default/provider/auth/SQL/dependency change. Checkout remains disabled; buy-now reaches the existing non-submitting cart review only. All22 owner checks pending; no customer/AT/device/native-picker/bfcache/live-provider/Cloudflare acceptance.

The expanded smoke exposed a pre-existing closeO900ms callback hiding a rapidly reopened product. A single owned timer cancels on open and close, and clears after callback. Clock-controlled real-browser close→reopen→1000ms proves the old callback cannot hide the new product; removing cancellation fails. This synthetic timing test is not physical-device/bfcache acceptance. Browser policy focus waits use actual requestAnimationFrame-driven focus conditions, not lucky immediate checks/sleeps. Native bubbling keeps existing document listener ordering, default prevention and focus conventions; semantic assertions were updated only for declared storage/timer changes.

Next: style-attribute extraction/full CSP, official provider bootstrap/config, storefront route/lifecycle mounting and current-cart revision/CAS exact purchased-quantity reconciliation, then complete synthetic customer COD/InstaPay browser flows. Preserve unknown-intent/privacy/reload/accepted-transfer rules; late receipts cannot erase newer additions or authorize replacement. Staff COD calls/fulfilment and InstaPay external exact-code+amount/manual verification stay authoritative. Paymob last. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit follow implementation. Full L6/deployment/owner acceptance not claimed.


## L6 chunk9 — bed-only assembly copy and typed presentation/CSP candidate (2026-11-29, current checkpoint)

Owner correction complete: removed the third universal assembly footer feature, metadata promise, cart/review reassurance and universal PDP Assembly row. Warranty, premium natural wood, shipping/inspection/support remain unchanged; footer now has only two original features. Tool-free wording remains only in the original RIGHT BED description, with bed-only EN/AR search tags. Removed those tags from the other six products and removed the bed profile feature wording; product-tags JSON/JS remain synchronized. Active owner decisions/contract/checklist/SEO requirements now reflect this correction; historical snapshots remain untouched. Only product-details/tags dependencies intentionally changed, all other catalogue/media/vendor assets unchanged.

Next bounded public style slice completed: authored static style attrs moved to existing CSS; six generated style-template sites use crop/bar data and one typed CSSOM owner called by the seven existing renderer roots (room/grid/search/drawer/cart summary/dimensions/profile). Crop sources remain existing gallery/room data; known property names, bounded numeric/percentage values and safe fallbacks, never style-string parsing. Four cssText assignments replaced by class/direct properties; redundant inline60% split removed (canonical CSS and existing splitter retain it). Native CSSOM transforms/layout/3D remain allowed and serialize style attributes in live DOM; the ban is on authored attrs/string sinks, not all live DOM style state. Existing offline build/projection reused, no observer/framework/package/palette redesign or handler regression.

public-csp.json is the single local-static-candidate-not-deployed policy source, validated by offline builder and served only by the actual Chromium test fixture. Default none; strict self script/style, attr none, local fonts, img self/data/blob, connect self/blob for GLTF embedded textures, no worker/object/base/frame, self form-action. No unsafe-inline/unsafe-hashes/unsafe-eval. Strict static desktop1280/narrow390/fonts-blocked390 covers real crop roots/bars/intro class, multi-variant bed-only copy, non-bed details,2-feature footer, actual lazy3D model+embedded textures/cart/search/custom/policy/navigation/bridge. Inline style element/attribute/script/handler and foreign resource probes fail. not deployed/full CSP: no runtime _headers, Cloudflare account/configuration or provider activation; production provider allowlist/bootstrap and deployment remain separate gated work. Initial connect-src self denied blob embedded textures, so added blob only, not arbitrary remote hosts. Initial crop assertion expected fallback instead of actual gallery position; corrected to existing canonical gallery data, not a design change.

presentation-extraction.json records reversible declared edits against b85dc34. Identity-only helpers chain through prior handler/script/CSS baselines and are never semantic/browser transforms; old VM semantic tests execute the actual hydrator. All existing behavior/authority guards retained, only obsolete copy/storage expectations intentionally revised. Screenshots/logs/mutation artifacts outside Git; no measured speed/cache/CPU/heap/Cloudflare gain claimed.

Testing readiness: the owner may start reviewing completed catalogue/copy/style changes in the current-branch preview, NOT final COD/InstaPay checkout/payment acceptance. Checkout remains disabled. All22 owner checks pending in the one final checklist; no account setup or real money requested. Next official provider bootstrap/config, storefront lifecycle mount/current-cart revision/CAS exact purchased-quantity reconciliation, complete synthetic customer browser journeys and hosting/CSP/operations gates. Unknown intent/reload/privacy/accepted-transfer protections and staff COD/manual exact-code+amount InstaPay verification unchanged. Paymob last. Final obsolete product-copy cleanup/measured efficiency then full-project audit plan/map/part-by-part audit follow implementation.


## L6 chunk10 — one-year warranty and unmounted official bootstrap (2026-11-29, current checkpoint)

Owner correction: **1-year warranty** replaces the previous duration across active metadata/footer/policy/cart-review/drawer/PDP overrides+fallback. All eight product-details entries match; active SEO/launch/owner policy requirements updated. Shipping EGP1,000, inspection,14-day issue support, materials, bed-only assembly and other terms unchanged. Historical snapshots/provenance remain immutable, not active website copy. Warranty-only reversible delta chains before chunk9 identity; semantic/browser tests execute current bytes. Recursive runtime/canonical text scan catches obsolete English numeric/plural/spelled-out/Unicode-hyphen and Arabic claims; executed product/default/fallback and real1280/390/font-blocked390 metadata/footer/dialog/cart/review/product checks retained.

`backend/src/checkout/bootstrap.ts` now prepares the existing operation-aware verification adapter only after explicit enabled:true public config, exact current HTTPS origin, existing shared sitekey/action validation, one fixed official async/defer explicit-render script and native load+provider ready. One document WeakMap owns script/promise and bounds loading to15seconds. Concurrent waiters share load; caller abort cannot cancel another caller. Unknown existing provider script/global, timeout/error/malformed API/readiness, pagehide or changed origin/global fail closed with redacted errors; late events cannot revive terminal failure (reload required). No automatic retry, widget/form mount, token cache/storage, provider bypass, account configuration, secret, new dependency or backend authority/default change. Shared config validator reused by direct adapter and bootstrap; existing view/controller remain lifecycle/privacy authority. Native-event JSDOM and API-compatible fake tests are not live-provider/browser-network/CSP/account acceptance.

Local-static CSP candidate remains unchanged/self-only and test-fixture-only; future provider script/frame allowlist and deployed policy require the owning hosting step. No Cloudflare/Pages deployment or complete L6 claim. Owner may review one-year warranty/catalogue/copy/styles in the branch preview; checkout remains disabled/unmounted and all22 final owner checks pending. Next storefront route/lifecycle mounting, current-cart revision/CAS exact purchased-quantity reconciliation and complete synthetic customer COD/InstaPay/browser/operational proof. Unknown intent never authorizes replacement; late receipts cannot erase newer additions. COD staff calls/fulfilment and InstaPay external exact-code+amount/manual verification stay authoritative. Paymob last; obsolete-copy cleanup/measured optimization then full audit plan/map/part-by-part audit after implementation.


## L6 chunk11 — revisioned cart reconciliation and opt-in route/native customer proof (2026-11-29, current checkpoint)

`checkout/cart-reconciliation.ts` owns cart-only memory revisions/incarnations/removal history and bounded then-current CAS. Captured purchase debit removes only surviving original units; new additions, remove→readd and decrease→add survive. One-shot acceptance, conflict exhaustion/invalid metadata keep cart with explicit manual-review notice. Existing P5 identity validators and view/controller receipt authority reused; no price, catalogue migration, token/PII storage or cross-tab localStorage-CAS claim. Controller accepted-order hook fires only after method/reference/amount validation; callback failure cannot negate a valid receipt, and teardown reentrancy cannot revive it. Proof acceptance cannot debit twice.

`checkout/session.ts` is an explicit opt-in route owner using existing CheckoutView and official bootstrap default. One document intention; pending preparation aborts on exit/hide/pagehide; late resolution cannot mount. Route re-entry/reload/history return cannot silently create a replacement order; native forms and detached inputs scrub on exit. Existing original-transfer app-switch pause/resume stays intact. No default/runtime activation: actual catalogue cart/entry migration, persistent multi-tab locking, public theme/feature configuration and one-Worker packaging remain unfinished. The ordinary catalogue preview still has disabled checkout. All22 owner checks pending; only completed catalogue/copy/styles may be reviewed there, warranty1year/bed-only assembly unchanged. Paymob last.

Central now includes `npm run test:checkout-browser`: real Chromium/native HTTPS/form validity/keyboard/file picker/Fetch→same composed synthetic server/PGlite/private-store authority. Shared L5 TLS/socket/browser fixture reused through an optional synthetic customer shell; no URL/Origin/fetch/DOM/CSP mock, no public provider bypass. Desktop1280/narrow390 COD slow commit preserves added cart units; lost COD reply uses original recovery with one persisted order; native InstaPay file/lost proof recovery does one private put and remains awaiting manual check; invalid image/stale quote/re-entry/reload fail closed. This is not actual catalogue/theme integration, real Turnstile/Cloudflare/account/device/AT/bfcache acceptance. Headless tab-front probe kept both documents visible, so app-switch visibility remains synthetic lifecycle evidence, not claimed native/physical proof.

Remaining sequence: adopt the one revisioned cart through actual catalogue/persistence entry with tested cross-tab authority, native public lifecycle/theme/feature config and full integrated customer/staff journey; L8 one-Worker static/API/header/CSP/cache/asset-budget/emulation package; L9 obsolete-copy cleanup/measured optimization/security/accessibility/operational scripts and final audit plan/map/part-by-part audit. L7 cards stay last/disabled without current merchant documentation/fixtures; no speculative Paymob HTTP contract. L10/P0b hosts/accounts/recipient/code-search/rate/widget/staff/backup/operating decisions,22 owner/device/AT acceptances and explicit deployment authorization cannot be completed by code or this broad continuation instruction. No accounts/secrets/real money requested now. Unknown intent never permits replacement; accepted late receipts cannot erase newer additions; COD calls/fulfilment and InstaPay external exact-code+amount/manual verification remain staff authority.


## L6 chunk12 — native persistent cart prerequisite (2026-11-29)

The opt-in persistent cart uses one Web Locks writer, re-reading validated cart-only storage for each relative mutation and accepted-purchase debit. Existing revision/removal/reconciliation rules are reused; no new service, package or payment authority. Two native same-origin tabs now exercise concurrent additions, held-lock timeout, late COD debit, stale quote and reload support. Async cart failure cannot delay/erase the known order receipt or reset proof controls. No public activation: the actual catalogue entry/legacy migration/theme/feature config and Worker package are still unfinished; the static preview is unchanged. See repository map§3.34 for source, research and evidence.

Owner tasks at the end, as requested: no accounts, credentials, payments or owner acceptance are needed for this code prerequisite. Keep the application simple; continue the remaining catalogue/checkout integration, packaging, cleanup and final audit before owner review/operational gates. All22 owner checks remain pending; 1-year warranty and bed-only assembly remain unchanged. Paymob last and disabled.


## L6 chunk13 — actual catalogue opt-in handoff (2026-11-29)

The actual catalogue now has an explicit opt-in handoff to the persistent cart and existing checkout session/form. One classic resolver migrates legacy identities only once under the existing native lock; a synchronous claim stops all legacy writes before async preparation. Product/grid/drawer/summary actions pass stable identity-relative deltas; local writes, other-tab storage notifications and accepted receipt bookkeeping refresh the same UI. Unknown stable IDs/corrupt state fail closed. Pending route exit/pagehide and teardown cannot revive checkout or the old writer. Enabled COD/InstaPay methods are explicitly validated and snapshotted; card remains absent. Small scoped styles reuse the current theme. Historical script/style/warranty identities remain reversible and semantic/browser tests use the actual emitted bytes.

No public activation: this mount is uncalled in runtime/default adapters. Native HTTPS Chromium proof uses the actual catalogue/assets plus a test-only mount/verification port, real fetch/Web Locks/storage and the composed synthetic backend/private store. COD preserves a second tab's late additions; mobile InstaPay variant/quantity, proof loss/original recovery/manual-pending, migration failure, route/reload and enabled-only methods are exercised. This is not live widget, Cloudflare, physical-device/AT/bfcache or owner acceptance. Production feature/widget configuration, one-Worker packaging/headers/CSP/budget/emulation, full customer/staff integration, cleanup/measured optimization and final audit remain unfinished. See map§3.35 for exact evidence; full restored regression/publication are recorded there when verified.

Owner tasks at the end, as requested; no account setup, payment or unfinished-checkout review requested now. All22 owner checks remain pending. Preserve1-year warranty, bed-only assembly, EGP1000 shipping,14day issue support and phone-only contact. Unknown intent never authorizes replacement; staff alone verifies external InstaPay code+amount and controls COD collection/fulfilment. Paymob last and disabled.


## L6 chunk14 — real launch browser entry (2026-11-29)

Launch preparation, not a demo: the real deferred checkout entry now reads strictly validated public metadata and uses the existing cart/session/form and official verification loader. No test mounting script, token, clock, transport or provider bypass is configurable in the product entry. One shared validator owns enabled methods/exact-origin bootstrap config; the build emits one hashed/licensed/budgeted public script into ignored backend/dist. Bounded real-recipient display is separated from the synthetic backend's test-domain restriction; no default recipient or payment-success shortcut is supplied. Native COD/InstaPay tests use this actual artifact and intercept only the provider script response, not application fetch/storage/HTML/locks. See repository map§3.36 for design, source and verification evidence.

No public activation: legacy Pages/default Worker are unchanged. GAP-LAUNCH-BINDINGS remains open for real server feature/recipient/widget/Access/database/storage configuration; GAP-LAUNCH-PACKAGE remains open for the one-Worker static/API/header/CSP/budget/emulation package. Full integrated customer/staff acceptance, obsolete/demo-copy cleanup, measured optimization and final audit also remain unfinished. These must be completed for launch, not left as demo substitutes. Owner tasks at the end; All22 owner checks remain pending. Keep the simple agreed scope and approved1-year warranty/bed-only assembly/EGP1000/14day/phone-only policies. Paymob last and disabled.


L8 chunk20 adds actual packaged native browser/SQL/authenticated staff rehearsal, still local/test-only. Pages continues publishing only runtime/ and stays catalogue/cart-review, not transactional. See backend/WORKER_PACKAGE.md/map§3.42 for the exact unchanged workerd/TCP PGlite/synthetic-provider boundary and required next safe same-Worker reconciliation implementation. No account/configuration/deployment/operational acceptance is authorized by these tests; all22 owner checks remain end-only and Paymob disabled.
