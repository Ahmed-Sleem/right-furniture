const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const exitStart = html.indexOf('exitDistance(g){');
const exitEnd = html.indexOf('\npose(g,x,f,ry)', exitStart);
if (exitStart < 0 || exitEnd < 0) throw new Error('Could not locate the production 3D exit-distance calculation');
const exitMethod = html.slice(exitStart, exitEnd);

function exitDistance(view) {
  const context = {};
  vm.runInNewContext(`globalThis.measure=({${exitMethod}}).exitDistance`, context);
  return context.measure.call(view, view.model);
}

test('3D exit distance accounts for camera frustum, offset framing, and item size', () => {
  for (const view of [
    { cam: { position: { x: 0, y: 3, z: 10 }, fov: 30, aspect: 1.8, view: { enabled: true, fullWidth: 1000, offsetX: -150 } }, look: 0, model: { userData: { b: 2.6 } } },
    { cam: { position: { x: 0, y: 1, z: 9 }, fov: 30, aspect: 0.48, view: null }, look: 0, model: { userData: { b: 2.6 } } },
    { cam: { position: { x: 0, y: 2, z: 13 }, fov: 30, aspect: 1, view: null }, look: 0, model: { userData: { b: 1.8 } } },
  ]) {
    const distance = exitDistance(view);
    const depth = Math.hypot(view.cam.position.x, view.cam.position.y - view.look, view.cam.position.z);
    const half = Math.tan(view.cam.fov * Math.PI / 360) * depth * view.cam.aspect;
    const offset = view.cam.view?.enabled ? view.cam.view.offsetX / view.cam.view.fullWidth : 0;
    const visibleHalfWithOffset = half * (1 + 2 * Math.abs(offset));
    const itemRadius = (view.model.userData.b || 2.6) * 1.8;
    assert.ok(distance - itemRadius > visibleHalfWithOffset,
      `outgoing object should clear the visible frustum: ${distance} - ${itemRadius} > ${visibleHalfWithOffset}`);
  }
});

test('3D outgoing object is removed only after its full frustum-sized exit completes', () => {
  assert.match(html, /this\.pose\(this\.out,-e\*this\.dir\*this\.exitDistance\(this\.out\)/);
  assert.match(html, /if\(this\.tt>=1\)\{this\.sc\.remove\(this\.out\);this\.out=null\}/);
  assert.doesNotMatch(html, /this\.pose\(this\.out,-e\*this\.dir\*5\.6/);
});

test('intro hero showcases only ety, flick, and couchy in pure 3D with zero 2D image fallback and retains Previous/Next arrows', () => {
  assert.match(html, /const HERO_IDS=\["ety","flick","couchy"\]/);
  assert.doesNotMatch(html, /id="hp"|class="hp"|leaveHeroPoster|HERO_POSTER_EXIT_MS|heroPosterSrc/);
  const heroHeader = html.match(/<header class="hero"[\s\S]*?<\/header>/);
  assert.ok(heroHeader, 'expected <header class="hero">');
  assert.doesNotMatch(heroHeader[0], /<img[^>]+id="hp"/, 'intro stage must not contain any 2D fallback <img>');
  assert.match(heroHeader[0], /class="ar2"[\s\S]*?aria-label="Previous"[\s\S]*?aria-label="Next"/, 'intro stage must keep Previous and Next arrow buttons');
});

test('3D floor shadow eliminates moving line artifacts via zero-edge radial contact shadow and wide-frustum PCFSoftShadowMap', () => {
  assert.match(html, /createRadialGradient\(128,128,0,128,128,112\)/);
  assert.match(html, /addColorStop\(1,"rgba\(24,16,5,0\)"\)/);
  assert.doesNotMatch(html, /VSMShadowMap/);
  assert.match(html, /PCFSoftShadowMap/);
  assert.match(html, /c\.left=c\.bottom=-18;c\.right=c\.top=18/);
});

test('rapid slide requests are serialized instead of discarding an item mid-exit', () => {
  assert.match(html, /let heroQueue=Promise\.resolve\(\)/);
  assert.match(html, /task=heroQueue\.then\(\(\)=>showHero\(it,d,onP\)\);heroQueue=task\.catch\(\(\)=>\{\}\)/);
});
