const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const startMarker = 'let searchQuery="";';
const endMarker = 'function navS(){';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker, start);
if (start < 0 || end < 0) {
  throw new Error('Could not locate the production shared-search controller in index.html');
}
const productionSearchController = html.slice(start, end);

function makeBox() {
  const results = { innerHTML: '', classes: new Set() };
  results.classList = {
    add(name) { results.classes.add(name); },
    remove(name) { results.classes.delete(name); },
  };
  return { inp: { value: '' }, rs: results };
}

function createSearchContext() {
  const SBX = [makeBox(), makeBox()];
  const ITEMS = [
    { id: 'sofa-1', n: 'Right Sofa', c: 'Sofa', g: 'Seating', p: 34900 },
    { id: 'bed-1', n: 'Right Bed', c: 'Bed', g: 'Bedroom', p: 37000 },
  ];
  const context = {
    SBX,
    ITEMS,
    IX: { 'sofa-1': 0, 'bed-1': 1 },
    fmt: (price) => `LE ${price}`,
    img: (product) => `<img alt="${product.n}">`,
  };
  vm.runInNewContext(productionSearchController, context, { timeout: 1000 });
  return { context, SBX };
}

test('integrated search synchronizes input and result content with the floating search', () => {
  const { context, SBX } = createSearchContext();
  context.q('sofa', SBX[0].rs);

  assert.equal(SBX[0].inp.value, 'sofa');
  assert.equal(SBX[1].inp.value, 'sofa');
  assert.equal(SBX[0].rs.innerHTML, SBX[1].rs.innerHTML);
  assert.match(SBX[0].rs.innerHTML, /Right Sofa/);
  assert.match(SBX[0].rs.innerHTML, /openP\(0\)/);
  assert.equal(SBX[0].rs.classes.has('show'), true);
  assert.equal(SBX[1].rs.classes.has('show'), false);
});

test('floating search uses the same query, matcher, renderer, and active-results behavior', () => {
  const { context, SBX } = createSearchContext();
  context.q(' bed ', SBX[1].rs);

  assert.equal(SBX[0].inp.value, ' bed ');
  assert.equal(SBX[1].inp.value, ' bed ');
  assert.equal(SBX[0].rs.innerHTML, SBX[1].rs.innerHTML);
  assert.match(SBX[1].rs.innerHTML, /Right Bed/);
  assert.match(SBX[1].rs.innerHTML, /openP\(1\)/);
  assert.equal(SBX[1].rs.classes.has('show'), true);
  assert.equal(SBX[0].rs.classes.has('show'), false);
});

test('both search entry points share the same case-insensitive empty state', () => {
  const { context, SBX } = createSearchContext();
  context.q('NOT A PRODUCT', SBX[0].rs);

  assert.equal(SBX[0].rs.innerHTML, SBX[1].rs.innerHTML);
  assert.match(SBX[1].rs.innerHTML, /No results/);
  assert.doesNotMatch(SBX[1].rs.innerHTML, /openP\(/);
});
