/** Raw deployment guards stay separate from the legacy semantic projection. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { publicDocument } = require('./support/public-document');
const { handlerBaseline } = require('./support/handler-baseline');
const { ROOT, FRONT, run, fixture, write, modify } = require('./support/public-assets');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, FRONT, 'public-scripts.json'), 'utf8'));
const file = (key) => { const hash = createHash('sha256').update(fs.readFileSync(path.join(ROOT, FRONT, 'scripts', `${key}.js`))).digest('hex'); return `runtime/assets/scripts/${key}.${hash}.js`; };

test('public classic scripts preserve reversible extraction identity, deterministic artifacts and dependency order', () => {
  assert.equal(registry.commit, '80725de13e5fb394c5468ac79a805cb57ffb1805');
  assert.deepEqual(Object.keys(registry.scripts), ['storefront', 'bridge']);
  for (const [key, info] of Object.entries(registry.scripts)) {
    const source = fs.readFileSync(path.join(ROOT, FRONT, 'scripts', `${key}.js`));
    const baseline = key === 'storefront' ? Buffer.from(handlerBaseline(`${FRONT}/scripts/storefront.js`, source.toString())) : source;
    assert.equal(baseline.length, info.bytes);
    assert.equal(createHash('sha256').update(baseline).digest('hex'), info.sha256);
    assert.deepEqual(fs.readFileSync(path.join(ROOT, file(key))), source);
    const raw = fs.readFileSync(path.join(ROOT, 'runtime', info.page), 'utf8');
    assert.doesNotMatch(raw, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(raw, /<script[^>]*\b(?:async|defer|type)=?/i);
    const expanded = publicDocument(info.page);
    assert.ok(expanded.includes(`<script>${source}</script>`));
    assert.equal((expanded.match(/<script\b/g) || []).length, (raw.match(/<script\b/g) || []).length);
  }
  assert.match(publicDocument(), /data-rf-action="openD"/); // Actual semantic projection contains no reconstructed event attributes.
  assert.equal(registry.dependencies.length, 7);
  fixture((root) => {
    const before = fs.readdirSync(path.join(root, 'runtime/assets/scripts')).map((name) => [name, fs.readFileSync(path.join(root, 'runtime/assets/scripts', name), 'utf8')]);
    assert.equal(run(root, false).status, 0);
    assert.equal(run(root).status, 0);
    assert.deepEqual(fs.readdirSync(path.join(root, 'runtime/assets/scripts')).map((name) => [name, fs.readFileSync(path.join(root, 'runtime/assets/scripts', name), 'utf8')]), before);
  });
});

const cases = [
  ['registry keys', (r) => modify(r, `${FRONT}/public-scripts.json`, (s) => s.replace('"scripts": {', '"scripts": {"extra": {},')), /Public script keys/],
  ['dependency mode', (r) => modify(r, `${FRONT}/public-scripts.json`, (s) => s.replace('"load": "lazy"', '"load": "parser"')), /Public dependency load mode/],
  ['dependency inventory', (r) => modify(r, `${FRONT}/public-scripts.json`, (s) => { const value = JSON.parse(s); value.dependencies.pop(); return JSON.stringify(value); }), /Public script dependencies/],
  ['unclosed script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</script>\n</body>', '\n</body>')), /Unclosed public script/],
  ['nested script', (r) => modify(r, 'runtime/checkout.html', (s) => s.replace('</script>', '<script src="x.js"></script></script>')), /Unexpected script closing tag/],
  ['unexpected script close', (r) => modify(r, 'runtime/checkout.html', (s) => s.replace('</head>', '</script></head>')), /Unexpected script closing tag/],
  ['missing src', (r) => modify(r, 'runtime/checkout.html', (s) => s.replace(/ src="assets\/scripts\/[^"]+"/, '')), /Inline public script body/],
  ['script source drift', (r) => modify(r, `${FRONT}/scripts/storefront.js`, (s) => s + '\nvoid 0;'), /FileNotFound|Stale script bytes/],
  ['script emitted drift', (r) => modify(r, file('storefront'), (s) => s + '\nvoid 0;'), /Stale script bytes/],
  ['script stale source', (r) => write(r, `${FRONT}/scripts/stale.js`, 'void 0;'), /stale canonical scripts/],
  ['script stale output', (r) => write(r, 'runtime/assets/scripts/stale.js', 'void 0;'), /stale emitted scripts/],
  ['inline script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', '<script>void 0;</script></head>')), /Unexpected public scripts/],
  ['inline body on external script', (r) => modify(r, 'runtime/index.html', (s) => s.replace(/(<script data-rf-script="storefront"[^>]*>)/, '$1void 0;')), /Inline public script body/],
  ['extra script alternate syntax', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', "<SCRIPT SRC='https://foreign.invalid/x.js'></SCRIPT></head>")), /Unexpected public scripts/],
  ['async script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-script="storefront"', 'async data-rf-script="storefront"')), /Invalid public script link/],
  ['deferred script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-script="storefront"', 'defer data-rf-script="storefront"')), /Invalid public script link/],
  ['module script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-script="storefront"', 'type="module" data-rf-script="storefront"')), /Invalid public script link/],
  ['script unsafe path', (r) => modify(r, 'runtime/index.html', (s) => s.replace('src="assets/scripts/storefront.', 'src="../scripts/storefront.')), /Invalid public script link/],
  ['script digest URL drift', (r) => modify(r, 'runtime/index.html', (s) => s.replace('src="assets/scripts/storefront.', 'src="assets/scripts/storefront.0')), /Invalid public script link/],
  ['script dependency order', (r) => modify(r, 'runtime/index.html', (s) => s.replace('src="assets/product-details.js"', 'src="assets/product-tags.js"')), /Invalid public dependency tag/],
  ['script dependency bytes', (r) => modify(r, 'runtime/assets/product-tags.js', (s) => s + '\nvoid 0;'), /Public dependency bytes/],
  ['script registry order', (r) => modify(r, `${FRONT}/public-scripts.json`, (s) => s.replace('assets/product-details.js', 'assets/product-tags.js')), /Public script order registry/],
  ['script duplicate attribute', (r) => modify(r, 'runtime/index.html', (s) => s.replace('data-rf-script="storefront"', 'src="foreign.js" data-rf-script="storefront"')), /Duplicate\/nested script attributes/],
  ['script self-closing tag', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', '<script src="x.js"/></head>')), /Self-closing script element/],
  ['dashboard script activation', (r) => modify(r, 'runtime/dashboard.html', (s) => s.replace('</head>', '<script src="assets/x.js"></script></head>')), /Unexpected public scripts/],
  ['eager vendor script', (r) => modify(r, 'runtime/index.html', (s) => s.replace('</head>', '<script src="assets/vendor/three-bundle.js"></script></head>')), /Unexpected public scripts/],
];
for (const [name, mutate, expected] of cases) test(`public deployment rejects ${name}`, () => fixture((root) => {
  assert.equal(run(root).status, 0, 'Fixture starts valid');
  mutate(root);
  const result = run(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, expected);
}));

test('L6 chunk14 current records preserve canonical ownership, staged-only policy and unfinished customer activation', () => {
  const files = [
    `${FRONT}/README.md`, 'archive-extras/README.md', 'archive-extras/backend/README.md',
    'archive-extras/backend/P8_WORKSPACE_PUBLIC_FLOW_RUNBOOK.md',
    'archive-extras/documentation/CLOUDFLARE_PAGES_STAGING_RUNBOOK.md',
    'archive-extras/documentation/COMPLETE_APPLICATION_LAUNCH_PLAN.md',
    ...['AUDIT_AND_TODO', 'IMPLEMENTATION_LOG', 'CHANGELOG', 'NEXT_SESSIONS_ROADMAP'].map((name) => `archive-extras/development/working-docs/${name}.md`),
  ];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const current = text.slice(text.lastIndexOf('\n## L6 chunk14'));
    for (const marker of ['L6 chunk14', 'Launch preparation, not a demo', 'real deferred checkout entry', 'No public activation', 'GAP-LAUNCH-BINDINGS', 'GAP-LAUNCH-PACKAGE', 'Owner tasks at the end', 'All22 owner checks remain pending', 'Paymob last']) assert.ok(current.includes(marker), `${file}: missing ${marker}`);
  }
  const map = fs.readFileSync(path.join(ROOT, 'archive-extras/documentation/REPOSITORY_MAP.md'), 'utf8');
  assert.match(map, /Version:\*\* 1\.38/);
  assert.match(map, /### 3\.29 L6 chunk7/);
  assert.match(map, /### 3\.30 L6 chunk8/);
  assert.match(map, /### 3\.31 L6 chunk9/);
  assert.match(map, /### 3\.32 L6 chunk10/);
  assert.match(map, /### 3\.33 L6 chunk11/);
  assert.match(map, /### 3\.34 L6 chunk12/);
  assert.match(map, /### 3\.35 L6 chunk13/);
  assert.match(map, /### 3\.36 L6 chunk14/);
  const review = fs.readFileSync(path.join(ROOT, 'archive-extras/documentation/OWNER_REVIEW_CHECKLIST.md'), 'utf8');
  assert.equal((review.match(/^- \[ \]/gm) || []).length, 22);
  assert.doesNotMatch(review, /^- \[x\]/im);
});
