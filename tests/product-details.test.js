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

test('AR controls have their DOM elements and navigation does not inject a guessed hamburger glyph', () => {
  for (const id of ['rfArCanvas', 'rfXrHud', 'rfArToast', 'rfArExit']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /rf-menu__icon/);
  assert.equal((html.match(/function qty\(d\)/g) || []).length, 1);
  assert.match(html, /id="rfActionTotal"/);
  assert.match(html, /function qty\(d\)\{cq=Math\.max\(1,cq\+d\);\$\("#qv"\)\.textContent=cq;\$\("#rfActionTotal"\)\.textContent=fmt\(cp\.v\[cv_\]\.p\*cq\)\}/);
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
  const ctx = {
    window: {},
    fmt: (n) => 'LE ' + n,
    qty: () => {},
    updateProductAR: () => {},
    endAR: () => {},
    $: () => ({ textContent: '', hidden: false }),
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
    assert.equal(showCalls.length, 1);
    assert.equal(showCalls[0].sx, 1, `${id} variant ${vi} has pre-scaled ${expectedGlb} and must not double-scale sx`);
    assert.equal(showCalls[0].opts.modelFile, expectedGlb);
    await api.runAR(id, vi);
    assert.deepEqual(arScales[0], [1, 1, 1], `${id} variant ${vi} WebXR AR must place pre-scaled ${expectedGlb} at 1:1`);
  }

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

test('2-column product page mounts high Photo/3D toggle, realistic VSM floor shadow, and 3D loading splash screen', async () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const styleMatch = currentHtml.match(/<style id="rf-product-checkout">([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, 'expected #rf-product-checkout style block');
  const productCss = styleMatch[1];

  // Old 3-column side closeup image is gone; 2-column editorial layout + mobile responsive order are active.
  assert.doesNotMatch(currentHtml, /rf-product-still|rfHeroStill/);
  assert.match(productCss, /\.rf-product-body\{[^}]*grid-template-columns:minmax\(340px,420px\) minmax\(0,1fr\)/);
  assert.match(productCss, /@media\(max-width:767px\)[\s\S]*?\.rf-left-col,\.rf-right-col\{display:contents\}[\s\S]*?\.rf-main-stage\{order:1/);
  assert.match(currentHtml, /id="rfLeftCol"[\s\S]*?id="rfGalleryThumbs"[\s\S]*?class="rf-buy-panel"[\s\S]*?id="rfRightCol"[\s\S]*?id="rfMainStage"[\s\S]*?id="rfStageToggle"[\s\S]*?id="rfDetailsCard"/);

  // Product 3D viewer enables Intro-grade VSM shadow map (new V(c,1,1)) and auto-grounds floor under model feet.
  assert.match(currentHtml, /pv=new V\(c,1,1\);pv\.autoFloor=1;/);
  assert.match(currentHtml, /if\(this\.autoFloor\)\{this\.floor=-m\.userData\.hh\*bVal;this\.look=0\}/);
  assert.match(currentHtml, /id="rf3dSplash"/);

  // Execute setStageSplash, loadProduct3D, and setStageMode in VM to prove splash lifecycle & Photo/3D toggle.
  const fnNames = ['modelVariant', 'variantScaleX', 'setStageSplash', 'loadProduct3D', 'setStageMode'];
  const extracted = fnNames.map((name) => {
    const m = currentHtml.match(new RegExp(`(?:async )?function ${name}\\([^)]*\\)\\{[^\\n]+\\}`));
    assert.ok(m, `missing single-line function ${name} in index.html`);
    return m[0];
  }).join('\n');

  let resolveShow = null;
  let capturedProgress = null;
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
  const pvMock = {
    on: 0,
    fit: () => {},
    r: { render: () => {} },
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
  };

  const ctx = {
    window: {},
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
    let cp = ITEMS[0], cv_ = 0, pv = null, rfStageMode = 'photo', rfLoaded3dKey = '', rf3dReqId = 0;
    ${extracted}
    globalThis.__stageApi = {
      mountPv: (v) => { pv = v; },
      setStageMode,
      getMode: () => rfStageMode,
    };
  `, ctx);

  ctx.__stageApi.mountPv(pvMock);
  ctx.__stageApi.setStageMode('3d');
  assert.equal(stageEl.dataset.stageMode, '3d');
  assert.equal(pvMock.on, 1);
  assert.equal(toggleBtns[1].pressed, 'true');
  assert.equal(splashEl.hidden, false, 'splash screen must stay visible while 3D model is loading');
  assert.equal(splashEl.busy, 'true');

  capturedProgress(64);
  assert.equal(fillEl.style.width, '64%');
  assert.match(textEl.textContent, /64%/);

  resolveShow(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(splashEl.busy, 'false', 'splash screen must clear busy state once 3D model finishes loading');
  assert.equal(splashEl.hidden, true);
  assert.equal(fallbackEl.hidden, true);

  ctx.__stageApi.setStageMode('photo');
  assert.equal(stageEl.dataset.stageMode, 'photo');
  assert.equal(pvMock.on, 0, 'WebGL render loop pauses when toggled back to photo mode');
});

test('elevated details card and left-column spatial scale bars render and react across all 7 products', () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const currentDetailsJs = fs.readFileSync('assets/product-details.js', 'utf8');
  const galleryJsRaw = fs.readFileSync('assets/product-images/gallery.js', 'utf8');

  const fnNames = [
    'productGallery',
    'productDetailData',
    'parseVariantDims',
    'fmtAxisVal',
    'updateProductStats',
    'renderProductDetails',
  ];
  const extracted = fnNames.map((name) => {
    const m = currentHtml.match(new RegExp(`function ${name}\\([^)]*\\)\\{[^\\n]+\\}`));
    assert.ok(m, `missing single-line function ${name} in index.html`);
    return m[0];
  }).join('\n');

  const domNodes = {
    '#rfStatsMount': { innerHTML: '' },
    '#rfDetailsCard': { innerHTML: '' },
    '#rfDimBars': { innerHTML: '' },
    '#rfScaleNote': { innerHTML: '' },
    '#rfSaveBtn': { onclick: null },
    '#rfStatsStudio': { onclick: null, querySelectorAll: () => [] },
  };
  const ctx = {
    window: {},
    fmt: (n) => 'LE ' + n.toLocaleString('en-US'),
    POSTER: {},
    wish: new Set(),
    grid: () => {},
    toast: () => {},
    cp: null,
    cv_: 0,
    rfStatUnit: 'cm',
    rfActiveAxis: 0,
    rfActiveProf: 0,
    renderProductGallery: () => {},
    $: (sel) => domNodes[sel] || { innerHTML: '', textContent: '' },
    document: {
      querySelectorAll: () => [],
    },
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
      inspectProduct: (idx, vi = 0, unit = 'cm') => {
        cp = ITEMS[idx];
        cv_ = vi;
        rfStatUnit = unit;
        renderProductDetails(cp, idx);
        return {
          statsHtml: $('#rfStatsMount').innerHTML,
          cardHtml: $('#rfDetailsCard').innerHTML,
          barsHtml: $('#rfDimBars').innerHTML,
          scaleNoteHtml: $('#rfScaleNote').innerHTML,
        };
      },
    };
  `, ctx);

  const api = ctx.__detailsApi;
  assert.equal(api.ITEMS.length, 7);

  for (let i = 0; i < api.ITEMS.length; i++) {
    const item = api.ITEMS[i];
    const { statsHtml, cardHtml, barsHtml } = api.inspectProduct(i, 0, 'cm');
    assert.ok(cardHtml.includes(item.n), `${item.id}: details card must render title`);
    assert.ok(cardHtml.includes(item.d), `${item.id}: details card must render description`);
    assert.match(cardHtml, /id="rfAddToCart"/);
    assert.match(cardHtml, /Buy now/);
    assert.match(cardHtml, /id="rfSaveBtn"/);
    assert.match(cardHtml, /id="rfDimension"/);
    assert.match(barsHtml, /class="rf-bar-fill" style="--w:\d+%"/);
    assert.match(statsHtml, /class="rf-prof-row"/);
  }

  const bedIndex = api.ITEMS.findIndex((x) => x.id === 'right-bed');
  const fullRender = api.inspectProduct(bedIndex, 0, 'cm');
  const kingRender = api.inspectProduct(bedIndex, 2, 'cm');
  const kingMeters = api.inspectProduct(bedIndex, 2, 'm');
  assert.match(fullRender.barsHtml, /151 cm/);
  assert.match(kingRender.barsHtml, /191 cm/);
  assert.match(kingMeters.barsHtml, /1\.91 m/);
});
