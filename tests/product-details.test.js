const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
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

test('product details avoid unsupplied warranty, lifespan, and delivery claims', () => {
  assert.doesNotMatch(details, /\b\d+\s*(?:years?|months?)\b|\d+\s*[-–+]\s*\d+\s*years?/i);
  assert.doesNotMatch(html, /\b\d+\s*[-–]\s*\d+\s*days\b|\b\d+[- ]year warranty\b/i);
  assert.match(details, /confirm warranty coverage and terms/i);
  assert.match(html, /Timing and availability are confirmed with our team/);
});

test('product gallery and model catalogs resolve to real local assets', () => {
  assert.equal(Object.keys(galleries).length, 7);
  assert.equal(Object.keys(models.products).length, 7);
  for (const gallery of Object.values(galleries)) {
    for (const image of gallery.images) assert.ok(fs.existsSync(image.src), `missing image: ${image.src}`);
  }
  for (const [id, product] of Object.entries(models.products)) {
    assert.ok(galleries[id], `missing gallery mapping for ${id}`);
    for (const variant of product.variants) {
      for (const asset of [variant.glb, variant.usdz]) assert.ok(fs.existsSync(asset), `missing model asset: ${asset}`);
    }
  }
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
  const currentHtml = fs.readFileSync('index.html', 'utf8');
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
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(modelJs, ctx);
  vm.runInContext(`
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
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const currentGalleries = JSON.parse(fs.readFileSync('assets/product-images/gallery.json', 'utf8'));
  assert.equal(currentGalleries['right-bed'].hero, 'assets/product-images/right-bed/right-bed-mattress-front.jpeg');
  assert.equal(currentGalleries['right-bed'].images[0].src, 'assets/product-images/right-bed/right-bed-mattress-front.jpeg');
  for (const [id, gallery] of Object.entries(currentGalleries)) {
    assert.ok(gallery.closeup && fs.existsSync(gallery.closeup), `missing closeup image for ${id}`);
    assert.notEqual(gallery.closeup, gallery.hero, `${id} closeup must be a detail shot rather than the wide hero image`);
    assert.ok(gallery.thumbPos && gallery.thumbOrigin && Number(gallery.thumbScale) >= 1, `missing thumbnail crop metadata for ${id}`);
  }
  assert.match(currentHtml, /\.pa\{[^}]*padding:0;overflow:hidden/);
  assert.match(currentHtml, /\.pa img,\.rt img\{[^}]*object-fit:cover;object-position:var\(--fp/);
  assert.doesNotMatch(currentHtml, /\.pa\{[^}]*padding:26px/);
  assert.doesNotMatch(currentHtml, /\.pa img,\.rt img\{[^}]*object-fit:contain/);
});

test('resizable 2-column product page places large stage + bottom thumbnails on left, scrollable details + fixed Finish-free buy card on right, and exercises drag/keyboard resizer + 3D splash', async () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const styleMatch = currentHtml.match(/<style id="rf-product-checkout">([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, 'expected #rf-product-checkout style block');
  const productCss = styleMatch[1];

  // Ultra-minimal unified page: zero top bar, zero counter, zero callout boxes, zero standalone Finish swatch block.
  assert.doesNotMatch(
    currentHtml,
    /rf-product-still|rfHeroStill|rf-pdp-top|rf-pdp-brand|rf-pdp-cart|rfThumbCount|rf-thumb-count|rf-panel-head|rf-prof-note|rfProfNote|rf-scale-note|rfScaleNote|rf-finish-chip|rf-finish-swatch|>Gallery</
  );
  assert.match(productCss, /\.rf-product-layout\{[^}]*height:100dvh[^}]*background:var\(--bg\)/);
  assert.match(productCss, /\.rf-product-body\{[^}]*grid-template-columns:minmax\(340px,var\(--rf-split,58%\)\) 18px minmax\(340px,1fr\);overflow:hidden;background:var\(--bg\)/);
  assert.match(productCss, /\.rf-split-handle\{[^}]*cursor:ew-resize/);
  assert.match(productCss, /\.rf-left-col\{[^}]*height:100%;overflow:hidden;background:var\(--bg\);[^}]*display:flex;flex-direction:column/);
  assert.match(productCss, /\.rf-main-stage\{[^}]*flex:1 1 auto;min-height:0/);
  assert.match(productCss, /\.rf-gallery-thumbs\{display:flex;[^}]*overflow-x:auto;overflow-y:hidden;[^}]*scrollbar-width:none/);
  assert.match(productCss, /\.rf-gallery-frame\{[^}]*display:flex;align-items:center;justify-content:center;overflow:hidden/);
  assert.match(productCss, /\.rf-gallery-frame img\{[^}]*min-width:0;min-height:0;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain/);
  assert.match(productCss, /\.rf-right-col\{[^}]*height:100%;overflow:hidden;background:var\(--bg\);display:flex;flex-direction:column/);
  assert.match(productCss, /\.rf-details-card\{flex:1 1 auto;min-height:0;[^}]*overflow-y:auto/);
  assert.match(productCss, /\.rf-card-title h2\{[^}]*font-weight:800;[^}]*letter-spacing:-\.055em/);
  assert.match(productCss, /\.rf-buy-dock\{flex:none;[^}]*overflow:hidden/);
  assert.match(productCss, /\.rf-stage-orbs\{[^}]*max-width:0;opacity:0;[^}]*transform:translateX\(-10px\) scale\(\.55\)/);
  assert.match(productCss, /\.rf-main-stage\[data-stage-mode="3d"\] \.rf-stage-orbs\{max-width:92px;opacity:1;[^}]*transform:translateX\(0\) scale\(1\)/);
  assert.match(productCss, /\.rf-stage-orb\{width:38px;height:38px;flex:none;border-radius:50%/);
  assert.match(productCss, /@media\(max-width:859px\)[\s\S]*?\.rf-split-handle\{display:none\}[\s\S]*?\.rf-buy-dock\{[^}]*position:sticky;bottom:0/);

  // Verify exact DOM structure: Left Col (crumb -> #rfMainStage -> #rfGalleryThumbs) -> #rfSplitHandle -> Right Col (#rfDetailsCard -> #rfBuyDock without Finish).
  assert.match(currentHtml, /arIcon='<span class="rf-ar-badge">AR<\/span>'/);
  assert.match(
    currentHtml,
    /class="cb rf-corner-cart"[\s\S]*?id="rfLeftCol"[\s\S]*?class="rf-crumb"[\s\S]*?id="rfMainStage"[\s\S]*?id="rfStageToggle"[\s\S]*?class="rf-stage-orbs"[\s\S]*?id="rfQuickLook" class="rf-stage-orb rf-ar-orb"[\s\S]*?\$\{arIcon\}[\s\S]*?id="rfArButton" class="rf-stage-orb rf-ar-orb"[\s\S]*?\$\{arIcon\}[\s\S]*?id="rfGalleryThumbs"[\s\S]*?id="rfSplitHandle" role="separator"[\s\S]*?id="rfRightCol"[\s\S]*?id="rfDetailsCard"[\s\S]*?id="rfBuyDock" data-product-id="\$\{p\.id\}" data-variant-id="\$\{v0\.id\}"[\s\S]*?id="rfAddToCart"[\s\S]*?id="rfBuyNow"[\s\S]*?id="rfSaveBtn"/
  );
  assert.match(
    currentHtml,
    /#rfMainStage"\)\.addEventListener\("wheel",e=>\{if\(rfStageMode==="photo"&&innerWidth>=860\)\{const card=\$\("#rfDetailsCard"\);if\(card&&card\.scrollHeight>card\.clientHeight\)\{e\.preventDefault\(\);card\.scrollTop\+=e\.deltaY\}\}\}/
  );

  // Product 3D viewer enables Intro-grade VSM shadow map (new V(c,1,1)) and auto-grounds floor under model feet.
  assert.match(currentHtml, /pv=new V\(c,1,1\);pv\.autoFloor=1;/);
  assert.match(currentHtml, /if\(this\.autoFloor\)\{this\.floor=-m\.userData\.hh\*bVal;this\.look=0\}/);
  assert.match(currentHtml, /id="rf3dSplash"/);

  // Execute split resizer + 3D splash/toggle in VM.
  const fnNames = [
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
  const handleListeners = {};
  const handleAttrs = {};
  const handleEl = {
    style: { cursor: '' },
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (ev, fn) => { handleListeners[ev] = fn; },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  };
  const pvMock = {
    on: 0,
    fit: () => { fitCount += 1; },
    r: { render: () => { renderCount += 1; } },
    sc: {},
    cam: {},
    show: (_id, _dir, _sx, opts) => new Promise((res) => {
      capturedProgress = opts.onProgress;
      resolveShow = res;
    }),
  };

  const domMap = {
    '#rf3dSplash': splashEl,
    '#rf3dSplashFill': fillEl,
    '#rf3dSplashText': textEl,
    '#rfModelFallback': fallbackEl,
    '#rfMainStage': stageEl,
    '#rfGalleryLens': lensEl,
    '#rfProductLayout': layoutEl,
    '#rfProductBody': bodyEl,
    '#rfSplitHandle': handleEl,
  };

  const ctx = {
    window: {},
    sessionStorage: { getItem: () => null, setItem: () => {} },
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
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(modelJs, ctx);
  vm.runInContext(`
    const ITEMS = window.RF_PRODUCT_CATALOG.map(x => ({ ...x, v: x.v || [{ id: 'standard', l: 'Standard', p: x.p, z: x.z, sx: 1 }] }));
    const IX = Object.fromEntries(ITEMS.map((x, i) => [x.id, i]));
    let cp = ITEMS[0], cv_ = 0, pv = null, rfStageMode = 'photo', rfLoaded3dKey = '', rf3dReqId = 0, rfSplitPct = 58;
    ${extracted}
    globalThis.__stageApi = {
      mountPv: (v) => { pv = v; },
      bindProductSplit,
      setStageMode,
      getSplit: () => rfSplitPct,
    };
  `, ctx);

  ctx.__stageApi.mountPv(pvMock);
  ctx.__stageApi.bindProductSplit();
  assert.equal(layoutProps['--rf-split'], '58%');
  assert.equal(handleEl.style.cursor, 'ew-resize');

  // Switch to 3D mode and verify splash + live drag resize refits and renders WebGL scene.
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
  // Drag far right -> clamps at 72% and sets w-resize directional cursor
  handleListeners.pointermove({ clientX: 40 + 1300 });
  assert.equal(layoutProps['--rf-split'], '72%');
  assert.equal(handleEl.style.cursor, 'w-resize');
  assert.ok(fitCount > prevFits && renderCount > prevRenders, '3D stage must fit + render immediately during split drag');

  // Drag far left -> clamps at 38% and sets e-resize directional cursor
  handleListeners.pointermove({ clientX: 40 + 200 });
  assert.equal(layoutProps['--rf-split'], '38%');
  assert.equal(handleEl.style.cursor, 'e-resize');
  handleListeners.pointerup({ pointerId: 1 });
  assert.equal(layoutResizing, false);

  // Keyboard ArrowRight + double-click reset to 58%
  handleListeners.keydown({ key: 'ArrowRight', shiftKey: true, preventDefault: () => {} });
  assert.equal(layoutProps['--rf-split'], '43%');
  handleListeners.dblclick();
  assert.equal(layoutProps['--rf-split'], '58%');
  assert.equal(handleAttrs['aria-valuenow'], '58');

  ctx.__stageApi.setStageMode('photo');
  assert.equal(stageEl.dataset.stageMode, 'photo');
  assert.equal(pvMock.on, 0, 'WebGL render loop pauses when toggled back to photo mode');
});

test('horizontal thumbnail filmstrip and scrollable details card with normal Finish spec & craft prose work across all 7 products', () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const currentDetailsJs = fs.readFileSync('assets/product-details.js', 'utf8');
  const galleryJsRaw = fs.readFileSync('assets/product-images/gallery.js', 'utf8');

  const fnNames = [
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
    '#rfDetailsCard': { innerHTML: '' },
    '#rfDimBars': { innerHTML: '' },
    '#rfSaveBtn': { onclick: null },
    '#rfStatsStudio': { onclick: null },
    '#rfGalleryThumbs': thumbsEl,
    '#rfGalleryImage': { src: '', alt: '', addEventListener: () => {} },
    '#rfGalleryFrame': { getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }) },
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
    $: (sel) => domNodes[sel] || { innerHTML: '', textContent: '' },
    document: { querySelectorAll: () => [] },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(currentDetailsJs, ctx);
  vm.runInContext(galleryJsRaw, ctx);
  vm.runInContext(`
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
    assert.ok(cardHtml.includes(`<h2>${item.n}</h2>`), `${item.id}: details card must render big h2 product title`);
    assert.ok(cardHtml.includes(item.d), `${item.id}: details card must render description`);
    assert.ok(cardHtml.includes(`<dd id="rfSpecFinish">${item.f}</dd>`), `${item.id}: Finish (${item.f}) must be typed normally inside Specifications`);
    for (const row of detailEntry.profile) {
      assert.ok(cardHtml.includes(row.note), `${item.id}: craft note "${row.note}" must appear as normal prose in details card`);
    }
    assert.match(cardHtml, /class="rf-detail-description rf-detail-craft"/);
    assert.doesNotMatch(cardHtml, /rfAddToCart|Buy now|rf-prof-note|rf-scale-note|rf-finish-chip/);
    assert.match(cardHtml, /id="rfDimension"/);
    assert.match(barsHtml, /class="rf-bar-fill" style="--w:\d+%"/);
    assert.doesNotMatch(thumbsHtml, /Gallery|\d+\s*\/\s*\d+/);
  }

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
  const currentHtml = fs.readFileSync('index.html', 'utf8');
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
  vm.runInContext(catalogJs, ctx);
  vm.runInContext(`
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
