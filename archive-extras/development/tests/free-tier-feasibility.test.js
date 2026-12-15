/** Planning evidence must be reproducible, scoped honestly, and keep every remaining launch gate. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ROOT = path.resolve(__dirname, '../../..');
const DOC = path.join(ROOT, 'archive-extras/documentation');

test('local free-tier experiment proves maximum binary/atomicity and lower-read equivalent analytics, not hosted acceptance', { timeout: 60000 }, async () => {
  const { runFreeFeasibility } = await import(pathToFileURL(path.join(ROOT, 'archive-extras/development/scripts/free-tier-feasibility.mjs')).href);
  await runFreeFeasibility({ samples: 1 });
});

const required = [
  'NOT a hosted Free acceptance', 'COD and InstaPay ONLY', 'Paymob is future-only',
  'No provisioning or deployment', '331,000', '31,001', 'not revenue', '1–31 inclusive UTC',
  'No automatic polling', 'one covering date-range index', 'one aggregate SQL statement',
  '60 seconds', '429', 'no-store', 'no shared HTTP cache', 'current-state',
  'GAP-FREE-RECEIPT-CPU', 'GAP-FREE-ANALYTICS-BUDGET', 'GAP-FREE-DO-ACCEPTANCE',
  'GAP-ANALYTICS-WORKFLOW-NATIVE', 'GAP-PRODUCT-DELTA', 'GAP-FREE-INDEPENDENT-RECOVERY',
  '6bdbbc6d8ce10febdeab416ddb0ab619384b2870', '98e2a2e8476c7dab6e790697f1668410e375b41a',
  '500 MB', '100,000', '13,000 GB-s', 'no-card onboarding UNVERIFIED',
  'formal audit remains paused', 'additional products', 'audit delta',
  'owner tests/notes → fixes/retests → explicitly authorized formal audit',
];

test('current feasibility plan carries resource evidence, analytics safety and every inherited decision/gap/audit gate', () => {
  const plan = fs.readFileSync(path.join(DOC, 'FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md'), 'utf8');
  for (const control of required) assert.ok(plan.includes(control), `Missing feasibility/remaining control: ${control}`);
  const inherited = fs.readFileSync(path.join(DOC, 'CLOUDFLARE_GITHUB_ONLY_PLAN.md'), 'utf8');
  for (const gap of new Set(inherited.match(/GAP-[A-Z0-9-]+/g))) assert.ok(plan.includes(gap), `Missing current inherited architecture gate: ${gap}`);
  for (let n = 1; n <= 16; n++) assert.ok(plan.includes(`GAP-L${String(n).padStart(2, '0')}`), `Missing inherited L gap ${n}`);
  for (let n = 1; n <= 13; n++) assert.ok(plan.includes(`DEC-${String(n).padStart(2, '0')}`), `Missing inherited decision ${n}`);
  for (const part of 'ABCDEFGHI') assert.ok(plan.includes(`Audit ${part}:`), `Missing audit coverage ${part}`);
  for (let phase = 0; phase <= 9; phase++) assert.ok(plan.includes(`| A${phase} |`), `Missing remaining execution phase A${phase}`);
  for (const name of ['README.md', 'CLOUDFLARE_GITHUB_ONLY_PLAN.md', 'COMPLETE_APPLICATION_LAUNCH_PLAN.md', 'CLOUDFLARE_WORKERS_STAGING_RUNBOOK.md', 'OWNER_REVIEW_CHECKLIST.md', 'backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md', 'PERFORMANCE_ASSESSMENT_AND_AUDIT_PLAN.md', 'REPOSITORY_MAP.md']) {
    assert.ok(fs.readFileSync(path.join(DOC, name), 'utf8').includes('FREE_TIER_FEASIBILITY_AND_REMAINING_PLAN.md'), `Current navigation missing new evidence/remaining plan: ${name}`);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, 'archive-extras/development/scripts/verify_project.py'), 'utf8').includes('DEVELOPMENT / "tests/free-tier-feasibility.test.js"'), 'new feasibility checks stay wired to central verification');
  const review = fs.readFileSync(path.join(DOC, 'OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.equal((review.match(/^- \[ \]/gm) || []).length, 22, '22 pending acceptance lines retained with product intake replacing deferred Paymob task');
  assert.doesNotMatch(review, /^- \[x\]/gim, 'no agent owner acceptance');
  assert.doesNotMatch(review, /^- \[ \].*Paymob/gm, 'no Paymob task in launch owner gates');
});

