const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const configStart = html.indexOf('const RF_MENU_COLLECTIONS=[');
const configEnd = html.indexOf('function productsForCollection(handle)', configStart);
if (configStart < 0 || configEnd < 0) throw new Error('Could not locate the production collection menu data');
const menuConfig = html.slice(configStart, configEnd);
const appItemsStart = html.indexOf('const ITEMS=[');
const appItemsEnd = html.indexOf('].map(x=>{x.v=', appItemsStart);
if (appItemsStart < 0 || appItemsEnd < 0) throw new Error('Could not locate the storefront product records');
const collectionMemberships = [...html.slice(appItemsStart, appItemsEnd).matchAll(/\{id:"([^"]+)",collections:\["([^"]+)"\],n:"([^"]+)"/g)]
  .map(([, id, collection, title]) => [id, collection, title]);
const filterStart = html.indexOf('function productsForCollection(handle)');
const filterEnd = html.indexOf('document.querySelectorAll("[data-rf-menu-panel]")', filterStart);
if (filterStart < 0 || filterEnd < 0) throw new Error('Could not locate the production collection filter');
const collectionFilter = html.slice(filterStart, filterEnd);

function getMenuConfig() {
  const context = {};
  vm.runInNewContext(`${menuConfig}\nglobalThis.__collections=RF_MENU_COLLECTIONS; globalThis.__markup=collectionMenuMarkup();`, context);
  return context;
}

test('shop dropdown exposes the eight requested collections with unique slugs and inline SVG icons', () => {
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
  for (const item of collections) assert.match(item.icon, /^<svg\b/);
  assert.equal((markup.match(/role="menuitem"/g) || []).length, 8);
  assert.equal((markup.match(/<svg/g) || []).length, 8);
});

test('both navigation bars render the same shared dropdown and accessible controls', () => {
  assert.equal((html.match(/class="rf-menu__panel" data-rf-menu-panel/g) || []).length, 2);
  assert.equal((html.match(/class="rf-menu__trigger" type="button" data-rf-menu-trigger/g) || []).length, 2);
  assert.equal((html.match(/aria-haspopup="true" aria-expanded="false"/g) || []).length, 2);
  assert.equal((html.match(/function collectionMenuMarkup\(\)/g) || []).length, 1);
  assert.match(html, /function closeShopMenus\(returnFocus=false\)/);
  assert.match(html, /closeShopMenus\(!!menuOpen\)/, 'Escape closes the dropdown and returns focus');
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
  assert.deepEqual(ids('next-day-delivery'), []);
  assert.match(html, /collectionFilter\?productsForCollection\(collectionFilter\)/);
  assert.match(html, /No \$\{selected\?selected\.label\.toLowerCase\(\):"products"\} are in this preview yet/);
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
