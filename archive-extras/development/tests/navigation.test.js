const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
process.chdir(RUNTIME);

const html = fs.readFileSync('index.html', 'utf8');
const floatingNav = html.match(/<nav id="nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
const heroNav = html.match(/<div class="ht">[\s\S]*?<nav>([\s\S]*?)<\/nav>/)?.[1] || '';
const configStart = html.indexOf('const RF_CATEGORIES=[');
const configEnd = html.indexOf('function productsForCollection(handle)', configStart);
if (configStart < 0 || configEnd < 0) throw new Error('Could not locate the production collection menu data');
const menuConfig = html.slice(configStart, configEnd);
const catalog = fs.readFileSync('assets/product-catalog.js', 'utf8');
const collectionMemberships = [...catalog.matchAll(/\{id:"([^"]+)",collections:\["([^"]+)"\],n:"([^"]+)"/g)]
  .map(([, id, collection, title]) => [id, collection, title]);
const filterStart = html.indexOf('function productsForCollection(handle)');
const filterEnd = html.indexOf('document.querySelectorAll("[data-rf-menu-panel]")', filterStart);
if (filterStart < 0 || filterEnd < 0) throw new Error('Could not locate the production collection filter');
const collectionFilter = html.slice(filterStart, filterEnd);

function getMenuConfig() {
  const context = {};
  vm.runInNewContext(`${menuConfig}\nglobalThis.__collections=RF_CATEGORIES; globalThis.__markup=categoryMenuMarkup();`, context);
  return context;
}

test('Categories dropdown exposes all eight requested collections, including next-day delivery', () => {
  const { __collections: collections, __markup: markup } = getMenuConfig();
  assert.deepEqual(Array.from(collections, (item) => item.label), [
    'RIGHT BEDS', 'RIGHT BEDSIDES', 'RIGHT DINING SETS', 'RIGHT CHAIRS',
    'RIGHT SOFAS', 'RIGHT WARDROBES', 'RIGHT DRESSERS', 'NEXT-DAY DELIVERY',
  ]);
  const handles = Array.from(collections, (item) => item.handle);
  assert.deepEqual(handles, [
    'right-beds', 'right-bedsides', 'right-tables', 'right-chairs',
    'right-couches', 'right-wardrobes', 'right-dressers', 'next-day-delivery',
  ]);
  assert.equal(new Set(handles).size, 8);
  for (const item of collections.filter((item) => item.handle !== 'next-day-delivery')) assert.match(item.icon, /^<svg\b/);
  assert.equal(collections.find((item) => item.handle === 'next-day-delivery').icon, '');
  assert.equal((markup.match(/role="menuitem"/g) || []).length, 8);
  assert.equal((markup.match(/<svg/g) || []).length, 7);
  assert.equal(handles.includes("next-day-delivery"), true);
});

test('both navigation bars render the same shared dropdown and accessible controls', () => {
  assert.equal((html.match(/class="rf-menu__panel" data-rf-menu-panel/g) || []).length, 2);
  assert.equal((html.match(/class="rf-menu__trigger" type="button" data-rf-menu-trigger/g) || []).length, 2);
  for (const nav of [floatingNav, heroNav]) {
    assert.ok(nav.includes('<a href="#shop">Shop</a>'), 'Shop remains a standalone link');
    assert.match(nav, />Categories<svg class="rf-menu__chevron"/);
    assert.match(nav, /aria-label="Categories"/);
    assert.match(nav, /data-rf-menu-panel/);
  }
  assert.match(html, /NEXT-DAY DELIVERY/);
  assert.match(html, /next-day-delivery/);
  assert.equal((html.match(/aria-haspopup="true" aria-expanded="false"/g) || []).length, 2);
  assert.equal((html.match(/function categoryMenuMarkup\(\)/g) || []).length, 1);
  assert.match(html, /function closeCategoryMenus\(returnFocus=false\)/);
  assert.match(html, /closeCategoryMenus\(!!menuOpen\)/, 'Escape closes the dropdown and returns focus');
});

test('collection filtering uses product data and empty categories return no unrelated products', () => {
  const ITEMS = collectionMemberships.map(([id, collection]) => ({ id, collections: [collection] }));
  const context = { ITEMS };
  vm.runInNewContext(`${collectionFilter}\nglobalThis.__filter=productsForCollection;`, context);
  const ids = (handle) => Array.from(context.__filter(handle), (item) => item.id);
  assert.deepEqual(ids('right-beds'), ['right-bed']);
  assert.deepEqual(ids('right-chairs'), ['flick', 'tri']);
  assert.deepEqual(ids('right-couches'), ['right-sofa', 'couchy']);
  assert.deepEqual(ids('right-tables'), ['ety']);
  assert.deepEqual(ids('right-wardrobes'), ['drobe-3']);
  assert.deepEqual(ids('right-bedsides'), []);
  assert.deepEqual(ids('right-dressers'), []);
  assert.match(html, /collectionFilter\?productsForCollection\(collectionFilter\)/);
  assert.match(html, /No \$\{selected\?selected\.label\.toLowerCase\(\):"products"\} are available in this collection right now/);
});

test('the storefront has only the seven selected products and maps their source collections', () => {
  assert.deepEqual(collectionMemberships, [
    ['right-sofa', 'right-couches', 'RIGHT SOFA'],
    ['flick', 'right-chairs', 'FLICK'],
    ['right-bed', 'right-beds', 'RIGHT BED'],
    ['couchy', 'right-couches', 'COUCHY'],
    ['ety', 'right-tables', 'ETY'],
    ['drobe-3', 'right-wardrobes', 'DROBE 3'],
    ['tri', 'right-chairs', 'TRI'],
  ]);
  assert.equal(collectionMemberships.length, 7);
});

test('mobile navigation menu, View all products back control, and mobile-number subscribe form are wired cleanly', () => {
  assert.equal((html.match(/<button[^>]+class="rf-mob-btn"[^>]+data-rf-mob-toggle/g) || []).length, 2, 'both floating nav and hero nav render mobile menu toggles');
  assert.match(html, /id="allBackBtn"[^>]*onclick="closeC\('#shop'\)"/);
  assert.match(html, /id="moreWrap"[\s\S]*?id="more"[^>]*onclick="openC\(\)"/);
  assert.match(html, /id="subscribeForm"[^>]*onsubmit="submitSubscribe\(event,this\)"/);
  assert.match(html, /id="nlPhone"[^>]*name="phone"[^>]*type="tel"[^>]*inputmode="tel"/);
  assert.doesNotMatch(html, /placeholder="Your email"/);

  const subMatch = html.match(/function submitSubscribe\(e,form\)\{[^\n]+\}/);
  assert.ok(subMatch, 'expected submitSubscribe handler');
  const toasts = [];
  let resetCalled = 0;
  let phoneValue = '';
  const ctx = {
    localStorage: {
      store: {},
      getItem(k) { return this.store[k] || null; },
      setItem(k, v) { this.store[k] = v; },
    },
    toast: (msg) => toasts.push(msg),
  };
  vm.createContext(ctx);
  vm.runInContext(subMatch[0], ctx);

  const formMock = {
    querySelector: () => ({ value: phoneValue, focus() { this.focused = true; } }),
    reset: () => { resetCalled += 1; },
  };
  phoneValue = '123';
  ctx.submitSubscribe({ preventDefault() {} }, formMock);
  assert.equal(toasts.at(-1), 'Please enter a valid mobile number');
  assert.equal(resetCalled, 0);

  // Supports both Western and Eastern Arabic mobile digits:
  phoneValue = '٠١٠٠١٢٣٤٥٦٧';
  ctx.submitSubscribe({ preventDefault() {} }, formMock);
  assert.equal(toasts.at(-1), 'Thank you — your mobile number is on the list');
  assert.equal(resetCalled, 1);
  assert.deepEqual(JSON.parse(ctx.localStorage.store['rf-subscribers']), ['01001234567']);
});
