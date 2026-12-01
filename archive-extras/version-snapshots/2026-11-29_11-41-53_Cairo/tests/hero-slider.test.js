const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const liquidManifest = JSON.parse(fs.readFileSync('assets/intro/liquid-morph-manifest.json', 'utf8'));

const exitStart = html.indexOf('exitDistance(g){');
const exitEnd = html.indexOf('\npose(g,x,f,ry)', exitStart);
if (exitStart < 0 || exitEnd < 0) throw new Error('Could not locate the production 3D exit-distance calculation');
const exitMethod = html.slice(exitStart, exitEnd);

function exitDistance(view) {
  const context = {};
  vm.runInNewContext(`globalThis.measure=({${exitMethod}}).exitDistance`, context);
  return context.measure.call(view, view.model);
}

function readLossyWebpDimensions(buffer) {
  assert.equal(buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(buffer.subarray(8, 12).toString('ascii'), 'WEBP');
  assert.equal(buffer.subarray(12, 16).toString('ascii'), 'VP8 ');
  assert.equal(buffer.subarray(23, 26).toString('hex'), '9d012a');
  return {
    width: buffer.readUInt16LE(26) & 0x3fff,
    height: buffer.readUInt16LE(28) & 0x3fff,
  };
}

test('3D exit distance and soft contact shadows remain intact for the product 3D stage', () => {
  for (const view of [
    { cam: { position: { x: 0, y: 3, z: 10 }, fov: 30, aspect: 1.8, view: { enabled: true, fullWidth: 1000, offsetX: -150 } }, look: 0, model: { userData: { b: 2.6 } } },
    { cam: { position: { x: 0, y: 1, z: 9 }, fov: 30, aspect: 0.48, view: null }, look: 0, model: { userData: { b: 2.6 } } },
  ]) {
    const distance = exitDistance(view);
    const depth = Math.hypot(view.cam.position.x, view.cam.position.y - view.look, view.cam.position.z);
    const half = Math.tan(view.cam.fov * Math.PI / 360) * depth * view.cam.aspect;
    const offset = view.cam.view?.enabled ? view.cam.view.offsetX / view.cam.view.fullWidth : 0;
    assert.ok(distance - (view.model.userData.b || 2.6) * 1.8 > half * (1 + 2 * Math.abs(offset)));
  }
  assert.match(html, /PCFSoftShadowMap/);
  assert.match(html, /createRadialGradient\(128,128,0,128,128,112\)/);
});

test('liquid-morph intro uses exactly three local 16:9 WebP room slides with supplied alt text and focus points', () => {
  assert.equal(liquidManifest.format, 'webp');
  assert.equal(liquidManifest.slides.length, 3);
  assert.deepEqual(liquidManifest.slides.map((slide) => slide.focus), [.6, .35, .75]);

  for (const [index, slide] of liquidManifest.slides.entries()) {
    const expected = `assets/intro/room-${index + 1}.webp`;
    assert.equal(slide.webp, expected);
    assert.ok(slide.alt.length > 20, 'each slide needs useful alternative text');
    const image = fs.readFileSync(expected);
    assert.equal(image.length, slide.bytes);
    assert.equal(require('node:crypto').createHash('sha256').update(image).digest('hex'), slide.sha256);
    assert.deepEqual(readLossyWebpDimensions(image), { width: 1376, height: 768 });
    assert.match(html, new RegExp(`<img[^>]*class="intro-fb(?: is-active)?"[^>]*alt="${slide.alt}"[^>]*src="${expected}"`));
  }
  assert.match(html, /<link rel="preload" as="image" type="image\/webp" href="assets\/intro\/room-1\.webp">/);
  assert.doesNotMatch(html, /data:image\/webp;base64/i);
});

test('intro markup is a full-screen three-slide liquid morph with controls and real shop target, without the replaced wheel or 3D hero identifiers', () => {
  const intro = html.match(/<main id="intro"[\s\S]*?<\/main>/);
  assert.ok(intro, 'expected #intro main');
  assert.equal((intro[0].match(/class="intro-fb/g) || []).length, 3);
  assert.equal((intro[0].match(/<article class="intro-text">/g) || []).length, 3);
  assert.equal((intro[0].match(/<button type="button" aria-label="Show slide /g) || []).length, 3);
  assert.match(intro[0], /id="introLiquidCanvas"/);
  assert.match(intro[0], /class="intro-ring"/);
  assert.match(html, /<section id="shop">/);
  assert.doesNotMatch(html, /DESKTOP_POOL|MOBILE_POOL|wheelLocked|intro-brand|intro-card|introStage|introHero|introTop/);
  assert.doesNotMatch(html, /<header class="hero"|id="hc"|const HERO_IDS=|function showHero\(/);
});

test('the liquid-morph runtime preserves the specified sweep, iris, rise, flowmap, letter-mask, input, fallback, and cursor contracts inside its own IIFE', () => {
  const start = html.indexOf('/* Scoped intro (#intro): supplied liquid-morph');
  const end = html.indexOf('\n/* shop */', start);
  assert.ok(start >= 0 && end > start, 'expected isolated liquid intro IIFE before shop code');
  const source = html.slice(start, end);

  for (const snippet of [
    'next % 3',
    'flowTextures = [0, 1]',
    'activeFrames = 150',
    'progress > .45 ? next : current',
    'now - activatedAt > 6500',
    'targetProgress = targetProgress > .3 ? 1 : 0',
    'event.key === "ArrowRight"',
    'event.key === "ArrowLeft"',
    'root.classList.add("is-webgl")',
    'root.classList.remove("is-webgl")',
    'whenHeroReady: () => heroReady',
    'history.scrollRestoration = "manual"',
  ]) assert.ok(source.includes(snippet), `missing intro contract: ${snippet}`);

  assert.match(source, /float front=\(vr<\.5\?x\*\.7:vr<1\.5\?length/);
  assert.match(source, /color\+=vec3\(\.95,\.75,\.45\)\*edge\*\.1\+vec3\(1\.,\.92,\.8\)\*pow\(edge,8\.\)\*\.3/);
  assert.match(source, /float lens=1\.-smoothstep/);
  assert.match(source, /22 \* ringScale \* lensVisibility \/ H/);
  assert.match(source, /overControl \? \(pressed \? \.2 : \.28\) : pressed \? \.7 : 1/);
  assert.match(source, /if \(!progress && !targetProgress && !dragging && !reduced/);
  assert.match(html, /touch-action:pan-y/);
});

test('intro CSS remains scoped, uses an opacity CSS fallback, shows a 44px ring only for fine pointers, and respects reduced motion', () => {
  const style = html.match(/<style id="rf-intro-styles">([\s\S]*?)<\/style>/);
  assert.ok(style);
  const css = style[1];
  for (const required of [
    '#intro{',
    '#intro .intro-fb.is-active{opacity:1}',
    '#intro.is-webgl .intro-canvas{opacity:1}',
    '#intro .intro-ring{',
    'width:44px;height:44px;margin:-22px',
    '@media(hover:hover) and (pointer:fine)',
    '@media(prefers-reduced-motion:reduce)',
  ]) assert.ok(css.includes(required), `missing intro CSS contract: ${required}`);
  assert.doesNotMatch(css, /(^|\n)\s*\.fb\b|(^|\n)\s*\.tx\b|(^|\n)\s*\.ring\b/);
});

test('obsolete 3D hero runtime stays removed while the product Three.js bundle remains deferred', () => {
  assert.doesNotMatch(html, /<script src="assets\/vendor\/three-bundle\.js"><\/script>/);
  assert.match(html, /function ensureThree\(\)/);
  assert.match(html, /s\.src="assets\/vendor\/three-bundle\.js"/);
  assert.match(html, /ensureThree\(\)\.catch\(\(\)=>\{\}\)/);
  assert.match(html, /class V\{/);
  assert.match(html, /function getModel\(/);
});
