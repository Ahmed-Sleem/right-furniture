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

test('poster fallback travels outside the hero before fading, then waits before replacement', () => {
  assert.match(html, /\.hp\.lv\{opacity:0;transform:[^}]*translateX\(var\(--hero-exit-x,-200vw\)\)[^}]*transition:transform 1\.2s[^}]*opacity \.16s ease 1\.2s/);
  const posterStart = html.indexOf('function leaveHeroPoster(d)');
  const posterEnd = html.indexOf('async function showHero(it,d)', posterStart);
  const posterExit = html.slice(posterStart, posterEnd);
  assert.match(posterExit, /hp\.style\.setProperty\("--hero-exit-x",d>0\?"-200vw":"200vw"\)/);
  assert.match(posterExit, /setTimeout\(done,HERO_POSTER_EXIT_MS\)/);
  assert.match(html, /const HERO_POSTER_EXIT_MS=1400/);
  assert.match(html, /await posterExit;if\(ok\)\{hp\.className="hp"\}else\{hp\.style\.setProperty\("--hero-enter-x",d>0\?"90px":"-90px"\);hp\.src=POSTER\[it\.id\]/);
  assert.match(html, /\.hp\.in\{transform:translate\(-50%,-50%\) translateX\(0\) scale\(1\)\}/);
  assert.match(html, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/);
});

test('rapid slide requests are serialized instead of discarding an item mid-exit', () => {
  assert.match(html, /let heroQueue=Promise\.resolve\(\)/);
  assert.match(html, /task=heroQueue\.then\(\(\)=>showHero\(it,d\)\);heroQueue=task\.catch\(\(\)=>\{\}\)/);
});
