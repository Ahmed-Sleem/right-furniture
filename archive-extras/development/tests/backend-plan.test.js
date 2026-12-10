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

test('backend plan preserves the reviewed minimal scope and separates code from launch activation', () => {
  assert.match(checklist, /\*\*Version:\*\* 3\.3 — repository-first, final-launch-account execution plan/);
  assert.match(contract, /\*\*Version:\*\* 1\.3 — repository-first, final-launch-account implementation contract/);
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
  assert.match(contract, /all P1–P8 code-only phases are completed and merged before any P0b account\/credential\/provider\/cloud task begins in P9/);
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
  assert.match(completeLaunchPlan, /\*\*Version:\*\* 1\.0 — audit-driven replacement execution plan/);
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
  assert.doesNotMatch(completeLaunchPlan, /direct bucket browser access/i);
});
