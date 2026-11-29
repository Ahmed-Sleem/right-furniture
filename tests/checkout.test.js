const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('checkout.html', 'utf8');
const storefront = fs.readFileSync('index.html', 'utf8');

test('checkout offers the three requested methods without requesting or persisting card data', () => {
  for (const [value, label] of [['cod', 'Cash on delivery'], ['instapay', 'InstaPay'], ['card', 'Visa / Mastercard']]) {
    assert.match(html, new RegExp(`type="radio" name="payment" value="${value}"`));
    assert.ok(html.includes(label));
  }
  assert.doesNotMatch(html, /name="(?:cardNumber|card-number|cvc|cvv|expiry)"|autocomplete="cc-number"/i);
  assert.match(html, /hosted payment provider/);
  assert.match(html, /No card number or security code is requested/);
  assert.match(html, /No order was placed and no payment was made/);
  assert.doesNotMatch(html, /Prototype only:\s*payment options are display choices/i);
});

test('cart and Buy now actions lead into the checkout page', () => {
  assert.match(storefront, /onclick="location\.href='checkout\.html'"/);
  assert.match(storefront, /function buyNow\(i,vi,q\)\{add\(i,vi,q\);closeO\(\);location\.href="checkout\.html"\}/);
});

test('checkout is a preview that does not send, place, or claim a successful order', () => {
  assert.match(html, /does not send or save an order/);
  assert.match(html, /not sent/);
  assert.match(html, /Nothing was submitted/);
  assert.match(html, /localStorage\.getItem\('rf-cart'\)/);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|payment-success|order-success/i);
});
