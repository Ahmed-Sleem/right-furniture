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
  assert.match(currentHtml, /pv\.show\(p\.id,0,variantScaleX\(p,cv_,files\)/);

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

  // Fallback check: when a variant shares a base model (files.id !== v.id), procedural v.sx still applies.
  const synthetic = { id: 'couchy', v: [{ id: '220-cm-custom', sx: 1.22 }] };
  assert.equal(api.variantScaleX(synthetic, 0, { id: '180-cm', glb: 'assets/models/couchy.glb' }), 1.22);
});

test('main website cards crop thumbnails edge-to-edge and every product has a real closeup image', () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const currentGalleries = JSON.parse(fs.readFileSync('assets/product-images/gallery.json', 'utf8'));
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

test('product overlay locks viewport scroll, uses borderless full-bleed closeup & image-only gallery, and floats enlarged 3D viewer', () => {
  const currentHtml = fs.readFileSync('index.html', 'utf8');
  const styleMatch = currentHtml.match(/<style id="rf-product-checkout">([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, 'expected #rf-product-checkout style block');
  const productCss = styleMatch[1];

  // Whole overlay is locked to 100dvh with no whole-page scrollbar; only .rf-details-column scrolls on desktop.
  assert.match(currentHtml, /#oc\{height:100dvh;width:100%;overflow:hidden;scrollbar-width:none/);
  assert.match(currentHtml, /#oc::-webkit-scrollbar\{display:none\}/);
  assert.match(productCss, /\.rf-product-layout\{height:100dvh;max-height:100dvh;[^}]*padding:0;margin:0;overflow:hidden/);
  assert.match(productCss, /\.rf-details-column\{[^}]*height:100dvh;max-height:100dvh;[^}]*overflow-y:auto/);

  // Big image is the closeup image with zero border, zero padding, zero radius, and no caption overlay.
  assert.match(productCss, /\.rf-product-still\{[^}]*height:100dvh;margin:0;padding:0;border:0;border-radius:0;box-shadow:none/);
  assert.match(productCss, /\.rf-product-still img\{display:block;width:100%;height:100%;margin:0;padding:0;border:0;object-fit:cover/);
  assert.match(currentHtml, /<img id="rfHeroStill" src="\$\{gallery\.closeup\|\|gallery\.hero\}"/);
  assert.doesNotMatch(currentHtml, /rf-still-caption/);

  // 3D viewer floats with no background, no border, no ghost backdrop image, no kicker bar, and enlarged frustum + wheel zoom.
  assert.match(productCss, /\.rf-3d-stage\{[^}]*margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:transparent/);
  assert.match(productCss, /\.rf-3d-stage #dvi\{display:none\}/);
  assert.doesNotMatch(currentHtml, /rf-view-kicker/);
  assert.match(currentHtml, /pv\.cfg=v=>\{const a=Math\.max\(\.42,v\.cam\.aspect\);v\.D=Math\.max\(5\.85,5\.55\/a\)\/v\.k\}/);
  assert.match(currentHtml, /c\.addEventListener\("wheel"/);

  // Gallery has zero borders, zero padding, and zero text labels (images only).
  assert.match(productCss, /\.rf-gallery\{[^}]*padding:0;border:0\}/);
  assert.match(productCss, /\.rf-gallery-frame\{[^}]*margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:transparent/);
  assert.match(productCss, /\.rf-gallery-thumbs button\{[^}]*padding:0;margin:0;border:0;border-radius:0;box-shadow:none;background:transparent/);
  assert.doesNotMatch(currentHtml, /rf-gallery-top|rfGalleryCount|rfGalleryCaption|rf-gallery-caption/);
});

test('scrollable details column renders header -> slideshow -> description -> interactive bar stats in order', () => {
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
    '#rfDetailsColumn': { innerHTML: '' },
    '#rfDimBars': { innerHTML: '' },
    '#rfScaleNote': { innerHTML: '' },
    '#rfStatsStudio': { onclick: null, querySelectorAll: () => [] },
  };
  let unitButtons = [];
  const ctx = {
    window: {},
    fmt: (n) => 'LE ' + n.toLocaleString('en-US'),
    POSTER: {},
    cp: null,
    cv_: 0,
    rfStatUnit: 'cm',
    rfActiveAxis: 0,
    rfActiveProf: 0,
    renderProductGallery: () => {},
    $: (sel) => domNodes[sel] || { innerHTML: '', textContent: '' },
    document: {
      querySelectorAll: (sel) => (sel === '[data-rf-unit]' ? unitButtons : []),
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
        renderProductDetails(cp);
        return {
          columnHtml: $('#rfDetailsColumn').innerHTML,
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
    const { columnHtml, barsHtml } = api.inspectProduct(i, 0, 'cm');
    const headIdx = columnHtml.indexOf('class="rf-detail-head"');
    const galleryIdx = columnHtml.indexOf('class="rf-gallery"');
    const descIdx = columnHtml.indexOf('class="rf-detail-desc"');
    const statsIdx = columnHtml.indexOf('class="rf-stats"');
    assert.ok(headIdx !== -1 && headIdx < galleryIdx, `${item.id}: header must precede gallery`);
    assert.ok(galleryIdx < descIdx, `${item.id}: gallery must appear directly under header before description`);
    assert.ok(descIdx < statsIdx, `${item.id}: description must appear under gallery and above interactive stats`);

    const headerSlice = columnHtml.slice(headIdx, galleryIdx);
    assert.ok(!headerSlice.includes(item.d), `${item.id}: description must not appear above gallery`);
    assert.ok(columnHtml.slice(descIdx, statsIdx).includes(item.d), `${item.id}: description must render under gallery`);
    assert.match(barsHtml, /class="rf-bar-fill" style="--w:\d+%"/);
    assert.match(columnHtml, /class="rf-prof-row"/);
  }

  // Variant reactivity + unit toggle check on Right Bed (Full 151 cm -> King 191 cm -> meters).
  const bedIndex = api.ITEMS.findIndex((x) => x.id === 'right-bed');
  const fullRender = api.inspectProduct(bedIndex, 0, 'cm');
  const kingRender = api.inspectProduct(bedIndex, 2, 'cm');
  const kingMeters = api.inspectProduct(bedIndex, 2, 'm');
  assert.match(fullRender.barsHtml, /151 cm/);
  assert.match(kingRender.barsHtml, /191 cm/);
  assert.match(kingMeters.barsHtml, /1\.91 m/);
});
