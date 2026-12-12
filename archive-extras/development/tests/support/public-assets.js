'use strict';
// Isolated deploy fixtures reuse the REAL offline public asset pipeline, never mutate the working tree.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../../../..');
const FRONT = 'archive-extras/frontend';
const builder = path.join(ROOT, 'archive-extras/development/scripts/build_public_styles.py');
function run(root, check = true) {
  return spawnSync('python3', ['-c', `import sys;sys.dont_write_bytecode=True;import importlib.util;from pathlib import Path;s=importlib.util.spec_from_file_location('styles',${JSON.stringify(builder)});m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.ROOT=Path(${JSON.stringify(root)});m.SOURCE=m.ROOT/'${FRONT}';m.RUNTIME=m.ROOT/'runtime';m.build(${check ? 'True' : 'False'})`], { encoding: 'utf8' });
}
function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-public-styles-'));
  try {
    for (const name of [FRONT, 'runtime/assets/styles', 'runtime/assets/fonts', 'runtime/assets/scripts', ...JSON.parse(fs.readFileSync(path.join(ROOT, `${FRONT}/public-scripts.json`), 'utf8')).dependencies.map((item) => `runtime/${item.src}`)]) fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
    for (const name of ['index', 'checkout', 'dashboard']) fs.copyFileSync(path.join(ROOT, `runtime/${name}.html`), path.join(root, `runtime/${name}.html`));
    fn(root);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const write = (root, name, data) => fs.writeFileSync(path.join(root, name), data);
const modify = (root, name, fn) => write(root, name, fn(fs.readFileSync(path.join(root, name), 'utf8')));
module.exports = { ROOT, FRONT, run, fixture, write, modify };
