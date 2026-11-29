const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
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
  vm.runInNewContext(`${controller}\nglobalThis.__activeSearch=()=>activeSearch; globalThis.__searchQuery=()=>searchQuery;`, context);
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
