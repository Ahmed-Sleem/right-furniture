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

test('neither storefront nor checkout contains demo/preview/prototype wording, and checkout does not fake order placement', () => {
  assert.doesNotMatch(html, /(?<!\.)\b(?:demo|preview|prototype)\b/i);
  assert.doesNotMatch(storefront, /(?<!\.)\b(?:demo|preview|prototype)\b/i);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|sendBeacon|payment-success|order-success/i);

  const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(inlineMatch, 'expected inline checkout script');

  const elements = {
    items: { innerHTML: '', addEventListener: () => {} },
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

  const ctx = {
    window: {},
    localStorage: {
      getItem: (k) => (k === 'rf-cart' ? JSON.stringify([{ i: 2, vi: 2, q: 1 }]) : null),
      setItem: () => {},
    },
    FormData: class { get() { return 'instapay'; } },
    document: { getElementById: (id) => elements[id] },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(galleryJs, ctx);
  vm.runInContext(inlineMatch[1], ctx);

  assert.match(elements.items.innerHTML, /right-bed-mattress-front\.jpeg/);
  assert.equal(elements.coItemCount.textContent, '1 piece');
  assert.match(elements.total.textContent, /^LE /);

  let prevented = false;
  elements.checkoutForm.submitHandler({
    preventDefault() { prevented = true; },
    currentTarget: {},
  });
  assert.equal(prevented, true);
  assert.equal(elements.checkoutNotice.shown, true);
  assert.match(elements.checkoutNotice.textContent, /no order has been placed and no payment was charged/i);
});
