const { runWithPresentation } = require('./support/public-presentation');
const { publicDocument } = require('./support/public-document');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const RUNTIME = path.resolve(__dirname, '../../../runtime');
const SOURCE_REFERENCE = path.resolve(__dirname, '../../source-reference/legacy-site');
process.chdir(RUNTIME);

const html = publicDocument();
const details = fs.readFileSync('assets/product-details.js', 'utf8');
const catalogJs = fs.readFileSync('assets/product-catalog.js', 'utf8');
const modelJs = fs.readFileSync('assets/models/catalog.js', 'utf8');
const models = JSON.parse(fs.readFileSync('assets/models/catalog.json', 'utf8'));
const galleries = JSON.parse(fs.readFileSync('assets/product-images/gallery.json', 'utf8'));

test('brand favicon renders crisp black Inter R inside a white circle while preserving favicon-original.svg', () => {
  const favSvg = fs.readFileSync('assets/brand/favicon.svg', 'utf8');
  const origSvg = fs.readFileSync('assets/brand/favicon-original.svg', 'utf8');
  assert.ok(origSvg.length > 100, 'favicon-original.svg must remain preserved');
  assert.match(favSvg, /viewBox="0 0 1024 1024"/);
  assert.match(favSvg, /<circle cx="512" cy="512" r="512" fill="#ffffff"\/>/);
  assert.match(favSvg, /data-glyph="Inter-800-R"[\s\S]*?fill="#000000"[\s\S]*?fill-rule="evenodd"/);
  for (const [file, size] of [
    ['assets/brand/favicon.png', 512],
    ['assets/brand/apple-touch-icon.png', 180],
  ]) {
    const buf = fs.readFileSync(file);
    assert.equal(buf.readUInt32BE(16), size);
    assert.equal(buf.readUInt32BE(20), size);
    assert.equal(buf[25], 6, `${file} must be RGBA so corners outside the white circle stay transparent`);
  }
});

test('owner-approved shipping, warranty, material, inspection, and issue-resolution copy stays consistent across the storefront', () => {
  const productWarrantyEntries = details.match(/warranty: "1-year warranty\."/g) || [];
  const footer = html.slice(html.indexOf('<footer id="why">'), html.indexOf('</footer>') + '</footer>'.length);
  const tags = JSON.parse(fs.readFileSync('assets/product-tags.json', 'utf8'));
  assert.equal(productWarrantyEntries.length, 8, 'the default plus every product detail entry must publish the same owner-confirmed warranty');
  assert.doesNotMatch(footer, /shipping/i, 'shipping belongs at purchase surfaces, not in the marketing cards');
  assert.equal((footer.match(/class="wc rv"/g) || []).length, 2, 'the reassurance area contains only warranty and material, not bed-specific assembly');
  assert.match(footer, /<b>1-year warranty<\/b><span>A 1-year warranty\.<\/span>/);
  assert.match(footer, /<b>Premium solid natural wood<\/b><span>Solid natural wood with premium-quality craftsmanship\.<\/span>/);
  assert.doesNotMatch(footer, /assembly|tools|بدون أدوات/i);
  assert.doesNotMatch(footer, /Issue support|Refund, repair, or replacement if a piece has an issue/);
  assert.match(html, /<dt>Materials<\/dt><dd>\$\{p\.m\}<\/dd><dt>Finish<\/dt><dd id="rfSpecFinish">\$\{p\.f\}<\/dd><dt>Fixed shipping<\/dt><dd>EGP 1,000\.<\/dd><dt>Warranty<\/dt><dd>\$\{d\.warranty\|\|"1-year warranty\."\}<\/dd><dt>Inspection<\/dt><dd>Inspect before accepting shipment\.<\/dd><dt>Issue resolution<\/dt><dd>For damage or another issue, 14 days for repair, replacement, or refund\.<\/dd>/);
  assert.match(html, /<div class="dt cart-shipping" data-rf-cart-shipping hidden><span>Fixed shipping<\/span><span>EGP 1,000<\/span><\/div><p class="cart-policy">Fixed shipping EGP 1,000 · 1-year warranty · Premium solid natural wood\. <a href="#returns-policy" data-rf-action="openPolicyDialog" data-rf-policy="returns-policy" data-rf-close-cart="true">See delivery, returns, and warranty policy\.<\/a><\/p>/);
  assert.match(html, /<div class="co-policies" aria-label="Store policies"><b>1-year warranty<\/b><span>Premium solid natural wood\.<\/span><span>Inspect before accepting shipment\. For damage or another issue, support is available for 14 days with repair, replacement, or refund\.<\/span><a href="#returns-policy" data-rf-action="openPolicyDialog" data-rf-policy="returns-policy">View delivery, returns, and warranty policy\.<\/a><\/div>/);
  assert.doesNotMatch(catalogJs, /\b(?:MDF|veneer|plywood)\b/i, 'catalog copy must not contradict the solid-natural-wood claim');
  for (const product of tags.products) {
    assert.ok(product.tags.en.includes('premium solid natural wood'), `${product.id} must remain discoverable by the universal material claim`);
    assert.equal(product.tags.en.includes('zero tools'), product.id === 'right-bed', `${product.id} assembly search is bed-only`);
    assert.equal(product.tags.ar.includes('بدون أدوات'), product.id === 'right-bed');
  }
});

test('product gallery and model catalogs resolve to real local assets', () => {
  assert.equal(Object.keys(galleries).length, 7);
  assert.equal(Object.keys(models.products).length, 7);
  for (const gallery of Object.values(galleries)) {
    for (const image of gallery.images) {
      assert.ok(fs.existsSync(image.src), `missing image: ${image.src}`);
      for (const key of ['pdp480Webp', 'pdp800Webp', 'webp']) {
        assert.ok(image[key] && fs.existsSync(image[key]), `missing ${key} responsive PDP image: ${image[key]}`);
      }
      assert.ok(fs.statSync(image.pdp480Webp).size < fs.statSync(image.pdp800Webp).size, `${image.src}: 480w candidate must be lighter than 800w`);
      assert.ok(fs.statSync(image.pdp800Webp).size < fs.statSync(image.webp).size, `${image.src}: 800w candidate must be lighter than full-quality WebP`);
    }
  }
  for (const [id, product] of Object.entries(models.products)) {
    assert.ok(galleries[id], `missing gallery mapping for ${id}`);
    for (const variant of product.variants) {
      for (const asset of [variant.glb, variant.usdz]) assert.ok(fs.existsSync(asset), `missing model asset: ${asset}`);
    }
  }
});

test('product cards expose one semantic detail button without nesting their wishlist/cart controls', () => {
  assert.match(html, /const card=p=>`<article class="pc rv"><div class="pa"><button class="pa-main" type="button" data-rf-action="openP" data-rf-index="\$\{IX\[p\.id\]\}" data-rf-opener="true" aria-label="View details for \$\{p\.n\}">/);
  assert.doesNotMatch(html, /<div class="pa" data-rf-action="openP"/);
  assert.match(html, /<button class="hr gl \$\{wish\.has\(p\.id\)\?"on":""\}" data-rf-action="wl" data-rf-product="\$\{p\.id\}"/);
  assert.match(html, /<button class="qa gl" data-rf-action="add" data-rf-index="\$\{IX\[p\.id\]\}">Add to cart<\/button>/);
});

test('cart and product overlays declare modal semantics and restore their opening focus', () => {
  assert.match(html, /<aside id="dr"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-hidden="true"/);
  assert.match(html, /<div id="ov" role="dialog" aria-modal="true"[^>]*aria-hidden="true"/);
  assert.match(html, /function openD\(\)\{[\s\S]*?cartFocusReturn=document\.activeElement/);
  assert.match(html, /function closeD\(\)\{[\s\S]*?restoreFocus\(returnFocus\)/);
  assert.match(html, /function openP\(i,el\)\{cancelProductClose\(\);productFocusReturn=el\|\|document\.activeElement/);
  assert.match(html, /function closeO\(instant,suppressFocus\)\{[\s\S]*?restoreFocus\(returnFocus\)/);
});

test('AR controls have their DOM elements, navigation has no guessed hamburger glyph, and qty clamps 1..20', () => {
  for (const id of ['rfArCanvas', 'rfXrHud', 'rfArToast', 'rfArExit']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /rf-menu__icon/);
  assert.equal((html.match(/function qty\(d\)/g) || []).length, 1);
  assert.match(html, /id="rfActionTotal"/);
  assert.match(
    html,
    /function qty\(d\)\{cq=Math\.max\(1,Math\.min\(20,cq\+d\)\);\$\("#qv"\)\.textContent=cq;\$\("#rfActionTotal"\)\.textContent=fmt\(cp\.v\[cv_\]\.p\*cq\)\}/
  );
});

test('dedicated pre-scaled variant GLBs use 1:1 X scale in 3D viewer and WebXR AR while fallback variants preserve sx', async () => {
  const currentHtml = publicDocument();
  const modelVarMatch = currentHtml.match(/function modelVariant\(id,vi\)\{[^\n]+\}/);
  const scaleMatch = currentHtml.match(/function variantScaleX\(p,vi,files\)\{[^\n]+\}/);
  const selVMatch = currentHtml.match(/function selV\(j\)\{[^\n]+\}/);
  const reqArMatch = currentHtml.match(/async function requestAR\(files\)\{[^\n]+\}/);
  assert.ok(modelVarMatch && scaleMatch && selVMatch && reqArMatch, 'expected variant scaling functions in index.html');
  assert.match(currentHtml, /pv\.show\(cp\.id,0,variantScaleX\(cp,cv_,files\)/);

  const showCalls = [];
  const arScales = [];
  const dockEl = { dataset: {} };
  const addBtnEl = { disabled: false, textContent: 'Add to cart' };
  const buyBtnEl = { disabled: false };
  const domLookup = {
    '#rfBuyDock': dockEl,
    '#rfAddToCart': addBtnEl,
    '#rfBuyNow': buyBtnEl,
  };
  const ctx = {
    window: {},
    fmt: (n) => 'LE ' + n,
    qty: () => {},
    updateProductAR: () => {},
    endAR: () => {},
    $: (sel) => domLookup[sel] || { textContent: '', hidden: false, dataset: {} },
    document: {
      querySelectorAll: () => [],
      body: { classList: { add: () => {}, remove: () => {} } },
    },
    pv: {
      on: 1,
      show: (id, dir, sx, opts) => {
        showCalls.push({ id, dir, sx, opts });
        return Promise.resolve(true);
      },
    },
    initAR: () => {},
    arRoot: {
      children: [],
      remove: () => {},
      add: () => {},
      scale: { set: (x, y, z) => arScales.push([x, y, z]) },
      position: { set: () => {}, setFromMatrixPosition: () => {}, y: 0 },
      visible: false,
    },
    arReticle: { visible: false, matrix: { fromArray: () => {} } },
    arRenderer: {
      xr: {
        setReferenceSpaceType: () => {},
        setSession: () => Promise.resolve(),
        getReferenceSpace: () => ({}),
      },
      setAnimationLoop: () => {},
      render: () => {},
    },
    arScene: {},
    arCamera: {},
    arHitSource: null,
    arSession: null,
    getModel: () => Promise.resolve({
      userData: { hh: 0.43 },
      clone: () => ({ getObjectByName: () => null }),
    }),
    navigator: {
      xr: {
        requestSession: () => Promise.resolve({
          requestReferenceSpace: () => Promise.resolve({}),
          requestHitTestSource: () => Promise.resolve({}),
          addEventListener: () => {},
          end: () => {},
        }),
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(modelJs, ctx);
  runWithPresentation(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => {
      x.v = x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }];
      return x;
    });
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    let cp = null, cv_ = 0;
    ${modelVarMatch[0]}
    ${scaleMatch[0]}
    ${selVMatch[0]}
    ${reqArMatch[0]}
    globalThis.__api = {
      ITEMS, IX, modelVariant, variantScaleX,
      selectProductVariant: (id, vi) => { cp = ITEMS[IX[id]]; selV(vi); return modelVariant(id, vi); },
      selectCustomProduct: (prod, vi) => { cp = prod; selV(vi); },
      runAR: (id, vi) => { cp = ITEMS[IX[id]]; cv_ = vi; return requestAR(modelVariant(id, vi)); },
    };
  `, ctx);

  const api = ctx.__api;
  for (const [id, vi, expectedGlb] of [
    ['right-bed', 0, 'assets/models/right-bed-full.glb'],
    ['right-bed', 1, 'assets/models/right-bed-queen.glb'],
    ['right-bed', 2, 'assets/models/right-bed.glb'],
    ['couchy', 1, 'assets/models/couchy-200.glb'],
    ['drobe-3', 1, 'assets/models/drobe-3-180.glb'],
  ]) {
    showCalls.length = 0;
    arScales.length = 0;
    const files = api.selectProductVariant(id, vi);
    assert.equal(files.glb, expectedGlb);
    assert.equal(dockEl.dataset.variantId, api.ITEMS[api.IX[id]].v[vi].id);
    assert.equal(showCalls.length, 1);
    assert.equal(showCalls[0].sx, 1, `${id} variant ${vi} has pre-scaled ${expectedGlb} and must not double-scale sx`);
    assert.equal(showCalls[0].opts.modelFile, expectedGlb);
    await api.runAR(id, vi);
    assert.deepEqual(arScales[0], [1, 1, 1], `${id} variant ${vi} WebXR AR must place pre-scaled ${expectedGlb} at 1:1`);
  }

  // Verify backend P6.10 inStock=false disables Add to cart & Buy now buttons cleanly on variant selection.
  api.selectCustomProduct({
    id: 'couchy',
    ay: 0,
    v: [{ id: '180-cm', l: '180 cm', p: 15500, z: '180 × 90 × 82 cm', sx: 1, inStock: false }],
  }, 0);
  assert.equal(addBtnEl.disabled, true);
  assert.equal(addBtnEl.textContent, 'Out of stock');
  assert.equal(buyBtnEl.disabled, true);

  const synthetic = { id: 'couchy', v: [{ id: '220-cm-custom', sx: 1.22 }] };
  assert.equal(api.variantScaleX(synthetic, 0, { id: '180-cm', glb: 'assets/models/couchy.glb' }), 1.22);
});

test('Right Bed uses styled mattress-front photo as hero/thumbnail and cards crop thumbnails edge-to-edge', () => {
  const currentHtml = publicDocument();
  const currentGalleries = JSON.parse(fs.readFileSync('assets/product-images/gallery.json', 'utf8'));
  assert.equal(currentGalleries['right-bed'].hero, 'assets/product-images/right-bed/right-bed-mattress-front.jpeg');
  assert.equal(currentGalleries['right-bed'].images[0].src, 'assets/product-images/right-bed/right-bed-mattress-front.jpeg');
  for (const [id, gallery] of Object.entries(currentGalleries)) {
    assert.ok(gallery.closeup && fs.existsSync(gallery.closeup), `missing closeup image for ${id}`);
    assert.notEqual(gallery.closeup, gallery.hero, `${id} closeup must be a detail shot rather than the wide hero image`);
    assert.ok(gallery.thumbPos && gallery.thumbOrigin && Number(gallery.thumbScale) >= 1, `missing thumbnail crop metadata for ${id}`);
  }
  assert.match(currentHtml, /\.pa\{[^}]*overflow:hidden/);
  assert.match(currentHtml, /\.pa-main\{[^}]*width:100%;height:100%;padding:0/);
  assert.match(currentHtml, /\.pa img,\.rt img\{[^}]*object-fit:cover;object-position:var\(--fp/);
  assert.doesNotMatch(currentHtml, /\.pa\{[^}]*padding:26px/);
  assert.doesNotMatch(currentHtml, /\.pa img,\.rt img\{[^}]*object-fit:contain/);
});

test('scoped #intro omits Drag to rotate hint, shop cards omit 3D badge, and #rm renders systematic Living/Bedroom/Dining room covers', () => {
  const currentHtml = publicDocument();
  const heroMatch = currentHtml.match(/<main id="intro"[\s\S]*?<\/main>/);
  assert.ok(heroMatch, 'expected <main id="intro">');
  assert.doesNotMatch(heroMatch[0], /Drag to rotate|id="hint"|class="hint"/);
  assert.doesNotMatch(currentHtml, /#hint|\.hint\b|class="d3"|\.d3\{|<span class="d3">/);

  const roomCoversMatch = currentHtml.match(/const ROOM_COVERS=(\[[^\n]+\]);/);
  const rmMarkupMatch = currentHtml.match(/\$\("#rm"\)\.innerHTML=ROOM_COVERS\.map\([^\n]+;/);
  const cardMatch = currentHtml.match(/const card=p=>`[^\n]+`;/);
  assert.ok(roomCoversMatch && rmMarkupMatch && cardMatch, 'expected ROOM_COVERS, #rm renderer, and card template');

  const rmEl = { innerHTML: '' };
  const ctx = {
    window: {},
    wish: new Set(),
    MODELS: new Set(Object.keys(models.products)),
    POSTER: Object.fromEntries(Object.entries(galleries).map(([id, g]) => [id, g.hero])),
    fmt: (n) => 'LE ' + n.toLocaleString('en-US'),
    productGallery: (it) => galleries[it.id],
    $: (sel) => (sel === '#rm' ? rmEl : { innerHTML: '' }),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => { const v = x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }]; return { ...x, v, p: Math.min(...v.map(z => z.p)) }; });
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    const img = it => { const g = productGallery(it); return '<img src="' + POSTER[it.id] + '" alt="' + it.n + '">'; };
    ${roomCoversMatch[0]}
    ${rmMarkupMatch[0]}
    ${cardMatch[0]}
    globalThis.__shopUi = { ROOM_COVERS, rmHtml: $("#rm").innerHTML, cardsHtml: ITEMS.map(card).join('') };
  `, ctx);

  const { ROOM_COVERS: rawCovers, rmHtml, cardsHtml } = ctx.__shopUi;
  const ROOM_COVERS = JSON.parse(JSON.stringify(rawCovers));
  assert.equal(ROOM_COVERS.length, 3);
  assert.deepEqual(
    ROOM_COVERS.map((r) => [r.title, r.cat, r.src]),
    [
      ['Living', 'Seating', 'assets/room-covers/living-sunlit-lounge-suite.jpeg'],
      ['Bedroom', 'Bedroom', 'assets/room-covers/bedroom-sunlit-suite-bed-wardrobe.jpeg'],
      ['Dining', 'Dining', 'assets/room-covers/dining-sunlit-beechwood-table-set.jpeg'],
    ]
  );
  for (const r of ROOM_COVERS) {
    assert.ok(fs.existsSync(r.src), `missing room cover file: ${r.src}`);
    assert.ok(rmHtml.includes(`src="${r.src}"`), `#rm must render ${r.src}`);
    assert.ok(rmHtml.includes(`data-rf-action="setCat" data-rf-category="${r.cat}"`), `#rm must wire ${r.title} to setCat('${r.cat}')`);
  }
  assert.doesNotMatch(cardsHtml, /d3|>3D</, 'shop cards must not include any 3D badge');
});

test('resizable 2-column product page resets split to 60% on every openP, maximizes adaptive Photo & 3D stage across drag, and syncs right-column widths', async () => {
  const currentHtml = publicDocument();
  const styleMatch = currentHtml.match(/<style id="rf-product-checkout">([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, 'expected #rf-product-checkout style block');
  const productCss = styleMatch[1];

  // Ultra-minimal unified page + zero sessionStorage split carryover across opens.
  assert.doesNotMatch(
    currentHtml,
    /rf-pdp-split|rf-product-still|rfHeroStill|rf-pdp-top|rf-pdp-brand|rf-pdp-cart|rfThumbCount|rf-thumb-count|rf-panel-head|rf-prof-note|rfProfNote|rf-scale-note|rfScaleNote|rf-finish-chip|rf-finish-swatch|>Gallery</
  );
  assert.match(currentHtml, /const RF_DEFAULT_SPLIT=60\b/);
  assert.match(currentHtml, /function openP\(i,el\)\{[^}]*rfSplitPct=RF_DEFAULT_SPLIT;/);
  assert.match(productCss, /\.rf-product-layout\{--rf-split:60%;--rf-rpad:[^;]+;--rf-sbw:0px;[^}]*height:100dvh[^}]*background:var\(--bg\)/);
  assert.match(productCss, /\.rf-product-body\{[^}]*grid-template-columns:minmax\(340px,var\(--rf-split,60%\)\) 18px minmax\(340px,1fr\);overflow:hidden;background:var\(--bg\)/);
  assert.match(productCss, /\.rf-split-handle\{[^}]*cursor:ew-resize/);
  assert.match(productCss, /\.rf-left-col\{[^}]*height:100%;margin:0;max-width:none;width:auto;overflow:hidden;background:var\(--bg\);[^}]*display:flex;flex-direction:column/);
  assert.match(productCss, /\.rf-right-col\{[^}]*height:100%;margin:0;max-width:none;width:auto;overflow:hidden;background:var\(--bg\);[^}]*display:flex;flex-direction:column/);
  assert.match(productCss, /\.rf-card-sec\{[^}]*margin:0;max-width:none;padding-top:0;padding-inline:0;[^}]*padding-bottom:22px/);
  assert.match(productCss, /\.rf-main-stage\{[^}]*flex:1 1 auto;min-height:0;[^}]*display:flex;flex-direction:column/);
  assert.match(productCss, /\.rf-stage-bar\{[^}]*flex:none;[^}]*display:flex;align-items:center/);
  assert.match(productCss, /\.rf-stage-viewport\{position:relative;flex:1 1 auto;min-height:0;[^}]*border:0;border-radius:0;box-shadow:none;overflow:hidden;background:transparent/);
  assert.match(productCss, /\.rf-gallery-thumbs\{display:flex;[^}]*overflow-x:auto;overflow-y:hidden;[^}]*scrollbar-width:none/);
  assert.match(productCss, /\.rf-gallery-frame\{[^}]*border:0;border-radius:0;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden/);
  assert.match(productCss, /\.rf-gallery-frame img#rfGalleryImage\{[^}]*display:block;[^}]*border:0;border-radius:0;background:transparent;box-shadow:none;object-fit:contain/);
  assert.doesNotMatch(currentHtml, /rf-crumb|rf-crumb-brand|rf-crumb-cat|rfGalleryBg|rf-gallery-bg|is-fitted/);
  assert.match(productCss, /\.rf-right-col\{[^}]*height:100%;margin:0;max-width:none;width:auto;overflow:hidden;background:var\(--bg\);display:flex;flex-direction:column;align-items:stretch/);
  assert.match(productCss, /\.rf-details-card\{flex:1 1 auto;min-height:0;width:100%;padding:[^;]*var\(--rf-rpad\)[^;]*;overflow-y:auto/);
  assert.match(productCss, /\.rf-card-title h2\{width:100%;[^}]*font-weight:800;[^}]*letter-spacing:-\.055em/);
  assert.match(productCss, /\.rf-buy-dock\{flex:none;max-width:none;overflow:hidden;margin:10px calc\(var\(--rf-rpad\) \+ var\(--rf-sbw,0px\)\) [^;]+ var\(--rf-rpad\)/);
  assert.match(productCss, /\.rf-stage-orbs\{[^}]*max-width:0;opacity:0;[^}]*transform:translateX\(-10px\) scale\(\.55\)/);
  assert.match(productCss, /\.rf-main-stage\[data-stage-mode="3d"\] \.rf-stage-orbs\{max-width:92px;opacity:1;[^}]*transform:translateX\(0\) scale\(1\)/);
  assert.match(productCss, /\.rf-stage-orb\{width:38px;height:38px;flex:none;border-radius:50%/);
  assert.match(productCss, /@media\(max-width:859px\)[\s\S]*?\.rf-split-handle\{display:none\}[\s\S]*?\.rf-buy-dock\{[^}]*position:sticky;bottom:0/);

  // Verify exact DOM structure: Left Col (no logo! #rfMainStage -> #rfGalleryThumbs) -> #rfSplitHandle -> Right Col (#rfDetailsCard -> #rfBuyDock).
  assert.match(currentHtml, /arIcon='<span class="rf-ar-badge">AR<\/span>'/);
  assert.match(
    currentHtml,
    /class="cb rf-corner-cart"[\s\S]*?id="rfLeftCol"[\s\S]*?id="rfMainStage"[\s\S]*?id="rfStageToggle"[\s\S]*?class="rf-stage-orbs"[\s\S]*?id="rfQuickLook" class="rf-stage-orb rf-ar-orb"[\s\S]*?\$\{arIcon\}[\s\S]*?id="rfArButton" class="rf-stage-orb rf-ar-orb"[\s\S]*?\$\{arIcon\}[\s\S]*?id="rfGalleryThumbs"[\s\S]*?id="rfSplitHandle" role="separator"[\s\S]*?id="rfRightCol"[\s\S]*?id="rfDetailsCard"[\s\S]*?id="rfBuyDock" data-product-id="\$\{p\.id\}" data-variant-id="\$\{v0\.id\}"[\s\S]*?id="rfAddToCart"[\s\S]*?id="rfBuyNow"[\s\S]*?id="rfSaveBtn"/
  );
  assert.match(
    currentHtml,
    /#rfMainStage"\)\.addEventListener\("wheel",e=>\{if\(rfStageMode==="photo"&&innerWidth>=860\)\{const card=\$\("#rfDetailsCard"\);if\(card&&card\.scrollHeight>card\.clientHeight\)\{e\.preventDefault\(\);card\.scrollTop\+=e\.deltaY\}\}\}/
  );

  // Product 3D viewer enables Intro-grade VSM shadow map, autoFloor, and perspective frustum fitting.
  assert.match(currentHtml, /pv=new V\(c,1,1\);pv\.autoFloor=1;/);
  assert.match(currentHtml, /if\(this\.autoFloor\)\{this\.floor=-m\.userData\.hh\*bVal;this\.look=0\}/);
  assert.match(currentHtml, /m\.userData\.sz=s/);
  assert.match(currentHtml, /id="rf3dSplash"/);

  assert.match(currentHtml, /RF_3D_FILL_W=\.8,RF_3D_FILL_H=\.82/);
  const pvCfgMatch = currentHtml.match(/pv\.cfg=v=>\{[^;]+;v\.D=[^}]+\}/);
  assert.ok(pvCfgMatch, 'expected adaptive frustum-fit pv.cfg in openP');
  assert.match(pvCfgMatch[0], /dW=sw\*\.5\/\(t\*a\*RF_3D_FILL_W\),dH=sh\*\.5\/\(t\*RF_3D_FILL_H\)/);

  // Execute split resizer + reset-on-open + Photo & 3D adaptive scaling + dock width sync in VM.
  const fnNames = [
    'syncRightDockWidth',
    'fitProductPhoto',
    'clampSplitPct',
    'applyProductSplit',
    'bindProductSplit',
    'modelVariant',
    'variantScaleX',
    'setStageSplash',
    'loadProduct3D',
    'setStageMode',
  ];
  const extracted = fnNames.map((name) => {
    const m = currentHtml.match(new RegExp(`(?:async )?function ${name}\\([^)]*\\)\\{[^\\n]+\\}`));
    assert.ok(m, `missing single-line function ${name} in index.html`);
    return m[0];
  }).join('\n');

  let resolveShow = null;
  let capturedProgress = null;
  let fitCount = 0;
  let renderCount = 0;
  const splashEl = {
    hidden: true,
    busy: 'false',
    doneClass: false,
    classList: {
      add(c) { if (c === 'is-done') splashEl.doneClass = true; },
      remove(c) { if (c === 'is-done') splashEl.doneClass = false; },
      contains(c) { return c === 'is-done' && splashEl.doneClass; },
    },
    setAttribute(k, v) { if (k === 'aria-busy') splashEl.busy = v; },
  };
  const fillEl = { style: { width: '0%' } };
  const textEl = { textContent: '' };
  const fallbackEl = { hidden: true };
  const stageEl = { dataset: { stageMode: 'photo' } };
  const lensEl = { classList: { remove: () => {} } };
  const detailsCardEl = { offsetWidth: 558, clientWidth: 553 };
  const toggleBtns = [
    { dataset: { stageMode: 'photo' }, pressed: 'true', setAttribute(k, v) { if (k === 'aria-pressed') this.pressed = v; } },
    { dataset: { stageMode: '3d' }, pressed: 'false', setAttribute(k, v) { if (k === 'aria-pressed') this.pressed = v; } },
  ];
  const layoutProps = {};
  let layoutResizing = false;
  const layoutEl = {
    clientWidth: 1440,
    style: { setProperty: (k, v) => { layoutProps[k] = v; } },
    classList: {
      add: (c) => { if (c === 'is-resizing') layoutResizing = true; },
      remove: (c) => { if (c === 'is-resizing') layoutResizing = false; },
    },
  };
  const bodyEl = {
    clientWidth: 1440,
    getBoundingClientRect: () => ({ left: 40, width: 1400 }),
  };
  let handleListeners = {};
  const handleAttrs = {};
  const handleEl = {
    style: { cursor: '' },
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (ev, fn) => { handleListeners[ev] = fn; },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  };
  const stageHeight = 810;
  const pvMock = {
    on: 0,
    k: 1,
    el: 0.26,
    sx: 1,
    D: 6,
    cam: { fov: 30, aspect: 1.06 },
    cur: { userData: { sz: { x: 2.2, y: 0.85, z: 0.95 }, b: 2.6 / 2.2 } },
    cfg: null,
    fit() {
      fitCount += 1;
      const stageW = (bodyEl.clientWidth * (parseFloat(layoutProps['--rf-split']) || 60)) / 100 - 18;
      this.cam.aspect = stageW / stageHeight;
      if (this.cfg) this.cfg(this);
    },
    r: { render: () => { renderCount += 1; } },
    sc: {},
    show: (_id, _dir, _sx, opts) => new Promise((res) => {
      capturedProgress = opts.onProgress;
      resolveShow = res;
    }),
  };

  const galleryImgEl = {
    naturalWidth: 1600,
    naturalHeight: 873,
    style: {},
    classList: {
      fitted: false,
      add(c) { if (c === 'is-fitted') this.fitted = true; },
      remove(c) { if (c === 'is-fitted') this.fitted = false; },
    },
  };
  const galleryFrameEl = { style: {} };
  const galleryBgEl = { hidden: true };
  const viewportEl = {
    get clientWidth() {
      return Math.round((bodyEl.clientWidth * (parseFloat(layoutProps['--rf-split']) || 60)) / 100 - 18);
    },
    clientHeight: stageHeight,
    style: { setProperty: () => {} },
  };
  const domMap = {
    '#rf3dSplash': splashEl,
    '#rf3dSplashFill': fillEl,
    '#rf3dSplashText': textEl,
    '#rfModelFallback': fallbackEl,
    '#rfMainStage': stageEl,
    '#rfStageViewport': viewportEl,
    '#rfGalleryImage': galleryImgEl,
    '#rfGalleryFrame': galleryFrameEl,
    '#rfGalleryBg': galleryBgEl,
    '#rfGalleryLens': lensEl,
    '#rfProductLayout': layoutEl,
    '#rfProductBody': bodyEl,
    '#rfSplitHandle': handleEl,
    '#rfDetailsCard': detailsCardEl,
  };

  const ctx = {
    window: {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    $: (sel) => domMap[sel] || null,
    document: {
      querySelectorAll: (sel) => (sel === '#rfStageToggle [data-stage-mode]' ? toggleBtns : []),
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(modelJs, ctx);
  runWithPresentation(`
    const RF_DEFAULT_SPLIT = 60, RF_3D_FILL_W = .8, RF_3D_FILL_H = .82;
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => ({ ...x, v: x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }] }));
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    let cp = ITEMS[0], cv_ = 0, pv = null, rfStageMode = 'photo', rfLoaded3dKey = '', rf3dReqId = 0, rfSplitPct = RF_DEFAULT_SPLIT, rfSplitRO = null, rfPhotoMeta = null;
    ${extracted}
    globalThis.__stageApi = {
      mountPv: (v) => { pv = v; ${pvCfgMatch[0]}; pv.fit(); },
      mountPhotoMeta: (m) => { fitProductPhoto(m); },
      simulateOpenPReset: () => { rfSplitPct = RF_DEFAULT_SPLIT; bindProductSplit(); },
      setStageMode,
      getSplit: () => rfSplitPct,
    };
  `, ctx);

  ctx.__stageApi.mountPv(pvMock);
  ctx.__stageApi.mountPhotoMeta(galleries['couchy'].images[0]);
  ctx.__stageApi.simulateOpenPReset();
  assert.equal(layoutProps['--rf-split'], '60%');
  assert.equal(layoutProps['--rf-sbw'], '5px', 'syncRightDockWidth must measure #rfDetailsCard scrollbar width so #rfBuyDock aligns to 0px');
  assert.equal(handleEl.style.cursor, 'ew-resize');
  assert.equal(galleryImgEl.classList.fitted, false, 'product photo stage must render uncropped without .is-fitted cropping');
  const photoWidthDefault = parseFloat(galleryImgEl.style.width);
  const photoHeightDefault = parseFloat(galleryImgEl.style.height);
  const photoLeftDefault = parseFloat(galleryImgEl.style.left);
  const photoTopDefault = parseFloat(galleryImgEl.style.top);
  const couchyBox = galleries['couchy'].images[0].box;
  assert.ok(photoWidthDefault > 0 && photoHeightDefault > 0, 'product photo must compute positive pixel dimensions');
  assert.ok(photoLeftDefault + couchyBox[0] * photoWidthDefault >= -1 && photoLeftDefault + (couchyBox[0] + couchyBox[2]) * photoWidthDefault <= viewportEl.clientWidth + 1, 'furniture subject width must stay 100% unclipped inside #rfStageViewport');
  assert.ok(photoTopDefault + couchyBox[1] * photoHeightDefault >= -1 && photoTopDefault + (couchyBox[1] + couchyBox[3]) * photoHeightDefault <= viewportEl.clientHeight + 1, 'furniture subject height must stay 100% unclipped inside #rfStageViewport');
  assert.ok(Math.min(viewportEl.clientWidth, photoWidthDefault) >= viewportEl.clientWidth * 0.9, 'product photo must fill >=90% of stage width generously');
  const distDefault = pvMock.D;

  // Switch to 3D mode and verify splash + live drag resize refits and scales 3D model adaptively.
  ctx.__stageApi.setStageMode('3d');
  assert.equal(stageEl.dataset.stageMode, '3d');
  assert.equal(pvMock.on, 1);
  assert.equal(toggleBtns[1].pressed, 'true');
  assert.equal(splashEl.hidden, false);
  assert.equal(splashEl.busy, 'true');

  capturedProgress(64);
  assert.equal(fillEl.style.width, '64%');
  assert.match(textEl.textContent, /64%/);

  resolveShow(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(splashEl.busy, 'false');
  assert.equal(splashEl.hidden, true);

  const prevFits = fitCount;
  const prevRenders = renderCount;
  handleListeners.pointerdown({ button: 0, pointerId: 1, preventDefault: () => {} });
  assert.equal(layoutResizing, true);
  // Drag far right -> clamps at 75.1% (1440 - 340 - 18 = 1082px) and moves 3D camera closer so model grows!
  handleListeners.pointermove({ clientX: 40 + 1350 });
  assert.equal(layoutProps['--rf-split'], '75%');
  assert.equal(handleEl.style.cursor, 'w-resize');
  const distWide = pvMock.D;
  const photoWidthWide = parseFloat(galleryImgEl.style.width);
  assert.ok(photoWidthWide > photoWidthDefault, `product photo must dynamically grow when column widens (${photoWidthWide}px > ${photoWidthDefault}px)`);
  assert.ok(distWide < distDefault, `3D camera must move closer when stage widens (${distWide} < ${distDefault}) so 3D furniture expands instead of freezing`);
  assert.ok(fitCount > prevFits && renderCount > prevRenders, '3D stage must fit + render immediately during split drag');

  // Drag far left -> clamps at 36% and moves 3D camera back + shrinks photo cleanly so furniture never clips!
  handleListeners.pointermove({ clientX: 40 + 150 });
  assert.equal(layoutProps['--rf-split'], '36%');
  assert.equal(handleEl.style.cursor, 'e-resize');
  const distNarrow = pvMock.D;
  const photoWidthNarrow = parseFloat(galleryImgEl.style.width);
  assert.ok(photoWidthNarrow < photoWidthDefault, `product photo must dynamically shrink on narrow splits (${photoWidthNarrow}px < ${photoWidthDefault}px) so furniture never clips`);
  assert.ok(distNarrow > distDefault, `3D camera must pull back on narrow splits (${distNarrow} > ${distDefault}) so furniture never clips`);
  handleListeners.pointerup({ pointerId: 1 });
  assert.equal(layoutResizing, false);

  // Re-opening any product page MUST reset split back to default 60% instead of carrying 36% over!
  handleListeners = {};
  ctx.__stageApi.simulateOpenPReset();
  assert.equal(ctx.__stageApi.getSplit(), 60);
  assert.equal(layoutProps['--rf-split'], '60%');
  assert.equal(handleAttrs['aria-valuenow'], '60');

  // Keyboard ArrowRight + double-click reset to 60%
  handleListeners.keydown({ key: 'ArrowRight', shiftKey: true, preventDefault: () => {} });
  assert.equal(layoutProps['--rf-split'], '65%');
  handleListeners.dblclick();
  assert.equal(layoutProps['--rf-split'], '60%');
  assert.equal(handleAttrs['aria-valuenow'], '60');

  ctx.__stageApi.setStageMode('photo');
  assert.equal(stageEl.dataset.stageMode, 'photo');
  assert.equal(pvMock.on, 0, 'WebGL render loop pauses when toggled back to photo mode');
});

test('horizontal thumbnail filmstrip and full-width right details card render Dimensions & 4-bar Craft profile across all 7 products', () => {
  const currentHtml = publicDocument();
  const currentDetailsJs = fs.readFileSync('assets/product-details.js', 'utf8');
  const galleryJsRaw = fs.readFileSync('assets/product-images/gallery.js', 'utf8');

  const fnNames = [
    'syncRightDockWidth',
    'fitProductPhoto',
    'productGallery',
    'productDetailData',
    'parseVariantDims',
    'fmtAxisVal',
    'updateProductStats',
    'renderProductGallery',
    'renderProductDetails',
  ];
  const extracted = fnNames.map((name) => {
    const m = currentHtml.match(new RegExp(`function ${name}\\([^)]*\\)\\{[^\\n]+\\}`));
    assert.ok(m, `missing single-line function ${name} in index.html`);
    return m[0];
  }).join('\n');

  let wheelHandler = null;
  const thumbButtons = [];
  const thumbsEl = {
    innerHTML: '',
    scrollWidth: 520,
    clientWidth: 260,
    scrollLeft: 0,
    onclick: null,
    querySelectorAll: () => thumbButtons,
    addEventListener: (ev, fn) => { if (ev === 'wheel') wheelHandler = fn; },
  };
  const domNodes = {
    '#rfProductLayout': { style: { setProperty: () => {} } },
    '#rfDetailsCard': { innerHTML: '', offsetWidth: 520, clientWidth: 515 },
    '#rfDimBars': { innerHTML: '' },
    '#rfSaveBtn': { onclick: null },
    '#rfStatsStudio': { onclick: null },
    '#rfGalleryThumbs': thumbsEl,
    '#rfGalleryImage': { src: '', alt: '', style: {}, classList: { add: () => {}, remove: () => {} }, addEventListener: () => {} },
    '#rfGalleryBg': null,
    '#rfStageViewport': null,
    '#rfGalleryFrame': { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }) },
    '#rfGalleryLens': { style: {}, classList: { add: () => {}, remove: () => {} } },
    '#rfGalleryLensCanvas': { width: 0, height: 0, getContext: () => ({ setTransform: () => {}, clearRect: () => {}, save: () => {}, beginPath: () => {}, arc: () => {}, clip: () => {}, drawImage: () => {}, restore: () => {} }) },
    '#rfGalleryPrev': { onclick: null },
    '#rfGalleryNext': { onclick: null },
  };
  const ctx = {
    window: {},
    devicePixelRatio: 1,
    fmt: (n) => 'LE ' + n.toLocaleString('en-US'),
    POSTER: {},
    wish: new Set(),
    grid: () => {},
    toast: () => {},
    setStageMode: () => {},
    cp: null,
    cv_: 0,
    rfStatUnit: 'cm',
    rfStageMode: 'photo',
    rfPhotoMeta: null,
    $: (sel) => domNodes[sel] || { innerHTML: '', textContent: '' },
    document: { querySelectorAll: () => [] },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(currentDetailsJs, ctx);
  runWithPresentation(galleryJsRaw, ctx);
  runWithPresentation(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => {
      x.v = x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }];
      return x;
    });
    ${extracted}
    globalThis.__detailsApi = {
      ITEMS,
      detailsMap: window.RF_PRODUCT_DETAILS,
      inspectProduct: (idx, vi = 0, unit = 'cm') => {
        cp = ITEMS[idx];
        cv_ = vi;
        rfStatUnit = unit;
        renderProductDetails(cp, idx);
        return {
          cardHtml: $('#rfDetailsCard').innerHTML,
          barsHtml: $('#rfDimBars').innerHTML,
          thumbsHtml: $('#rfGalleryThumbs').innerHTML,
        };
      },
    };
  `, ctx);

  const api = ctx.__detailsApi;
  assert.equal(api.ITEMS.length, 7);

  for (let i = 0; i < api.ITEMS.length; i++) {
    const item = api.ITEMS[i];
    const detailEntry = api.detailsMap[item.id];
    const { cardHtml, barsHtml, thumbsHtml } = api.inspectProduct(i, 0, 'cm');
    assert.match(cardHtml, /<dt>Warranty<\/dt><dd>1-year warranty\.<\/dd>/, `${item.id}: rendered warranty`);
    assert.ok(cardHtml.includes(`<h2>${item.n}</h2>`), `${item.id}: details card must render big h2 product title`);
    assert.ok(cardHtml.includes(item.d), `${item.id}: details card must render description`);
    assert.ok(cardHtml.includes(detailEntry.extraMetric), `${item.id}: details card must render extraMetric (${detailEntry.extraMetric})`);
    assert.ok(cardHtml.includes(`<dd id="rfSpecFinish">${item.f}</dd>`), `${item.id}: Finish (${item.f}) must be typed normally inside Specifications`);
    assert.equal(
      (cardHtml.match(/class="rf-prof-row"/g) || []).length,
      detailEntry.profile.length,
      `${item.id}: must render all ${detailEntry.profile.length} Craft & material profile bar rows`
    );
    for (const row of detailEntry.profile) {
      assert.ok(cardHtml.includes(`<span>${row.label}</span><b>${row.value}</b>`), `${item.id}: missing profile bar header ${row.label}`);
      assert.ok(cardHtml.includes(`data-rf-bar="${row.pct}"`), `${item.id}: missing profile bar width ${row.pct}%`);
      assert.ok(cardHtml.includes(row.note), `${item.id}: craft note "${row.note}" must appear under its bar`);
    }
    assert.match(cardHtml, /id="rfProfList"/);
    assert.match(cardHtml, /class="rf-detail-description rf-detail-craft"/);
    assert.doesNotMatch(cardHtml, /rfAddToCart|Buy now|rf-prof-note|rf-scale-note|rf-finish-chip/);
    assert.match(cardHtml, /id="rfDimension"/);
    assert.match(barsHtml, /class="rf-bar-head"/);
    assert.match(barsHtml, /class="rf-bar-fill" data-rf-bar="\d+"/);
    assert.doesNotMatch(thumbsHtml, /Gallery|\d+\s*\/\s*\d+/);
  }

  // Exercise renderer fallback independently of all product and default overrides.
  for (const entry of Object.values(api.detailsMap)) delete entry.warranty;
  assert.match(api.inspectProduct(0).cardHtml, /<dt>Warranty<\/dt><dd>1-year warranty\.<\/dd>/, 'Missing overrides use the same one-year fallback');

  assert.ok(typeof wheelHandler === 'function', 'expected horizontal wheel listener on #rfGalleryThumbs');
  let prevented = false;
  wheelHandler({ deltaX: 0, deltaY: 96, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(thumbsEl.scrollLeft, 96);

  const bedIndex = api.ITEMS.findIndex((x) => x.id === 'right-bed');
  const fullRender = api.inspectProduct(bedIndex, 0, 'cm');
  const kingRender = api.inspectProduct(bedIndex, 2, 'cm');
  const kingMeters = api.inspectProduct(bedIndex, 2, 'm');
  assert.match(fullRender.barsHtml, /151 cm/);
  assert.match(kingRender.barsHtml, /191 cm/);
  assert.match(kingMeters.barsHtml, /1\.91 m/);
});

test('storefront cart stores backend-ready productId/variantId, resolves shifted indices, and enforces 1..20 qty cap', () => {
  const currentHtml = publicDocument();
  const fnNames = ['resolveCartLine', 'add', 'chg'];
  const extracted = fnNames.map((name) => {
    const m = currentHtml.match(new RegExp(`function ${name}\\([^)]*\\)\\{[^\\n]+\\}`));
    assert.ok(m, `missing single-line function ${name} in index.html`);
    return m[0];
  }).join('\n');

  let savedJson = '[]';
  const ctx = {
    window: {},
    $$: () => [],
    $: () => ({ textContent: '', innerHTML: '' }),
    toast: () => {},
    rc: () => {},
    save: () => { savedJson = JSON.stringify(ctx.cart); },
    cart: [],
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => ({ ...x, v: x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }] }));
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    ${extracted}
    globalThis.__cartApi = {
      ITEMS, IX, resolveCartLine, add, chg,
      getCart: () => cart,
      setCart: (c) => { cart = c; },
    };
  `, ctx);

  const api = ctx.__cartApi;
  const bedIdx = api.IX['right-bed'];
  api.add(bedIdx, 1, 3);
  const line = JSON.parse(savedJson)[0];
  assert.equal(line.productId, 'right-bed');
  assert.equal(line.variantId, 'queen');
  assert.equal(line.variantLabel, 'Queen');
  assert.equal(line.q, 3);

  // Adding 25 more clamps line qty to 20 (Backend Phase 7 P7.1).
  api.add(bedIdx, 1, 25);
  assert.equal(JSON.parse(savedJson)[0].q, 20);
  api.chg(0, 5);
  assert.equal(JSON.parse(savedJson)[0].q, 20);

  // Even if legacy i/vi point to wrong indices, productId + variantId resolve accurately.
  const resolved = api.resolveCartLine({ i: 0, vi: 0, q: 2, productId: 'right-bed', variantId: 'king' });
  assert.equal(resolved.i, bedIdx);
  assert.equal(resolved.vi, 2);
  assert.equal(resolved.variantLabel, 'King');
});

test('external three-bundle.js parses reverted original couchy & right-sofa GLBs (with both old & new archived) and fitProductPhoto scales all 28 photos without clipping', async () => {
  const threeCode = fs.readFileSync('assets/vendor/three-bundle.js', 'utf8');
  class MockBlob { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } }
  class MockImage {
    set src(_v) { Promise.resolve().then(() => { this.width = 2; this.height = 1; if (this.onload) this.onload(); }); }
  }
  const ctx = {
    window: {},
    self: {},
    navigator: { userAgent: 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36' },
    console,
    TextDecoder,
    Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, DataView, ArrayBuffer,
    Blob: MockBlob,
    Image: MockImage,
    fetch: async () => ({ blob: async () => new MockBlob([]) }),
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    createImageBitmap: async () => ({ width: 2048, height: 2048, close: () => {} }),
    document: { createElementNS: () => ({ style: {}, addEventListener: () => {}, removeEventListener: () => {} }) },
  };
  ctx.window = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  runWithPresentation(threeCode, ctx);

  const T = ctx.window.THREE;
  assert.ok(T && T.GLTFLoader && T.RoomEnvironment);
  const loader = new T.GLTFLoader();

  for (const [baseName, expW, expH] of [
    ['right-sofa.glb', 2.80, 0.80],
    ['couchy.glb', 1.80, 0.70],
    ['couchy-200.glb', 2.00, 0.70],
  ]) {
    const file = `assets/models/${baseName}`;
    const oldArch = path.join(SOURCE_REFERENCE, `3d_models/older_original/${baseName}`);
    const newArch = path.join(SOURCE_REFERENCE, `3d_models/newer_replacement/${baseName}`);
    const buf = fs.readFileSync(file);
    const oldBuf = fs.readFileSync(oldArch);
    const newBuf = fs.readFileSync(newArch);
    assert.equal(buf.equals(oldBuf), true, `${file} must match archived older_original/${baseName}`);
    assert.equal(buf.equals(newBuf), false, `${newArch} must remain archived separately from older_original`);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const gltf = await new Promise((resolve, reject) => loader.parse(ab, '', resolve, reject));
    const box = new T.Box3().setFromObject(gltf.scene);
    const sz = box.getSize(new T.Vector3());
    assert.ok(Math.abs(sz.x - expW) < 0.02, `${file}: expected width ${expW}m, got ${sz.x.toFixed(3)}m`);
    assert.ok(Math.abs(sz.y - expH) < 0.02, `${file}: expected older model height ${expH}m, got ${sz.y.toFixed(3)}m`);
    assert.ok(Math.abs(box.min.y) < 0.01, `${file}: expected floor at Y=0, got ${box.min.y.toFixed(3)}m`);
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        assert.equal(o.material.metalness, 0);
        assert.ok(Math.abs(o.material.roughness - 0.78) < 0.01);
      }
    });
  }

  const currentHtml = publicDocument();
  const fitMatch = currentHtml.match(/function fitProductPhoto\(meta\)\{[^\n]+\}/);
  assert.ok(fitMatch, 'expected fitProductPhoto in index.html');
  const currentGalleries = JSON.parse(fs.readFileSync('assets/product-images/gallery.json', 'utf8'));

  let W = 846, H = 760;
  const imgEl = { naturalWidth: 1200, naturalHeight: 900, style: {}, classList: { add: () => {} } };
  const vpEl = { get clientWidth() { return W; }, get clientHeight() { return H; }, style: { setProperty: () => {} } };
  const fitCtx = {
    rfPhotoMeta: null,
    $: (s) => (s === '#rfStageViewport' || s === '#rfGalleryFrame' ? vpEl : s === '#rfGalleryImage' ? imgEl : null),
  };
  vm.createContext(fitCtx);
  runWithPresentation(fitMatch[0], fitCtx);

  for (const [, g] of Object.entries(currentGalleries)) {
    for (const im of g.images) {
      const widths = [];
      const bx = im.box;
      const isClose = bx[2] * bx[3] > 0.78 && !/dimension|measurement/i.test((im.description || '') + ' ' + im.src);
      for (const [vw, vh, label] of [
        [362, 290, 'mobile-390'],
        [490, 790, 'desktop-36pct'],
        [692, 790, 'desktop-50pct'],
        [836, 790, 'desktop-60pct'],
        [1052, 790, 'desktop-75pct'],
      ]) {
        W = vw; H = vh;
        const r = fitCtx.fitProductPhoto(im);
        if (!isClose) {
          assert.ok(r.lx + bx[0] * r.iw >= -1.5 && r.lx + (bx[0] + bx[2]) * r.iw <= W + 1.5, `${im.src} @ ${label}: furniture horizontal bounds must stay unclipped inside stage (${W}px)`);
          assert.ok(r.ly + bx[1] * r.ih >= -1.5 && r.ly + (bx[1] + bx[3]) * r.ih <= H + 1.5, `${im.src} @ ${label}: furniture vertical bounds must stay unclipped inside stage (${H}px)`);
        } else {
          assert.ok(r.cropX <= .2 + 1 / Math.max(1, r.iw) && r.cropY <= .2 + 1 / Math.max(1, r.ih), `${im.src} @ ${label}: close-up crop must stay within 20% per axis`);
        }
        assert.ok(Math.max(r.visW / W, r.visH / H) >= (isClose ? .5 : .88), `${im.src} @ ${label}: visible photo must use the largest safe fit`);
        widths.push(r.visW);
      }
      if (!isClose) {
        assert.ok(
          widths[1] <= widths[2] && widths[2] <= widths[3] && widths[3] <= widths[4] && widths[4] > widths[1],
          `${im.src}: visible photo width (${widths.slice(1).join(' -> ')}) must grow dynamically as column widens 36% -> 75%`
        );
      }
    }
  }
});

test('three-bundle.js stays lazy until a 3D or AR request while product 3D/AR models auto-bust cache via RF_MODEL_HASHES', async () => {
  const currentHtml = publicDocument();
  const hashesJs = fs.readFileSync('assets/models/hashes.js', 'utf8');
  assert.doesNotMatch(currentHtml, /<script src="assets\/vendor\/three-bundle\.js"><\/script>/, 'three-bundle.js must not block initial page load');
  const ensureThreeMatch = currentHtml.match(/function ensureThree\(\)\{[^\n]+\}/);
  const defViMatch = currentHtml.match(/function defaultVariantIndex\(p\)\{[^\n]+\}/);
  const modelUrlMatch = currentHtml.match(/function modelUrl\(u\)\{[^\n]+\}/);
  const modelVarMatch = currentHtml.match(/function modelVariant\(id,vi\)\{[^\n]+\}/);
  assert.ok(ensureThreeMatch && defViMatch && modelUrlMatch && modelVarMatch, 'expected lazy ensureThree() and modelVariant/modelUrl helpers');
  const openPMatch = currentHtml.match(/function openP\(i,el\)\{[^\n]+/);
  assert.ok(openPMatch, 'expected one-line openP implementation');
  assert.doesNotMatch(openPMatch[0], /ensureThree/, 'opening the default Photo stage must not compete with the 3D runtime download');

  const appendedScripts = [];
  const fakeThree = { REVISION: 'lazy-test' };
  const ctx = {
    window: {},
    document: {
      querySelector: () => null,
      createElement: (tag) => ({ tag, dataset: {}, async: false, src: '', remove: () => {} }),
      head: {
        appendChild(el) {
          appendedScripts.push(el);
          ctx.window.THREE = fakeThree;
          if (el.onload) el.onload();
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(catalogJs, ctx);
  runWithPresentation(modelJs, ctx);
  runWithPresentation(hashesJs, ctx);
  runWithPresentation(`
    let T = window.THREE, threePromise = null;
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => ({ ...x, v: x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }] }));
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    ${ensureThreeMatch[0]}
    ${defViMatch[0]}
    ${modelUrlMatch[0]}
    ${modelVarMatch[0]}
    globalThis.__pdpLazy = { ensureThree, modelUrl, defaultVariantIndex, modelVariant, ITEMS, getT: () => T };
  `, ctx);

  const api = ctx.__pdpLazy;
  assert.equal(appendedScripts.length, 0, 'zero Three.js script injected before ensureThree()');
  const loadedT = await api.ensureThree();
  assert.equal(loadedT, fakeThree);
  assert.equal(api.getT(), fakeThree);
  assert.equal(appendedScripts.length, 1);
  assert.equal(appendedScripts[0].src, 'assets/vendor/three-bundle.js');
  await api.ensureThree();
  assert.equal(appendedScripts.length, 1, 'subsequent ensureThree() calls reuse loaded runtime without re-injecting script');

  for (const item of api.ITEMS) {
    const expectedFiles = api.modelVariant(item.id, api.defaultVariantIndex(item));
    assert.ok(expectedFiles && expectedFiles.glb && expectedFiles.usdz);
    assert.match(api.modelUrl(expectedFiles.glb), /\?v=[0-9a-f]{10}$/, `${item.id}: modelUrl must append 10-char SHA-256 version query`);
  }
});

test('PDP serves the light WebP first, then sequentially promotes only fully loaded higher-quality candidates and safely recovers to JPEG', async () => {
  const currentHtml = publicDocument();
  const progressionMatch = currentHtml.match(/function productImageProgression\(image\)\{[^\n]+\}/);
  const renderMatch = currentHtml.match(/function renderProductGallery\(p\)\{[^\n]+\}/);
  assert.ok(progressionMatch && renderMatch, 'expected progressive-image and gallery renderer helpers');
  assert.match(progressionMatch[0], /pdp480Webp/);
  assert.match(progressionMatch[0], /pdp800Webp/);
  assert.match(renderMatch[0], /afterPaint=typeof requestAnimationFrame==="function"\?requestAnimationFrame:fn=>fn\(\)/);
  assert.match(renderMatch[0], /const queueUpgrade=state=>/);
  assert.match(renderMatch[0], /const candidate=new Image\(\)/);
  assert.match(renderMatch[0], /candidate\.fetchPriority="low"/);
  assert.match(renderMatch[0], /candidate\.onload=.*candidate\.decode/);
  assert.match(renderMatch[0], /state\.id!==requestId/);
  assert.match(renderMatch[0], /img\.fetchPriority=current===0\?"high":"auto"/);
  assert.match(renderMatch[0], /img\.loading="eager"/);
  assert.match(renderMatch[0], /img\.addEventListener\("error",recover\)/);
  assert.match(renderMatch[0], /recovering=true;requestId\+\+;progression=null;img\.srcset="";img\.sizes="";img\.classList\.remove\("rf-quality-upgrading"\);img\.src=x\.src/);
  assert.match(currentHtml, /heroProgression=WEBP_OK&&typeof productImageProgression==="function"\?productImageProgression\(heroImage\):\[\]/);
  assert.match(currentHtml, /id="rfGalleryImage" src="\$\{heroUrl\}" width="\$\{heroImage\.w\|\|1200\}" height="\$\{heroImage\.h\|\|900\}"/);
  assert.doesNotMatch(currentHtml, /RF_PDP_IMAGE_SIZES|productImageSrcset|heroSrcset/);

  const listeners = {}, candidates = [];
  class CandidateImage {
    constructor() { this.decoding = ''; this.fetchPriority = ''; this.onload = null; this.onerror = null; candidates.push(this); }
    set src(value) { this._src = value; }
    get src() { return this._src; }
  }
  const classes = new Set();
  const galleryImage = { src: '', currentSrc: '', srcset: '', sizes: '', alt: '', style: {}, fetchPriority: '', loading: '', width: 0, height: 0, naturalWidth: 0, offsetWidth: 0, classList: { add: c => classes.add(c), remove: c => classes.delete(c) }, addEventListener: (type, fn) => { listeners[type] = fn; } };
  const thumbs = { innerHTML: '', onclick: null, scrollWidth: 0, clientWidth: 0, scrollLeft: 0, querySelectorAll: () => [], addEventListener: () => {} };
  const lens = { classList: { remove: () => {}, add: () => {} }, style: {} };
  const canvas = { width: 0, height: 0, getContext: () => ({ setTransform: () => {}, clearRect: () => {}, save: () => {}, beginPath: () => {}, arc: () => {}, clip: () => {}, drawImage: () => {}, restore: () => {} }) };
  const nodes = {
    '#rfGalleryImage': galleryImage, '#rfGalleryThumbs': thumbs,
    '#rfGalleryFrame': { addEventListener: () => {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    '#rfGalleryLens': lens, '#rfGalleryLensCanvas': canvas,
    '#rfGalleryPrev': {}, '#rfGalleryNext': {},
  };
  const ctx = {
    window: {}, WEBP_OK: true, rfStageMode: 'photo', devicePixelRatio: 1, Image: CandidateImage,
    productGallery: (item) => galleries[item.id], fitProductPhoto: () => {}, setStageMode: () => {},
    $: (selector) => nodes[selector], Promise,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runWithPresentation(`${progressionMatch[0]}\n${renderMatch[0]}`, ctx);
  const item = { id: 'right-sofa', n: 'RIGHT SOFA' }, gallery = galleries[item.id], first = gallery.images[0];
  ctx.renderProductGallery(item);
  assert.equal(galleryImage.src, first.pdp480Webp, 'the light 480w asset is the only immediate PDP image request');
  assert.equal(candidates.length, 0, 'medium/full downloads cannot start before the light asset has rendered');
  assert.equal(galleryImage.srcset, '');
  assert.equal(galleryImage.sizes, '');
  assert.equal(galleryImage.fetchPriority, 'high');
  assert.equal(galleryImage.loading, 'eager');
  assert.equal(galleryImage.width, first.w);
  assert.equal(galleryImage.height, first.h);

  listeners.load();
  assert.equal(candidates.length, 1, 'the medium source starts only after the low source load event');
  assert.equal(candidates[0].src, first.pdp800Webp);
  assert.equal(candidates[0].fetchPriority, 'low');
  candidates[0].onload();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(galleryImage.src, first.pdp800Webp, 'the rendered source upgrades only after medium is loaded');

  listeners.load();
  assert.equal(candidates.length, 2, 'the full source starts only after medium renders');
  assert.equal(candidates[1].src, first.webp);
  candidates[1].onload();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(galleryImage.src, first.webp, 'the full source promotes only after it is ready');
  assert.ok(classes.has('rf-quality-upgrading'));

  nodes['#rfGalleryNext'].onclick();
  const second = gallery.images[1];
  assert.equal(galleryImage.src, second.pdp480Webp, 'a gallery change immediately returns to the new image light candidate');
  listeners.load();
  const staleMedium = candidates[2];
  nodes['#rfGalleryNext'].onclick();
  const third = gallery.images[2];
  assert.equal(galleryImage.src, third.pdp480Webp);
  staleMedium.onload();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(galleryImage.src, third.pdp480Webp, 'a stale completed preload must not overwrite a newly selected gallery photo');

  listeners.error();
  assert.equal(galleryImage.srcset, '', 'a failed initial WebP must remove any responsive selection metadata before JPEG recovery');
  assert.equal(galleryImage.sizes, '');
  assert.equal(galleryImage.src, third.src, 'a failed light WebP immediately retries the matching JPEG');
});
