'use strict';
// Provenance only. Semantic/browser source is never transformed back to old styles or old copy.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '../../../..');
const load = (name) => JSON.parse(fs.readFileSync(path.join(ROOT,'archive-extras/frontend',name),'utf8'));
const presentation = load('presentation-extraction.json');
const warranty = load('warranty-correction.json');
const catalogue = load('catalogue-handoff.json');
const cartEstimate = load('cart-estimate-correction.json');
const introReadiness = load('intro-readiness-correction.json');
const introLoading = load('intro-loading-correction.json');
function reverseDeclaredEdits(file, source, registry) {
  const info = registry.files[file];
  if (!info) return source;
  for (const {start, after, before} of [...info.edits].reverse()) {
    assert.equal(source.slice(start,start+after.length),after,`Declared ${registry === warranty ? 'warranty' : 'presentation'} edit: ${file}`);
    source = source.slice(0,start)+before+source.slice(start+after.length);
  }
  return source;
}
function introLoadingBaseline(file, source) { return reverseDeclaredEdits(file, source, introLoading); }
function introReadinessBaseline(file, source) { return reverseDeclaredEdits(file, introLoadingBaseline(file, source), introReadiness); }
function cartEstimateBaseline(file, source) { return reverseDeclaredEdits(file, introReadinessBaseline(file, source), cartEstimate); }
function catalogueBaseline(file, source) { return reverseDeclaredEdits(file, cartEstimateBaseline(file, source), catalogue); }
function warrantyBaseline(file, source) { return reverseDeclaredEdits(file, catalogueBaseline(file, source), warranty); }
function presentationBaseline(file, source) { return reverseDeclaredEdits(file, warrantyBaseline(file, source), presentation); }
module.exports = { introLoadingBaseline, introLoading, introReadinessBaseline, introReadiness, presentationBaseline, presentation, warrantyBaseline, warranty, catalogueBaseline, catalogue, cartEstimateBaseline, cartEstimate };
