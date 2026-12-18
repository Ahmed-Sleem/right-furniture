'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {ROOT,FRONT,fixture,run,modify} = require('./support/public-assets');
const {presentationSource} = require('./support/public-presentation');
const {presentationBaseline,presentation} = require('./support/presentation-baseline');
const {publicDocument} = require('./support/public-document');
const read = (name) => fs.readFileSync(path.join(ROOT,name),'utf8');
function node(dataset){ const values={}; return {dataset,values,style:{setProperty:(key,value)=>{values[key]=value;}}}; }
function hydrate(nodes, overrides={}) {
  const product={id:'piece'};
  const context={ITEMS:[product],IX:{piece:0},ROOM_COVERS:[{fp:'54% 62%',fo:'50% 68%',fs:1.02}],productGallery:(p)=>{assert.equal(p,product);return {thumbPos:'50% 81%',thumbOrigin:'50% 60%',thumbScale:1.14};},...overrides};
  vm.runInNewContext(presentationSource+'\nglobalThis.apply=applyPublicStyles;',context);
  context.apply({querySelectorAll:(selector)=>{assert.equal(selector,'[data-rf-crop],[data-rf-room],[data-rf-bar]');return nodes;}});
  context.apply(null);context.apply({});return context;
}
test('typed public CSSOM applies only known product/room crops and bounded bar properties to each renderer root',()=>{
  const nodes=[node({rfCrop:'piece'}),node({rfRoom:'0'}),node({rfBar:'37'}),node({rfBar:'0'}),node({rfBar:'100'})];
  hydrate(nodes);
  assert.deepEqual(nodes.map((n)=>n.values),[{'--fp':'50% 81%','--fo':'50% 60%','--fs':'1.14'},{'--fp':'54% 62%','--fo':'50% 68%','--fs':'1.02'},{'--w':'37%'},{'--w':'0%'},{'--w':'100%'}]);
});
test('typed public CSSOM rejects CSS injection/unknown crops/nonfinite and out-of-range dimensions without parsing style strings',()=>{
  for(const dataset of [{rfCrop:'__proto__'},{rfCrop:'missing'},{rfRoom:'-1'},{rfRoom:'01'},{rfRoom:'99'},{rfRoom:'0;evil()'}]){
    const n=node(dataset);hydrate([n]);assert.deepEqual(n.values,{'--fp':'50% 60%','--fo':'50% 60%','--fs':'1.14'});
  }
  for(const value of ['',undefined,null,'NaN','Infinity','-1','101','1%;background:red']){
    const n=node({rfBar:value});hydrate([n]);assert.ok(!Object.hasOwn(n.values,'--w')||n.values['--w']==='0%',String(value));
  }
  for(const value of ['101% 50%','-2% 50%','1px 2px','50% 60%;color:red','50%','']){
    const n=node({rfCrop:'piece'});hydrate([n],{productGallery:()=>({thumbPos:value,thumbOrigin:value,thumbScale:Infinity})});
    assert.deepEqual(n.values,{'--fp':'50% 60%','--fo':'50% 60%','--fs':'1.14'});
  }
  const n=node({rfCrop:'piece'});hydrate([n],{productGallery:()=>({thumbPos:'0% 100%',thumbOrigin:'99.5% 0%',thumbScale:4})});assert.deepEqual(n.values,{'--fp':'0% 100%','--fo':'99.5% 0%','--fs':'4'});
  assert.doesNotMatch(presentationSource,/cssText|setAttribute|innerHTML|\beval\(|new Function|MutationObserver/);
});
test('presentation and owner copy edits retain immutable pre-edit provenance without reconstructing styles in semantic projection',()=>{
  assert.equal(presentation.commit,'b85dc34c9bb3ea26a25c29086d95731631124737');
  for(const [file,info] of Object.entries(presentation.files)){
    const before=presentationBaseline(file,read(file));assert.equal(createHash('sha256').update(before).digest('hex'),info.sha256,file);
  }
  const html=publicDocument();
  assert.doesNotMatch(html,/(?<![\w-])style\s*=\s*["']|\.cssText\s*=/i);
  for(const key of ['#rm','#gd','#ci','#rfDetailsCard'])assert.ok(html.includes(`applyPublicStyles($("${key}"))`),`Missing renderer crop/style hook ${key}`);
  for(const hook of ['applyPublicStyles(root)}','applyPublicStyles(box)','applyPublicStyles(searchResults)'])assert.ok(html.includes(hook),hook);
});
test('owner assembly correction is global except the original bed description and bed-only English/Arabic discovery tags',()=>{
  const html=read('runtime/index.html'),app=read(`${FRONT}/scripts/storefront.js`);
  assert.doesNotMatch(html,/zero.tools|tool.free|without tools|self.assembly|بدون أدوات/i);
  assert.doesNotMatch(app,/<dt>Assembly|Zero-tools assembly|Every piece assembles/);
  assert.doesNotMatch(read('runtime/assets/product-details.js'),/zero.tools|without.*tools/i);
  for(const file of ['backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md','backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md','backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md','SEO_READINESS_AND_LAUNCH_GUIDE.md']){
    const doc=read('archive-extras/documentation/'+file);assert.match(doc,/bed-specific description|specific bed description/,file);
    assert.doesNotMatch(doc,/premium solid natural wood[;,] and zero-tools assembly/i);
  }
  const ctx={window:{}};vm.runInNewContext(read('runtime/assets/product-catalog.js'),ctx);
  for(const product of ctx.window.RF_PRODUCT_CATALOG){assert.equal(/zero.tools|tool.free/i.test(product.d),product.id==='right-bed');}
  const tags=JSON.parse(read('runtime/assets/product-tags.json'));
  for(const product of tags.products)for(const [lang,values] of Object.entries(product.tags))assert.equal(values.some((v)=>/zero.tools|tool.free|بدون أدوات/i.test(v)),product.id==='right-bed',`${product.id}:${lang}`);
  const ctxTags={window:{}};vm.runInNewContext(read('runtime/assets/product-tags.js'),ctxTags);assert.equal(JSON.stringify(ctxTags.window.RF_PRODUCT_TAGS),JSON.stringify(tags));
});
for(const [name,file,inject,expected] of [
  ['static style','runtime/index.html',s=>s.replace('</head>',"<div STYLE='width:1px'></div></head>"),/Inline public style attribute/],
  ['generated style',`${FRONT}/scripts/storefront.js`,s=>s+'\nconst forbidden=`<img style="width:1px">`;',/Inline public style attribute/],
  ['cssText sink',`${FRONT}/scripts/storefront.js`,s=>s+'\nnode.style.cssText="width:1px";',/Public style-string sink/],
  ['setAttribute sink',`${FRONT}/scripts/storefront.js`,s=>s+'\nnode.setAttribute ( "style", "width:1px");',/Public style-string sink/],
  ['unsafe policy',`${FRONT}/public-csp.json`,s=>s.replace('"style-src-attr": [\n      "\'none\'"','"style-src-attr": [\n      "\'unsafe-inline\'"'),/Public CSP capability allowlist/],
  ['policy activation claim',`${FRONT}/public-csp.json`,s=>s.replace('local-static-candidate-not-deployed','deployed'),/Public CSP activation boundary/],
])test(`offline raw presentation guard rejects ${name}`,()=>fixture(root=>{
  assert.equal(run(root).status,0);modify(root,file,inject);const result=run(root);assert.notEqual(result.status,0);assert.match(result.stderr,expected);
}));


test('cart estimate correction preserves its pre-edit source record without changing semantic projection', () => {
  const { cartEstimateBaseline, cartEstimate } = require('./support/presentation-baseline');
  assert.equal(cartEstimate.commit, '43c56ed234ef37cce4a4c4b9c4321d4410811062');
  assert.deepEqual(Object.keys(cartEstimate.files).sort(), ['archive-extras/frontend/scripts/storefront.js', 'archive-extras/frontend/styles/product-checkout.css', 'runtime/index.html']);
  for (const [file, info] of Object.entries(cartEstimate.files)) assert.equal(createHash('sha256').update(cartEstimateBaseline(file, read(file))).digest('hex'), info.sha256, file);
  const current = publicDocument();
  assert.match(current, /data-rf-cart-shipping hidden/u);
  assert.match(current, /<h2>Cart estimate<\/h2>/u);
  assert.match(current, /<span>Estimated total<\/span>/u);
});

test('intro readiness correction reverses only declared latest source/digest edits without replacing current semantic styles', () => {
  const { introReadiness, introReadinessBaseline } = require('./support/presentation-baseline');
  assert.equal(introReadiness.commit, '449e605bb5785ab537f4ed5e630786c62f3016f0');
  assert.deepEqual(Object.keys(introReadiness.files).sort(), ['archive-extras/frontend/scripts/storefront.js', 'archive-extras/frontend/styles/intro.css', 'runtime/index.html']);
  for (const [file, info] of Object.entries(introReadiness.files)) assert.equal(createHash('sha256').update(introReadinessBaseline(file, read(file))).digest('hex'), info.sha256, file);
  assert.match(publicDocument(), /#intro:not\(\.is-ready\) \.rf-cutout-words\{visibility:hidden\}/u);
});

test('intro loading correction removes only redundant cutout hints while preserving brands and immutable pre-edit provenance', () => {
  const { introLoading, introLoadingBaseline } = require('./support/presentation-baseline');
  assert.equal(introLoading.commit, '805f4901003a9d8e1056e024de4c25b28a6522a6');
  assert.deepEqual(Object.keys(introLoading.files), ['runtime/index.html']);
  for (const [file, info] of Object.entries(introLoading.files)) assert.equal(createHash('sha256').update(introLoadingBaseline(file, read(file))).digest('hex'), info.sha256, file);
  const head = read('runtime/index.html').split('</head>')[0];
  assert.doesNotMatch(head, /<link[^>]*rel="preload"[^>]*product-cutouts/u);
  for (const name of ['logo-dark', 'logo']) assert.match(head, new RegExp(`<link rel="preload" as="image" type="image/svg\\+xml" href="assets/brand/${name}\\.svg">`, 'u'));
});
