const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const scatteredManifest = JSON.parse(fs.readFileSync('assets/intro/scattered-prints-manifest.json', 'utf8'));

const exitStart = html.indexOf('exitDistance(g){');
const exitEnd = html.indexOf('\npose(g,x,f,ry)', exitStart);
if (exitStart < 0 || exitEnd < 0) throw new Error('Could not locate the production 3D exit-distance calculation');
const exitMethod = html.slice(exitStart, exitEnd);
const introStart = html.indexOf('/* Scoped intro (#intro): supplied Scattered Prints v3');
const introEnd = html.indexOf('\n/* shop */', introStart);
if (introStart < 0 || introEnd < 0) throw new Error('Could not locate the production scattered-prints intro IIFE');
const introSource = html.slice(introStart, introEnd);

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
  return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
}

class ClassList {
  constructor() { this.values = new Set(); }
  add(...names) { names.forEach((name) => this.values.add(name)); }
  remove(...names) { names.forEach((name) => this.values.delete(name)); }
  contains(name) { return this.values.has(name); }
}

class FakeElement {
  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
    this.style = { setProperty(name, value) { this[name] = String(value); } };
    this.classList = new ClassList();
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.parentElement = null;
    this._className = '';
  }
  set className(value) { this._className = value; value.split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name)); }
  get className() { return this._className; }
  set innerHTML(value) {
    this._html = value;
    const picture = new FakeElement('div');
    picture.className = 'p';
    picture.parentElement = this;
    this.children = [picture];
  }
  get firstChild() { return this.children[0] || null; }
  append(child) { child.parentElement = this; this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) || null; }
  addEventListener(type, listener) { const listeners = this.listeners.get(type) || []; listeners.push(listener); this.listeners.set(type, listeners); }
  dispatch(type, event) { (this.listeners.get(type) || []).forEach((listener) => listener(event)); }
  closest(selector) {
    if (!selector.startsWith('.')) return null;
    const wanted = selector.slice(1);
    for (let node = this; node; node = node.parentElement) if (node.classList?.contains(wanted)) return node;
    return null;
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth || 0, height: this.clientHeight || 0 }; }
}

async function mountScatteredIntro({ width, height, seed = 7, reduced = false }) {
  const root = new FakeElement('main');
  root.clientWidth = width;
  root.clientHeight = height;
  const frameQueue = [];
  const globalListeners = new Map();
  let clock = 0;
  class FakeImage { set src(value) { this._src = value; } decode() { return Promise.resolve(); } }
  const context = {
    Math, Number, String, Array, Object, Set, Map, Promise, URLSearchParams, Image: FakeImage,
    innerWidth: width, innerHeight: height, location: { search: `?seed=${seed}` },
    performance: { now: () => clock }, document: {
      getElementById: (id) => id === 'intro' ? root : null,
      createElement: (tag) => new FakeElement(tag), activeElement: { tagName: 'BODY' },
    },
    matchMedia: (query) => ({ matches: reduced && query.includes('prefers-reduced-motion') }),
    requestAnimationFrame: (callback) => { frameQueue.push(callback); return frameQueue.length; },
    addEventListener: (type, listener) => { const listeners = globalListeners.get(type) || []; listeners.push(listener); globalListeners.set(type, listeners); },
    IntersectionObserver: class { constructor(callback) { this.callback = callback; } observe(target) { this.callback([{ isIntersecting: true, target }]); } },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(introSource, context);
  await Promise.resolve();
  await Promise.resolve();
  await context.__RF_INTRO.whenHeroReady();
  const frame = (count) => {
    for (let index = 0; index < count; index++) {
      const callback = frameQueue.shift();
      assert.ok(callback, `expected animation frame ${index}`);
      clock += 16.667;
      callback(clock);
    }
  };
  const dispatchGlobal = (type, event) => (globalListeners.get(type) || []).forEach((listener) => listener(event));
  return { root, api: context.__RF_INTRO, frame, dispatchGlobal };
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

test('scattered-prints intro uses exactly three local desktop WebP room photos at every viewport', () => {
  assert.equal(scatteredManifest.intro, 'scattered-prints-v3');
  assert.equal(scatteredManifest.format, 'webp');
  assert.equal(scatteredManifest.desktopAssetsUsedAtAllViewports, true);
  assert.deepEqual(scatteredManifest.pixelSize, [1376, 768]);
  assert.equal(scatteredManifest.slides.length, 3);
  for (const [index, slide] of scatteredManifest.slides.entries()) {
    const expected = `assets/intro/room-${index + 1}.webp`;
    assert.equal(slide.webp, expected);
    assert.ok(slide.alt.length > 20, 'each source room photo needs useful alternative text');
    const image = fs.readFileSync(expected);
    assert.equal(image.length, slide.bytes);
    assert.equal(crypto.createHash('sha256').update(image).digest('hex'), slide.sha256);
    assert.deepEqual(readLossyWebpDimensions(image), { width: 1376, height: 768 });
    assert.match(html, new RegExp(`--i${index}:url\\("${expected.replaceAll('/', '\\/')}"\\)`));
  }
  assert.match(html, /<link rel="preload" as="image" type="image\/webp" href="assets\/intro\/room-1\.webp">/);
  assert.doesNotMatch(html, /data:image\/webp;base64/i);
});

test('intro markup is a no-copy scattered table with an accessible hidden heading and real shop preserved below it', () => {
  const intro = html.match(/<main id="intro"[\s\S]*?<\/main>/);
  assert.ok(intro, 'expected #intro main');
  assert.match(intro[0], /<h1 class="sr">Right Furniture — rooms worth coming home to<\/h1>/);
  assert.doesNotMatch(intro[0], /intro-fb|intro-text|intro-button|introLiquidCanvas|intro-ring|<canvas|<button|<article/);
  assert.match(html, /<section id="shop">/);
  assert.doesNotMatch(html, /DESKTOP_POOL|MOBILE_POOL|wheelLocked|intro-brand|intro-card|introStage|introHero|introTop/);
  assert.doesNotMatch(html, /<header class="hero"|id="hc"|const HERO_IDS=|function showHero\(/);
});

test('scattered-prints runtime retains deterministic blue-noise arrangement, adaptive counts, photo-readiness, gusts, and scoped interaction physics', async () => {
  for (const required of [
    'N = innerWidth < 700 ? 6 : innerWidth < 1000 ? 7 : 8',
    'for (let candidate = 0; candidate < 16; candidate++)',
    'gust.at = time + 6 + random() * 9',
    'gust.dur = 3.4 + random() * 1.6',
    'speed > 40',
    'touch = event.pointerType === "touch"',
    'whenHeroReady: () => heroReady',
    'root.classList.add("is-ready")',
    'new IntersectionObserver',
  ]) assert.ok(introSource.includes(required), `missing scattered-prints contract: ${required}`);
  assert.match(introSource, /\.14 \* hit\.weight \* \[1, \.45, \.2, \.1\]/);
  assert.match(introSource, /1 \+ \.26 \* chosen/);
  assert.match(introSource, /\(1 - \.75 \* card\.selected\)/);
  assert.match(introSource, /clamp\(x, halfWidth \+ 14, W - halfWidth - 14\)/);
  assert.match(html, /touch-action:pan-y/);

  const first = await mountScatteredIntro({ width: 1440, height: 900, seed: 7 });
  const duplicate = await mountScatteredIntro({ width: 1440, height: 900, seed: 7 });
  const alternate = await mountScatteredIntro({ width: 1440, height: 900, seed: 8 });
  assert.equal(first.api.getState().count, 8);
  assert.equal(first.api.getState().ready, true, 'prints become visible only after the three image decodes resolve');
  const signature = (api) => JSON.parse(JSON.stringify(api.getState().cards.map(({ caption, photo, nx, ny, rotation }) => ({ caption, photo, nx, ny, rotation }))));
  assert.deepEqual(signature(first.api), signature(duplicate.api));
  assert.notDeepEqual(signature(first.api), signature(alternate.api));
  assert.equal((await mountScatteredIntro({ width: 900, height: 768, seed: 7 })).api.getState().count, 7);
  assert.equal((await mountScatteredIntro({ width: 390, height: 844, seed: 7 })).api.getState().count, 6);
});

test('a selected scattered print is raised and enlarged, and second press, empty table, and Escape release it', async () => {
  const fixture = await mountScatteredIntro({ width: 1440, height: 900, seed: 7 });
  const firstCard = fixture.root.children[0];
  fixture.root.dispatch('pointerdown', { target: firstCard, clientX: 720, clientY: 450, pointerType: 'mouse' });
  fixture.dispatchGlobal('pointerup', { pointerType: 'mouse' });
  fixture.frame(90);
  let state = fixture.api.getState();
  assert.equal(state.selected, 0);
  assert.equal(state.cards[0].zIndex, Math.max(...state.cards.map((card) => card.zIndex)));
  assert.ok(state.cards[0].scale > 1.25 && state.cards[0].scale < 1.28, `expected selected scale near 1.26, got ${state.cards[0].scale}`);

  fixture.root.dispatch('pointerdown', { target: firstCard, clientX: 720, clientY: 450, pointerType: 'mouse' });
  fixture.dispatchGlobal('pointerup', { pointerType: 'mouse' });
  fixture.frame(100);
  state = fixture.api.getState();
  assert.equal(state.selected, -1);
  assert.ok(state.cards[0].scale < 1.01);

  fixture.root.dispatch('pointerdown', { target: firstCard, clientX: 720, clientY: 450, pointerType: 'mouse' });
  fixture.dispatchGlobal('pointerup', { pointerType: 'mouse' });
  fixture.root.dispatch('pointerdown', { target: fixture.root, clientX: 20, clientY: 20, pointerType: 'mouse' });
  assert.equal(fixture.api.getState().selected, -1, 'empty table press deselects the raised print');

  fixture.root.dispatch('pointerdown', { target: firstCard, clientX: 720, clientY: 450, pointerType: 'mouse' });
  fixture.dispatchGlobal('pointerup', { pointerType: 'mouse' });
  fixture.dispatchGlobal('keydown', { key: 'Escape' });
  assert.equal(fixture.api.getState().selected, -1, 'Escape deselects the raised print');
});

test('scattered print CSS stays fully scoped, keeps the supplied paper/grain style, and has no custom cursor or unrelated intro effects', () => {
  const style = html.match(/<style id="rf-intro-styles">([\s\S]*?)<\/style>/);
  assert.ok(style);
  const css = style[1];
  for (const required of [
    '#intro{', 'height:100svh;min-height:520px', 'perspective:1400px', 'touch-action:pan-y',
    '#intro::before', '#intro .c{', '#intro .p{', '#intro.is-ready .c{visibility:visible}', '#intro .sr{',
  ]) assert.ok(css.includes(required), `missing scattered intro CSS contract: ${required}`);
  assert.doesNotMatch(css, /cursor:none|intro-ring|intro-canvas|intro-fb|@keyframes/);
  assert.doesNotMatch(css, /(^|\n)\s*\.c\b|(^|\n)\s*\.p\b|(^|\n)\s*\.sr\b/);
});

test('obsolete intro implementations stay removed while product Three.js remains deferred for PDP 3D and AR', () => {
  assert.doesNotMatch(html, /liquid-morph|introLiquidCanvas|flowTextures|WebGL unavailable/);
  assert.doesNotMatch(html, /<script src="assets\/vendor\/three-bundle\.js"><\/script>/);
  assert.match(html, /function ensureThree\(\)/);
  assert.match(html, /s\.src="assets\/vendor\/three-bundle\.js"/);
  assert.match(html, /ensureThree\(\)\.catch\(\(\)=>\{\}\)/);
  assert.match(html, /class V\{/);
  assert.match(html, /function getModel\(/);
});
