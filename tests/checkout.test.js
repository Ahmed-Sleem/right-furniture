const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('checkout.html', 'utf8');
const storefront = fs.readFileSync('index.html', 'utf8');
const catalogJs = fs.readFileSync('assets/product-catalog.js', 'utf8');
const galleryJs = fs.readFileSync('assets/product-images/gallery.js', 'utf8');

test('checkout matches the storefront design system and renders Visa, Mastercard, InstaPay, and COD icons', () => {
  for (const token of ['--bg:#faf8f4', '--g1:#f2efe8', '--ink:#14120f', '--acc:#b8923a', 'family=Inter']) {
    assert.ok(html.includes(token), `expected shared design token ${token} in checkout.html`);
  }
  for (const [value, label] of [
    ['cod', 'Cash on delivery'],
    ['instapay', 'InstaPay'],
    ['card', 'Debit / credit card'],
  ]) {
    assert.match(html, new RegExp(`type="radio" name="paymentMethod" value="${value}"`));
    assert.ok(html.includes(label), `missing payment label ${label}`);
  }
  for (const sym of ['ico-visa', 'ico-mastercard', 'ico-instapay', 'ico-cod']) {
    assert.match(html, new RegExp(`<symbol id="${sym}"`));
    assert.ok((html.match(new RegExp(`href="#${sym}"`, 'g')) || []).length >= 2, `expected ${sym} in payment option and summary strip`);
  }
  assert.doesNotMatch(html, /name="(?:cardNumber|card-number|cvc|cvv|expiry)"|autocomplete="cc-number"/i);
  assert.match(html, /Card numbers are never entered or stored on this site/);
});

test('cart and Buy now actions lead into the checkout page', () => {
  assert.match(storefront, /onclick="location\.href='checkout\.html'"/);
  assert.match(storefront, /function buyNow\(i,vi,q\)\{add\(i,vi,q\);closeO\(\);location\.href="checkout\.html"\}/);
});

test('neither storefront nor checkout contains demo/preview/prototype wording, checkout resolves backend-ready productId/variantId, and checkout does not fake order placement', () => {
  assert.doesNotMatch(html, /(?<!\.)\b(?:demo|preview|prototype)\b/i);
  assert.doesNotMatch(storefront, /(?<!\.)\b(?:demo|preview|prototype)\b/i);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|sendBeacon|payment-success|order-success/i);

  const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(inlineMatch, 'expected inline checkout script');

  let clickHandler = null;
  let savedCart = '';
  const elements = {
    items: { innerHTML: '', addEventListener: (ev, fn) => { if (ev === 'click') clickHandler = fn; } },
    coItemCount: { textContent: '' },
    subtotalVal: { textContent: '' },
    total: { textContent: '' },
    checkoutNotice: {
      textContent: '',
      shown: false,
      classList: { add(c) { if (c === 'show') elements.checkoutNotice.shown = true; } },
    },
    checkoutForm: {
      submitHandler: null,
      addEventListener(ev, fn) { if (ev === 'submit') this.submitHandler = fn; },
    },
  };

  // Pass mismatched i/vi alongside canonical productId='right-bed' & variantId='queen' + over-limit q=99 to prove ID-first resolution & 1..20 clamp.
  const ctx = {
    window: {},
    localStorage: {
      getItem: (k) => (k === 'rf-cart' ? JSON.stringify([{ i: 0, vi: 0, q: 99, productId: 'right-bed', variantId: 'queen' }]) : null),
      setItem: (_k, v) => { savedCart = v; },
    },
    FormData: class { get() { return 'instapay'; } },
    document: { getElementById: (id) => elements[id] },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(galleryJs, ctx);
  vm.runInContext(inlineMatch[1], ctx);

  assert.match(elements.items.innerHTML, /data-product-id="right-bed" data-variant-id="queen"/);
  assert.match(elements.items.innerHTML, /right-bed-mattress-front\.jpeg/);
  assert.match(elements.items.innerHTML, /Queen · LE /);
  assert.equal(elements.coItemCount.textContent, '20 pieces');
  assert.match(elements.total.textContent, /^LE /);

  // Attempting to increment past 20 stays clamped at 20.
  clickHandler({ target: { closest: () => ({ dataset: { coIdx: '0', coDelta: '1' } }) } });
  assert.equal(JSON.parse(savedCart)[0].q, 20);

  let prevented = false;
  elements.checkoutForm.submitHandler({
    preventDefault() { prevented = true; },
    currentTarget: {},
  });
  assert.equal(prevented, true);
  assert.equal(elements.checkoutNotice.shown, true);
  assert.match(elements.checkoutNotice.textContent, /no order has been placed and no payment was charged/i);
});
