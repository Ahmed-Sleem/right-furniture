const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
process.chdir(RUNTIME);

const indexHtml = fs.readFileSync('index.html', 'utf8');
const checkoutBridgeHtml = fs.readFileSync('checkout.html', 'utf8');
const dashboardHtml = fs.readFileSync('dashboard.html', 'utf8');
const catalogJs = fs.readFileSync('assets/product-catalog.js', 'utf8');
const galleryJs = fs.readFileSync('assets/product-images/gallery.js', 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `expected function ${name} in index.html`);
  let depth = 0;
  let started = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

test('integrated checkout shares storefront tokens, renders payment icons & Egypt fields, and omits the removed PCI security note', () => {
  for (const token of ['--bg:#fafafa', '--ink:#0a0a0a', '--acc:#C6A55C']) {
    assert.ok(indexHtml.includes(token), `expected shared design token ${token} in index.html`);
  }
  assert.match(indexHtml, /#splash\{[^}]*background:#0a0a0a/, 'the launch splash must use the black theme surface');
  assert.match(indexHtml, /#pt\{[^}]*background:#0a0a0a/, 'the route transition must use the black theme surface');
  assert.match(dashboardHtml, /--ink:#0a0a0a/, 'the static dashboard preview must share the black brand surface');
  assert.match(checkoutBridgeHtml, /background:#fafafa;color:#0a0a0a/, 'the checkout bridge must share the neutral storefront surface');
  assert.match(indexHtml, /<section id="coView" hidden aria-label="Checkout">/);
  for (const symbolId of ['ico-visa', 'ico-mastercard', 'ico-instapay', 'ico-cod']) {
    assert.match(indexHtml, new RegExp(`<symbol id="${symbolId}"`), `expected SVG symbol #${symbolId}`);
    assert.match(indexHtml, new RegExp(`href="#${symbolId}"`), `expected <use href="#${symbolId}">`);
  }
  for (const value of ['cod', 'instapay', 'card']) {
    assert.match(indexHtml, new RegExp(`name="paymentMethod" value="${value}"`));
  }
  for (const field of ['name', 'phone', 'email', 'governorate', 'district', 'address', 'notes']) {
    assert.match(indexHtml, new RegExp(`name="${field}"`), `expected checkout field [name="${field}"]`);
  }
  assert.match(indexHtml, /<input name="email" type="email" autocomplete="email" placeholder="you@example\.com" required>/, 'email must remain a required checkout contact field');
  // Explicit user requirement: remove the PCI payment redirect note completely.
  for (const doc of [indexHtml, checkoutBridgeHtml]) {
    assert.doesNotMatch(doc, /co-sec-note/);
    assert.doesNotMatch(doc, /PCI-compliant payment provider/i);
    assert.doesNotMatch(doc, /For security,\s*card payments redirect/i);
  }
});

test('clean derived brand SVGs preserve logo-original.svg and wire sized light/dark logos across index, checkout bridge, and dashboard', () => {
  const origBuf = fs.readFileSync('assets/brand/logo-original.svg');
  const origSha = crypto.createHash('sha256').update(origBuf).digest('hex');
  assert.equal(origSha, '9e1d56224ea63ec7df2080ad2a2f6b850844bd656c0a73db699d103838b806c5', 'logo-original.svg must remain byte-identical');

  const logoLight = fs.readFileSync('assets/brand/logo.svg', 'utf8');
  const logoDark = fs.readFileSync('assets/brand/logo-dark.svg', 'utf8');
  for (const svg of [logoLight, logoDark]) {
    assert.match(svg, /viewBox="20 14 1524 307"/);
    assert.doesNotMatch(svg, /#ffffff|rgb\(255/i, 'derived brand SVG must have zero white fringe paths');
  }
  assert.match(logoLight, /fill="#0a0a0a"/);
  assert.match(logoDark, /fill="#f3ead7"/);
  assert.match(logoDark, /fill="#c6a55c"/);

  // Light surfaces in index.html use logo.svg (nav, hero, checkout); product page (#ov) omits logo; dark surfaces use logo-dark.svg.
  assert.match(indexHtml, /class="lg"[^>]*><img class="rf-brand-img" src="assets\/brand\/logo\.svg"/);
  assert.match(indexHtml, /class="hl"[^>]*><img class="rf-brand-img" src="assets\/brand\/logo\.svg"/);
  assert.doesNotMatch(indexHtml, /rf-crumb-brand|class="rf-crumb"/, 'product page (#ov) must not render any brand logo');
  assert.match(indexHtml, /class="co-brand"[^>]*><img class="rf-brand-img" src="assets\/brand\/logo\.svg"/);
  assert.match(indexHtml, /class="co-top gl"/, 'checkout header must use unified floating glass (.gl) bar');
  assert.match(indexHtml, /class="btn acc btn-submit"/, 'checkout CTA must use unified gold foil .btn.acc styling');
  assert.doesNotMatch(indexHtml, /Georgia,serif/, 'checkout must use unified Inter editorial display typography without Georgia serif');
  assert.match(indexHtml, /class="sb1"><img class="rf-brand-img" src="assets\/brand\/logo-dark\.svg"/);
  assert.match(indexHtml, /class="fbig"[^>]*><img class="rf-brand-img" src="assets\/brand\/logo-dark\.svg"/);
  assert.match(indexHtml, /<div id="pt"><span><img class="rf-brand-img" src="assets\/brand\/logo-dark\.svg"/);
  assert.match(indexHtml, /class="co-foot__brand"[^>]*><img class="rf-brand-img" src="assets\/brand\/logo-dark\.svg"/);
  assert.match(indexHtml, /<div id="top" class="intro-shell">[\s\S]*?<main id="intro"/);

  // Dashboard login + desktop sidebar + mobile top bar wire logo.svg.
  assert.equal((dashboardHtml.match(/src="assets\/brand\/logo\.svg"/g) || []).length, 3);
  assert.match(checkoutBridgeHtml, /src="assets\/brand\/logo\.svg"/);
});

test('cart drawer, Buy now, and checkout.html redirect bridge all route into single-page #checkout', () => {
  assert.match(indexHtml, /onclick="openCheckout\(\)">Checkout<\/button>/);
  assert.match(indexHtml, /function buyNow\(i,vi,q\)\{add\(i,vi,q\);openCheckout\(\)\}/);
  assert.doesNotMatch(indexHtml, /location\.href=["']checkout\.html["']/);

  // Verify checkout.html acts as an instant query-preserving bridge to ./#checkout.
  const bridgeScript = checkoutBridgeHtml.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(bridgeScript, 'expected inline redirect script in checkout.html');
  let replacedUrl = '';
  vm.runInNewContext(bridgeScript[1], {
    location: {
      search: '?payment_status=pending&order=RF-101',
      replace(target) { replacedUrl = target; },
    },
  });
  assert.equal(replacedUrl, './?payment_status=pending&order=RF-101#checkout');
});

test('single-page checkout shares live cart state, resolves productId/variantId, rotates Idempotency-Key per attempt, and never fakes order placement', () => {
  const indexVisible = indexHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const appScripts = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  const storefrontAppJs = appScripts[appScripts.length - 1][1];
  for (const [name, text] of [
    ['index.html visible copy', indexVisible],
    ['index.html app script', storefrontAppJs],
    ['checkout.html', checkoutBridgeHtml],
  ]) {
    assert.doesNotMatch(text, /\b(?:demo|preview|prototype)\b/i, `${name} must not contain demo/preview/prototype wording`);
  }

  const fnNames = [
    'resolveCartLine',
    'checkoutFingerprint',
    'checkoutIdempotencyKey',
    'renderCheckoutSummary',
    'add',
    'chg',
    'rc',
    'openD',
    'closeD',
    'openCheckout',
    'closeCheckout',
    'syncRoute',
  ];
  const extracted = fnNames.map((name) => extractFunction(storefrontAppJs, name)).join('\n');

  const itemsListenerMatch = storefrontAppJs.match(/\$\("#items"\)\.addEventListener\("click",e=>\{[^\n]+\}\);/);
  const submitListenerMatch = storefrontAppJs.match(/\$\("#checkoutForm"\)\.addEventListener\("submit",e=>\{[^\n]+\}\);/);
  assert.ok(itemsListenerMatch && submitListenerMatch, 'expected #items click and #checkoutForm submit listeners in index.html');

  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, force) => (force === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (force ? (set.add(c), true) : (set.delete(c), false))),
      contains: (c) => set.has(c),
    };
  };
  const makeEl = () => {
    const listeners = {};
    return {
      innerHTML: '',
      textContent: '',
      hidden: true,
      dataset: {},
      classList: makeClassList(),
      addEventListener(type, fn) { listeners[type] = fn; },
      dispatch(type, event) { if (listeners[type]) listeners[type](event); },
      scrollIntoView() {},
    };
  };

  const els = {
    '#items': makeEl(),
    '#coItemCount': makeEl(),
    '#subtotalVal': makeEl(),
    '#total': makeEl(),
    '#checkoutNotice': makeEl(),
    '#checkoutForm': makeEl(),
    '#coView': makeEl(),
    '#st': makeEl(),
    '#ci': makeEl(),
    '#sc': makeEl(),
    '#dr': makeEl(),
    '#shop': makeEl(),
  };
  const badges = [makeEl(), makeEl()];
  const storage = new Map();
  let selectedPayment = 'instapay';
  let pushedHash = '';
  const bodyClasses = makeClassList();
  let introRefreshCount = 0;

  const ctx = {
    window: {},
    crypto,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    FormData: class {
      get(key) { return key === 'paymentMethod' ? selectedPayment : ''; }
    },
    location: { pathname: '/', search: '', hash: '' },
    history: {
      pushState(_state, _title, url) { pushedHash = url; ctx.location.hash = '#checkout'; },
      replaceState(_state, _title, url) { pushedHash = url; ctx.location.hash = url.includes('#all') ? '#all' : ''; },
    },
    document: {
      title: 'RIGHT FURNITURE · Premium furniture',
      body: { classList: bodyClasses },
    },
    scrollTo() {},
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    $: (sel) => els[sel] || makeEl(),
    $$: (sel) => (sel === '.cc' ? badges : []),
    fmt: (n) => 'LE\u00a0' + n.toLocaleString('en-US'),
    img: (p) => `<img alt="${p.n}">`,
    toast() {},
    closeS() {},
    closeCategoryMenus() {},
    closeO() {},
    closeC() {},
    swapAll() {},
    navS() {},
    rv() {},
    ov: { classList: makeClassList() },
    __RF_INTRO: { refresh() { introRefreshCount++; } },
    ALLP: 0,
    COP: 0,
    coAttempt: { key: '', fp: '' },
    cart: [],
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(galleryJs, ctx);
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(`
    const POSTER = Object.fromEntries(Object.entries(window.RF_PRODUCT_GALLERIES || {}).map(([id, g]) => [id, g.hero]));
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => {
      x.v = x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }];
      x.p = Math.min(...x.v.map(v => v.p));
      return x;
    });
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    const save = () => localStorage.setItem('rf-cart', JSON.stringify(cart));
    function productGallery(p){ return window.RF_PRODUCT_GALLERIES[p.id] || { hero: POSTER[p.id] }; }
    ${extracted}
    ${itemsListenerMatch[0]}
    ${submitListenerMatch[0]}
    globalThis.__co = {
      IX,
      setLegacyCart(lines) { cart = lines; rc(); },
      openCheckout,
      closeCheckout,
      syncRoute,
      getCOP: () => COP,
    };
  `, ctx);

  // Seed cart with legacy shifted indices + explicit productId/variantId to verify single-pipeline resolution.
  ctx.__co.setLegacyCart([
    { i: 0, vi: 0, q: 2, productId: 'right-bed', variantId: 'queen' },
    { i: 6, vi: 0, q: 1, productId: 'flick', variantId: 'standard' },
  ]);

  ctx.__co.openCheckout();
  assert.equal(ctx.__co.getCOP(), 1);
  assert.equal(bodyClasses.contains('cop'), true);
  assert.equal(els['#coView'].hidden, false);
  assert.equal(pushedHash, '/#checkout');
  assert.equal(els['#coItemCount'].textContent, '3 pieces');
  assert.match(els['#items'].innerHTML, /data-product-id="right-bed" data-variant-id="queen"/);
  assert.match(els['#items'].innerHTML, /Queen · LE\u00a0/);
  assert.match(indexHtml, /<span>Delivery<\/span><b>LE 1,000 flat rate<\/b>/, 'the static checkout must show the owner-confirmed flat delivery rate');
  assert.match(els['#subtotalVal'].textContent, /^LE\u00a0/);
  const amount = (text) => Number(text.replace(/[^0-9]/g, ''));
  assert.equal(amount(els['#total'].textContent) - amount(els['#subtotalVal'].textContent), 1000, 'a non-empty static cart previews the flat EGP 1,000 delivery fee');

  // Delegated +1 button inside #items updates both cart drawer and checkout summary simultaneously.
  els['#items'].dispatch('click', {
    target: {
      closest: (sel) => (sel === 'button[data-co-idx]' ? { dataset: { coIdx: '0', coDelta: '1' } } : null),
    },
  });
  assert.equal(els['#coItemCount'].textContent, '4 pieces');
  assert.equal(badges[0].textContent, 4);

  // Submitting checkout form prevents navigation, sets an Idempotency-Key, and reports local-only status honestly.
  let prevented = false;
  const submitForm = { reportValidity: () => true };
  els['#checkoutForm'].dispatch('submit', {
    preventDefault() { prevented = true; },
    currentTarget: submitForm,
  });
  assert.equal(prevented, true);
  assert.equal(els['#checkoutNotice'].classList.contains('show'), true);
  assert.match(els['#checkoutNotice'].textContent, /Online checkout is not yet active/i);
  assert.match(els['#checkoutNotice'].textContent, /InstaPay/);
  assert.match(els['#checkoutNotice'].textContent, /no order has been placed and no payment was charged/i);
  const firstKey = els['#checkoutNotice'].dataset.idempotencyKey;
  assert.ok(firstKey && firstKey.length >= 16, 'expected non-empty Idempotency-Key on checkout attempt');

  // Re-submitting identical cart + paymentMethod reuses the same Idempotency-Key; changing paymentMethod rotates it (P7.2).
  els['#checkoutForm'].dispatch('submit', { preventDefault() {}, currentTarget: submitForm });
  assert.equal(els['#checkoutNotice'].dataset.idempotencyKey, firstKey);
  selectedPayment = 'card';
  els['#checkoutForm'].dispatch('submit', { preventDefault() {}, currentTarget: submitForm });
  assert.notEqual(els['#checkoutNotice'].dataset.idempotencyKey, firstKey);

  const persisted = JSON.parse(storage.get('rf-cart'));
  assert.equal(persisted.length, 2, 'cart must remain intact rather than faking an order clear');

  // Closing checkout restores storefront state and refreshes #intro stage geometry.
  ctx.__co.closeCheckout('#shop');
  assert.equal(ctx.__co.getCOP(), 0);
  assert.equal(bodyClasses.contains('cop'), false);
  assert.equal(els['#coView'].hidden, true);
  assert.equal(introRefreshCount, 1);

  // Direct #checkout route synchronization opens integrated checkout automatically.
  ctx.location.hash = '#checkout';
  ctx.__co.syncRoute();
  assert.equal(ctx.__co.getCOP(), 1);
});
