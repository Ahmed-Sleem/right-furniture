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
  assert.deepEqual(fs.readdirSync(RUNTIME).sort(), ['assets', 'checkout.html', 'dashboard.html', 'index.html', 'robots.txt']);
  for (const required of [
    'pre-edit-snapshots', 'version-snapshots', 'source-reference', 'development', 'documentation',
  ]) assert.equal(fs.existsSync(path.join(EXTRAS, required)), true, `missing archive-extras/${required}`);
  assert.equal(fs.existsSync(path.join(ROOT, 'index.html')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'tests')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'archive')), false);
});

test('Pages publishes runtime only, checkout stays hidden, and the scoped footer owns its dark geometry', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8');
  const html = fs.readFileSync(path.join(RUNTIME, 'index.html'), 'utf8');
  assert.match(workflow, /cp -R runtime\/\. _site\//);
  assert.match(workflow, /archive-extras\/ is never published/);
  assert.match(html, /#coView\[hidden\]\{display:none!important\}/);
  assert.match(html, /html\{min-height:100%;background:var\(--ink\);scroll-behavior:smooth;scroll-padding-top:90px;overscroll-behavior-y:none\}/);
  assert.match(html, /body\{min-height:100dvh;[^}]*background:var\(--bg\)[^}]*overscroll-behavior-y:none/);
  assert.match(html, /footer>\.fi\{display:block\}/);
  assert.match(html, /\.fi\{max-width:1440px;margin:auto;padding:clamp\(56px,8vw,110px\) var\(--pad\) min\(12px,env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(html, /\.fi \.fb\{[^}]*padding:56px 0 clamp\(16px,2vw,24px\)\}/);
  assert.match(html, /\.fi \.fb\{align-items:flex-start;padding:42px 0 16px\}/);
  assert.match(html, /\.wh\{display:block;max-width:760px;padding-bottom:44px\}/);
  assert.match(html, /\.fv \.wc\{[^}]*display:flex;flex-direction:column;align-items:flex-start;gap:0;min-width:0/);
  assert.match(html, /\.wi\{[^}]*aspect-ratio:1[^}]*flex:0 0 58px/);
  assert.match(html, /\.wi svg\{width:26px;height:26px;display:block;flex:none\}/);
  assert.match(html, /body\.cop>footer#why\{display:none!important\}/);
  assert.doesNotMatch(html, /footer\s+div\s*\{/, 'a broad footer descendant rule can distort component geometry');
});


test('staging SEO and policy hub stay non-indexable, honest, and linked from public surfaces', () => {
  const html = fs.readFileSync(path.join(RUNTIME, 'index.html'), 'utf8');
  const checkout = fs.readFileSync(path.join(RUNTIME, 'checkout.html'), 'utf8');
  const robots = fs.readFileSync(path.join(RUNTIME, 'robots.txt'), 'utf8');
  assert.match(html, /<meta name="description" content="Explore RIGHT FURNITURE premium solid natural wood furniture, with a 3-year warranty and zero-tools assembly\.">/);
  assert.match(html, /<meta name="robots" content="noindex,nofollow,noarchive">/);
  assert.match(checkout, /<meta name="robots" content="noindex,nofollow,noarchive">/);
  assert.doesNotMatch(html, /<link rel="canonical"/);
  assert.doesNotMatch(checkout, /<link rel="canonical"/);
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \/$/m);
  assert.doesNotMatch(robots, /Disallow: \/$/m);
  for (const policy of ['delivery-policy', 'returns-policy', 'warranty-policy', 'privacy-policy', 'terms-policy']) {
    assert.match(html, new RegExp(`id="${policy}"`));
    assert.match(html, new RegExp(`href="#${policy}"`));
  }
  assert.match(html, /The fixed shipping fee is EGP 1,000\./);
  assert.match(html, /Customers may inspect the item before accepting shipment\./);
  assert.match(html, /no change-of-mind or free-reason return/);
  assert.match(html, /14 days for repair, replacement, or refund/);
  assert.match(html, /tel:\+201222290290/);
  assert.doesNotMatch(html, /Furniture delivered across Egypt|NEXT-DAY DELIVERY|RIGHT BEDSIDES|RIGHT DRESSERS/);
});
