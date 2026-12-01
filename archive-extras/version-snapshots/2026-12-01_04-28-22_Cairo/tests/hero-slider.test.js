const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const introManifest = JSON.parse(fs.readFileSync('assets/intro/manifest.json', 'utf8'));

const exitStart = html.indexOf('exitDistance(g){');
const exitEnd = html.indexOf('\npose(g,x,f,ry)', exitStart);
if (exitStart < 0 || exitEnd < 0) throw new Error('Could not locate the production 3D exit-distance calculation');
const exitMethod = html.slice(exitStart, exitEnd);

function exitDistance(view) {
  const context = {};
  vm.runInNewContext(`globalThis.measure=({${exitMethod}}).exitDistance`, context);
  return context.measure.call(view, view.model);
}

const introIifeStart = html.indexOf('/* Scoped intro (#intro):');
const introIifeEnd = html.indexOf('\n/* shop */', introIifeStart);
if (introIifeStart < 0 || introIifeEnd < 0) throw new Error('Could not locate scoped #intro IIFE in index.html');
const introIifeCode = html.slice(introIifeStart, introIifeEnd);

function createIntroVm({ width = 1440, height = 900, reducedMotion = false, randSeq = null } = {}) {
  let scrollTop = 0;
  let introHeight = width < 700 ? Math.round(height * 2.9) : Math.round(height * 3.4);
  const listeners = {};
  const makeStyle = () => {
    const props = {};
    return {
      props,
      width: '',
      height: '',
      borderRadius: '',
      transform: '',
      zIndex: '',
      boxShadow: '',
      opacity: '',
      pointerEvents: '',
      setProperty(k, v) { props[k] = String(v); },
      getPropertyValue(k) { return props[k] || ''; },
    };
  };
  const makeEl = (id, tag = 'div') => {
    const elListeners = {};
    const classes = new Set();
    const attrs = {};
    return {
      id,
      tagName: tag.toUpperCase(),
      className: '',
      href: '',
      innerHTML: '',
      textContent: '',
      children: [],
      style: makeStyle(),
      attrs,
      elListeners,
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, on) { if (on === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); } else if (on) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      insertBefore(child) { this.children.push(child); return child; },
      addEventListener(ev, fn) { (elListeners[ev] || (elListeners[ev] = [])).push(fn); },
      closest(sel) {
        if (sel === '.intro-card' && this.className === 'intro-card') return this;
        if (sel === '.intro-top' && this.id === 'introTop') return this;
        return null;
      },
    };
  };

  const intro = makeEl('intro', 'main');
  Object.defineProperty(intro, 'offsetHeight', { get: () => (reducedMotion ? height : introHeight) });
  intro.getBoundingClientRect = () => ({ top: -scrollTop, height: reducedMotion ? height : introHeight });

  const stage = makeEl('introStage');
  stage.clientWidth = width;
  stage.clientHeight = height;
  const shade = makeEl('introShade');
  const hero = makeEl('introHero');
  const topEl = makeEl('introTop');
  const cur = makeEl('introCur');
  const byId = { intro, introStage: stage, introShade: shade, introHero: hero, introTop: topEl, introCur: cur };

  let rafQueue = [];
  let seqIdx = 0;
  const customMath = Object.create(Math);
  if (Array.isArray(randSeq) && randSeq.length) {
    customMath.random = () => {
      const v = randSeq[seqIdx % randSeq.length];
      seqIdx++;
      return v;
    };
  }

  class MockImage {
    constructor() { this.decoding = 'auto'; this.src = ''; }
  }
  class MockIO {
    constructor(cb) { this.cb = cb; }
    observe() { this.cb([{ isIntersecting: true }]); }
    disconnect() {}
  }

  const ctx = {
    Math: customMath,
    WEBP_OK: true,
    spDone: 1,
    innerWidth: width,
    innerHeight: height,
    Image: MockImage,
    IntersectionObserver: MockIO,
    matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? !!reducedMotion : false }),
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    addEventListener: (ev, fn) => { (listeners[ev] || (listeners[ev] = [])).push(fn); },
    document: {
      getElementById: (id) => byId[id] || null,
      createElement: (tag) => makeEl('', tag),
    },
    window: null,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(introIifeCode, ctx);

  function flushFrames(maxSteps = 120) {
    let steps = 0;
    while (rafQueue.length && steps < maxSteps) {
      const batch = rafQueue.splice(0, rafQueue.length);
      batch.forEach((fn) => fn());
      steps++;
    }
  }

  function scrollToY(y) {
    scrollTop = y;
    (listeners.scroll || []).forEach((fn) => fn());
    flushFrames(140);
  }

  return { ctx, intro, stage, hero, shade, topEl, cur, listeners, scrollToY, flushFrames, getTravel: () => Math.max(1, intro.offsetHeight - height) };
}

test('3D exit distance and soft contact shadows remain intact on V for product 3D stage', () => {
  for (const view of [
    { cam: { position: { x: 0, y: 3, z: 10 }, fov: 30, aspect: 1.8, view: { enabled: true, fullWidth: 1000, offsetX: -150 } }, look: 0, model: { userData: { b: 2.6 } } },
    { cam: { position: { x: 0, y: 1, z: 9 }, fov: 30, aspect: 0.48, view: null }, look: 0, model: { userData: { b: 2.6 } } },
  ]) {
    const distance = exitDistance(view);
    const depth = Math.hypot(view.cam.position.x, view.cam.position.y - view.look, view.cam.position.z);
    const half = Math.tan(view.cam.fov * Math.PI / 360) * depth * view.cam.aspect;
    const offset = view.cam.view?.enabled ? view.cam.view.offsetX / view.cam.view.fullWidth : 0;
    const visibleHalfWithOffset = half * (1 + 2 * Math.abs(offset));
    const itemRadius = (view.model.userData.b || 2.6) * 1.8;
    assert.ok(distance - itemRadius > visibleHalfWithOffset);
  }
  assert.match(html, /PCFSoftShadowMap/);
  assert.match(html, /createRadialGradient\(128,128,0,128,128,112\)/);
});

test('intro images are cleanly renamed and organized into desktop (6x 1376x768) and mobile (5x 768x1376) pools with zero original filenames', () => {
  assert.equal(introManifest.desktop.length, 6);
  assert.equal(introManifest.mobile.length, 5);
  assert.doesNotMatch(html, /Gemini_Generated_Image/i);

  for (const rec of [...introManifest.desktop, ...introManifest.mobile]) {
    assert.doesNotMatch(rec.webp, /Gemini_Generated_Image|\s/);
    assert.doesNotMatch(rec.jpeg, /Gemini_Generated_Image|\s/);
    assert.equal(fs.existsSync(rec.webp), true, `missing WebP: ${rec.webp}`);
    assert.equal(fs.existsSync(rec.jpeg), true, `missing JPEG: ${rec.jpeg}`);
    const webpBuf = fs.readFileSync(rec.webp);
    const jpegBuf = fs.readFileSync(rec.jpeg);
    assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');
    assert.equal(jpegBuf[0], 0xff);
    assert.equal(jpegBuf[1], 0xd8);
    assert.ok(html.includes(rec.webp), `index.html must wire ${rec.webp}`);
  }
});

test('obsolete 3D hero markup/timers are removed, #intro CSS is strictly scoped, and three-bundle.js loads lazily on openP', () => {
  assert.doesNotMatch(html, /<header class="hero"|id="hc"|const HERO_IDS=|function showHero\(|function goTo\(/);
  assert.doesNotMatch(html, /<script src="assets\/vendor\/three-bundle\.js"><\/script>/);
  assert.match(html, /function ensureThree\(\)/);
  assert.match(html, /s\.src="assets\/vendor\/three-bundle\.js"/);

  const introCssMatch = html.match(/<style id="rf-intro-styles">([\s\S]*?)<\/style>/);
  assert.ok(introCssMatch, 'expected <style id="rf-intro-styles">');
  const cssNoKeyframes = introCssMatch[1]
    .replace(/@keyframes[\s\S]*?\}\s*\}/g, '')
    .replace(/@media[^{]+\{/g, '');
  const selectors = [...cssNoKeyframes.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter(Boolean);
  assert.ok(selectors.length >= 10);
  for (const selGroup of selectors) {
    for (const sel of selGroup.split(',').map((s) => s.trim()).filter(Boolean)) {
      assert.ok(sel.startsWith('#intro'), `unscoped selector in #rf-intro-styles: "${sel}"`);
    }
  }
});

test('desktop viewport uses desktop pool, picks a random opening photo each load, and arranges all 6 desktop photos randomly with zero adjacent ring clashes', () => {
  const seenHeroes = new Set();
  const seenOrders = new Set();

  for (let seed = 0; seed < 6; seed++) {
    const seq = [
      (seed + 0.25) / 6,
      ((seed * 3 + 1) % 11) / 11,
      ((seed * 5 + 2) % 13) / 13,
      ((seed * 7 + 3) % 17) / 17,
      ((seed * 2 + 4) % 19) / 19,
    ];
    const env = createIntroVm({ width: 1440, height: 900, randSeq: seq });
    const st = env.ctx.__RF_INTRO.getState();
    assert.equal(st.mode, 'desktop');
    assert.ok(st.heroUrl.startsWith('assets/intro/desktop/'));
    seenHeroes.add(st.heroUrl);
    seenOrders.add(st.cardUrls.join('|'));

    assert.equal(env.stage.children.length, 9, 'must mount odd N=9 arch-wheel cards');
    assert.equal(new Set(st.cardPhotoIndices).size, 6, 'all 6 desktop photos must appear in the wheel');
    for (let i = 0; i < 9; i++) {
      const next = (i + 1) % 9;
      assert.notEqual(st.cardPhotoIndices[i], st.cardPhotoIndices[next], `adjacent ring cards ${i} and ${next} must not show same photo`);
    }
  }

  assert.equal(seenHeroes.size, 6, 'all 6 desktop photos are eligible as the random opening hero');
  assert.ok(seenOrders.size >= 4, 'wheel card arrangement randomizes across loads');
});

test('mobile viewport uses portrait mobile pool, picks a random opening photo each load, and arranges all 5 mobile photos randomly', () => {
  const seenHeroes = new Set();
  const seenOrders = new Set();

  for (let seed = 0; seed < 5; seed++) {
    const seq = [
      (seed + 0.25) / 5,
      ((seed * 4 + 1) % 9) / 9,
      ((seed * 7 + 2) % 11) / 11,
      ((seed * 3 + 5) % 13) / 13,
    ];
    const env = createIntroVm({ width: 390, height: 844, randSeq: seq });
    const st = env.ctx.__RF_INTRO.getState();
    assert.equal(st.mode, 'mobile');
    assert.ok(st.heroUrl.startsWith('assets/intro/mobile/'));
    assert.equal(env.stage.style.getPropertyValue('--bs'), 'var(--z) auto');
    seenHeroes.add(st.heroUrl);
    seenOrders.add(st.cardUrls.join('|'));

    assert.equal(new Set(st.cardPhotoIndices).size, 5, 'all 5 mobile portrait photos must appear in the wheel');
    for (let i = 0; i < 9; i++) {
      const next = (i + 1) % 9;
      assert.notEqual(st.cardPhotoIndices[i], st.cardPhotoIndices[next], `mobile adjacent ring cards ${i} and ${next} must not clash`);
    }
  }

  assert.equal(seenHeroes.size, 5, 'all 5 mobile photos are eligible as the random opening hero');
  assert.ok(seenOrders.size >= 4, 'mobile wheel card arrangement randomizes across loads');
});

test('one-way scroll latch: once scrolled into the wheel, scrolling back to top stays on the wheel and never reverts to the single image until reload', () => {
  const env = createIntroVm({ width: 1440, height: 900 });
  const travel = env.getTravel();

  // Initial state at scrollY = 0: full-screen single hero photo, wheel not locked.
  let st = env.ctx.__RF_INTRO.getState();
  assert.equal(st.wheelLocked, false);
  assert.equal(st.t, 0);
  assert.equal(env.intro.classList.contains('wheel'), false);

  // Scroll down to form the wheel -> wheelLocked latches to true and t settles at 1.
  env.scrollToY(Math.round(travel * 0.65));
  st = env.ctx.__RF_INTRO.getState();
  assert.equal(st.wheelLocked, true);
  assert.ok(st.t > 0.999, `expected formed wheel t=1, got ${st.t}`);
  assert.equal(env.intro.classList.contains('wheel'), true);
  assert.equal(Number(env.hero.style.opacity), 0);
  assert.equal(Number(env.topEl.style.opacity), 1);

  // Scroll all the way back up to scrollY = 0 -> MUST remain on the wheel (never revert to single image!).
  env.scrollToY(0);
  st = env.ctx.__RF_INTRO.getState();
  assert.equal(st.wheelLocked, true, 'wheelLocked must remain latched at scrollY=0');
  assert.ok(st.t > 0.999, `wheel must remain formed (t=1) at scrollY=0, got ${st.t}`);
  assert.equal(env.intro.classList.contains('wheel'), true);
  assert.equal(Number(env.hero.style.opacity), 0, 'single-image hero headline must stay hidden after latching');
  assert.equal(Number(env.topEl.style.opacity), 1, 'wheel headline must remain visible at top until reload');

  // Also test short scroll into slice transition (~20% travel) followed by scrolling back up -> finishes latching into the wheel instead of reverting!
  const envShort = createIntroVm({ width: 390, height: 844 });
  envShort.scrollToY(Math.round(envShort.getTravel() * 0.22));
  envShort.scrollToY(0);
  const shortSt = envShort.ctx.__RF_INTRO.getState();
  assert.equal(shortSt.wheelLocked, true);
  assert.ok(shortSt.t > 0.999);
});

test('prefers-reduced-motion shows a static formed wheel; dragging suppresses activation, while a clean card click selects that card image as the hero without navigating', () => {
  const reduced = createIntroVm({ width: 1440, height: 900, reducedMotion: true });
  const st = reduced.ctx.__RF_INTRO.getState();
  assert.equal(st.wheelLocked, true);
  assert.equal(st.t, 1);
  assert.equal(reduced.intro.classList.contains('wheel'), true);
  for (const card of reduced.stage.children) {
    assert.equal(card.tagName, 'BUTTON');
    assert.equal(card.href, '');
    assert.equal(card.getAttribute('aria-pressed'), 'false');
  }

  // Simulate dragging > 6px on the wheel: click must be suppressed and keep the hero unchanged.
  const downFn = reduced.stage.elListeners.pointerdown[0];
  const moveFn = reduced.listeners.pointermove[0];
  const upFn = reduced.listeners.pointerup[0];
  const clickFn = reduced.stage.elListeners.click[0];
  const picked = reduced.stage.children[4];
  const heroBeforeDrag = reduced.ctx.__RF_INTRO.getState().heroUrl;

  downFn({ button: 0, clientX: 600, clientY: 450, target: picked });
  moveFn({ clientX: 560, clientY: 450, target: picked });
  upFn();

  let prevented = false;
  clickFn({ target: picked, preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'dragging > 6px must suppress card activation');
  assert.equal(reduced.ctx.__RF_INTRO.getState().heroUrl, heroBeforeDrag);

  // A clean click does not route to #shop: it changes the hero/background in place and expands the chosen image above the wheel.
  prevented = false;
  clickFn({ target: picked, preventDefault() { prevented = true; } });
  const afterPick = reduced.ctx.__RF_INTRO.getState();
  assert.equal(prevented, true, 'the card action stays in the intro instead of navigating');
  assert.equal(afterPick.selectedCard, 4);
  assert.equal(afterPick.expandedCard, 4);
  assert.equal(afterPick.isExpanded, true);
  assert.equal(afterPick.heroUrl, afterPick.cardUrls[4]);
  assert.equal(picked.getAttribute('aria-pressed'), 'true');
  assert.equal(picked.getAttribute('aria-expanded'), 'true');
  assert.equal(picked.classList.contains('is-selected'), true);
  assert.equal(picked.classList.contains('is-expanded'), true);
});

test('intro refinement restores the Inter RIGHT FURNITURE wordmark, starts normal loads at hero scroll position zero, gates the splash on decoded hero readiness, and gives the wheel an elegant cursor/expanded-card state', () => {
  assert.match(html, /<div class="intro-brand" aria-hidden="true"><span>RIGHT<\/span><span>FURNITURE<\/span><\/div>/);
  assert.match(html, /#intro \.intro-brand\{[^}]*font-family:Inter[^}]*font-weight:800/);
  assert.doesNotMatch(html, /Furniture that fits the room|Made for real rooms/);
  assert.match(html, /shouldResetOpening = typeof location !== "undefined" && \(!location\.hash \|\| location\.hash === "#top"\)/);
  assert.match(html, /history\.scrollRestoration = "manual"/);
  assert.match(html, /whenHeroReady: \(\) => heroReady/);
  assert.match(html, /await waitCriticalVisuals\(\);/);
  assert.doesNotMatch(html, /waitCriticalVisuals\(750\)|setTimeout\(hideSplash,3500\)|Promise\.race\(\[all/);
  assert.match(html, /#intro \.intro-cur\{[^}]*z-index:900[^}]*width:78px/);
  assert.match(html, /pointerInStage = true; if \(!reduce\) cur\.classList\.add\("on"\)/);
  assert.match(html, /const expandedH = m \? H \* \.79 : Math\.min\(H \* \.74, W \* \.80 \/ imageAspect\)/);
  assert.match(html, /Expand \$\{c\.label\} in the intro/);
});
