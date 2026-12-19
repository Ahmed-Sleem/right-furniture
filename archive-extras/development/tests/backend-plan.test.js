const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const BACKEND = path.join(ROOT, 'archive-extras/documentation/backend');
const DOCUMENTATION = path.join(ROOT, 'archive-extras/documentation');
const checklist = fs.readFileSync(path.join(BACKEND, 'RIGHT_FURNITURE_BACKEND_CHECKLIST.md'), 'utf8');
const contract = fs.readFileSync(path.join(BACKEND, 'RIGHT_FURNITURE_BACKEND_CONTRACT.md'), 'utf8');
const ownerDecisions = fs.readFileSync(path.join(BACKEND, 'RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md'), 'utf8');
const playbook = fs.readFileSync(path.join(DOCUMENTATION, 'PLAN_CREATION_PLAYBOOK.md'), 'utf8');
const completeLaunchPlan = fs.readFileSync(path.join(DOCUMENTATION, 'COMPLETE_APPLICATION_LAUNCH_PLAN.md'), 'utf8');
const documentationReadme = fs.readFileSync(path.join(DOCUMENTATION, 'README.md'), 'utf8');
const repositoryMap = fs.readFileSync(path.join(DOCUMENTATION, 'REPOSITORY_MAP.md'), 'utf8');
const routes = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/src/routes.ts'), 'utf8');
const p8AdminClient = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/src/workspace/p8-admin-client.ts'), 'utf8');
const p5Runbook = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/P5_ORDER_COD_RUNBOOK.md'), 'utf8');
const p6Runbook = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/P6_INSTAPAY_PROOF_RUNBOOK.md'), 'utf8');
const p8Runbook = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/P8_WORKSPACE_PUBLIC_FLOW_RUNBOOK.md'), 'utf8');

test('backend plan preserves the reviewed minimal scope and separates code from launch activation', () => {
  assert.match(checklist, /\*\*Version:\*\* 3\.3 — repository-first, final-launch-account execution plan/);
  assert.match(contract, /\*\*Version:\*\* 1\.11 — repository-first target contract, L4 models and synthetic exit reconciled/);
  assert.match(checklist, /P0a authorizes repository-local\/test-only implementation/);
  assert.match(checklist, /all P1–P8 code-only phases were completed and merged before beginning any P0b account, credential, Cloudflare, payment-provider, database, DNS, storage, or deployment task/);
  assert.match(checklist, /temporary noindex Cloudflare Pages \*\*static\*\* review host/);
  assert.match(checklist, /P0b remains the hard stop for operational activation/);
  assert.match(checklist, /### 4\.1 P0a — code-only authorization \(complete\)/);
  assert.match(checklist, /### 4\.2 P0b — live-launch evidence and authorization \(hard stop\)/);
  assert.match(ownerDecisions, /P0a code-only authorization complete; P0b live-launch evidence remains deliberately open/);
  assert.match(ownerDecisions, /One owner plus two staff members/);
  assert.match(ownerDecisions, /COD, manual InstaPay review, and Paymob hosted card payment are all intended/);
  assert.match(ownerDecisions, /P0b does not block local\/test code\. It blocks real-world activation/);
  assert.match(contract, /All P4–P8 seams remain local\/synthetic until their owning L-phase and P0b gate pass/);
  assert.doesNotMatch(`${checklist}\n${contract}`, /\b(?:Fastify|Hostinger|Drizzle)\b/, 'the re-audited Cloudflare/Neon plan must not revive retired stack guidance');
});

test('backend plan preserves money, order, customer, and public-dashboard truth', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(plan, /Delivery is exactly \*\*EGP 1,000/);
  assert.match(plan, /`DELIVERY_FEE_PIASTRES=100000`/);
  assert.match(contract, /delivery_fee_piastres` is exactly `100000` once per order/);
  assert.match(contract, /new → contacted → confirmed → completed/);
  assert.match(contract, /normalizes them to a valid E\.164 Egyptian mobile/);
  assert.match(contract, /Old snapshots remain historical truth/);
  assert.match(checklist, /never be adapted or revived/);
  assert.match(contract, /There are intentionally no endpoints or views for Products, stock\/inventory, availability, delivery settings, payment settings, secrets, users, roles, or account management\./);
});

test('backend plan preserves audited payment, proof, and provider authority', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(contract, /single customer-provided InstaPay proof image/);
  assert.match(contract, /maximum \*\*2 MiB\*\*/);
  assert.match(contract, /At most one accepted proof exists/);
  assert.match(contract, /gateway_unknown/);
  assert.match(contract, /documented SHA-512 HMAC over the current required canonical callback fields/);
  assert.match(contract, /A verified callback is the sole card state authority/);
  assert.match(checklist, /Research did not establish a public merchant webhook\/reconciliation API/);
  assert.match(contract, /does not use a generic raw-body HMAC rule/);
});

test('backend plan preserves Access verification, anti-CSRF, portability, and source re-check', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(contract, /Cf-Access-Jwt-Assertion/);
  assert.match(contract, /expected issuer\/team domain, expected application AUD, `exp`, `nbf`, subject, and token email/);
  assert.match(contract, /__Host-` scoped CSRF cookie plus `X-RF-CSRF` request header/);
  assert.match(checklist, /Hyperdrive\/`pg` \+ Neon PostgreSQL/);
  assert.match(contract, /Do not combine it with a Neon serverless-driver pool/);
  assert.match(checklist, /Research ledger and re-check rule/);
  assert.match(checklist, /Re-check these official documents on implementation day/);
});

test('backend plan divides the full build into self-contained, right-sized phase cards', () => {
  assert.match(checklist, /### 1\.1 Project reference manifest — exact material to re-read/);
  assert.match(checklist, /## 5\. Mandatory operating rhythm for \*\*every\*\* phase/);
  assert.match(checklist, /## 6\. Phase map and dependencies/);
  for (const phase of [
    'P1 — private foundation and contract harness',
    'P2 — PostgreSQL invariants, migrations, and recovery',
    'P3 — Access, security envelope, and protected shell',
    'P4 — Custom calls and mobile-list workflows',
    'P5 — authoritative quotes, orders, customers, and COD',
    'P6 — manual InstaPay proof and staff review',
    'P7 — Paymob Hosted\/Unified Checkout',
    'P8 — real admin workspace and audited public-flow wiring',
    'P9 — staged release, recovery rehearsal, and launch decision',
  ]) assert.match(checklist, new RegExp(`### ${phase}`));
  for (const label of ['Entry gate', 'Applicable rules', 'Build only', 'Must not build', 'Automated proof', 'Manual proof', 'Exit gate and record']) {
    assert.ok((checklist.match(new RegExp(`\\*\\*${label}:\\*\\*`, 'g')) || []).length >= 9, `${label} must be present for every delivery phase`);
  }
  assert.match(checklist, /P0 — split code and launch gates/);
  assert.match(checklist, /current `runtime\/dashboard\.html` and dashboard regression tests/);
  assert.match(checklist, /P5 begins only once P4 records/);
  assert.match(checklist, /Any failed item returns to its owning phase/);
});

test('general planning playbook mandates repeated chunked audits and explicit phase evidence', () => {
  assert.match(playbook, /\*\*Version:\*\* 1\.0/);
  assert.match(playbook, /## 4\. Iterative audit cadence — repeat, do not draft once/);
  for (const audit of ['Discovery\/reality audit', 'Scope\/contract audit', 'Technical\/security\/provider audit', 'Phase-design audit', 'Cross-document adversarial audit', 'Final readiness audit']) {
    assert.match(playbook, new RegExp(audit));
  }
  assert.match(playbook, /## 9\. Mandatory phase-card template/);
  for (const heading of ['Purpose', 'Entry gate', 'Required reread', 'Build only', 'Must not build', 'Automated proof', 'Manual proof', 'Exit gate and permanent record']) assert.match(playbook, new RegExp(`\\*\\*${heading}:\\*\\*`));
  assert.match(playbook, /No invented answers/);
  assert.match(playbook, /A check that has not failed is not proven/);
  assert.match(playbook, /Do not claim a fixed number of audits is enough/);
  assert.doesNotMatch(playbook, /RIGHT FURNITURE/i, 'the reusable playbook must not be tied to this project');
});

test('complete launch plan keeps the audited manual-transfer, payment-authority, workspace, and single-Worker gates explicit', () => {
  assert.match(completeLaunchPlan, /\*\*Version:\*\* 1\.1 — audit-driven replacement execution plan, red-team audited/);
  assert.match(completeLaunchPlan, /unique, human-readable, non-sequential transfer-note code/);
  assert.match(completeLaunchPlan, /customer uploads one receipt image/);
  assert.match(completeLaunchPlan, /Staff manually search the collected bank\/InstaPay payments for the unique code/);
  assert.match(completeLaunchPlan, /explicitly mark the matching payment as paid/);
  assert.match(completeLaunchPlan, /A verified, correlated Paymob server callback is the sole card payment authority/);
  assert.match(completeLaunchPlan, /Build new protected admin assets separately; do not repurpose the shell/);
  assert.match(completeLaunchPlan, /\*\*One Worker project\/application\*\* serves static assets and all public, admin, provider, and scheduled-reconciliation code/);
  assert.match(completeLaunchPlan, /P0b ownership, provider, policy, and infrastructure evidence/);
  assert.match(completeLaunchPlan, /The next action is \*\*not\*\* Cloudflare configuration or payment-provider onboarding/);
  for (const phase of ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11']) {
    assert.match(completeLaunchPlan, new RegExp(`### ${phase} —`));
  }
  for (const label of ['Purpose', 'Entry gate', 'Required reread', 'Build only', 'Must not build', 'Automated proof', 'Manual proof', 'Exit gate and permanent record']) {
    assert.ok((completeLaunchPlan.match(new RegExp(`\\*\\*${label}:\\*\\*`, 'g')) || []).length >= 12, `${label} must be present for every launch phase`);
  }
  assert.match(completeLaunchPlan, /Red-team plan audit — findings incorporated in v1\.1/);
  assert.match(completeLaunchPlan, /`GET \/api\/v1\/admin\/analytics\/orders`/);
  assert.match(completeLaunchPlan, /`GET \/api\/v1\/admin\/analytics\/workflows`/);
  assert.match(completeLaunchPlan, /`script-src 'self'` CSP without `unsafe-inline`/);
  assert.match(completeLaunchPlan, /DEC-11 requires a controlled real-InstaPay rehearsal/);
  assert.match(completeLaunchPlan, /tax\/invoice, cancellation\/refund\/reversal, support, and incident responsibilities/);
  assert.doesNotMatch(completeLaunchPlan, /direct bucket browser access/i);
});

test('L2 configuration matrix preserves the one-Worker design, disabled defaults, and P0b boundary', () => {
  assert.match(repositoryMap, /### 3\.5 L2 dependency and configuration authority matrix — configuration chunk complete/);
  assert.match(repositoryMap, /RF_PAYMOB_MODE=disabled/);
  assert.match(repositoryMap, /Hyperdrive plus `pg` \(node-postgres\)/);
  assert.match(repositoryMap, /No `list`, public URL, direct browser credential, or presign API/);
  assert.match(repositoryMap, /One Worker serves assets and API/);
  assert.match(repositoryMap, /server-side Siteverify is mandatory/);
  assert.match(repositoryMap, /No production source value, `wrangler` file, or activation exists/);
  assert.match(repositoryMap, /13ae31af/);
  assert.match(repositoryMap, /d324ae29/);
  assert.match(repositoryMap, /11cfca1b/);
  assert.match(repositoryMap, /a7f641ee/);
  assert.match(repositoryMap, /4b000266/);
  assert.match(repositoryMap, /f60ffc92/);
});

test('L0 reconciliation and L1 authority mapping keep analytics deterministic, composition fail-closed, and the manual-transfer gap honest', () => {
  assert.match(routes, /\/api\/v1\/admin\/analytics\/orders/);
  assert.match(routes, /\/api\/v1\/admin\/analytics\/workflows/);
  assert.match(routes, /assertProtectedAnalyticsRouteContract/);
  assert.match(routes, /APPLICATION_ROUTE_AUTHORITY/);
  assert.match(routes, /assertApplicationRouteAuthority/);
  assert.doesNotMatch(routes, /path: "\/api\/v1\/admin\/analytics"/);
  assert.match(p8AdminClient, /case "order_analytics"/);
  assert.match(p8AdminClient, /case "workflow_analytics"/);
  assert.match(p8AdminClient, /\/api\/v1\/admin\/analytics\/orders/);
  assert.match(p8AdminClient, /\/api\/v1\/admin\/analytics\/workflows/);
  assert.doesNotMatch(p8AdminClient, /queryPath\("\/api\/v1\/admin\/analytics",/);
  assert.match(contract, /Current source\/composition boundary/);
  assert.match(contract, /No public proof read\/lookup, staff queue\/code search or live manual order exists/);
  assert.match(contract, /exact code \*\*and amount\*\*/);
  assert.match(ownerDecisions, /controlled payment-note\/search rehearsal/);
  assert.match(p5Runbook, /analytics\/orders/);
  assert.match(p6Runbook, /does not create an order, issue a customer transfer-note code/);
  assert.match(p8Runbook, /order_analytics/);
  assert.match(p8Runbook, /workflow_analytics/);
  assert.match(documentationReadme, /current L0–L11 execution roadmap/);
  assert.match(documentationReadme, /L0–L2 are complete as local\/test-only work/);
  assert.match(documentationReadme, /generic unavailable response for known P3–P6 paths/);
  assert.match(repositoryMap, /## 3\.4 Current L1 route authority/);
  assert.match(repositoryMap, /P7\/P8 remain intentionally unactivated/);
  assert.match(repositoryMap, /`503 service_unavailable`/);
  assert.match(repositoryMap, /P5OrderRepository\.createOrder/);
  assert.match(repositoryMap, /Card rejects before idempotency\/transaction work/);
  assert.match(repositoryMap, /L4 owns transfer-note code generation/);
  assert.match(contract, /repository-local catalogue candidate and one synthetic COD\/InstaPay order-attempt transaction/);
  assert.match(p5Runbook, /Card returns unavailable before idempotency or transaction work/);
});


test('L4 internal code chunk documents immutable binding and keeps customer workflow and production approval pending', () => {
  assert.match(repositoryMap, /### 3\.7 L4 manual-transfer authority\/gap matrix — first chunk implemented/);
  assert.match(repositoryMap, /retry at most five candidates/);
  assert.match(repositoryMap, /DEC-11 must approve\/rehearse the final production format/);
  assert.match(repositoryMap, /Preserve those projections and generic errors\/audit payloads in this chunk; code remains internal/);
  assert.match(contract, /persists an internal immutable transfer code without exposing it/);
  assert.match(p5Runbook, /\*\*L4 is not complete:\*\*/);
  assert.match(p5Runbook, /No production recipient, default\/public operational route activation, recovery\/reissue or payment is enabled/);
});


test('L4 library receipt keeps initial replay non-renewing and leaves HTTP/upload activation gated', () => {
  assert.match(repositoryMap, /receipt\/capability authority and replay design \(implemented\)/);
  assert.match(repositoryMap, /No writes\/extended lifetime on retry/);
  assert.match(repositoryMap, /Block that legacy prepare path for receipt-managed attempts/);
  assert.match(repositoryMap, /manual_instructions_snapshot/);
  assert.match(p5Runbook, /even an explicitly receipt-enabled repository/i);
  assert.match(p5Runbook, /continuation omitted by that handler's explicit safe projection/);
  assert.match(p5Runbook, /no token\/code\/new transfer instruction or replacement/);
  assert.match(contract, /No route is activated/);
});


test('L4 proof retry remains library-only, non-renewing and non-destructive rather than public activation', () => {
  assert.match(repositoryMap, /### 3\.9 L4 chunk 3 — proof-submission retry prerequisite \(implemented, local\/test only\)/);
  assert.match(repositoryMap, /no parser, route, HTTP continuation projection or default activation is added/);
  assert.match(contract, /accepted retries acknowledge the original submission, reserved retries verify\/finalize only/);
  assert.match(p6Runbook, /exact reserved retry \*\*never puts, deletes or abandons\*\*/);
  assert.match(p6Runbook, /does not read\/write\/delete the private object/);
  assert.match(p6Runbook, /P5 order-receipt retry after consumption still returns `support_required`/);
  assert.match(completeLaunchPlan, /L4 local\/synthetic exit is recorded/);
  assert.match(repositoryMap, /not simultaneous multi-connection PostgreSQL contention/);
});


test('L4 synthetic HTTP bundle documents parser limits and protected pairing without claiming operational activation or L4 exit', () => {
  assert.match(repositoryMap, /### 3\.10 L4 chunk 4 — complete injected synthetic HTTP proof\/receipt bundle \(implemented, local\/test only\)/);
  assert.match(p5Runbook, /the identical workflow object/);
  assert.match(p6Runbook, /count all raw bytes/i);
  assert.match(p6Runbook, /max.*3 parts|Exactly3 parts/);
  assert.match(p6Runbook, /through EOF and `finish\(\)` precedes/);
  assert.match(p6Runbook, /not a production per-IP policy/);
  assert.match(contract, /No route is activated in the default Worker\/runtime/);
  assert.match(completeLaunchPlan, /L4 local\/synthetic exit is recorded/);
  assert.match(repositoryMap, /full-project audit plan and complete repository\/evidence map first/);
});


test('L4 protected review contract preserves bounded private reconciliation and the remaining implementation scope', () => {
  assert.match(repositoryMap, /### 3\.11 L4 chunk5 — bounded protected reconciliation reads \(implemented, local\/test only\)/);
  assert.match(contract, /maximum51 fetched\/50 returned/);
  assert.match(contract, /exact literal, case-sensitive1–128/);
  assert.match(contract, /PostgreSQL microseconds preserved/);
  assert.match(p6Runbook, /List\/detail never read private objects/);
  assert.match(p6Runbook, /NULL\/empty legacy codes cannot confirm/);
  assert.match(p6Runbook, /L4 local\/synthetic exit is recorded/);
  assert.match(repositoryMap, /Paymob attached at the end, nothing unrelated/);
});


test('L4 models and local exit preserve native multipart, explicit match and deferred real workspace/operations', () => {
  assert.match(repositoryMap, /### 3\.12 L4 chunk6 — truthful P8 manual-transfer models and synthetic storyboard \(implemented, local\/test only\)/);
  assert.match(p8Runbook, /no multipart Content-Type override/);
  assert.match(p8Runbook, /same query\/cursor validator/);
  assert.match(p8Runbook, /externalMatchConfirmed:true/);
  assert.match(p8Runbook, /contacted\/unpaid and confirmed\/unpaid/);
  assert.match(p8Runbook, /L4 local\/synthetic exit only/);
  assert.match(p8Runbook, /Full-project audit plan\/complete map and part-by-part audit come after implementation/);
});


test('L5 native connection slice documents remaining protected UI and binary resource proof without activation claims', () => {
  assert.match(repositoryMap, /### 3\.13 L5 chunk1 — protected browser connection\/session boundary \(implemented, unmounted\)/);
  assert.match(p8Runbook, /JSON only: private proof and CSV are rejected before fetch/);
  assert.match(p8Runbook, /P8 now correctly requires32–128 URLsafe token characters/);
  assert.match(completeLaunchPlan, /Protected assets\/screens\/focus, binary proof\/CSV lifecycle and browser\/manual exit proof remain open/);
  assert.match(p8Runbook, /Cloudflare assembled bundle\/CPU\/DB round trips\/device\/load budgets remain unmeasured/);
  assert.match(repositoryMap, /obsolete demo\/preview\/local-only product branding and README wording \*\*after completion\*\*/);
});


test('L5 Orders DOM slice documents read-only scope and unmounted protected asset policy', () => {
  assert.match(repositoryMap, /### 3\.14 L5 chunk2 — safe DOM\/controller and Orders read screen \(implemented, unmounted\)/);
  assert.match(p8Runbook, /Pagehide and hidden-document events synchronously clear DOM\/query\/cursor, close the session and invalidate pending generations/);
  assert.match(p8Runbook, /Protected HTML\/bundle\/CSP mounting remains open/);
  assert.match(p8Runbook, /Test model is not real browser layout, tab-order\/assistive-tech or actual bfcache proof/);
  assert.match(completeLaunchPlan, /Preserve the API sandbox CSP rather than weakening it for UI scripts/);
});


test('L5 protected serving documents opt-in authority and private bundle without declaring deployment or browser proof', () => {
  assert.match(repositoryMap, /### 3\.15 L5 chunk3 — authenticated browser build\/HTML\/theme serving \(implemented, opt-in\)/);
  assert.match(p8Runbook, /Never copy this module or its assets into public ASSETS\/runtime/);
  assert.match(p8Runbook, /Every HTML, JavaScript and CSS response requires the same P3 exact-host and approved signed Access verification/);
  assert.match(p8Runbook, /This is not actual browser CSP enforcement\/layout\/tab\/assistive-tech or deployment proof/);
  assert.match(completeLaunchPlan, /No default\/operational activation; next order details\/actions and remaining approved screens\/private resources\/browser proof/);
});


test('L5 order operations document shared server authority, explicit recovery and remaining integration gates', () => {
  assert.match(repositoryMap, /### 3\.16 L5 chunk4 — protected order detail and permitted operations \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /One P5 action policy supplies both repository transaction enforcement and detail `allowedActions`/);
  assert.match(p8Runbook, /no automatic mutation replay/);
  assert.match(p8Runbook, /latest100 chronological events and an explicit `eventHistoryTruncated` flag/);
  assert.match(completeLaunchPlan, /No default\/operational activation; next approved customer screens, remaining screens\/InstaPay resources and browser\/manual proof/);
});


test('L5 customer screens document shared lifecycle, phone identity, finite history and remaining activation gates', () => {
  assert.match(repositoryMap, /### 3\.17 L5 chunk5 — protected customer screens \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /idle\/closed switching sends no request until Connect/);
  assert.match(p8Runbook, /one customer remains, older order snapshot is unchanged/);
  assert.match(p8Runbook, /recent orders and consultations \(up to100 each\)/);
  assert.match(completeLaunchPlan, /No default\/operational activation; approved analytics, authorized screens, InstaPay resources, customer checkout and real browser\/Cloudflare\/operations proof remain/);
});


test('L5 order analytics documents explicit UTC reads, truthful totals and remaining readiness boundaries', () => {
  assert.match(repositoryMap, /### 3\.18 L5 chunk6 — bounded protected order analytics \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /No aggregate read until valid range submission/);
  assert.match(p8Runbook, /user explicitly submits1–31 inclusive UTC calendar days/);
  assert.match(p8Runbook, /Requested total is not revenue or collected money/);
  assert.match(completeLaunchPlan, /No default\/operational activation; InstaPay review\/private resources, owner-authorized screens, customer checkout and real browser\/Cloudflare\/operations proof remain/);
});


test('L5 InstaPay read screens document exact filters and hidden resources without claiming operational readiness', () => {
  assert.match(repositoryMap, /### 3\.19 L5 chunk7 — protected InstaPay queue and attempt details \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /P6 continuation lives at envelope level and is canonical, filter-bound and precision-preserving/);
  assert.match(p8Runbook, /Proof viewing\/download and confirm\/reject controls are hidden until their complete protected lifecycle exists/);
  assert.match(p8Runbook, /accepted private proof but zero object reads and no database writes/);
  assert.match(completeLaunchPlan, /No default\/operational activation; private proof\/external-match\/reject, approved owner scope, website checkout and real browser\/Cloudflare\/operations proof remain/);
});


test('L5 private proof viewing documents bounded transient resources and keeps payment/browser/launch gates truthful', () => {
  assert.match(repositoryMap, /### 3\.20 L5 chunk8 — bounded protected proof viewing \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /Remove-before-revoke runs on hide\/reload\/refresh\/navigation\/invalid filter\/denial\/error\/clear\/hidden document\/pagehide\/destroy/);
  assert.match(p8Runbook, /Workspace CSP adds only `img-src blob:`; API sandbox and private proof attachment remain unchanged/);
  assert.match(p8Runbook, /Confirm\/reject controls remain hidden until the full external code\+amount match\/CSRF\/revision flow is implemented/);
  assert.match(completeLaunchPlan, /Actual browser decoder\/CSP\/layout\/AT\/bfcache, Cloudflare\/storage\/DEC\/P0b\/operations and website checkout remain separate unverified gates/);
});


test('L5 InstaPay decisions document explicit external matching, authoritative recovery and remaining browser gates', () => {
  assert.match(repositoryMap, /### 3\.21 L5 chunk9 — explicit InstaPay reconciliation decisions \(implemented, opt-in; design recorded before source\)/);
  assert.match(p8Runbook, /Staff must search external collected-payment records and verify the exact transfer code and expected EGP amount/);
  assert.match(p8Runbook, /Reconnect resets the queue to awaiting manual review, so recovery of paid\/rejected records requires All review states plus exact code/);
  assert.match(completeLaunchPlan, /No default\/operational activation; L5 real-browser\/manual staff evidence and owner-authorized scope reconciliation remain before L6 entry/);
  const readme = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/README.md'), 'utf8');
  assert.match(readme, /L5 chunk9 adds server-eligible explicit InstaPay external-code\+amount acknowledgment and bounded rejection through the shared native form\/controller\/session\/P6 authority/);
});


test('L5 real browser evidence distinguishes native enforcement and transport retries from remaining acceptance gates', () => {
  assert.match(repositoryMap, /### 3\.22 L5 chunk10 — real headless browser evidence \(implemented; design recorded before source\)/);
  assert.match(p8Runbook, /Native history traversal did not produce a persisted pageshow\/bfcache hit/);
  assert.match(p8Runbook, /Early connection closure before response headers may cause Chromium to retry POST below fetch/);
  assert.match(completeLaunchPlan, /Headless Chromium is not staff\/AT\/bfcache\/Cloudflare approval/);
  const inventory = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/DEPENDENCIES.md'), 'utf8');
  assert.match(inventory, /Do not use chromium.args or bypassCSP for security evidence/);
});


test('L6 code-only continuation keeps one pending owner review queue without waiving payment or launch authority', () => {
  const review = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.match(ownerDecisions, /This direction authorizes L6 synthetic code-only work while outstanding L5 human\/device\/AT\/bfcache acceptance is deferred to final review/);
  assert.match(completeLaunchPlan, /Outstanding L5 human\/device\/AT\/bfcache acceptance and final public wording\/operating-policy review remain release blockers/);
  assert.match(repositoryMap, /### 3\.23 L6 chunk1 — customer receipts and deferred owner review/);
  assert.match(p8Runbook, /Only an accepted server proof acknowledgment produces “Proof received—payment awaiting staff verification,”/);
  assert.match(review, /You may review the completed catalogue\/copy\/style changes[\s\S]*checkout testing must wait/);
  assert.match(review, /Paymob is future-only/);
  assert.match(review, /formal audit is paused until you return and authorize it/);
  assert.match(review, /no supplied owner-accessible checkout\/staff test URL/);
  assert.match(review, /not unfinished checkout source/);
  assert.doesNotMatch(review, /^- \[x\]/im, 'owner acceptance must not be pre-ticked');
});


test('L6 native transport records one IO owner and unknown outcomes without claiming checkout activation or owner acceptance', () => {
  assert.match(repositoryMap, /### 3\.24 L6 chunk2 — shared bounded HTTP and native checkout transport/);
  assert.match(p8Runbook, /`browser\/http\.ts` is now the one native fetch\/active-controller\/timer\/abort\/streamed-byte\/UTF8\/JSON-envelope owner/);
  assert.match(p8Runbook, /Lost\/aborted mutation replies are unknown outcomes, not proof that a server transaction failed/);
  assert.match(p8Runbook, /No dependency, public runtime\/default adapter, route\/security\/header\/migration\/domain or deployed configuration changed/);
  const review = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.match(review, /The mounted checkout\/cart now has opt-in actual-catalogue synthetic proof/);
  assert.match(documentationReadme, /Now: chunk33, authorized read-only staging discovery before deployed owner testing and formal audit/);
  const readme = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/README.md'), 'utf8');
  assert.match(readme, /Actual catalogue mounting\/cart write-back now has opt-in synthetic proof/);
});


test('L6 controller records bounded original-intent recovery, mobile continuation and pending UI/reload gates', () => {
  assert.match(repositoryMap, /### 3\.25 L6 chunk3 — per-intention checkout controller/);
  assert.match(p8Runbook, /only explicit fresh-verification same-key\/same-business recovery while the original quote is valid/);
  assert.match(p8Runbook, /Unknown upload permits only explicit same-key\/same-file recovery while the original capability is valid/);
  assert.match(p8Runbook, /Explicit visible resume restores the same instructions\/capability without a request or renewal/);
  assert.match(p8Runbook, /Whole-document reload loses recovery continuity; no public lookup or persistent customer storage was added/);
  assert.match(completeLaunchPlan, /Form\/cart\/public immutable assets\+CSP\/fonts and complete customer browser flow remain unfinished/);
  const review = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.match(review, /the finished view must warn and direct support, never imply that starting another order or transfer is automatically safe/);
  assert.doesNotMatch(review, /^- \[x\]/im, 'owner acceptance must remain pending');
});


test('L6 native form documents unmounted cart handoff, verification lifecycle and remaining customer browser gates', () => {
  assert.match(repositoryMap, /### 3\.26 L6 chunk4 — native checkout form and resolved-cart handoff/);
  assert.match(p8Runbook, /Verification is an injected widget lifecycle port, not a token textbox or CAPTCHA bypass/);
  assert.match(p8Runbook, /No cart storage, automatic clear or purchased-quantity write-back is added/);
  assert.match(p8Runbook, /Test-only injected FileList cannot satisfy jsdom's internal file validity/);
  assert.match(p8Runbook, /never treats a new page as permission for another order\/transfer/);
  assert.match(completeLaunchPlan, /Public storefront mounting\/cart write-back, production widget wiring, public immutable assets\/CSP\/fonts and complete customer browser flow remain unfinished/);
  const review = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.doesNotMatch(review, /^- \[x\]/im, 'owner checks remain pending');
});


test('L6 widget adapter records operation-bound single consumption and no provider or storefront activation', () => {
  assert.match(repositoryMap, /### 3\.27 L6 chunk5 — operation-aware explicit Turnstile adapter/);
  assert.match(p8Runbook, /Callback alone cannot authorize an order or confirm payment; server Siteverify still validates success, action and hostname/);
  assert.match(p8Runbook, /old success\/error callbacks cannot revive or invalidate the new challenge/);
  assert.match(p8Runbook, /poison that container against unsafe remount/);
  assert.match(p8Runbook, /Provider fake invokes callbacks and returns synthetic tokens/);
  assert.match(completeLaunchPlan, /official script bootstrap\/config, storefront mount\/current-cart revision\/CAS purchased-quantity write-back and actual customer browser flow remain unfinished/);
});


test('L8 packaged native evidence and required safe reconciliation remain distinct from operational acceptance', () => {
  const packaged = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/WORKER_PACKAGE.md'), 'utf8');
  assert.match(repositoryMap, /3\.42 L8 chunk20/);
  assert.match(documentationReadme, /Now: chunk33, authorized read-only staging discovery before deployed owner testing and formal audit/);
  for (const marker of ['test:package-browser', 'fetch_redirect_error', 'GAP-LAUNCH-RECONCILIATION', 'one underlying PGlite connection', 'all22 end-only owner/P0b checks']) assert.ok(packaged.includes(marker), marker);
  assert.match(completeLaunchPlan, /assessment is not implementation and not L8 exit/);
  const review = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.doesNotMatch(review, /^- \[x\]/im);
});

test('L8 scheduled recovery is implemented but inactive, durably fair, deadline-honest and aggregate-only', () => {
  const packaged = fs.readFileSync(path.join(ROOT, 'archive-extras/backend/WORKER_PACKAGE.md'), 'utf8');
  assert.match(repositoryMap, /### 3\.44 L8 chunk22/);
  assert.match(packaged, /scheduled repair \(implemented locally, default off\)/);
  assert.match(packaged, /FOR UPDATE OF p SKIP LOCKED/);
  assert.match(packaged, /reconciliation_after/);
  assert.match(packaged, /not an exactly-once ledger/);
  assert.match(packaged, /no cron\/trigger or enabling setting/);
  assert.match(packaged, /fixed `proof_reconciliation` event\/status/);
  assert.match(packaged, /NOT real PostgreSQL parallel lock\/session\/role\/pool acceptance/);
});

test('Cloudflare staging decisions preserve free-host deployed testing and per-run token consent without a backend switch', () => {
  const runbook = fs.readFileSync(path.join(DOCUMENTATION, 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md'), 'utf8');
  for (const [label, text] of [['plan', completeLaunchPlan], ['owner ledger', ownerDecisions], ['runbook', runbook]]) {
    for (const marker of ['workers.dev', 'Repository secrets', 'NOT Environment secrets', 'right-furniture-github', 'Routine safe read-only Cloudflare discovery is authorized without repeated confirmation', 'Big/risky changes still require explicit owner confirmation', 'GAP-STAGING-HOST-MAPPING', 'GAP-STAGING-DATABASE']) {
      assert.ok(text.includes(marker), `${label}: missing current staging/consent decision ${marker}`);
    }
  }
  assert.match(completeLaunchPlan, /deployment smoke\/security checks → owner tests and notes → fixes\/retests → explicitly resumed formal audit → approved custom-domain launch at the end/);
  assert.match(runbook, /No deploy workflow is added/);
  assert.match(runbook, /Hyperdrive connects to a database; it does not supply one/);
  assert.match(runbook, /Aliases share that version's configured resources; they are NOT isolated environments/);
  assert.match(runbook, /Canonical `wrangler\.jsonc` stays `workers_dev:false`, `preview_urls:false`/);
  assert.match(runbook, /Pages\/D1 permissions do not authorize an architecture\/database migration/);
  const canonical = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive-extras/backend/wrangler.jsonc'), 'utf8'));
  assert.equal(canonical.workers_dev, false); assert.equal(canonical.preview_urls, false);
  for (const key of ['routes', 'route', 'vars', 'triggers', 'account_id', 'hyperdrive', 'r2_buckets', 'ratelimits']) assert.equal(canonical[key], undefined, key);
});


test('staging input diagnostics distinguish names from values and preserve safe fixed-state privacy', () => {
  const runbook = fs.readFileSync(path.join(DOCUMENTATION, 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md'), 'utf8');
  assert.match(repositoryMap, /### 3\.52 Staging chunk30/);
  for (const text of [completeLaunchPlan, ownerDecisions, runbook]) {
    for (const marker of ['This confirms placement/names only', 'absent/invalid/format_valid', 'Format-valid never means authenticated', 'after revision check', 'no values/lengths/prefixes/normalization']) assert.ok(text.includes(marker), marker);
  }
});


test('singleton account lookup remains bounded read-only discovery without intended-account or deployment approval', () => {
  const runbook = fs.readFileSync(path.join(DOCUMENTATION, 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md'), 'utf8');
  assert.match(repositoryMap, /### 3\.53 Staging chunk31/);
  for (const text of [completeLaunchPlan, ownerDecisions, runbook]) {
    for (const marker of ['one conditional fixed GET accounts?page=1&per_page=5', 'only after revision validation', 'Only a complete singleton page', 'No guessing from partial/multiple/empty/denied accounts', 'No ID/name/settings/raw body printed or persisted', 'malformed token/stale revision still zero network']) assert.ok(text.includes(marker), marker);
  }
});


test('current Cloudflare research distinguishes legacy metadata migration from denied-service diagnosis and risky deployment', () => {
  const runbook = fs.readFileSync(path.join(DOCUMENTATION, 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md'), 'utf8');
  assert.match(repositoryMap, /### 3\.55 Staging chunk33/);
  for (const text of [completeLaunchPlan, ownerDecisions, runbook]) {
    for (const marker of ['workers/workers?page=1&per_page=50', 'at most5unique integer error_codes1000–999999', 'No message/source/URL/body/identity/token/error object output', 'R2/Access/Hyperdrive/subdomain GET paths remain current', 'No extra requests/arbitrary URL/retry/write/dependency/workflow/application/default/config change']) assert.ok(text.includes(marker), marker);
  }
  for (const url of ['/api/workers/methods/list/', '/api/workers/legacy/scripts/methods/list/', '/api/r2/buckets/methods/list/', '/api/zero-trust/organization/methods/get/']) assert.ok(runbook.includes(url), url);
});

const zeroCostPlanPath = path.join(DOCUMENTATION, 'ZERO_COST_DEPLOYMENT_PLAN.md');
const zeroCostPlan = fs.readFileSync(zeroCostPlanPath, 'utf8');
const zeroCostRequiredControls = [
  'PLAN COMPLETE FOR REVIEW',
  'NOT deployment authorization',
  'evaluate Supabase Free PRIVATE Storage',
  'Existing one-Worker/private-R2/Neon decisions and source remain unchanged',
  'Paymob disabled and last',
  'No custom domain/DNS purchase/setup now',
  '10 ms CPU/invocation',
  '100,000 database statements/day/account',
  'no automatic paid upgrades',
  'Access Free onboarding currently asks for payment details',
  'same-key zero-byte typed fence must prevent late image replacement',
  'Conflict is not absence',
  'image vs fence both orders',
  'provider database backup is NOT a backup of private proof bytes',
  'encrypted independent DB + object-byte/hash manifest backup',
  'No-payment-method is a separate UNRESOLVED requirement',
  'preserve every feature and its authority when available',
  'All22 owner checks remain unchecked',
  'two same-artifact staging deployments',
  'not R2 activation or another token-permission retry',
  'No formal application audit or connected write starts in this planning task',
  'C2 PROPOSED',
  'C3 OPEN',
  'C4 PROPOSED',
  'GAP-PROOF-STORE-PARITY',
  'GAP-FREE-COMPUTE',
  'GAP-ZERO-COST-RECOVERY',
];

// These are authority/parity requirements, not an assertion that the plan's
// future tests have passed. Hosted checks and owner decisions stay external.
test('historical zero-cost proposal retains its material cost, consent and recovery controls', () => {
  for (const control of zeroCostRequiredControls) assert.ok(zeroCostPlan.includes(control), `Missing zero-cost control: ${control}`);
  for (let index = 1; index <= 18; index++) {
    const id = `F${String(index).padStart(2, '0')}`;
    assert.match(zeroCostPlan, new RegExp(`^\\| ${id} `, 'm'), `Missing feature owner: ${id}`);
  }
});

test('historical zero-cost phases retain executable entry, scope, reread and proof gates', () => {
  const requiredFields = ['Purpose', 'Entry gate', 'Required reread', 'Build only', 'Must not build', 'Automated proof', 'Manual proof', 'Exit gate and permanent record'];
  for (let index = 0; index <= 10; index++) {
    const card = zeroCostPlan.split(/(?=^### Z\d+ —|^## 9\.)/m).find((section) => section.startsWith(`### Z${index} —`));
    assert.ok(card, `Missing phase Z${index}`);
    for (const field of requiredFields) assert.ok(card.includes(`**${field}:**`), `Z${index} missing ${field}`);
  }
  assert.ok(zeroCostPlan.includes('deployment smoke/security checks → owner tests and notes → fixes/retests → explicitly authorized formal audit'));
});

test('current authoritative navigation points to Cloudflare GitHub only plan without accepting owner tests', () => {
  for (const name of ['COMPLETE_APPLICATION_LAUNCH_PLAN.md', 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md', 'README.md', 'REPOSITORY_MAP.md', 'OWNER_REVIEW_CHECKLIST.md', 'backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md']) {
    assert.ok(fs.readFileSync(path.join(DOCUMENTATION, name), 'utf8').includes('CLOUDFLARE_GITHUB_ONLY_PLAN.md'), `${name} missing current no-card target`);
  }
  const ownerReview = fs.readFileSync(path.join(DOCUMENTATION, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.equal((ownerReview.match(/^- \[ \]/gm) || []).length, 22);
  assert.doesNotMatch(ownerReview, /^- \[[xX]\]/m);
});


const cloudflareOnlyPlanPath = path.join(DOCUMENTATION, 'CLOUDFLARE_GITHUB_ONLY_PLAN.md');
const cloudflareOnlyPlan = fs.readFileSync(cloudflareOnlyPlanPath, 'utf8');
const cloudflareOnlyControls = [
  'Cloudflare and GitHub only; no payment and no payment method added',
  'No Neon, Supabase, Hyperdrive, R2, Access onboarding or paid escape hatch',
  'Current source still uses PostgreSQL/Hyperdrive/private R2/Access',
  'NOT proven on Cloudflare Free',
  'D02 Replace PostgreSQL/Hyperdrive with D1',
  'D04 GitHub sign-in for owner + two staff',
  'No feature/security limit is reduced',
  'Do not lower the accepted image limit',
  '2,097,152 bytes',
  '500 MB PER DATABASE',
  'Eight groups of8 chunks =8 statements',
  'zero-row guarded UPDATE is not an error',
  'No fake no-op transaction shim',
  'D1 has no rf_app/rf_migrator SQL-role parity',
  'GitHub deauthorization is not instant application-session revocation',
  'Time Travel7days',
  'TWO named Worker deployments of the SAME application artifact',
  'same-origin cookies/CSP/CSRF are useful but do NOT reproduce public/admin origin isolation',
  'No repo/user:email/admin scopes',
  'not64 browser files',
  'NOT D1',
  'no PWA/push/passkey feature is silently added',
  'no new auth SaaS',
  'RETIRED as target',
  'Preserved original test-before-audit',
  'Paymob remains disabled',
  'All22 owner',
  'HIGH-RISK candidate',
  'Early CPU warning',
  'GAP-D1-DOMAIN-PARITY',
  'GAP-D1-PRIVATE-PROOFS',
  'GAP-GITHUB-STAFF-AUTH',
  'GAP-ZERO-COST-RECOVERY',
];

test('Cloudflare GitHub only target preserves no-card, source truth and explicit security/data tradeoffs', () => {
  for (const control of cloudflareOnlyControls) assert.ok(cloudflareOnlyPlan.includes(control), `Missing no-card control: ${control}`);
  assert.ok(zeroCostPlan.includes('SUPERSEDED / HISTORICAL'));
  assert.ok(zeroCostPlan.includes('CLOUDFLARE_GITHUB_ONLY_PLAN.md'));
});

test('Cloudflare only feature inventory has all59 detailed owners with existing source paths and actual symbols', () => {
  for (const [prefix, count] of [['W', 15], ['C', 18], ['S', 16], ['O', 10]]) {
    assert.equal((cloudflareOnlyPlan.match(new RegExp(`^\\| ${prefix}\\d{2} `, 'gm')) || []).length, count, `${prefix} feature count`);
    for (let index = 1; index <= count; index++) assert.match(cloudflareOnlyPlan, new RegExp(`^\\| ${prefix}${String(index).padStart(2, '0')} `, 'm'));
  }
  const references = [...cloudflareOnlyPlan.matchAll(/`([^`\n]+\.[a-z]+)::([A-Za-z_]\w*)`/g)];
  assert.ok(references.length >= 59, 'Each feature must name existing code, not just a proposed file');
  for (const [, relative, symbol] of references) {
    assert.ok(relative.startsWith('archive-extras/'), `Expected root-relative code owner: ${relative}`);
    const source = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    assert.ok(source.includes(symbol), `Missing actual code symbol: ${relative}::${symbol}`);
  }
  for (const name of ['P1_ROUTE_MANIFEST', 'P3_ADMIN_ROUTE_MANIFEST', 'P4_PUBLIC_ROUTE_MANIFEST', 'P4_ADMIN_ROUTE_MANIFEST', 'P5_PUBLIC_ROUTE_MANIFEST', 'P5_ADMIN_ROUTE_MANIFEST', 'P6_PUBLIC_ROUTE_MANIFEST', 'P6_ADMIN_ROUTE_MANIFEST']) {
    const block = routes.split(`export const ${name} = [`)[1].split('] as const;')[0];
    for (const [, method, route] of block.matchAll(/method: "([A-Z]+)",\s*path: "([^"]+)"/g)) assert.ok(cloudflareOnlyPlan.includes(`\`${method} ${route}\``), `Missing current API path: ${method} ${route}`);
  }
});

test('Cloudflare only phase cards preserve executable gates and owner-test-before-formal-audit order', () => {
  const fields = ['Purpose', 'Entry gate', 'Required reread', 'Build only', 'Must not build', 'Automated proof', 'Manual proof', 'Exit gate and permanent record'];
  for (let index = 0; index <= 9; index++) {
    const card = cloudflareOnlyPlan.split(/(?=^### A\d+ —|^## 11\.)/m).find((section) => section.startsWith(`### A${index} —`));
    assert.ok(card, `Missing A${index}`);
    for (const field of fields) assert.ok(card.includes(`**${field}:**`), `A${index} missing ${field}`);
  }
  assert.ok(cloudflareOnlyPlan.includes('smoke/security → owner tests/notes → fixes/retests → explicitly authorized formal application audit'));
});

test('owner-added product discovery preserves privacy, simple owner groups and late-catalogue release ordering', () => {
  const plan = fs.readFileSync(path.join(DOCUMENTATION, 'PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN.md'), 'utf8');
  assert.match(plan, /GAP-PRODUCT-RECOMMENDATIONS — OPEN/);
  assert.match(plan, /GAP-PRODUCT-COLLECTIONS — OPEN/);
  assert.match(plan, /GAP-FINAL-PRODUCT-POPULATION — OPEN/);
  assert.match(plan, /recommendations and curated collections BEFORE final owner testing/);
  assert.match(plan, /AFTER owner testing, fixes and the explicitly authorized audit/);
  assert.match(plan, /delta review and full regression checks/);
  assert.match(plan, /NO customer accounts, persistent identifiers, cross-device tracking or server-side behavioural profiles/);
  assert.match(plan, /current browsing\/product\/cart context/);
  assert.match(plan, /remain individually purchasable/);
  assert.match(plan, /Collections are simply groups of items supplied by the owner/);
  assert.match(plan, /Four is illustrative, not a fixed count/);
  assert.match(plan, /beautifully within the existing design language/);
  assert.match(plan, /coordination rationale, compatibility inference, dimension\/finish matching or special recommendation logic is not required/);
  assert.match(plan, /not an AI service, new paid provider/);
  assert.match(plan, /D1 business-data\/auth, Telegram receipt\/no-file dashboard and backup\/restore work first/);
  assert.match(completeLaunchPlan, /PRODUCT_DISCOVERY_AND_FINAL_CATALOG_PLAN\.md/);
});
