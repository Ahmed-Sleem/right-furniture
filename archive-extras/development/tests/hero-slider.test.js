const { publicDocument } = require('./support/public-document');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
process.chdir(RUNTIME);

const html = publicDocument();
const cutoutManifest = JSON.parse(fs.readFileSync('assets/intro/product-cutout-showcase-manifest.json', 'utf8'));

const exitStart = html.indexOf('exitDistance(g){');
const exitEnd = html.indexOf('\npose(g,x,f,ry)', exitStart);
if (exitStart < 0 || exitEnd < 0) throw new Error('Could not locate the production 3D exit-distance calculation');
const exitMethod = html.slice(exitStart, exitEnd);
const introStart = html.indexOf('/* Scoped intro (#intro): supplied Product Cutout Showcase');
const introEnd = html.indexOf('\n/* shop */', introStart);
if (introStart < 0 || introEnd < 0) throw new Error('Could not locate the production product-cutout intro IIFE');
const introSource = html.slice(introStart, introEnd);

function exitDistance(view) {
  const context = {};
  vm.runInNewContext(`globalThis.measure=({${exitMethod}}).exitDistance`, context);
  return context.measure.call(view, view.model);
}

function readVp8xWebpDimensions(buffer) {
  assert.equal(buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(buffer.subarray(8, 12).toString('ascii'), 'WEBP');
  assert.equal(buffer.subarray(12, 16).toString('ascii'), 'VP8X');
  return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
}

class ClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.filter(Boolean).forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : !!force;
    enabled ? this.values.add(name) : this.values.delete(name);
    return enabled;
  }
}

function dataKey(name) { return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()); }

class FakeText {
  constructor(value) { this.textContent = value; this.parentElement = null; }
}

class FakeElement {
  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
    this.style = { setProperty(name, value) { this[name] = String(value); } };
    this.classList = new ClassList();
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.parentElement = null;
    this._className = '';
    this._textContent = '';
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.offsetWidth = 1;
  }
  set className(value) { this._className = value; value.split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name)); }
  get className() { return this._className; }
  set textContent(value) { this._textContent = String(value); this.children = []; }
  get textContent() { return this._textContent; }
  append(...children) {
    children.forEach((child) => { if (child) { child.parentElement = this; this.children.push(child); } });
    return children.at(-1);
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); if (name.startsWith('data-')) this.dataset[dataKey(name.slice(5))] = String(value); }
  getAttribute(name) { return this.attributes.get(name) || null; }
  addEventListener(type, listener) { const listeners = this.listeners.get(type) || []; listeners.push(listener); this.listeners.set(type, listeners); }
  dispatch(type, event = {}) { (this.listeners.get(type) || []).forEach((listener) => listener({ target: this, preventDefault() {}, ...event })); }
  matches(selector) {
    return selector.split(',').some((part) => {
      const match = part.trim().match(/^([a-z]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:=[^\]]+)?\])?$/i);
      if (!match) return false;
      const [, tag, className, attribute] = match;
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      if (className && !this.classList.contains(className)) return false;
      if (attribute && !this.attributes.has(attribute) && !(attribute.startsWith('data-') && this.dataset[dataKey(attribute.slice(5))] !== undefined)) return false;
      return true;
    });
  }
  closest(selector) { for (let node = this; node; node = node.parentElement) if (node.matches && node.matches(selector)) return node; return null; }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches && child.matches(selector)) return child;
      const nested = child.querySelector && child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
  getBoundingClientRect() {
    const measured = this._textContent ? this._textContent.length * 58 : this.clientWidth;
    return { left: 0, top: 0, width: measured || 1, height: this.clientHeight || 1 };
  }
}

function fixtureNode(tag, className) { const element = new FakeElement(tag); element.className = className; return element; }

async function mountCutoutIntro({ width, height, reduced = false } = { width: 1440, height: 900 }) {
  const root = new FakeElement('main');
  root.clientWidth = width;
  root.clientHeight = height;
  const wordLayer = fixtureNode('div', 'rf-cutout-words');
  const productLayer = fixtureNode('div', 'rf-cutout-products');
  const ui = fixtureNode('div', 'rf-cutout-ui');
  const infoLayer = fixtureNode('div', 'rf-cutout-info-list');
  const thumbnails = fixtureNode('nav', 'rf-cutout-thumbnails');
  const controls = fixtureNode('div', 'rf-cutout-controls');
  const count = fixtureNode('span', 'rf-cutout-count');
  const progress = fixtureNode('span', 'rf-cutout-progress');
  progress.append(fixtureNode('i', ''));
  const previous = fixtureNode('button', 'rf-cutout-previous');
  const next = fixtureNode('button', 'rf-cutout-next');
  const announcement = fixtureNode('span', 'rf-cutout-announcement');
  ui.append(infoLayer, thumbnails, controls, announcement);
  controls.append(count, progress, previous, next);
  root.append(wordLayer, productLayer, ui);

  const body = new FakeElement('body');
  const globalListeners = new Map();
  const frameQueue = [];
  let clock = 0;
  const catalog = [
    { id: 'right-sofa', n: 'RIGHT SOFA', c: 'Sofa', f: 'Greige', p: 34900 },
    { id: 'flick', n: 'FLICK', c: 'Armchair', f: 'Walnut / natural linen', p: 17800 },
    { id: 'right-bed', n: 'RIGHT BED', c: 'Bed', f: 'Natural / off-white', p: 25100 },
    { id: 'couchy', n: 'COUCHY', c: 'Sofa', f: 'Blue', v: [{ p: 27900 }, { p: 29900 }] },
    { id: 'ety', n: 'ETY', c: 'Dining set', f: 'Natural brown', p: 39800 },
    { id: 'drobe-3', n: 'DROBE 3', c: 'Wardrobe', f: 'Walnut brown', p: 28000 },
    { id: 'tri', n: 'TRI', c: 'Armchair', f: 'Blue', p: 15800 },
  ];
  class FakeImage {
    set src(value) { this._src = value; }
    decode() { return Promise.resolve(); }
  }
  const context = {
    Math, Number, String, Array, Object, Set, Map, Promise, Image: FakeImage,
    performance: { now: () => clock }, document: {
      getElementById: (id) => id === 'intro' ? root : null,
      createElement: (tag) => new FakeElement(tag), createTextNode: (value) => new FakeText(value), body,
      activeElement: { tagName: 'BODY' }, fonts: { ready: Promise.resolve() }, hidden: false,
    },
    matchMedia: (query) => ({ matches: reduced && query.includes('prefers-reduced-motion') }),
    requestAnimationFrame: (callback) => { frameQueue.push(callback); return frameQueue.length; },
    cancelAnimationFrame: () => {},
    addEventListener: (type, listener) => { const listeners = globalListeners.get(type) || []; listeners.push(listener); globalListeners.set(type, listeners); },
    IntersectionObserver: class { constructor(callback) { this.callback = callback; } observe(target) { this.callback([{ isIntersecting: true, target }]); } },
    RF_PRODUCT_CATALOG: catalog,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(introSource, context);
  await context.__RF_INTRO.whenHeroReady();
  const tick = (milliseconds = 16.667) => {
    const callback = frameQueue.shift();
    assert.ok(callback, 'expected a scheduled animation frame');
    clock += milliseconds;
    callback(clock);
  };
  const dispatchGlobal = (type, event) => (globalListeners.get(type) || []).forEach((listener) => listener(event));
  return { root, api: context.__RF_INTRO, context, tick, dispatchGlobal, layers: { wordLayer, productLayer, infoLayer, thumbnails, previous, next, count, announcement } };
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

test('product-cutout intro uses five local transparent WebP pieces from the supplied reference at every viewport', () => {
  assert.equal(cutoutManifest.intro, 'product-cutout-showcase-v1');
  assert.equal(cutoutManifest.format, 'webp');
  assert.equal(cutoutManifest.desktopAndMobileAssets, 'same responsive product cutouts');
  assert.equal(cutoutManifest.products.length, 5);
  const expected = ['right-sofa', 'flick', 'couchy', 'ety', 'tri'];
  const suppliedSources = {
    'right-sofa': ['476daad1-3cb4-422c-a09f-0d57ed3227a9_removalai_preview.png', '9b02e88aa346ee8d45dcb22837a6ee11ca66f2010068e8775cc8060cf38b80a5'],
    flick: ['5914c331-cb53-48ea-8d23-654ee4e01519_removalai_preview.png', '594ce147c6bfbe947e6f0264fd460d135e3a259f02666495bf97e5c67d3a1e43'],
    couchy: ['5e99274a-fbfe-4255-95bc-fde030ec4b69_removalai_preview.png', 'e03fc9a6aa8ea68df6f7a6a27dbe67385e8c88d977ce62d874da8b3028673895'],
    ety: ['d757da1b-69a0-41e2-bf73-26c483270c8a_removalai_preview.png', '62437f2e37b0801541f5e6addb9d2c02fa7f8a6e8e8082105ec650f8fe14c705'],
    tri: ['85a81c7c-d53a-4a53-abe3-6698f4efe4de_removalai_preview.png', '42ed7c2113bccb74956095f92dae98c2731f020348f802f76ab96f7eb8e737d6'],
  };
  assert.deepEqual(cutoutManifest.products.map((entry) => entry.id), expected);
  for (const entry of cutoutManifest.products) {
    const image = fs.readFileSync(entry.asset);
    assert.equal(image.length, entry.bytes);
    assert.equal(crypto.createHash('sha256').update(image).digest('hex'), entry.sha256);
    assert.equal(Boolean(image[20] & 0x10), true, `${entry.id} must retain WebP alpha`);
    assert.deepEqual(readVp8xWebpDimensions(image), { width: entry.pixelSize[0], height: entry.pixelSize[1] });
    assert.deepEqual([entry.provenance?.sourceFile, entry.provenance?.sourceSha256], suppliedSources[entry.id]);
    assert.equal(entry.provenance?.uploadArchive?.originalName, 'no background.zip.txt');
    assert.equal(entry.provenance?.uploadArchive?.sha256, 'e4930bcba3b9b97cba326d2f6a308a0ea31f5eb56a5632d6b51afdfb6a2bc930');
    assert.equal(entry.provenance?.crop?.width, entry.pixelSize[0]);
    assert.equal(entry.provenance?.crop?.height, entry.pixelSize[1]);
    assert.equal(entry.provenance?.crop?.alphaThresholdPercent, 5);
    assert.equal(entry.provenance?.crop?.safetyBorderPixels, 23);
    assert.match(html, new RegExp(`href="${entry.asset.replaceAll('/', '\\/')}"`));
    assert.match(introSource, new RegExp(`src: "${entry.asset.replaceAll('/', '\\/')}", w: ${entry.pixelSize[0]}, h: ${entry.pixelSize[1]},`));
  }
  assert.doesNotMatch(html, /data:image\/webp;base64/i);
  assert.doesNotMatch(introSource, /assets\/intro\/room-[123]\.webp/);
});

test('intro markup is a no-copy accessible product showcase while the storefront shop remains below it', () => {
  const intro = html.match(/<main id="intro"[\s\S]*?<\/main>/);
  assert.ok(intro, 'expected #intro main');
  assert.match(intro[0], /<h1 class="rf-cutout-sr">Right Furniture featured collection<\/h1>/);
  assert.match(intro[0], /aria-label="Featured pieces"/);
  assert.match(intro[0], /aria-live="polite"/);
  assert.match(intro[0], /aria-label="Previous featured piece"/);
  assert.match(intro[0], /aria-label="Next featured piece"/);
  assert.doesNotMatch(intro[0], /<canvas|intro-fb|intro-text|intro-button|introLiquidCanvas|intro-ring|<article/);
  assert.match(html, /<section id="shop">/);
  assert.doesNotMatch(html, /DESKTOP_POOL|MOBILE_POOL|wheelLocked|intro-brand|intro-card|introStage|introHero|introTop/);
  assert.doesNotMatch(html, /<header class="hero"|id="hc"|const HERO_IDS=|function showHero\(/);
});

test('cutout runtime waits for the five images, derives products from the shared catalog, and supports controls, keys, swipe, and product opening', async () => {
  for (const required of [
    'const AUTOPLAY_MS = 6500', 'const catalog = Array.isArray(window.RF_PRODUCT_CATALOG)',
    'Promise.all([fontsReady, ...products.map(product => decodeImage(product.src))])',
    'root.classList.add("is-ready")', 'new IntersectionObserver', 'function' /* basic parse anchor */,
    'window.openP(itemIndex, shop)', 'event.key === "ArrowRight"', 'event.key === "ArrowLeft"',
  ]) assert.ok(introSource.includes(required), `missing cutout intro contract: ${required}`);
  assert.match(introSource, /root\.addEventListener\("pointerup"/);
  assert.match(introSource, /Math\.abs\(event\.clientX - swipeStartX\) > 50/);
  assert.match(introSource, /product\.shadow\.style\.setProperty\("--rf-cutout-light-x"/);
  assert.match(introSource, /if \(!paused && !document\.hidden && now - switchedAt > AUTOPLAY_MS\)/);

  const fixture = await mountCutoutIntro({ width: 1440, height: 900 });
  assert.equal(fixture.api.getState().ready, true, 'the hero is only released after every product image is decoded');
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.api.getState().ids)), ['right-sofa', 'flick', 'couchy', 'ety', 'tri']);
  assert.equal(fixture.api.getState().count, 5);
  assert.equal(fixture.layers.thumbnails.children.length, 5);
  assert.equal(fixture.layers.infoLayer.children.length, 5);
  assert.equal(fixture.layers.count.textContent, '01 / 05');
  assert.deepEqual(
    fixture.layers.thumbnails.children.map(button => button.getAttribute('aria-label')),
    ['Show RIGHT SOFA', 'Show FLICK', 'Show COUCHY', 'Show ETY', 'Show TRI'],
    'each visible cutout keeps the shared catalog product identity rather than inheriting another piece’s label',
  );
  assert.deepEqual(
    fixture.layers.infoLayer.children.map(info => info.children.map(child => child.tagName)),
    Array.from({ length: 5 }, () => ['P', 'DIV']),
    'each intro caption must contain only its description and action/price row, not catalog type or finish metadata',
  );
  assert.deepEqual(
    fixture.layers.infoLayer.children.map(info => info.children[0].textContent),
    [
      'A modular sofa with clean architectural lines and balanced proportions.',
      'A nostalgic lounge chair with a sturdy beechwood frame and soft linen upholstery.',
      'A cushion-shaped sofa with soft geometric lines, deep foam and neatly stitched linen.',
      'A dining table and chair set designed to bring functional warmth to the room.',
      'A jumbo lounge chair with room to settle in.',
    ],
    'the visible intro caption retains the piece description after its catalog type/finish line is removed',
  );
  assert.doesNotMatch(introSource, /const meta = document\.createElement\("small"\)|info\.append\(meta, description, footer\)/);

  fixture.layers.next.dispatch('click');
  assert.equal(fixture.api.getState().activeId, 'flick');
  assert.equal(fixture.layers.count.textContent, '02 / 05');
  assert.equal(fixture.layers.announcement.textContent, 'FLICK, Armchair, 2 of 5');
  fixture.layers.previous.dispatch('click');
  assert.equal(fixture.api.getState().activeId, 'right-sofa');
  fixture.layers.thumbnails.dispatch('click', { target: fixture.layers.thumbnails.children[3] });
  assert.equal(fixture.api.getState().activeId, 'ety');
  fixture.dispatchGlobal('keydown', { key: 'ArrowLeft' });
  assert.equal(fixture.api.getState().activeId, 'couchy');
  fixture.root.dispatch('pointerdown', { target: fixture.root, clientX: 800, clientY: 300 });
  fixture.root.dispatch('pointerup', { target: fixture.root, clientX: 710, clientY: 300, pointerType: 'touch' });
  assert.equal(fixture.api.getState().activeId, 'ety', 'left swipe moves to the next feature');

  fixture.context.openP = (index, source) => { fixture.context.opened = { index, source }; };
  const shopLink = fixture.layers.infoLayer.children[3].querySelector('[data-intro-product]');
  fixture.root.dispatch('click', { target: shopLink, preventDefault() { this.prevented = true; } });
  assert.equal(fixture.context.opened.index, 4, 'the ETY intro link opens the matching shared catalog item');

  fixture.root.dispatch('pointermove', { target: fixture.root, clientX: 1200, clientY: 220 });
  fixture.tick();
  assert.match(fixture.layers.wordLayer.style.transform, /^translate\(/, 'pointer parallax is applied without canvas or WebGL');
});

test('cutout intro reserves a complete vertical stage at desktop, portrait, and compact landscape sizes while honoring reduced motion', async () => {
  for (const [width, height] of [[1440, 900], [900, 768], [390, 844], [844, 390], [1280, 560]]) {
    const fixture = await mountCutoutIntro({ width, height });
    const state = fixture.api.getState();
    assert.equal(state.count, 5);
    assert.equal(state.ready, true);
    for (const geometry of state.layout) {
      assert.ok(geometry.stageTop > 0, `${geometry.id} must reserve header clearance at ${width}×${height}`);
      assert.ok(geometry.stageBottom <= height, `${geometry.id} stage must end inside the intro at ${width}×${height}`);
      assert.ok(geometry.visualTop >= geometry.stageTop - .01, `${geometry.id} label must stay below the reserved stage top at ${width}×${height}`);
      assert.ok(geometry.floorY > geometry.wordTop, `${geometry.id} image must follow its label at ${width}×${height}`);
      assert.ok(geometry.renderedBottom <= geometry.stageBottom + .01, `${geometry.id} cutout and its primary ground shadow must fit above the reserved UI area at ${width}×${height}`);
      const visualCenter = (geometry.visualTop + geometry.renderedBottom) / 2;
      const stageCenter = (geometry.stageTop + geometry.stageBottom) / 2;
      assert.ok(Math.abs(visualCenter - stageCenter) < .01, `${geometry.id} title/product/shadow group must be vertically centered at ${width}×${height}`);
    }
  }
  const reduced = await mountCutoutIntro({ width: 390, height: 844, reduced: true });
  assert.equal(reduced.api.getState().activeId, 'right-sofa');
  assert.equal(reduced.api.nudge(1), true);
  assert.equal(reduced.api.getState().activeId, 'flick');
});

test('cutout CSS keeps the copy crisp, retains a quiet desktop rail, and removes thumbnail clutter on phones', () => {
  const style = html.match(/<style id="rf-intro-styles">([\s\S]*?)<\/style>/);
  assert.ok(style);
  const css = style[1];
  for (const required of [
    '#intro {', 'height:100svh', 'min-height:min(560px,100svh)', 'touch-action:pan-y',
    '--cutout-inset-block-start:', '--cutout-inset-inline-end:', '--cutout-inset-block-end:', '--cutout-inset-inline-start:',
    '--cutout-stage-header:', '--cutout-stage-footer:', '--cutout-rail-size:clamp(36px,3vw,42px)',
    '#intro .rf-cutout-word {', '#intro .rf-cutout-product {', '#intro .rf-cutout-shadow {',
    'mask-image:radial-gradient', '#intro .rf-cutout-thumbnails { position:absolute; top:50%;',
    'opacity:.30', 'button[aria-current="true"] { opacity:.62', '#intro .rf-cutout-controls { position:absolute; bottom:var(--cutout-inset-block-end); left:50%;',
    '#intro::before { content:none; }', '@media (max-aspect-ratio:9/10)',
    '#intro .rf-cutout-thumbnails { right:auto; bottom:calc(var(--cutout-inset-block-end) + 48px); left:50%; flex-direction:row; transform:translateX(-50%); }',
    '#intro .rf-cutout-controls { right:auto; bottom:var(--cutout-inset-block-end); left:50%; width:max-content; transform:translateX(-50%); justify-content:center; }',
    '@media (max-width:700px)', '#intro .rf-cutout-thumbnails { display:none; }',
    '@media (prefers-reduced-motion:reduce)',
  ]) assert.ok(css.includes(required), `missing product-cutout CSS contract: ${required}`);
  assert.match(html, /\.ht\{[^}]*text-transform:uppercase;background:transparent\}/);
  assert.doesNotMatch(css, /#intro::before\s*\{[^}]*rgba\(255,255,255/i, 'no white wash may sit above the intro copy');
  assert.doesNotMatch(css, /cursor:none|intro-ring|intro-canvas|intro-fb|\.c\{|\.p\{|top:58%/);
  assert.doesNotMatch(introSource, /canvas|WebGL|THREE|data:image/i);
});

test('obsolete intro implementations stay removed while product Three.js remains deferred for PDP 3D and AR', () => {
  assert.doesNotMatch(html, /liquid-morph|introLiquidCanvas|flowTextures|WebGL unavailable/);
  assert.doesNotMatch(html, /Scattered Prints v3|scattered-prints/);
  assert.doesNotMatch(html, /<script src="assets\/vendor\/three-bundle\.js"><\/script>/);
  assert.match(html, /function ensureThree\(\)/);
  assert.match(html, /s\.src="assets\/vendor\/three-bundle\.js"/);
  const openPMatch = html.match(/function openP\(i,el\)\{[^\n]+/);
  assert.ok(openPMatch, 'expected product-open controller');
  assert.doesNotMatch(openPMatch[0], /ensureThree/, 'opening the default Photo stage must not load the 3D runtime');
  assert.match(html, /function ensureProduct3DViewer\(\)\{return ensureThree\(\)/, '3D runtime must remain on demand for the 3D stage');
  assert.match(html, /startAR\(\)[\s\S]*?ensureThree\(\)\.then/);
  assert.match(html, /class V\{/);
  assert.match(html, /function getModel\(/);
});
