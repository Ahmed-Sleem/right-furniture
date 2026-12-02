const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const RUNTIME = path.join(ROOT, 'runtime');
const EXTRAS = path.join(ROOT, 'archive-extras');

test('runtime is the only static document root and archive-extras holds non-runtime material', () => {
  const rootVisible = fs.readdirSync(ROOT).filter((name) => !name.startsWith('.')).sort();
  assert.deepEqual(rootVisible, ['archive-extras', 'runtime']);
  assert.deepEqual(fs.readdirSync(RUNTIME).sort(), ['assets', 'checkout.html', 'dashboard.html', 'index.html']);
  for (const required of [
    'pre-edit-snapshots', 'version-snapshots', 'source-reference', 'development', 'documentation',
  ]) assert.equal(fs.existsSync(path.join(EXTRAS, required)), true, `missing archive-extras/${required}`);
  assert.equal(fs.existsSync(path.join(ROOT, 'index.html')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'tests')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'archive')), false);
});

test('Pages publishes runtime only, while checkout stays hidden and the scoped footer has no fixed trailing spacer', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8');
  const html = fs.readFileSync(path.join(RUNTIME, 'index.html'), 'utf8');
  assert.match(workflow, /cp -R runtime\/\. _site\//);
  assert.match(workflow, /archive-extras\/ is never published/);
  assert.match(html, /#coView\[hidden\]\{display:none!important\}/);
  assert.match(html, /html\{min-height:100%;background:var\(--ink\);scroll-behavior:smooth;scroll-padding-top:90px\}/);
  assert.match(html, /body\{min-height:100dvh;[^}]*background:var\(--bg\)/);
  assert.match(html, /footer>\.fi\{display:block\}/);
  assert.match(html, /\.fi\{max-width:1440px;margin:auto;padding:clamp\(56px,8vw,110px\) var\(--pad\) max\(0px,env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(html, /body\.cop>footer#why\{display:none!important\}/);
  assert.doesNotMatch(html, /footer div\{display:block;gap:0\}/, 'a broad footer div override can conflict with footer component layout');
});
