const { publicDocument } = require('./support/public-document');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
process.chdir(RUNTIME);

const html = publicDocument();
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

test('Categories dropdown exposes only the catalog-backed collections', () => {
  const { __collections: collections, __markup: markup } = getMenuConfig();
  assert.deepEqual(Array.from(collections, (item) => item.label), [
    'RIGHT BEDS', 'RIGHT DINING SETS', 'RIGHT CHAIRS', 'RIGHT SOFAS', 'RIGHT WARDROBES',
  ]);
  const handles = Array.from(collections, (item) => item.handle);
  assert.deepEqual(handles, [
    'right-beds', 'right-tables', 'right-chairs', 'right-couches', 'right-wardrobes',
  ]);
  assert.equal(new Set(handles).size, 5);
  for (const item of collections) assert.match(item.icon, /^<svg\b/);
  assert.equal((markup.match(/role="menuitem"/g) || []).length, 5);
  assert.equal((markup.match(/<svg/g) || []).length, 5);
  assert.equal(handles.every((handle) => collectionMemberships.some(([, collection]) => collection === handle)), true);
  assert.doesNotMatch(markup, /bedsides|dressers|next-day/i);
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
  assert.doesNotMatch(html, /NEXT-DAY DELIVERY|next-day-delivery|RIGHT BEDSIDES|RIGHT DRESSERS/);
  assert.equal((html.match(/aria-haspopup="true" aria-expanded="false"/g) || []).length, 2);
  assert.equal((html.match(/function categoryMenuMarkup\(\)/g) || []).length, 1);
  assert.match(html, /function closeCategoryMenus\(returnFocus=false\)/);
  assert.match(html, /closeCategoryMenus\(!!menuOpen\)/, 'Escape closes the dropdown and returns focus');
});

test('product search uses ordinary focusable buttons rather than an incomplete listbox pattern', () => {
  assert.doesNotMatch(html, /role="(?:combobox|listbox|option)"/);
  assert.match(html, /function searchResultMarkup\(m\)\{[\s\S]*?<button type="button" data-rf-action="openP" data-rf-index="\$\{IX\[p\.id\]\}">/);
  assert.doesNotMatch(html, /aria-activedescendant|aria-autocomplete="list"/);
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
  assert.doesNotMatch(html, /right-bedsides|right-dressers/);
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

test('mobile navigation menu, View all products back control, and phone-only collection help stay honest', () => {
  assert.equal((html.match(/<button[^>]+class="rf-mob-btn"[^>]+data-rf-mob-toggle/g) || []).length, 2, 'both floating nav and hero nav render mobile menu toggles');
  assert.match(html, /id="allBackBtn"[^>]*data-rf-action="closeC" data-rf-target="#shop"/);
  assert.match(html, /id="moreWrap"[\s\S]*?id="more"[^>]*data-rf-action="openC"/);
  const contactPanel = html.match(/<section id="subscribe"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(contactPanel, /For questions about the collection, delivery, or a tailored piece, speak with RIGHT FURNITURE\./);
  assert.match(contactPanel, /<a class="btn acc" href="tel:\+201222290290">Call \+20 1222290290<\/a>/);
  assert.doesNotMatch(contactPanel, /<form|<input|>Subscribe<|not connected|not sent|not saved/i);
  assert.doesNotMatch(html, /function submitSubscribe\(|rf-subscribers|placeholder="Your email"/);
});

test('#all starts on its own in-flow storefront surface while the root canvas continues the footer', () => {
  assert.match(html, /html\{min-height:100%;background:var\(--ink\);scroll-behavior:smooth;/, 'the browser canvas must continue the terminal footer instead of leaving a white tail');
  assert.match(html, /body\{min-height:100dvh;[^}]*background:var\(--bg\)/, 'the storefront body must keep its light surface');
  assert.match(html, /body\.allp #shop\{margin-top:0;padding-top:calc\(110px \+ 96px\)\}/, 'all-products mode must preserve navigation clearance with padding, not a collapsing margin');
  assert.doesNotMatch(html, /body\.allp #shop\{margin-top:96px\}/, 'a collapsing top margin can reveal the terminal root canvas above #all');
});

test('Custom Furniture & Spaces is compact and directs customers to a direct phone conversation without collecting a request', () => {
  const roomsAt = html.indexOf('<section id="rooms"');
  const shopAt = html.indexOf('<section id="shop"');
  const customAt = html.indexOf('<section id="custom"');
  const newsletterAt = html.indexOf('<section id="subscribe" aria-labelledby="subscribeTitle"><div class="nl rv"><div class="nl-copy"><h2 id="subscribeTitle">Rooms worth coming home to.</h2>');
  assert.ok(roomsAt >= 0 && shopAt > roomsAt && customAt > shopAt && newsletterAt > customAt, 'custom service must sit above the Rooms worth coming home to contact panel');
  assert.match(html.slice(shopAt, customAt), /<\/section>\s*$/, 'the shop section must close before the separate custom-service landmark opens');
  const customMarkup = html.match(/<section id="custom"[\s\S]*?<\/section>/)?.[0] || '';
  assert.equal((html.match(/<section id="custom"/g) || []).length, 1, 'the custom service must have one home-flow instance');
  assert.equal((customMarkup.match(/<button\b/g) || []).length, 1, 'the home surface must expose one contact action');
  assert.match(customMarkup, /data-rf-action="openCustomConsultation">Talk to our team/);
  assert.doesNotMatch(customMarkup, /rf-custom-path|Request a design call|What can we help with/);
  assert.match(html, /section\{padding:110px var\(--pad\) 0;max-width:1440px;margin:auto\}/, 'shared section geometry must constrain home-flow surfaces');
  assert.match(html, /<section id="subscribe" aria-labelledby="subscribeTitle">/, 'the contact panel must use the same constrained section frame');
  assert.match(html, /\.rf-custom\{position:relative;isolation:isolate;overflow:hidden;border:1px solid rgba\(184,146,58,.34\);border-radius:22px;background:var\(--tint\);color:var\(--ink\);padding:clamp\(28px,5vw,56px\);display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
  assert.doesNotMatch(html, /#custom\{max-width:none;margin:0;padding:110px 0 0\}/, 'the custom-service surface must not escape the shared section width');
  assert.match(html, /\.rf-custom::before\{content:"";position:absolute;inset:12px;border:1px solid rgba\(184,146,58,.22\)/, 'the custom surface needs its own inset architectural frame');
  assert.match(html, /\.rf-custom-actions\{display:flex;flex-wrap:wrap;gap:10px\}\.rf-custom-actions \.btn\{height:50px;min-height:50px;flex:0 0 auto;background:var\(--ink\)\}/, 'the custom contact action must remain cleanly distinct without a decorative divider');
  assert.doesNotMatch(html, /\.rf-custom-actions\{[^}]*border-(?:left|top):/, 'the custom contact action must not use an unexplained divider line');
  assert.doesNotMatch(html, /\.rf-custom\{[^}]*background:var\(--ink\)/, 'the custom surface must not repeat the contact-panel dark treatment');
  assert.match(html, /body\.allp #top,body\.allp #rooms,body\.allp #custom,body\.allp #subscribe,body\.allp \.more\{display:none\}/, 'all-products mode must continue to hide the moved custom service and contact panel');
  assert.equal((html.match(/href="#custom"/g) || []).length, 3, 'both nav surfaces and the footer must discover the custom service');
  for (const nav of [floatingNav, heroNav]) assert.match(nav, /<a href="#custom">Custom<\/a>/);

  const dialogMarkup = html.match(/<dialog class="rf-consultation" id="rfCustomDialog"[\s\S]*?<\/dialog>/)?.[0] || '';
  assert.match(dialogMarkup, /aria-labelledby="rfConsultationTitle" aria-describedby="rfConsultationDescription"/);
  assert.match(dialogMarkup, /id="rfConsultationCall" href="tel:\+201222290290">Call \+20 1222290290<\/a>/);
  assert.doesNotMatch(dialogMarkup, /<form|<input|type="submit"|fetch\(|localStorage|not connected|not sent|not saved/i);
  assert.match(html, /data-rf-action="openCustomConsultation" data-rf-product="\$\{p\.id\}"/, 'a product detail page must retain its direct custom-conversation entry point');

  const customStart = html.indexOf('let customFocusReturn=null;function openCustomConsultation()');
  const customEnd = html.indexOf('/* all products: same site, shop section only, curtain transition */', customStart);
  assert.ok(customStart >= 0 && customEnd > customStart, 'expected one bounded custom-contact runtime seam');
  const customRuntime = html.slice(customStart, customEnd);
  assert.doesNotMatch(customRuntime, /fetch\(|localStorage|JSON\.stringify|RF_CUSTOM_CONSULTATION_ENDPOINT/);

  const opener = { focused: false, focus() { this.focused = true; } };
  const call = { focused: false, focus() { this.focused = true; } };
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; }, setAttribute() {}, removeAttribute() {} };
  const ctx = {
    document: { activeElement: opener },
    requestAnimationFrame: (fn) => fn(),
    restoreFocus: (el) => el && el.focus(),
    $: (selector) => selector === '#rfCustomDialog' ? dialog : selector === '#rfConsultationCall' ? call : null,
  };
  vm.createContext(ctx);
  vm.runInContext(`${customRuntime}\nglobalThis.__consultation={openCustomConsultation,closeCustomConsultation};`, ctx);
  ctx.__consultation.openCustomConsultation({ productId: 'right-sofa' });
  assert.equal(dialog.open, true);
  assert.equal(call.focused, true, 'the direct phone action receives focus when the dialog opens');
  ctx.__consultation.closeCustomConsultation();
  assert.equal(dialog.open, false);
  assert.equal(opener.focused, true, 'closing restores the action that opened the dialog');
});
