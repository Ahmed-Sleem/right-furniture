const { runWithPresentation } = require('./support/public-presentation');
const { publicDocument } = require('./support/public-document');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
process.chdir(RUNTIME);

const html = publicDocument();
const start = html.indexOf('let searchQuery="",activeSearch=null;');
const end = html.indexOf('function openSearch(){', start);
if (start < 0 || end < 0) throw new Error('Could not locate the production shared-search controller');
const controller = html.slice(start, end);

class ClassList {
  constructor() { this.values = new Set(); }
  add(name) { this.values.add(name); }
  remove(name) { this.values.delete(name); }
  contains(name) { return this.values.has(name); }
  toggle(name, force) {
    const next = force === undefined ? !this.values.has(name) : Boolean(force);
    if (next) this.values.add(name); else this.values.delete(name);
    return next;
  }
}

function makeElement() {
  return {
    value: '', innerHTML: '', attributes: {}, classList: new ClassList(),
    setAttribute(name, value) { this.attributes[name] = String(value); },
    focus() { this.focused = true; },
  };
}

function createContext() {
  const SBX = [
    { sb: makeElement(), inp: makeElement(), btn: makeElement() },
    { sb: makeElement(), inp: makeElement(), btn: makeElement() },
  ];
  const searchResults = makeElement();
  const nav = makeElement();
  nav.classList.add('show');
  const ITEMS = [
    { id: 'sofa-1', n: 'Right Sofa', c: 'Sofa', g: 'Seating', p: 34900 },
    { id: 'bed-1', n: 'Right Bed', c: 'Bed', g: 'Bedroom', p: 37000 },
  ];
  const context = {
    SBX, searchResults, nav, ITEMS,
    IX: { 'sofa-1': 0, 'bed-1': 1 },
    fmt: (price) => `LE ${price}`,
    img: (product) => `<img alt="${product.n}">`,
    ALLP: 0, navT: 0, navUp: 1, scrollY: 900, innerHeight: 800,
    clearTimeout() {}, setTimeout(fn) { fn(); return 1; },
    closeCategoryMenus() {},
    document: { body: { classList: new ClassList() } },
  };
  runWithPresentation(`${controller}\nglobalThis.__activeSearch=()=>activeSearch; globalThis.__searchQuery=()=>searchQuery;`, context);
  return { context, SBX, searchResults, nav };
}

test('intro and floating controls use one query state and one visible result panel', () => {
  const { context, SBX, searchResults } = createContext();
  context.openSB(SBX[1]); // intro search before scrolling
  context.q('sofa');
  assert.equal(searchResults.classList.contains('show'), true);
  assert.match(searchResults.innerHTML, /Right Sofa/);
  assert.equal(SBX[0].inp.value, 'sofa');
  assert.equal(SBX[1].inp.value, 'sofa');

  context.openSB(SBX[0]); // floating search after scroll, reuses the same panel/query
  assert.equal(context.__activeSearch(), SBX[0]);
  assert.equal(context.__searchQuery(), 'sofa');
  assert.equal(searchResults.classList.contains('show'), true);
  assert.match(searchResults.innerHTML, /Right Sofa/);
  assert.equal(SBX[0].inp.value, 'sofa');
  assert.equal(SBX[1].inp.value, 'sofa');
  assert.equal(SBX[0].sb.classList.contains('open'), true);
  assert.equal(SBX[1].sb.classList.contains('open'), false);
  assert.equal(context.nav.classList.contains('show'), true, 'scroll menu must stay visible while its search is open');
});

test('floating search remains above the dimming overlay and reports empty state accessibly', () => {
  const { context, SBX, searchResults } = createContext();
  context.openSB(SBX[0]);
  context.q('not a product');
  assert.match(searchResults.innerHTML, /No results/);
  assert.match(searchResults.innerHTML, /role="status"/);
  assert.equal(searchResults.attributes['aria-hidden'], 'false');

  const style = html.match(/<style id="rf-shared-menu-search">([\s\S]*?)<\/style>/)?.[1] || '';
  assert.match(style, /#searchResults\.rs\{z-index:120/);
  assert.equal((html.match(/id="searchResults"/g) || []).length, 1, 'exactly one result element is shared');
  assert.equal(html.includes('id="rs"'), false);
  assert.equal(html.includes('id="rs2"'), false);
  assert.equal((html.match(/aria-controls="searchResults"/g) || []).length, 2);
});

test('closing shared search clears both inputs and hides the shared panel', () => {
  const { context, SBX, searchResults } = createContext();
  context.openSB(SBX[0]);
  context.q('bed');
  context.closeS();
  assert.equal(context.__activeSearch(), null);
  assert.equal(context.__searchQuery(), '');
  assert.equal(SBX[0].inp.value, '');
  assert.equal(SBX[1].inp.value, '');
  assert.equal(searchResults.classList.contains('show'), false);
  assert.equal(searchResults.attributes['aria-hidden'], 'true');
});

test('hidden English and Arabic tags power storefront search behind the scenes without appearing on visible cards', () => {
  const catalogJs = fs.readFileSync('assets/product-catalog.js', 'utf8');
  const tagsJs = fs.readFileSync('assets/product-tags.js', 'utf8');
  const tagsJson = JSON.parse(fs.readFileSync('assets/product-tags.json', 'utf8'));
  const SBX = [
    { sb: makeElement(), inp: makeElement(), btn: makeElement() },
    { sb: makeElement(), inp: makeElement(), btn: makeElement() },
  ];
  const searchResults = makeElement();
  const nav = makeElement();
  nav.classList.add('show');
  const ctx = {
    window: {},
    SBX, searchResults, nav,
    fmt: (price) => `LE ${price}`,
    img: (product) => `<img alt="${product.n}">`,
    ALLP: 0, navT: 0, navUp: 1, scrollY: 900, innerHeight: 800,
    clearTimeout() {}, setTimeout(fn) { fn(); return 1; },
    closeCategoryMenus() {},
    document: { body: { classList: new ClassList() } },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(tagsJs, ctx);
  runWithPresentation(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => ({ ...x, v: x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }], p: x.p || x.v[0].p }));
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    ${controller}
    globalThis.__matchIds = (term) => Array.from(matchingProducts(term), p => p.id);
  `, ctx);

  const matchIds = (term) => Array.from(ctx.__matchIds(term));

  // English hidden tags: "chair" matches FLICK & TRI even though neither title contains "chair"!
  assert.deepEqual(matchIds('chair'), ['flick', 'tri']);
  assert.deepEqual(matchIds('armchair'), ['flick', 'tri']);
  assert.deepEqual(matchIds('blue chair'), ['tri']);
  assert.deepEqual(matchIds('dining table'), ['ety']);
  assert.deepEqual(matchIds('closet'), ['drobe-3']);
  assert.deepEqual(matchIds('zero tools'), ['right-bed']);
  assert.deepEqual(matchIds('tool-free'), ['right-bed']);
  assert.deepEqual(matchIds('بدون أدوات'), ['right-bed']);
  assert.deepEqual(matchIds('premium solid natural wood'), ['right-sofa', 'flick', 'right-bed', 'couchy', 'ety', 'drobe-3', 'tri']);

  // Arabic hidden tags + orthographic normalization (أ/إ/آ -> ا, ة -> ه, ى -> ي, Eastern digits ٠-٩ -> 0-9):
  assert.deepEqual(matchIds('كرسي'), ['flick', 'tri']);
  assert.deepEqual(matchIds('كرسى'), ['flick', 'tri']);
  assert.deepEqual(matchIds('فوتيه'), ['flick', 'tri']);
  assert.deepEqual(matchIds('فوتية'), ['flick', 'tri']);
  assert.deepEqual(matchIds('كنبة'), ['right-sofa', 'couchy']);
  assert.deepEqual(matchIds('أريكة'), ['right-sofa', 'couchy']);
  assert.deepEqual(matchIds('انتريه'), ['right-sofa', 'couchy']);
  assert.deepEqual(matchIds('سفرة'), ['ety']);
  assert.deepEqual(matchIds('ترابيزه'), ['ety']);
  assert.deepEqual(matchIds('سرير'), ['right-bed']);
  assert.deepEqual(matchIds('دولاب ٣ ضلف'), ['drobe-3']);

  // Ensure hidden tags are NOT rendered into visible card or search result markup:
  ctx.openSB(SBX[0]);
  ctx.q('كرسي');
  assert.match(searchResults.innerHTML, /FLICK/);
  assert.match(searchResults.innerHTML, /TRI/);
  assert.doesNotMatch(searchResults.innerHTML, /فوتيه|كرسي/);
  assert.equal(tagsJson.products.length, 7);
});
