'use strict';
// Test-only projection: preserve old CSS/script semantic checks against REAL deployed linked bytes.
// Raw public-document/build tests run separately; this is never a deploy transform.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '../../../..');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive-extras/frontend/public-styles.json'), 'utf8'));
const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive-extras/frontend/public-scripts.json'), 'utf8'));
function publicDocument(page = 'index.html') {
  assert.ok(Object.hasOwn(registry.pages, page), 'Unknown public page');
  const document = fs.readFileSync(path.join(ROOT, 'runtime', page), 'utf8');
  const seen = [];
  const projected = document.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (link) => {
    const key = link.match(/data-rf-style="([^"]+)"/)?.[1];
    const item = registry.styles.find((item) => item.key === key);
    assert.ok(item, 'Unregistered stylesheet');
    seen.push(key);
    const href = link.match(/href="([^"]+)"/)?.[1];
    assert.match(href || '', new RegExp(`^assets/styles/${key}\\.([a-f0-9]{64})\\.css$`), 'Unsafe stylesheet path');
    const css = fs.readFileSync(path.join(ROOT, 'runtime', href), 'utf8');
    const hash = createHash('sha256').update(css).digest('hex');
    assert.equal(href, `assets/styles/${key}.${hash}.css`, 'Deployed CSS integrity');
    assert.equal(link, `<link rel="stylesheet" data-rf-style="${key}"${item.id ? ` id="${item.id}"` : ''} href="${href}">`);
    return `<style${item.id ? ` id="${item.id}"` : ''}>${css}</style>`;
  });
  assert.deepEqual(seen, registry.pages[page], 'Deployed CSS cascade');
  const scriptKeys = [];
  const result = projected.replace(/<script data-rf-script="([^"]+)" src="([^"]+)"><\/script>/g, (tag, key, src) => {
    assert.ok(Object.hasOwn(scripts.scripts, key), 'Unregistered public script');
    assert.match(src, new RegExp(`^assets/scripts/${key}\\.([a-f0-9]{64})\\.js$`), 'Unsafe script path');
    const source = fs.readFileSync(path.join(ROOT, 'runtime', src), 'utf8');
    const hash = createHash('sha256').update(source).digest('hex');
    assert.equal(src, `assets/scripts/${key}.${hash}.js`, 'Deployed script integrity');
    scriptKeys.push(key);
    return `<script>${source}</script>`;
  });
  assert.deepEqual(scriptKeys, scripts.pages[page].filter((item) => item.key).map((item) => item.key), 'Deployed script projection order');
  return result;
}
module.exports = { publicDocument };
if (require.main === module) process.stdout.write(publicDocument(process.argv[2]));
