'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { ROOT, FRONT } = require('./support/public-assets');
const { warranty, warrantyBaseline, catalogueBaseline, catalogue } = require('./support/presentation-baseline');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const obsolete = /\b(?:3|three)[\s‐‑‒–—-]*years?\b|(?:٣|3|ثلاث|ثلاثة)\s*(?:سنوات|سنين|أعوام)|warrant(?:y|ies)[^\n.!?]{0,60}\b(?:3|three)\b/iu;
function scan(file, content) { assert.doesNotMatch(content, obsolete, `Obsolete warranty claim: ${file}`); }
function tree(directory) {
  for (const entry of fs.readdirSync(path.join(ROOT,directory), {withFileTypes:true})) {
    const name=path.join(directory,entry.name);
    if(entry.isDirectory()) tree(name);
    else if (/\.(?:html?|js|json|css|txt|svg|xml|md)$/i.test(name)) scan(name,read(name));
  }
}
test('one-year warranty covers every active runtime text asset and canonical public source, not archived snapshots', () => {
  tree('runtime'); tree(`${FRONT}/scripts`); tree(`${FRONT}/styles`);
  for(const file of ['COMPLETE_APPLICATION_LAUNCH_PLAN.md','SEO_READINESS_AND_LAUNCH_GUIDE.md','backend/RIGHT_FURNITURE_BACKEND_OWNER_DECISIONS.md','backend/RIGHT_FURNITURE_BACKEND_CHECKLIST.md','backend/RIGHT_FURNITURE_BACKEND_CONTRACT.md']) {
    const source=read('archive-extras/documentation/'+file);scan(file,source);assert.match(source,/1-year warranty|1-year-warranty/,file);
  }
  const context={window:{}};vm.runInNewContext(read('runtime/assets/product-details.js'),context);
  const entries=Object.entries(context.window.RF_PRODUCT_DETAILS);assert.equal(entries.length,8);
  for(const [id,details] of entries) assert.equal(details.warranty,'1-year warranty.',id);
});
test('warranty correction preserves exact prior provenance and changes only warranty duration plus asset digests', () => {
  assert.equal(warranty.commit,'a7d894de3a4d45dc78523c1efb664908e49b13fe');
  for(const [file,info] of Object.entries(warranty.files)) {
    const current=read(file), old=warrantyBaseline(file,current);
    assert.equal(createHash('sha256').update(old).digest('hex'),info.sha256,file);
    const normalize=(source)=>source.replace(/\b[13]-year\b/g,'OWNER-WARRANTY-YEAR').replace(/\b[a-f0-9]{64}\b/g,'ASSET-DIGEST');
    assert.equal(normalize(catalogueBaseline(file,current)),normalize(old),`Only owner-authorized duration/hash edits: ${file}`);
  }
});
test('recursive warranty guard catches English numeric/plural/spelled-out and Arabic obsolete claims', () => {
  for(const claim of ['3-year warranty','3 years warranty','3 year warranty','three-year warranty','Three years of warranty','3‑year warranty','Warranty: 3 years','ضمان ٣ سنوات','ضمان ثلاث سنوات','ضمان 3 سنوات']) assert.throws(()=>scan('nested/new-public-data.json',claim),/Obsolete warranty claim/);
  for(const claim of ['1-year warranty','1 year warranty','ضمان سنة واحدة','14 days for repair, replacement, or refund.']) scan('valid',claim);
});

test('catalogue handoff preserves the exact immutable pre-handoff identity before warranty/presentation reversal', () => {
  assert.equal(catalogue.commit, '11dabdb411dcc64d777f2c0634b5d6a18ab7d652');
  assert.deepEqual(Object.keys(catalogue.files).sort(), ['archive-extras/frontend/scripts/storefront.js', 'archive-extras/frontend/styles/product-checkout.css', 'runtime/index.html']);
  for (const [file, info] of Object.entries(catalogue.files)) {
    assert.ok(info.edits.length > 0, file);
    assert.equal(createHash('sha256').update(catalogueBaseline(file, read(file))).digest('hex'), info.sha256, file);
  }
});
