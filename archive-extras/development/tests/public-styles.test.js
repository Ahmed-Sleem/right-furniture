const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { publicDocument } = require('./support/public-document');
const ROOT = path.resolve(__dirname, '../../..');
const FRONT = 'archive-extras/frontend';
const builder = path.join(ROOT, 'archive-extras/development/scripts/build_public_styles.py');
function run(root, check = true) {
  return spawnSync('python3', ['-c', `import sys;sys.dont_write_bytecode=True;import importlib.util;from pathlib import Path;s=importlib.util.spec_from_file_location('styles',${JSON.stringify(builder)});m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.ROOT=Path(${JSON.stringify(root)});m.SOURCE=m.ROOT/'${FRONT}';m.RUNTIME=m.ROOT/'runtime';m.build(${check ? 'True' : 'False'})`], { encoding: 'utf8' });
}
function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-public-styles-'));
  try {
    for (const name of [FRONT, 'runtime/assets/styles', 'runtime/assets/fonts']) fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
    for (const name of ['index', 'checkout', 'dashboard']) fs.copyFileSync(path.join(ROOT, `runtime/${name}.html`), path.join(root, `runtime/${name}.html`));
    fn(root);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const write = (root, name, data) => fs.writeFileSync(path.join(root, name), data);
const modify = (root, name, fn) => write(root, name, fn(fs.readFileSync(path.join(root, name), 'utf8')));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, `${FRONT}/fonts.json`), 'utf8'));
const styles = fs.readdirSync(path.join(ROOT, 'runtime/assets/styles'));
const base = styles.find((name) => name.startsWith('base.'));

test('public stylesheet artifacts are byte-exact, deterministic, offline and deploy with runtime only', () => {
  assert.equal(run(ROOT).status, 0);
  fixture((root) => {
    const before = fs.readdirSync(path.join(root, 'runtime/assets/styles')).map((name) => [name, fs.readFileSync(path.join(root, 'runtime/assets/styles', name), 'utf8')]);
    assert.equal(run(root, false).status, 0);
    assert.equal(run(root).status, 0);
    assert.deepEqual(fs.readdirSync(path.join(root, 'runtime/assets/styles')).map((name) => [name, fs.readFileSync(path.join(root, 'runtime/assets/styles', name), 'utf8')]), before);
  });
  // Immutable extraction evidence from the pre-extraction public documents; not a new design.
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, `${FRONT}/extraction.json`), 'utf8'));
  assert.equal(baseline.commit, '55a38d1c939f831b5865a35074ebdd36a4525ed7');
  for (const [key, info] of Object.entries(baseline.styles)) {
    const bytes = fs.readFileSync(path.join(ROOT, `${FRONT}/styles/${key}.css`));
    assert.equal(bytes.length, info.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), info.sha256);
    if (key === 'dashboard') {
      const original = Buffer.concat([bytes, Buffer.from('  ')]);
      assert.equal(original.length, info.originalBytes);
      assert.equal(createHash('sha256').update(original).digest('hex'), info.originalSha256);
    }
  }
  assert.equal(Object.keys(baseline.styles).length, 6);
  for (const page of ['index.html', 'checkout.html', 'dashboard.html']) {
    const raw = fs.readFileSync(path.join(ROOT, 'runtime', page), 'utf8');
    assert.doesNotMatch(raw, /<style\b|fonts\.(googleapis|gstatic)\.com/i);
    const projection = publicDocument(page);
    assert.match(projection, /<style/);
    assert.equal((projection.match(/<script\b/g) || []).length, (raw.match(/<script\b/g) || []).length);
  }
});

const cases = [
  ['source drift', (r) => modify(r, `${FRONT}/styles/base.css`, (s) => s + '\nbody{color:red}'), /Stale CSS|FileNotFound/],
  ['emitted drift', (r) => modify(r, `runtime/assets/styles/${base}`, (s) => s + 'x'), /Stale CSS bytes/],
  ['stale emitted output', (r) => write(r, 'runtime/assets/styles/stale.css', 'x'), /stale emitted styles/],
  ['stale canonical source', (r) => write(r, `${FRONT}/styles/stale.css`, 'x'), /stale canonical styles/],
  ['CSS URL dependency', (r) => modify(r, `${FRONT}/styles/base.css`, (s) => s + 'a{background:url(https://example.invalid/x)}'), /Unexpected CSS dependency/],
  ['CSS import', (r) => modify(r, `${FRONT}/styles/base.css`, (s) => s + '@import "x.css";'), /Unexpected CSS dependency/],
  ['font bytes', (r) => write(r, `runtime/assets/fonts/${manifest.faces[0].file}`, 'bad'), /Font bytes/],
  ['font license', (r) => write(r, `runtime/assets/fonts/${manifest.packages[0].license}`, 'bad'), /Font license hash/],
  ['stale font', (r) => write(r, 'runtime/assets/fonts/stale.woff2', 'bad'), /stale public font assets/],
  ['font provenance', (r) => modify(r, `${FRONT}/fonts.json`, (s) => s.replace('5.3.2', '5.3.3')), /Pinned font package provenance/],
  ['inline element', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', '<style>body{}</style></head>')), /Inline\/external public stylesheet/],
  ['external font request', (r) => modify(r, 'runtime/dashboard.html', (s) => s.replace('</head>', '<link href="https://fonts.googleapis.com/css" rel="stylesheet"></head>')), /Inline\/external public stylesheet/],
  ['external connection hint', (r) => modify(r, 'runtime/dashboard.html', (s) => s.replace('</head>', '<link href="https://example.invalid" rel="preconnect"></head>')), /External font connection hint/],
  ['external extra stylesheet alternate syntax', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', "<link href='https://example.invalid/a.css' rel='stylesheet'></head>")), /Unexpected public stylesheet/],
  ['unsafe stylesheet path', (r) => modify(r, 'runtime/index.html', (s) => s.replace('href="assets/styles/base.', 'href="../styles/base.')), /Invalid CSS link/],
  ['wrong style ID', (r) => modify(r, 'runtime/index.html', (s) => s.replace('id="rf-intro-styles"', 'id="wrong"')), /Invalid CSS link/],
  ['wrong cascade', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-style="base"', 'data-rf-style="intro"')), /Invalid CSS link/],
  ['missing stylesheet', (r) => modify(r, 'runtime/checkout.html', (s) => s.replace(/<link rel="stylesheet"[^>]+>/, '')), /Unexpected public stylesheet/],
  ['duplicate link attribute', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-style="fonts"', 'rel="preload" data-rf-style="fonts"')), /Duplicate link attributes/],
];
for (const [name, mutate, expected] of cases) test(`public assets reject ${name} in isolated real build/check fixture`, () => fixture((root) => {
  assert.equal(run(root).status, 0, 'Fixture starts valid');
  mutate(root);
  const result = run(root);
  assert.notEqual(result.status, 0, name);
  assert.match(result.stderr, expected);
}));

test('L6 public assets documentation keeps offline ownership, staged-only CSP and unfinished checkout explicit', () => {
  const required = [
    ['archive-extras/frontend/README.md', 'not checkout activation', 'not deployed/full CSP', 'revision/CAS'],
    ['archive-extras/README.md', 'L6 chunk6', 'not deployed/full CSP', 'Checkout remains disabled'],
    ['archive-extras/backend/README.md', 'L6 chunk6', 'not deployed/full CSP', 'cart write-back'],
    ['archive-extras/backend/P8_WORKSPACE_PUBLIC_FLOW_RUNBOOK.md', 'L6 chunk6', 'Not deployed/full CSP', 'All22 owner checks pending'],
    ['archive-extras/documentation/README.md', 'Now: L6 chunk6', 'not deployed/full CSP', 'remain unfinished'],
    ['archive-extras/documentation/REPOSITORY_MAP.md', 'Version:** 1.27', '3.28 L6 chunk6', 'checkout disabled/all22 owner checks pending'],
    ['archive-extras/documentation/CLOUDFLARE_PAGES_STAGING_RUNBOOK.md', 'L6 chunk6', 'not a deployed/full CSP', 'Checkout remains disabled'],
    ['archive-extras/documentation/COMPLETE_APPLICATION_LAUNCH_PLAN.md', 'Current checkpoint (L6 chunk6', 'full/deployed CSP', 'revision/CAS'],
    ['archive-extras/documentation/OWNER_REVIEW_CHECKLIST.md', 'not full CSP or customer acceptance', 'All your review items remain pending'],
    ...['IMPLEMENTATION_LOG', 'CHANGELOG', 'AUDIT_AND_TODO', 'NEXT_SESSIONS_ROADMAP'].map((name) => [`archive-extras/development/working-docs/${name}.md`, 'L6 chunk6 public styles', 'Test-only style-element/font CSP', 'All22 owner checks pending']),
  ];
  for (const [file, ...markers] of required) {
    const doc = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const marker of markers) assert.ok(doc.includes(marker), `${file}: missing ${marker}`);
  }
});
