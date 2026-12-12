'use strict';
// Identity test only. NEVER used by publicDocument or semantic/browser checks.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '../../../..');
const extraction = JSON.parse(fs.readFileSync(path.join(ROOT, 'archive-extras/frontend/handler-extraction.json'), 'utf8'));
const { presentationBaseline } = require('./presentation-baseline');
function handlerBaseline(file, source) {
  source = presentationBaseline(file, source);
  const record = extraction.files.find((item) => item.path === file);
  assert.ok(record, 'Unknown handler baseline file');
  if (file.endsWith('.js')) {
    const block = /\/\* Native declarative actions:[\s\S]*?\/\* End native declarative actions\. \*\/\n/g;
    assert.equal((source.match(block) || []).length, 1, 'Exactly one native action owner');
    source = source.replace(block, '');
  }
  for (const { before, after, count } of [...record.replacements, ...(record.corrections || [])].sort((a,b) => b.after.length-a.after.length)) {
    assert.equal(source.split(after).length - 1, count, `Handler extraction count: ${after}`);
    source = source.split(after).join(before);
  }
  return source;
}
module.exports = { handlerBaseline, extraction };
