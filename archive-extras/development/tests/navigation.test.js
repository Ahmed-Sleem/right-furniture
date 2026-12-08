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
  assert.match(html, /function searchResultMarkup\(m\)\{[\s\S]*?<button type="button" onclick="openP\(\$\{IX\[p\.id\]\}\)">/);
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

test('mobile navigation menu, View all products back control, and disabled mobile-list form are wired honestly', () => {
  assert.equal((html.match(/<button[^>]+class="rf-mob-btn"[^>]+data-rf-mob-toggle/g) || []).length, 2, 'both floating nav and hero nav render mobile menu toggles');
  assert.match(html, /id="allBackBtn"[^>]*onclick="closeC\('#shop'\)"/);
  assert.match(html, /id="moreWrap"[\s\S]*?id="more"[^>]*onclick="openC\(\)"/);
  assert.match(html, /id="subscribeForm"[^>]*onsubmit="submitSubscribe\(event,this\)"/);
  assert.match(html, /id="nlPhone"[^>]*name="phone"[^>]*type="tel"[^>]*inputmode="tel"/);
  assert.match(html, /Mobile-list sign-ups are not connected yet\. Your number will not be sent or saved\./);
  assert.doesNotMatch(html, /placeholder="Your email"/);

  const subMatch = html.match(/function submitSubscribe\(e,form\)\{[^\n]+\}/);
  assert.ok(subMatch, 'expected submitSubscribe handler');
  assert.doesNotMatch(subMatch[0], /localStorage|rf-subscribers/);
  const toasts = [];
  let resetCalled = 0;
  let phoneValue = '';
  const ctx = { toast: (msg) => toasts.push(msg) };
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

  // Supports both Western and Eastern Arabic mobile digits without retaining either form:
  phoneValue = '٠١٠٠١٢٣٤٥٦٧';
  ctx.submitSubscribe({ preventDefault() {} }, formMock);
  assert.equal(toasts.at(-1), 'Mobile-list subscriptions are not available yet. Your number was not sent or saved.');
  assert.equal(resetCalled, 1);
});

test('#all starts on its own in-flow storefront surface while the root canvas continues the footer', () => {
  assert.match(html, /html\{min-height:100%;background:var\(--ink\);scroll-behavior:smooth;/, 'the browser canvas must continue the terminal footer instead of leaving a white tail');
  assert.match(html, /body\{min-height:100dvh;[^}]*background:var\(--bg\)/, 'the storefront body must keep its light surface');
  assert.match(html, /body\.allp #shop\{margin-top:0;padding-top:calc\(110px \+ 96px\)\}/, 'all-products mode must preserve navigation clearance with padding, not a collapsing margin');
  assert.doesNotMatch(html, /body\.allp #shop\{margin-top:96px\}/, 'a collapsing top margin can reveal the terminal root canvas above #all');
});

test('Custom Furniture & Spaces is compact, has one Book a call action, and remains honest before backend connection', async () => {
  const roomsAt = html.indexOf('<section id="rooms"');
  const shopAt = html.indexOf('<section id="shop"');
  const customAt = html.indexOf('<section id="custom"');
  const newsletterAt = html.indexOf('<section id="subscribe" aria-labelledby="subscribeTitle"><div class="nl rv"><div class="nl-copy"><h2 id="subscribeTitle">Rooms worth coming home to.</h2>');
  assert.ok(roomsAt >= 0 && shopAt > roomsAt && customAt > shopAt && newsletterAt > customAt, 'custom service must sit above the Rooms worth coming home to newsletter');
  assert.match(html.slice(shopAt, customAt), /<\/section>\s*$/, 'the shop section must close before the separate custom-service landmark opens');
  const customMarkup = html.match(/<section id="custom"[\s\S]*?<\/section>/)?.[0] || '';
  assert.equal((html.match(/<section id="custom"/g) || []).length, 1, 'the custom service must have one home-flow instance');
  assert.equal((customMarkup.match(/<button\b/g) || []).length, 1, 'the home surface must expose one call action for every custom reason');
  assert.match(customMarkup, /onclick="openCustomConsultation\(\)">Book a call/);
  assert.doesNotMatch(customMarkup, /rf-custom-path|Request a design call|What can we help with/);
  assert.match(html, /section\{padding:110px var\(--pad\) 0;max-width:1440px;margin:auto\}/, 'shared section geometry must constrain home-flow surfaces');
  assert.match(html, /<section id="subscribe" aria-labelledby="subscribeTitle">/, 'the mobile-list panel must use the same constrained section frame');
  assert.match(html, /\.rf-custom\{position:relative;isolation:isolate;overflow:hidden;border:1px solid rgba\(184,146,58,.34\);border-radius:22px;background:var\(--tint\);color:var\(--ink\);padding:clamp\(28px,5vw,56px\);display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
  assert.doesNotMatch(html, /#custom\{max-width:none;margin:0;padding:110px 0 0\}/, 'the custom-service surface must not escape the shared section width');
  assert.match(html, /\.rf-custom::before\{content:"";position:absolute;inset:12px;border:1px solid rgba\(184,146,58,.22\)/, 'the custom surface needs its own inset architectural frame');
  assert.match(html, /\.rf-custom-actions\{display:flex;flex-wrap:wrap;gap:10px\}\.rf-custom-actions \.btn\{height:50px;min-height:50px;flex:0 0 auto;background:var\(--ink\)\}/, 'the custom call action must remain cleanly distinct without a decorative divider');
  assert.doesNotMatch(html, /\.rf-custom-actions\{[^}]*border-(?:left|top):/, 'the custom call action must not use an unexplained divider line');
  assert.doesNotMatch(html, /\.rf-custom\{[^}]*background:var\(--ink\)/, 'the custom surface must not repeat the newsletter dark-panel treatment');
  assert.match(html, /body\.allp #top,body\.allp #rooms,body\.allp #custom,body\.allp #subscribe,body\.allp \.more\{display:none\}/, 'all-products mode must continue to hide the moved custom service and mobile-list section');
  assert.equal((html.match(/href="#custom"/g) || []).length, 3, 'both nav surfaces and the footer must discover the custom service');
  for (const nav of [floatingNav, heroNav]) assert.match(nav, /<a href="#custom">Custom<\/a>/);

  const dialogMarkup = html.match(/<dialog class="rf-consultation" id="rfCustomDialog"[\s\S]*?<\/dialog>/)?.[0] || '';
  assert.match(dialogMarkup, /aria-labelledby="rfConsultationTitle" aria-describedby="rfConsultationDescription"/);
  assert.match(dialogMarkup, /id="rfConsultationForm"[^>]*onsubmit="submitCustomConsultation\(event,this\)"[^>]*novalidate/);
  assert.match(dialogMarkup, /name="name"[^>]*type="text"[^>]*autocomplete="name"[^>]*required/);
  assert.match(dialogMarkup, /name="phone"[^>]*type="tel"[^>]*inputmode="tel"[^>]*autocomplete="tel"[^>]*required/);
  assert.equal((dialogMarkup.match(/type="submit"/g) || []).length, 1, 'the dialog must have one submit action');
  assert.match(dialogMarkup, /<button class="btn acc rf-consultation__submit" type="submit">Book a call<\/button>/);
  assert.match(dialogMarkup, /Call requests are not connected yet\. Your details will not be sent\./);
  assert.doesNotMatch(dialogMarkup, /This call-request form is not live yet|<select\b|<textarea\b|What can we help with|Project type/);
  assert.match(html, /openCustomConsultation\(\{productId:'\$\{p\.id\}'\}\)/, 'a product detail page must retain the selected piece context');

  const customStart = html.indexOf('const RF_CUSTOM_CONSULTATION_ENDPOINT="";');
  const customEnd = html.indexOf('/* all products: same site, shop section only, curtain transition */', customStart);
  assert.ok(customStart >= 0 && customEnd > customStart, 'expected one bounded consultation integration seam');
  const customRuntime = html.slice(customStart, customEnd);
  assert.match(customRuntime, /const RF_CUSTOM_CONSULTATION_ENDPOINT=""/);
  assert.match(customRuntime, /kind:"consultation",status:"new"/);
  assert.match(customRuntime, /intent:"general",projectType:null,brief:""/);
  assert.match(customRuntime, /JSON\.stringify\(payload\.request\)/, 'a future endpoint must receive the one shared request shape');
  assert.doesNotMatch(customRuntime, /localStorage/, 'consultation details must not be persisted client-side before the backend exists');
  assert.doesNotMatch(customRuntime, /This call-request form is not live yet/);

  const name = { value: 'Nour', focused: false, focus() { this.focused = true; } };
  const phone = { value: '٠١٠٠١٢٣٤٥٦٧', focused: false, focus() { this.focused = true; } };
  const controls = {
    '[name="name"]': name,
    '[name="phone"]': phone,
    '[name="source"]': { value: 'custom-spaces' },
    '[name="productId"]': { value: '' },
  };
  let resetCount = 0;
  const form = { querySelector: (selector) => controls[selector] || null, reset: () => { resetCount += 1; } };
  const status = { hidden: true, textContent: '' };
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; }, setAttribute() {}, removeAttribute() {} };
  let fetchCount = 0;
  const ctx = {
    $: (selector) => selector === '#rfCustomDialog' ? dialog : selector === '#rfConsultationForm' ? form : selector === '#rfConsultationStatus' ? status : null,
    setTimeout: (fn) => fn(),
    fetch: async () => { fetchCount += 1; return { ok: true }; },
  };
  vm.createContext(ctx);
  vm.runInContext(`${customRuntime}\nglobalThis.__consultation={openCustomConsultation,customConsultationPayload,submitCustomConsultation};`, ctx);

  ctx.__consultation.openCustomConsultation({ productId: 'right-sofa' });
  assert.equal(dialog.open, true);
  assert.equal(controls['[name="source"]'].value, 'product-page');
  assert.equal(controls['[name="productId"]'].value, 'right-sofa');
  assert.equal(name.focused, true);
  const request = JSON.parse(JSON.stringify(ctx.__consultation.customConsultationPayload(form).request));
  assert.deepEqual(request, {
    kind: 'consultation', status: 'new', source: 'product-page', productId: 'right-sofa',
    name: 'Nour', mobile: '01001234567', intent: 'general', projectType: null, brief: '',
  });

  await ctx.__consultation.submitCustomConsultation({ preventDefault() {} }, form);
  assert.equal(fetchCount, 0, 'the disabled endpoint must not transmit a consultation request');
  assert.equal(resetCount, 0, 'the disabled endpoint must not clear a request as if it was sent');
  assert.match(status.textContent, /not available just yet.*not sent/i);

  phone.value = 'call me on 01001234567';
  assert.equal(ctx.__consultation.customConsultationPayload(form).valid, false, 'custom validation must reject non-phone text when native validation is intentionally replaced with an accessible status');
  phone.value = '123';
  status.hidden = true;
  await ctx.__consultation.submitCustomConsultation({ preventDefault() {} }, form);
  assert.equal(phone.focused, true);
  assert.match(status.textContent, /name and a valid mobile number/i);

  name.value = 'N';
  phone.value = '01001234567';
  await ctx.__consultation.submitCustomConsultation({ preventDefault() {} }, form);
  assert.equal(name.focused, true);
  assert.match(status.textContent, /name and a valid mobile number/i);
});
