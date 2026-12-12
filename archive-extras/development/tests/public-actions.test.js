'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { ROOT, FRONT, fixture, run, modify } = require('./support/public-assets');
const { handlerBaseline, extraction } = require('./support/handler-baseline');
const source = fs.readFileSync(path.join(ROOT, FRONT, 'scripts/storefront.js'), 'utf8');
const dispatcher = source.match(/\/\* Native declarative actions:[\s\S]*?\/\* End native declarative actions\. \*\//)?.[0];
const methods = ['openD','closeD','openC','closeC','openCheckout','closeCheckout','closeO','closeS','closePolicyDialog','openPolicyDialog','openCustomConsultation','closeCustomConsultation','openP','wl','setCat','add','buyNow','chg','qty','selV','startAR'];
class Element {
  constructor(dataset = {}, parentElement = null) { this.dataset = dataset; this.parentElement = parentElement; this.isConnected = true; this.disabled = false; this.actionable = true; }
  closest(selector) { assert.equal(selector, 'button[data-rf-action],a[data-rf-action]'); return this.actionable ? this : this.parentElement?.closest(selector); }
  matches(selector) { assert.equal(selector, ":disabled,[aria-disabled='true']"); return this.disabled; }
}
function setup() {
  const calls = []; const listeners = [];
  const ITEMS = [{ id: 'one', v: [{ inStock: true }, { inStock: true }] }, { id: 'two', v: [{ inStock: false }] }];
  const context = { Element, ITEMS, IX: { one: 0, two: 1 }, cats: ['All','Seating'], cp: ITEMS[0], cv_: 1, cq: 3, cart: [{q:1}], document: { addEventListener: (...args) => listeners.push(args) } };
  for (const method of methods) context[method] = (...args) => calls.push([method, ...args.map((arg) => arg instanceof Element ? 'CONTROL' : arg)]);
  vm.runInNewContext(dispatcher, context);
  assert.equal(listeners.length, 1); assert.equal(listeners[0][0], 'click'); assert.equal(listeners[0].length, 2, 'Native bubbling before existing hash/menu listeners');
  function click(data, adjust = () => {}) {
    const control = new Element(data); const event = { target: control, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    adjust(event, control, context);
    listeners[0][1](event);
    return { event, control, calls: JSON.parse(JSON.stringify(calls)) };
  }
  return { click, context, calls, listeners };
}
const scenarios = methods.map((action) => [action, {}, [[action]], false]);
function scenario(action, data, calls, prevented = false) { const i = scenarios.findIndex(([name]) => name === action); scenarios[i] = [action, data, calls, prevented]; }
scenario('closeC', {rfTarget:'#shop'}, [['closeC','#shop']]);
scenario('closeCheckout', {rfTarget:'#top',rfPrevent:'true'}, [['closeCheckout','#top']], true);
scenario('openPolicyDialog', {rfPolicy:'returns-policy',rfCloseCart:'true'}, [['closeD'],['openPolicyDialog','returns-policy','CONTROL']], true);
scenario('openCustomConsultation', {rfProduct:'one'}, [['openCustomConsultation',{productId:'one'}]]);
scenario('openP', {rfIndex:'0',rfOpener:'true'}, [['openP',0,'CONTROL']]);
scenario('wl', {rfProduct:'one'}, [['wl','one','CONTROL']]);
scenario('setCat', {rfCategory:'Seating',rfInline:'1'}, [['setCat','Seating',1]]);
scenario('add', {rfIndex:'0',rfCurrent:'true'}, [['add',0,1,3]]);
scenario('buyNow', {rfIndex:'0',rfCurrent:'true'}, [['buyNow',0,1,3]]);
scenario('chg', {rfIndex:'0',rfDelta:'-1'}, [['chg',0,-1]]);
scenario('qty', {rfDelta:'1'}, [['qty',1]]);
scenario('selV', {rfVariant:'1'}, [['selV',1]]);
for (const [action, data, calls, prevented] of scenarios) test(`native public action ${action} routes exactly once with current typed inputs`, () => {
  const result = setup().click({ rfAction:action, ...data });
  assert.deepEqual(result.calls, calls); assert.equal(result.event.defaultPrevented, prevented);
});

test('delegation handles nested element/text targets, late DOM controls, current state and default/opener distinctions', () => {
  const state = setup();
  const childResult = state.click({rfAction:'openP',rfIndex:'0',rfOpener:'true'}, (event, control) => {
    const child = new Element({}, control); child.actionable = false; event.target = child;
  });
  assert.deepEqual(childResult.calls, [['openP',0,'CONTROL']]);
  const text = setup().click({rfAction:'openD'}, (event, control) => { event.target = { parentElement:control }; });
  assert.deepEqual(text.calls, [['openD']]);
  assert.deepEqual(setup().click({rfAction:'openP',rfIndex:'0'}).calls, [['openP',0,null]]);
  assert.deepEqual(setup().click({rfAction:'setCat',rfCategory:'All'}).calls, [['setCat','All',null]]);
  assert.deepEqual(setup().click({rfAction:'add',rfIndex:'0'}).calls, [['add',0,0]]);
  assert.deepEqual(setup().click({rfAction:'openCustomConsultation'}).calls, [['openCustomConsultation']]);
  for (const policy of ['delivery-policy','warranty-policy','privacy-policy','terms-policy']) assert.deepEqual(setup().click({rfAction:'openPolicyDialog',rfPolicy:policy}).calls, [['openPolicyDialog',policy,'CONTROL']]);
  const fresh = setup(); fresh.context.cq = 7; fresh.context.cv_ = 0;
  assert.deepEqual(fresh.click({rfAction:'add',rfIndex:'0',rfCurrent:'true'}).calls, [['add',0,0,7]]);
  assert.deepEqual(setup().click({rfAction:'closeCheckout',rfTarget:'#shop'}).calls, [['closeCheckout','#shop']]);
  assert.deepEqual(setup().click({rfAction:'chg',rfIndex:'0',rfDelta:'1'}).calls, [['chg',0,1]]);
  assert.deepEqual(setup().click({rfAction:'qty',rfDelta:'-1'}).calls, [['qty',-1]]);
});

test('delegation rejects cancelled, secondary, disabled, detached, unrelated and malformed/forged action inputs without eval or navigation', () => {
  for (const adjust of [
    (e) => {e.defaultPrevented=true;}, (e) => {e.button=1;}, (e,c) => {c.disabled=true;}, (e,c) => {c.isConnected=false;},
    (e) => {e.target=null;}, (e,c) => {c.actionable=false;},
  ]) assert.deepEqual(setup().click({rfAction:'openD'}, adjust).calls, []);
  for (const action of ['openP','add','buyNow','chg']) for (const index of [undefined,'','-1','01','1.0','1e0','Infinity','NaN','999','9007199254740993','0;openD()']) {
    assert.deepEqual(setup().click({rfAction:action,rfIndex:index,rfDelta:'1',rfCurrent:'true'}).calls, []);
  }
  for (const data of [
    {rfAction:'constructor'}, {rfAction:'toString'}, {rfAction:'openD()'}, {rfAction:'unknown'},
    {rfAction:'wl',rfProduct:'constructor'}, {rfAction:'wl',rfProduct:'missing'},
    {rfAction:'openCustomConsultation',rfProduct:'missing'}, {rfAction:'setCat',rfCategory:'missing'},
    {rfAction:'closeC',rfTarget:'#top'}, {rfAction:'closeCheckout',rfTarget:'https://foreign.invalid'},
    {rfAction:'openPolicyDialog',rfPolicy:'constructor'}, {rfAction:'openPolicyDialog',rfPolicy:'other'},
    {rfAction:'selV',rfVariant:'999'}, {rfAction:'selV',rfVariant:'01'},
    {rfAction:'qty',rfDelta:'2'}, {rfAction:'chg',rfIndex:'0',rfDelta:'2'},
    {rfAction:'add',rfIndex:'1'}, {rfAction:'add',rfIndex:'1',rfCurrent:'true'}, {rfAction:'buyNow',rfIndex:'1'},
  ]) { const result=setup().click(data); assert.deepEqual(result.calls,[],JSON.stringify(data)); assert.equal(result.event.defaultPrevented,false); }
  for (const action of ['qty','selV','startAR']) assert.deepEqual(setup().click({rfAction:action,rfDelta:'1',rfVariant:'0'},(e,c,context)=>{context.cp=null;}).calls,[]);
  for (const action of ['add','buyNow']) assert.deepEqual(setup().click({rfAction:action,rfIndex:'0',rfCurrent:'true'},(e,c,context)=>{context.cp.v[1].inStock=false;}).calls,[]);
  for (const action of ['add','buyNow']) assert.deepEqual(setup().click({rfAction:action,rfIndex:'0',rfCurrent:'true'},(e,c,context)=>{context.cv_=999;}).calls,[]);
  assert.doesNotMatch(dispatcher, /\beval\s*\(|new Function|window\s*\[|globalThis\s*\[/);
});

test('handler substitutions are reversible to unchanged source/markup and all owned templates/documents forbid executable attributes', () => {
  assert.equal(extraction.commit,'bb6225e0678a3a582ed2e077bd9972c0bffba04a');
  assert.deepEqual(extraction.files.map(({replacements})=>replacements.reduce((sum,item)=>sum+item.count,0)),[28,18]);
  // Independent deployed HTML identity; script URL alone necessarily changes with source hash.
  const original = handlerBaseline('runtime/index.html',fs.readFileSync(path.join(ROOT,'runtime/index.html'),'utf8')).replace(/storefront\.[a-f0-9]{64}\.js/,'storefront.8e7067460a6dbf68a4e11c4ed952678f4eaf78f9c281d1540ce1a518396daca4.js');
  assert.equal(createHash('sha256').update(original).digest('hex'),'47f9c7b40e38d16f4033531c5a4a0dc191ec0e8946ca5f6563bd30cd78405e71');
  assert.doesNotMatch(source, /\bon[a-z]+\s*=\s*["']/i); // Function-valued .onclick assignments are deliberately not inline attributes.
});
for (const [name,file,inject,expected] of [
  ['static mixed-case handler','runtime/index.html',(s)=>s.replace('</head>',"<button OnClick='openD()'>bad</button></head>"),/Inline public event attribute/],
  ['self-closing handler','runtime/index.html',(s)=>s.replace('</head>',"<img src='x' onerror='openD()'/></head>"),/Inline public event attribute/],
  ['generated handler',`${FRONT}/scripts/storefront.js`,(s)=>s+'\nconst bad=`<button onclick="openD()">bad</button>`;',/Inline public event attribute/],
  ['encoded whitespace URL','runtime/index.html',(s)=>s.replace('</head>',"<a href='java&#10;script:openD()'>bad</a></head>"),/Executable public URL/],
  ['static executable URL','runtime/index.html',(s)=>s.replace('</head>',"<a href='javascript:openD()'>bad</a></head>"),/Executable public URL/],
  ['generated executable URL',`${FRONT}/scripts/storefront.js`,(s)=>s+'\nconst bad=`<a href="&#106;avascript:openD()">bad</a>`;',/Executable public URL/],
]) test(`raw public action guard rejects ${name} before semantic projection`,()=>fixture((root)=>{
  assert.equal(run(root).status,0); modify(root,file,inject); const result=run(root); assert.notEqual(result.status,0); assert.match(result.stderr,expected);
}));


test('product close timer is singly owned and cancelled at every open/close before delayed teardown', () => {
  const cleared = [];
  const context = vm.createContext({clearTimeout: (id) => cleared.push(id), document:{addEventListener(){}}});
  vm.runInContext(dispatcher + '\nproductCloseTimer=42;cancelProductClose();globalThis.result=productCloseTimer;', context);
  assert.deepEqual(cleared,[42]); assert.equal(context.result,null);
  assert.match(source,/function openP\(i,el\)\{cancelProductClose\(\);/);
  assert.match(source,/function closeO\(instant,suppressFocus\)\{cancelProductClose\(\);/);
  assert.match(source,/productCloseTimer=setTimeout\(\(\)=>\{productCloseTimer=null;ov.classList.remove\("show"\)\},900\)/);
});
