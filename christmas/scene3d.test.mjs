import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
const root = process.cwd();
const threeURL = pathToFileURL(path.join(root, 'node_modules/three/build/three.module.js')).href;
const THREE = await import(threeURL);
let source = await fs.readFile(path.join(root, 'christmas/scene3d.js'), 'utf8');
source = source.replace("'./vendor/three/three.module.js'", JSON.stringify(threeURL));
for (const name of ['shared', 'art']) source = source.replace(`'./${name}.js'`, JSON.stringify(pathToFileURL(path.join(root, `christmas/${name}.js`)).href));
const { createTreeSurfacePicker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const treePoint = (x, y) => ({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
function setup(width, height, scale, angle) {
  const camera = new THREE.PerspectiveCamera(35, width / height, .1, 60);
  const distance = Math.max(8.2, 6.15 / camera.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  camera.position.set(0, 3.9, distance); camera.lookAt(0, 3.35, 0); camera.updateProjectionMatrix();
  const tree = new THREE.Group(); tree.rotation.y = angle;
  const picker = createTreeSurfacePicker(camera, tree), box = { left: 37, top: 51, width: width * scale, height: height * scale };
  const screen = point => { const p = picker.project(point); return { x: box.left + p.x * box.width / 100, y: box.top + p.y * box.height / 100 }; };
  return { picker, box, screen };
}
test('旋转、窄屏、缩放和层级接缝中的拖动落点与实际投影一致', () => {
let count = 0, maxError = 0, maxHintError = 0; const failures = [], timings = [];
for (const [width, height] of [[384, 574], [390, 604], [560, 650], [320, 330]]) for (const scale of [1, .76]) for (const angle of [-.6, 0, .6]) {
  const { picker, box, screen } = setup(width, height, scale, angle);
  for (const y of [18, 23, 32.88, 40, 44.04, 50, 56.44, 60, 69.59, 76, 81]) for (const u of [-1, -.94, -.7, 0, .7, .94, 1]) {
    const point = treePoint(50 + u * (6 + (y - 18) * .49), y), at = screen(point), started = performance.now();
    const picked = picker.pick(at.x, at.y, box); timings.push(performance.now() - started);
    const hinted = picker.pick(at.x, at.y, box, point); count++;
    if (!picked || !hinted) { failures.push({ width, height, scale, angle, point, picked, hinted, reason: 'miss' }); continue; }
    const landed = screen(picked), hintLanded = screen(hinted), error = Math.hypot(at.x - landed.x, at.y - landed.y), hintError = Math.hypot(at.x - hintLanded.x, at.y - hintLanded.y);
    maxError = Math.max(maxError, error); maxHintError = Math.max(maxHintError, hintError);
    if (error > .4 || hintError > .15) failures.push({ width, height, scale, angle, point, picked, error, hintError });
  }
  for (const [x, y] of [[0, 0], [box.width, 0], [-12, box.height / 2], [box.width + 12, box.height / 2]]) assert.equal(picker.pick(box.left + x, box.top + y, box), null, 'outside silhouette must reject');
  picker.dispose();
}
const reproduction = setup(384, 574, .76, .6);
for (const point of [{ x: 50, y: 60 }, { x: 65, y: 60 }]) {
  const at = reproduction.screen(point), picked = reproduction.picker.pick(at.x, at.y, reproduction.box), hinted = reproduction.picker.pick(at.x, at.y, reproduction.box, point);
  assert.deepEqual(hinted, point); assert.ok(picked);
}
let hint = { x: 50, y: 60 }, dragError = 0;
for (let step = 0; step <= 100; step++) {
  const target = { x: 50 + step * .15, y: 60 }, at = reproduction.screen(target), picked = reproduction.picker.pick(at.x, at.y, reproduction.box, hint);
  assert.ok(picked, 'continuous drag must stay pickable');
  const landed = reproduction.screen(picked); dragError = Math.max(dragError, Math.hypot(at.x - landed.x, at.y - landed.y)); hint = picked;
}
reproduction.picker.dispose(); timings.sort((a, b) => a - b);
assert.equal(failures.length, 0); assert.ok(dragError < .4);
let seed = 20261207, randomCount = 0, randomMaxError = 0; const randomFailures = [];
const random = () => { seed = seed * 16807 % 2147483647; return (seed - 1) / 2147483646; };
for (const [width, height] of [[384, 574], [320, 330], [700, 650]]) for (const scale of [.76, 1]) for (const angle of [-.6, -.39, -.17, 0, .21, .6]) {
  const { picker, box, screen } = setup(width, height, scale, angle);
  let hint = { x: 50, y: 50 };
  for (let i = 0; i < 100; i++) {
    const y = Math.round((18 + random() * 63) * 100) / 100, u = random() * 2 - 1, point = treePoint(50 + u * (6 + (y - 18) * .49), y), at = screen(point);
    for (const hasHint of [false, true]) {
      const picked = picker.pick(at.x, at.y, box, hasHint ? hint : null); randomCount++;
      if (!picked) { randomFailures.push({ point, angle, scale, hasHint, reason: 'miss' }); continue; }
      const landed = screen(picked), error = Math.hypot(at.x - landed.x, at.y - landed.y);
      randomMaxError = Math.max(randomMaxError, error);
      if (error > .4) randomFailures.push({ point, picked, angle, scale, hasHint, error });
      if (hasHint) hint = picked;
    }
  }
  picker.dispose();
}
assert.equal(randomFailures.length, 0);
});
