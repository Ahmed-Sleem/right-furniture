'use strict';
// Execute the same production hydrator inside isolated legacy semantic VM contexts.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname,'../../../frontend/scripts/storefront.js'),'utf8');
const presentationSource = source.match(/\/\* Typed public presentation:[\s\S]*?\/\* End typed public presentation\. \*\//)?.[0];
if (!presentationSource) throw new Error('Missing public presentation owner');
function runWithPresentation(code, context) { return vm.runInContext(presentationSource+'\n'+code, vm.isContext(context) ? context : vm.createContext(context)); }
module.exports = { presentationSource, runWithPresentation };
