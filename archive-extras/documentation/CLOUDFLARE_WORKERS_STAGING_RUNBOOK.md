# Cloudflare application staging — free hostname, Actions, explicit approval

## Current authority and sequence

This is the **current application staging runbook**, not the older static Pages recipe. The owner has a domain but defers custom-domain/DNS setup to the **final launch**. Use Cloudflare-provided `workers.dev` hostnames for pre-launch testing. Do not deploy only the static catalogue and call that working checkout/staff staging.

**Finish preparation → owner-approved credentialed setup/deploy → deployment smoke/security checks → owner tests and notes → fixes and retests → owner-authorized formal audit → approved custom-domain launch.** The formal audit stays paused. Ordinary implementation regression and deployment safety checks are not that audit. No next audit phase starts while waiting for the owner's tests.

All22 owner checks remain pending in [the single checklist](OWNER_REVIEW_CHECKLIST.md). Catalogue-only review is available locally now; an owner-accessible protected checkout/staff environment has NOT been deployed.

## Credentials and confirmation — binding owner decision

- Use **one user API token**, named `right-furniture-github`; no split provisioning/deploy token requirement.
- Store `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as GitHub **Repository secrets**, NOT Environment secrets. Do not ask the owner to move them to Environment secrets. The existing GitHub Pages environment is unrelated and stays unchanged.
- Owner settings page confirms both names. Read-only run49190531086 confirms some token reads work via a singleton candidate, but the stored account ID is invalid and R2/Access reads return403; intended-account approval and those access checks remain open. GitHub secret-name-list403 was a separate integration limit. Never retrieve, print, commit, screenshot or request secret values in chat/sandbox/source/logs.
- **Latest consent supersedes the old ask-before-every-use rule:** Routine safe read-only Cloudflare discovery is authorized without repeated confirmation. Big/risky changes still require explicit owner confirmation: deployment/upload, resource provisioning/deletion, database migrations, DNS/routing, Access/security-policy changes, secret rotation, paid plans/billing and live activation.
- Read-only calls/runs/retries do not need repeated questions under that authorization. Keep them narrowly scoped and bounded; do not automatically retry an unknown write/deploy/provisioning result. Explain target/revision/exposure/cost and obtain fresh confirmation before any big/risky operation. Adding secrets or running discovery is not deployment authorization.
- The existing `backend-foundation.yml` now has an opt-in **manual read-only job**, not a deployment job. Push/PR checks never receive Cloudflare credentials. The dispatch must supply `cloudflare_read_only:true` and `expected_sha` equal to the reviewed40-character event commit. Checkout is pinned to that SHA with Git credentials not persisted; pinned checkout/setup actions run before secret injection, and no project dependencies are installed in this job. Preflight checks the revision before the last step receives the two Repository secrets. No Environment secrets or `secrets: inherit`.
- The real Node22 built-in-fetch script normally makes exactly five fixed HTTPS GET requests: Workers subdomain, Worker metadata list, first-page R2 bucket metadata, first-page Hyperdrive configs and Access organization. No POST/PUT/PATCH/DELETE, redirects, retries, arbitrary URL/command, object/record/database access, deployment or secret inventory. Per request8s/256KiB/strict UTF8+JSON bounds; only fixed status/configured booleans/observed-page counts go to logs/job summary. No raw provider error/body, account/subdomain/team/resource identity, origin/connection values or staff/customer data is output.
- The first-page aggregate result is intentionally NOT a complete inventory, absence proof, Neon connection check, permission audit, deployment or security acceptance. Partial endpoint failures remain visible. Zero successful endpoint reads fails the job. Malformed/absent token or stale/missing expected SHA fails before network without values. For malformed/absent account ID only, chunk31 permits one fixed bounded account-list GET and complete-singleton transient read-only candidate (see latest section); otherwise configuration stays refused. The summary does not establish every token scope or that a service is enabled/free.
- Current tests seal the exact reviewed credentialed-job block and reject secret references elsewhere; current Pages stays token-free. This structural regression boundary does not enforce human consent against a malicious maintainer/workflow or replace supply-chain review. No deploy workflow is added until host mapping/database/Access prerequisites are resolved.

### Run the authorized read-only discovery

First publish the reviewed branch and confirm ordinary CI succeeded for that exact commit. Dispatch the existing workflow with `ref` set to the current branch and `inputs:{cloudflare_read_only:true,expected_sha:<exact reviewed HEAD>}`. This is already authorized safe discovery, not a new approval request. Verify the resulting run's commit/event and inspect only the sanitized metadata summary. The workflow already exists on the default branch; no merge/new branch is needed just to dispatch this branch's reviewed implementation. If the GitHub integration denies dispatch, report that blocker and ask for the narrow GitHub access repair or owner manual dispatch; do not extract secrets, silently merge or escalate permissions. Record actual result and limitations before choosing next work.

## Free hostname does not mean a free complete backend

Cloudflare documents the normal hostname as `<worker-name>.<account-subdomain>.workers.dev`. No owned domain or zone/DNS change is required for that URL. It is publicly reachable when enabled; `noindex` is not access control. Establish Access protection before exposing any usable application and verify unauthorized visitors are denied. Keep live customers and real transfers out of staging; only agreed synthetic records/images and visibly non-payable transfer instructions are permitted. Do not bypass Siteverify, accept dummy production keys or add fake staff authentication.

Keep **Workers + PostgreSQL/Hyperdrive + private R2**, the existing real package and strict constructor. Pages/D1 permissions do not authorize an architecture/database migration. “Free” here refers to the supplied hostname: database, R2, Workers limits, Access seats, Turnstile and billing/plan requirements must be checked against this account before any billable operation. Do not enable paid plans/overages without approval.

## Required host-mapping proof before executable deployment

The real application requires distinct exact `RF_PUBLIC_HOST` and `RF_ADMIN_HOST`; requests also enforce exact HTTPS URL/Host, signed Access issuer/audience/JWKS, three approved staff identities and CSRF. Do not weaken those rules, combine both roles on one origin, add wildcard hosts or expose the public dashboard shell as staff software.

**GAP-STAGING-HOST-MAPPING — OPEN:** determine how both hosts reach the same intended staging application without an unapproved topology change. Official options studied:

| Candidate | Important constraint |
|---|---|
| Normal workers.dev host plus a stable aliased Version URL of the same staging Worker | Candidate only. Requires explicit Version URLs/alias creation and exact version/binding synchronization. Aliases share that version's configured resources; they are NOT isolated environments. Normal tail/Workers Logs/Logpush are unavailable for Version URLs. Verify hostname-based Access, admin AUD and rejection of arbitrary/old version hosts before adoption. |
| Two separately named Workers running the same package | Supplies two normal workers.dev names, but changes the one-Worker deployment topology. Do not silently adopt it; explain/approve and prove routing/config consistency first. |

Do not claim cloud compatibility from local hostname syntax validation. Canonical `wrangler.jsonc` stays `workers_dev:false`, `preview_urls:false`, no route/cron/binding IDs/vars. No fake hostname, placeholder resource ID, synthetic Access token, local database adapter or dummy widget configuration goes into a deployable config. A future staging overlay must be separate from the inactive canonical dry-run profile and validated before credential injection. Do not deploy the existing generated config unchanged and expect working checkout.

## Offline work and remaining inputs

**GAP-STAGING-DATABASE — OPEN:** the plan already selects Neon PostgreSQL. The actual staging project/branch, budget, secure credentials and connection/cache/role evidence are not supplied/verified; do not reopen the provider choice or assume a project exists.

Run existing account-free verification from repository root:

```sh
npm ci --prefix archive-extras/backend
python3 archive-extras/development/scripts/verify_project.py
```

This builds through pinned Wrangler **dry-run only** and exercises local synthetic infrastructure. Run with no Cloudflare credentials supplied. Do not replace dry-run with a connected command. These checks do not validate repository secrets or prove cloud acceptance.

Before first credentialed setup/deploy, resolve and record non-secret decisions and use secure setup for secret values:

1. Account's actual workers.dev subdomain, staging Worker identity and proven public/admin host mapping. Request the owner to read the subdomain in the dashboard, or use the now-authorized fixed read-only Actions discovery without another confirmation. No custom-domain request now.
2. Actual Neon PostgreSQL staging project/branch, approved budget/region, direct migration credentials versus `rf_app` application role, migrated schema0010, TLS, Hyperdrive query-cache policy and safe rollback. Hyperdrive connects to a database; it does not supply one. Do not substitute D1/PGlite or choose paid infrastructure silently.
3. Private staging R2 bucket, upload/privacy/retention/reset rules, explicit rate binding/thresholds; no public bucket URL/S3 credential in browser code.
4. Zero Trust/Access availability and allowlisted testers, separate staff authorization policy/AUD/three intended identities, recovery/offboarding. Protection must be established without a window exposing usable business data. No account-wide policy change without describing its impact.
5. Real Turnstile widget for the exact public hostname/action (register the full staging hostname, not broad workers.dev; provider subdomain inheritance does not replace the server's exact Siteverify hostname/action checks), server secret and independent random quote/proof keys through secure storage. Staff-only manual payment authority remains. No real bank details/transfer collection required for synthetic acceptance; review clearly non-payable staging instructions rather than invent merchant approval.
6. Concrete manual workflow, reviewed revision, preflight failure/rollback, previous deployment identity, no logs/artifacts of secrets/customer records, expected costs and owner confirmation for every big/risky write run. Do not automatically retry an unknown deployment/provisioning result.

Deployment smoke checks must cover both exact URLs, public assets/CSP/cache, unauthorized staff/private proof denial, Access login/assertion/CSRF, real quote/COD/manual-InstaPay pending proof, database/R2/rate/Turnstile behaviour and safe outage/recovery. Deployment safety checks precede the owner's walkthrough and do not waive the later formal audit. Give the owner exact URLs/revision, safe identities/access instructions, test fixtures/reset policy and known limitations; never merely a green Actions link.

Paymob remains disabled and last. Scheduler/cron activation and retention deletion are separate explicit operations. Final custom-domain launch requires successful tests/fixes/audit, real operating approvals, approved routing/SEO/indexing changes and separately authorized live activation. No automatic domain cutover after a staging deploy.

## Official references studied

- [workers.dev hostnames and routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Cloudflare Access for Workers and hostnames](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Version URLs and alias constraints](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)
- [Previews versus Version URLs and Wrangler environments](https://developers.cloudflare.com/workers/previews/compare-workflows/)
- [Turnstile hostname management](https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/)
- [GitHub workflow dispatch semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)
- [Cloudflare subdomain GET](https://developers.cloudflare.com/api/resources/workers/subresources/subdomains/methods/get/)
- [Cloudflare R2 metadata list](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/list/)
- [Cloudflare Hyperdrive metadata list](https://developers.cloudflare.com/api/python/resources/hyperdrive/subresources/configs/methods/list/)
- [GitHub Actions deployment authentication](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

Read these alongside [WORKER_PACKAGE.md](../backend/WORKER_PACKAGE.md), [explicit application bindings](../backend/WORKER_APPLICATION_BINDINGS.md), [the launch plan](COMPLETE_APPLICATION_LAUNCH_PLAN.md) and map§3.51. References establish supported mechanisms, not proof that this account is configured or every service is free.


Read-only observability correction: initial exact-successful-code CI49181071396/commit3c0a0aeb62b3cf7228a4139830abe3256dd95ed1 was followed by authorized manual discovery49181497006. Revision preflight passed; metadata step failed. Raw logs download redirects to hosts unavailable to this sandbox, so no result/credential/service diagnosis is inferred from exit1. Add only a fixed-title GitHub notice containing the already-sanitized projection/refusal, with workflow-command controls escaped; retrieve that notice through check-run annotations on api.github.com. No new repository/cloud permission, artifact upload, secret dump, response body or resource mutation. Retest/fault/central/republish/re-dispatch authorized safe GETs before claiming actual Cloudflare observations.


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
