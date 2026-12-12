'use strict';
// Provenance only. Semantic/browser source is never transformed back to old styles or old copy.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '../../../..');
const presentation = JSON.parse(fs.readFileSync(path.join(ROOT,'archive-extras/frontend/presentation-extraction.json'),'utf8'));
function presentationBaseline(file, source) {
  const info = presentation.files[file];
  if (!info) return source;
  for (const {start, after, before} of [...info.edits].reverse()) {
    assert.equal(source.slice(start,start+after.length),after,`Declared presentation edit: ${file}`);
    source = source.slice(0,start)+before+source.slice(start+after.length);
  }
  return source;
}
module.exports = { presentationBaseline, presentation };
