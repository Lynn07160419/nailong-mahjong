import * as THREE from './vendor/three/three.module.js';
import { TYPES, clamp, treePoint, BASE_PATH } from './shared.js';
import { ornamentArt } from './art.js';

// Dessert flavours for the tree: matcha, strawberry and blueberry cream.
const THEMES = {
  forest: { tier: 0x6c9152, cream: 0xfbefdc, rim: 0xffe0b8, ground: 0xe6dccf, glow: 0xffd9a0 },
  pink: { tier: 0xd98698, cream: 0xfdf0ea, rim: 0xffd6e0, ground: 0xebdedf, glow: 0xffd6bc },
  blue: { tier: 0x7d8fcf, cream: 0xf3f1fc, rim: 0xd8e0ff, ground: 0xe2e3ec, glow: 0xe9edff },
};
const APPEARANCES = {
  dark: { exposure: .92, hemisphere: .32, warm: 1.55, rim: 1.25, fill: 1.4, haze: 1 },
  light: { exposure: 1, hemisphere: .6, warm: 1.7, rim: .9, fill: 1.2, haze: .45 },
};
// Exponential time constants (seconds); about 95% done after 3τ: follow ≈ standard, fade ≈ quick, color ≈ settle.
const MOTION = { follow: .08, fade: .05, color: .12 };
const damp = (value, target, seconds, duration, epsilon = .001) => Math.abs(target - value) < epsilon
  ? target : target + (value - target) * Math.exp(-seconds / duration);
const tiers = [
  { y: .88, h: 2.4, r: 2.22 }, { y: 1.96, h: 2.2, r: 1.84 },
  { y: 3.02, h: 1.95, r: 1.45 }, { y: 4.02, h: 1.65, r: 1.05 }, { y: 4.92, h: 1.42, r: .67 },
];
function radiusAt(y) {
  let radius = .06;
  for (const tier of tiers) {
    const t = (y - tier.y) / tier.h;
    if (t >= 0 && t <= 1) radius = Math.max(radius, tier.r * Math.pow(1 - t, .79));
  }
  return radius;
}
function positionOf(item, output = new THREE.Vector3()) {
  const y = 1.04 + (81 - item.y) / 63 * 5.08, radius = radiusAt(y) + .16;
  const bounds = 6 + (item.y - 18) * .49, x = clamp((item.x - 50) / bounds, -.94, .94) * radius;
  return output.set(x, y, Math.sqrt(Math.max(.02, radius * radius - x * x)) + .12);
}

// This pure Three.js helper also runs without a DOM/WebGL context for numerical checks.
// The picker uses the ornament surface itself, including its stand-off from the boughs.
export function createTreeSurfacePicker(camera, tree) {
  const columns = 36, rows = 12, vertices = [], coordinates = [], indices = [], outlines = [];
  const cuts = [18, ...tiers.slice(1).map(tier => 81 - (tier.y - 1.04) / 5.08 * 63).sort((a, b) => a - b), 81];
  // Each tier is a separate patch: joining the step between boughs would invent a surface.
  // Stay just inside both sides of each step; float round-off must not move an edge
  // vertex onto the neighboring tier and stretch a triangle across the empty gap.
  const ranges = cuts.slice(0, -1).map((start, i) => [start + (i ? 1e-7 : 0), cuts[i + 1] - (i < cuts.length - 2 ? 1e-7 : 0)]);
  const sample = new THREE.Vector3();
  const pointAt = (u, y) => ({ x: 50 + u * (6 + (y - 18) * .49), y });
  for (const [rangeIndex, [low, high]] of ranges.entries()) {
    const offset = vertices.length / 3;
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
      const u = -.94 + column / columns * 1.88, y = low + row / rows * (high - low);
      positionOf(pointAt(u, y), sample); vertices.push(sample.x, sample.y, sample.z); coordinates.push(u, y);
      if (!row || row === rows || !column || column === columns) outlines.push({ u, y, rangeIndex });
    }
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const a = offset + row * (columns + 1) + column, b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
  geometry.setIndex(indices); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.matrixAutoUpdate = false;
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const updateMatrices = () => { tree.updateMatrixWorld(true); camera.updateMatrixWorld(); mesh.matrixWorld.copy(tree.matrixWorld); };
  function project(point) {
    updateMatrices();
    positionOf(point, sample).applyMatrix4(tree.matrixWorld).project(camera);
    return { x: (sample.x * .5 + .5) * 100, y: (-sample.y * .5 + .5) * 100 };
  }
  function pick(clientX, clientY, box, hint = null) {
    if (!box.width || !box.height) return null;
    const tolerance = 4, targetX = clientX - box.left, targetY = clientY - box.top;
    if (targetX < -tolerance || targetX > box.width + tolerance || targetY < -tolerance || targetY > box.height + tolerance) return null;
    updateMatrices();
    const forward = (u, y) => {
      positionOf(pointAt(u, y), sample).applyMatrix4(tree.matrixWorld).project(camera);
      return { x: (sample.x * .5 + .5) * box.width, y: (-sample.y * .5 + .5) * box.height, depth: sample.z };
    };
    const errorOf = value => Math.hypot(value.x - targetX, value.y - targetY);
    const rangeAt = y => ranges.findIndex(([low, high]) => y >= low - 1e-7 && y <= high + 1e-7);
    function refine(seed) {
      const [low, high] = ranges[seed.rangeIndex];
      let u = clamp(seed.u, -.94, .94), y = clamp(seed.y, low, high), value = forward(u, y), error = errorOf(value);
      // A small, bounded Newton solve removes the picking mesh's tessellation error.
      for (let iteration = 0; iteration < 12 && error > .015; iteration++) {
        const uLow = Math.max(-.94, u - .0005), uHigh = Math.min(.94, u + .0005);
        const yLow = Math.max(low, y - .002), yHigh = Math.min(high, y + .002);
        const a = forward(uLow, y), b = forward(uHigh, y), c = forward(u, yLow), d = forward(u, yHigh);
        const xu = (b.x - a.x) / (uHigh - uLow), yu = (b.y - a.y) / (uHigh - uLow);
        const xy = (d.x - c.x) / (yHigh - yLow), yy = (d.y - c.y) / (yHigh - yLow);
        const determinant = xu * yy - xy * yu;
        if (Math.abs(determinant) < 1e-8) break;
        const rx = value.x - targetX, ry = value.y - targetY;
        const du = clamp((xy * ry - yy * rx) / determinant, -.25, .25);
        const dy = clamp((yu * rx - xu * ry) / determinant, -5, 5);
        let improved = false;
        for (let fraction = 1; fraction >= .0625; fraction /= 2) {
          const nextU = clamp(u + du * fraction, -.94, .94), nextY = clamp(y + dy * fraction, low, high);
          const next = forward(nextU, nextY), nextError = errorOf(next);
          if (nextError >= error) continue;
          u = nextU; y = nextY; value = next; error = nextError; improved = true; break;
        }
        if (!improved) break;
      }
      return { u, y, error, depth: value.depth, rangeIndex: seed.rangeIndex };
    }
    const finish = value => {
      const [low, high] = ranges[value.rangeIndex];
      // Server coordinates use two decimals. Rounding across a tier step would
      // move the point to a different depth, so keep it on the solved patch.
      const y = clamp(Math.round(value.y * 100) / 100, Math.ceil(low * 100) / 100, Math.floor(high * 100) / 100);
      return treePoint(pointAt(value.u, y).x, y);
    };
    const candidates = [];
    let hintU = 0;
    if (Number.isFinite(hint?.x) && Number.isFinite(hint?.y)) {
      const y = clamp(hint.y, 18, 81); hintU = clamp((hint.x - 50) / (6 + (y - 18) * .49), -.94, .94);
      // Preserve a grabbed point even on the clamped outer six percent of the surface.
      if (errorOf(forward(hintU, y)) < .02) return treePoint(hint.x, hint.y);
      const seed = { u: hintU, y, rangeIndex: Math.max(0, rangeAt(y)) }, result = refine(seed);
      // Following the current item is both continuous across ambiguous projections and cheap.
      if (result.error < .08) return finish(result);
      candidates.push(result);
    }
    ndc.set(targetX / box.width * 2 - 1, -(targetY / box.height * 2 - 1)); raycaster.setFromCamera(ndc, camera);
    for (const hit of raycaster.intersectObject(mesh, false)) {
      candidates.push(refine({ u: hit.uv.x, y: hit.uv.y, rangeIndex: Math.floor(hit.faceIndex / (columns * rows * 2)) }));
    }
    if (!candidates.some(candidate => candidate.error < .25)) {
      // A small CSS-pixel tolerance admits the visible rim, never a distant empty area.
      const nearby = outlines.map(seed => ({ ...seed, error: errorOf(forward(seed.u, seed.y)) })).sort((a, b) => a.error - b.error).slice(0, 4);
      for (const seed of nearby) candidates.push(refine(seed));
    }
    const exact = candidates.filter(candidate => candidate.error < .25);
    const valid = exact.length ? exact : candidates.filter(candidate => candidate.error <= tolerance);
    if (!valid.length) return null;
    if (Number.isFinite(hint?.x) && Number.isFinite(hint?.y)) {
      const distance = value => (value.u - hintU) ** 2 + ((value.y - hint.y) / 31.5) ** 2;
      valid.sort((a, b) => distance(a) - distance(b) || a.error - b.error);
    } else valid.sort((a, b) => a.depth - b.depth || a.error - b.error);
    return finish(valid[0]);
  }
  return { pick, project, dispose() { geometry.dispose(); mesh.material.dispose(); } };
}
// Each tier is a soft cream cone built around its own base, so the opening can grow it upward.
// Vertex colours darken the underside and lighten the rim, which gives the cream real volume.
function makeTier({ h, r }) {
  const geometry = new THREE.ConeGeometry(r, h, 96, 28, false);
  const positions = geometry.attributes.position, colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i), py = positions.getY(i);
    const t = clamp((h / 2 - py) / h, 0, 1), angle = Math.atan2(z, x), oldRadius = Math.hypot(x, z);
    // A gently piped, rounded edge rather than jagged needles.
    const lip = 1 - .05 * Math.max(0, (t - .9) / .1) ** 2;
    const wave = 1 + .022 * Math.sin(angle * 9 + t * 2.4) * t;
    const newRadius = r * Math.pow(t, .79) * lip * wave;
    if (oldRadius > .001) positions.setXYZ(i, x / oldRadius * newRadius, py + h / 2 - .04 * Math.max(0, (t - .92) / .08) ** 2, z / oldRadius * newRadius);
    else positions.setY(i, py + h / 2);
    const shade = .62 + .3 * (1 - t) + .12 * Math.max(0, (t - .8) / .2) - .12 * Math.max(0, (t - .97) / .03);
    colors.set([shade, shade, shade], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
function starShape(radius = .4) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? radius * .48 : radius;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath(); return shape;
}
function canvasTexture(size, draw, height = size) {
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = height;
  draw(canvas.getContext('2d'), size, height);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}
const glowTexture = () => canvasTexture(128, (context) => {
  const g = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.1, 'rgba(255,246,222,.9)');
  g.addColorStop(.28, 'rgba(255,233,195,.28)'); g.addColorStop(.6, 'rgba(255,223,170,.05)'); g.addColorStop(1, 'rgba(255,223,170,0)');
  context.fillStyle = g; context.fillRect(0, 0, 128, 128);
});
const sparkTexture = () => canvasTexture(64, (context) => {
  const g = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.3, 'rgba(255,255,255,.6)'); g.addColorStop(.7, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = g; context.fillRect(0, 0, 64, 64);
});
// Out-of-focus fairy lights far behind the tree: a soft disc with a slightly brighter rim.
const bokehTexture = () => canvasTexture(128, (context) => {
  const g = context.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(.78, 'rgba(255,255,255,.5)'); g.addColorStop(.9, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = g; context.beginPath(); context.arc(64, 64, 62, 0, Math.PI * 2); context.fill();
});
const ringTexture = () => canvasTexture(256, (context) => {
  const g = context.createRadialGradient(128, 128, 60, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,240,200,0)'); g.addColorStop(.74, 'rgba(255,236,190,0)'); g.addColorStop(.87, 'rgba(255,244,214,.8)'); g.addColorStop(1, 'rgba(255,230,170,0)');
  context.fillStyle = g; context.fillRect(0, 0, 256, 256);
});
const meteorTexture = () => canvasTexture(256, (context, w, h) => {
  const g = context.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(255,230,200,0)'); g.addColorStop(.75, 'rgba(255,240,220,.4)'); g.addColorStop(.97, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = g; context.beginPath(); context.moveTo(0, h / 2); context.lineTo(w * .97, h * .2); context.lineTo(w, h / 2); context.lineTo(w * .97, h * .8); context.closePath(); context.fill();
}, 24);
const shadowTexture = () => canvasTexture(64, (context) => {
  const g = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(40,28,20,.5)'); g.addColorStop(.6, 'rgba(40,28,20,.22)'); g.addColorStop(1, 'rgba(40,28,20,0)');
  context.fillStyle = g; context.fillRect(0, 0, 64, 64);
});
const material = (color, extras = {}) => new THREE.MeshStandardMaterial({ color, roughness: .65, metalness: .02, ...extras });
const creamy = (color, extras = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: .5, sheen: 1, sheenColor: 0xffffff, sheenRoughness: .45, clearcoat: .25, clearcoatRoughness: .4, ...extras });
const segment = (t, start, duration) => clamp((t - start) / duration, 0, 1);
const easeOutCubic = x => 1 - (1 - x) ** 3;
const easeInOut = x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
const easeOutBack = (x, s = 1.70158) => x <= 0 ? 0 : x >= 1 ? 1 : 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
function easeOutBounce(x) {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + .75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + .9375;
  return n * (x -= 2.625 / d) * x + .984375;
}
const hash = text => { let h = 2166136261; for (const char of String(text)) h = Math.imul(h ^ char.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const groundY = (x, z) => .08 + .14 * Math.sqrt(Math.max(0, 1 - (x / 2.95) ** 2 - (z / 2.05) ** 2));
// Warm fairy lights; the party easter egg is the only time they turn rainbow.
const BULB_COLORS = [0xffe0b0, 0xffd08e, 0xfff0d8, 0xffc983, 0xffe6bf];
const MACARON_COLORS = [0xf3b8c4, 0xcfe0a6, 0xf6e4c0, 0xd9c9ee, 0xf7c9a5];
const INTRO = 3.4;
// The 奶家 standees on the snow, cut out from the owner's own artwork.
const STANDEES = {
  naiwa: { image: 'assets/ui/christmas/east.webp', height: 1.32, x: -2.12, z: .78, yaw: .32 },
  dog: { image: 'assets/ui/christmas/dog.webp', height: 1.02, x: 2.14, z: .72, yaw: -.34 },
  cat: { image: 'assets/ui/christmas/cat.webp', height: .62, x: 1.02, z: 1.32, yaw: -.18 },
  mouse: { image: 'assets/ui/christmas/mouse.webp', height: .62, x: -.52, z: 1.38, yaw: .16 },
  chick: { image: 'assets/ui/christmas/chick.webp', height: .62, x: 1.5, z: -.32, yaw: -.4, base: .56 },
  egg: { image: 'assets/ui/christmas/egg.webp', height: .48, x: -1.45, z: -.2, yaw: .38 },
};
const NAIWA_POSES = ['east', 'south', 'west', 'north'];
// On a phone the friends at the foot of the tree stand in front of its (wider) skirt, in one row, and larger:
// otherwise the skirt hides the small ones and they read as specks. The big two step out to the sides.
const PHONE_SPOTS = {
  naiwa: { x: -2.3, z: 1.02, scale: 1.12 }, dog: { x: 2.3, z: .98, scale: 1.12 },
  mouse: { x: -1.3, z: 1.72, scale: 1.45 }, egg: { x: -.45, z: 1.95, scale: 1.45, base: 0 },
  cat: { x: .5, z: 1.92, scale: 1.45 }, chick: { x: 1.35, z: 1.72, scale: 1.45, base: 0 },
};
// CPU particle pool for short bursts: star sparks, snow puffs, glitter rain.
function particlePool(count, size, texture, blending = THREE.AdditiveBlending) {
  const positions = new Float32Array(count * 3).fill(-999), colors = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ size, map: texture, vertexColors: true, transparent: true, depthWrite: false, blending }));
  points.frustumCulled = false;
  const particles = Array.from({ length: count }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), gravity: 0, drag: 0 }));
  let cursor = 0, alive = 0;
  return {
    points,
    emit(position, velocity, color, life = 1.2, gravity = 2, drag = 1.2) {
      const particle = particles[cursor]; cursor = (cursor + 1) % count;
      if (particle.life <= 0) alive++;
      particle.p.copy(position); particle.v.copy(velocity); particle.c.set(color); particle.life = particle.max = life; particle.gravity = gravity; particle.drag = drag;
    },
    update(seconds) {
      if (!alive) return false;
      alive = 0;
      for (let i = 0; i < count; i++) {
        const particle = particles[i];
        if (particle.life <= 0) continue;
        particle.life -= seconds;
        if (particle.life <= 0) { positions[i * 3 + 1] = -999; continue; }
        alive++;
        particle.v.y -= particle.gravity * seconds; particle.v.multiplyScalar(Math.max(0, 1 - particle.drag * seconds));
        particle.p.addScaledVector(particle.v, seconds);
        const fade = Math.min(1, particle.life / particle.max * 2.2);
        positions.set([particle.p.x, particle.p.y, particle.p.z], i * 3);
        colors.set([particle.c.r * fade, particle.c.g * fade, particle.c.b * fade], i * 3);
      }
      geometry.attributes.position.needsUpdate = true; geometry.attributes.color.needsUpdate = true;
      return true;
    },
    clear() { for (const particle of particles) particle.life = 0; positions.fill(-999); alive = 0; geometry.attributes.position.needsUpdate = true; },
  };
}

// Original milk-dessert creatures, built from soft primitives so they share the scene's light.
function faceParts(group, { y, z, spread, eye = .03, color = 0x2a1d16 }) {
  const eyeMaterial = new THREE.MeshStandardMaterial({ color, roughness: .18, metalness: 0 });
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blush = new THREE.MeshBasicMaterial({ color: 0xff8f9a, transparent: true, opacity: .55, depthWrite: false });
  const eyes = [];
  for (const side of [-1, 1]) {
    const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(eye, 16, 12), eyeMaterial); eyeMesh.position.set(side * spread, y, z); group.add(eyeMesh); eyes.push(eyeMesh);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(eye * .36, 8, 6), shine); glint.position.set(side * spread - eye * .3, y + eye * .38, z + eye * .78); group.add(glint); eyes.push(glint);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(eye * 1.25, 18), blush); cheek.position.set(side * (spread + eye * 1.7), y - eye * 1.9, z - .004); cheek.rotation.y = side * .45; cheek.scale.y = .62; group.add(cheek);
  }
  return eyes;
}
function makePenguin() {
  const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
  const caramel = creamy(0xc9884c, { roughness: .42, clearcoat: .45 }), cream = creamy(0xfff5df), orange = material(0xf3a33b, { roughness: .4 }), scarf = material(0xd2434d, { roughness: .55 });
  const add = (geometry, mat, [x, y, z], scale = [1, 1, 1], rotation = [0, 0, 0], parent = rig) => { const mesh = new THREE.Mesh(geometry, mat); mesh.position.set(x, y, z); mesh.scale.set(...scale); mesh.rotation.set(...rotation); parent.add(mesh); return mesh; };
  const ball = new THREE.SphereGeometry(1, 28, 20);
  add(ball, caramel, [0, .33, 0], [.27, .31, .26]);
  add(ball, cream, [0, .31, .08], [.22, .25, .18]);
  const head = new THREE.Group(); head.position.set(0, .66, 0); rig.add(head);
  add(ball, caramel, [0, 0, 0], [.215, .2, .2], [0, 0, 0], head);
  add(ball, cream, [0, -.01, .085], [.17, .145, .11], [0, 0, 0], head);
  for (const [x, y, z, r] of [[-.08, .19, .02, .085], [.075, .2, 0, .09], [0, .25, .02, .1], [.0, .2, .09, .07]]) add(ball, cream, [x, y, z], [r, r * .9, r], [0, 0, 0], head);
  add(new THREE.SphereGeometry(.042, 14, 10), material(0xd8263a, { roughness: .2, metalness: .1 }), [0, .35, .03], [1, 1, 1], [0, 0, 0], head);
  const eyes = faceParts(head, { y: .02, z: .185, spread: .07, eye: .029 });
  add(new THREE.ConeGeometry(.034, .075, 12), orange, [0, -.035, .21], [1, 1, 1], [Math.PI / 2, 0, 0], head);
  add(new THREE.TorusGeometry(.19, .042, 10, 32), scarf, [0, .5, 0], [1, 1, .95], [Math.PI / 2, 0, 0]);
  add(new THREE.BoxGeometry(.07, .17, .03), scarf, [.1, .41, .17], [1, 1, 1], [.15, 0, .3]);
  const flippers = [-1, 1].map(side => {
    const pivot = new THREE.Group(); pivot.position.set(side * .25, .45, 0); rig.add(pivot);
    add(ball, caramel, [side * .025, -.1, 0], [.045, .12, .08], [0, 0, side * .3], pivot); return pivot;
  });
  const feet = [-1, 1].map(side => add(ball, orange, [side * .09, .02, .07], [.07, .03, .1]));
  return { group, rig, head, eyes, flippers, feet };
}
function makePudding() {
  const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
  const custard = new THREE.MeshPhysicalMaterial({ color: 0xffd36e, roughness: .22, clearcoat: 1, clearcoatRoughness: .12, sheen: .4, sheenColor: 0xfff2c4 });
  const caramel = new THREE.MeshPhysicalMaterial({ color: 0x9c4d15, roughness: .15, clearcoat: 1, clearcoatRoughness: .05 });
  const pretzel = material(0x8a5428, { roughness: .55 });
  const add = (geometry, mat, [x, y, z], scale = [1, 1, 1], rotation = [0, 0, 0], parent = rig) => { const mesh = new THREE.Mesh(geometry, mat); mesh.position.set(x, y, z); mesh.scale.set(...scale); mesh.rotation.set(...rotation); parent.add(mesh); return mesh; };
  add(new THREE.CylinderGeometry(.34, .3, .03, 40), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .12, clearcoat: 1 }), [0, .015, 0], [1, 1, 1], [0, 0, 0], group);
  add(new THREE.CylinderGeometry(.2, .27, .36, 40), custard, [0, .21, 0]);
  add(new THREE.CylinderGeometry(.205, .2, .06, 40), caramel, [0, .4, 0]);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + .2, length = .04 + (i % 3) * .025;
    add(new THREE.SphereGeometry(1, 10, 8), caramel, [Math.sin(a) * .203, .37 - length / 2, Math.cos(a) * .203], [.024, length, .024]);
  }
  for (const side of [-1, 1]) {
    add(new THREE.CylinderGeometry(.016, .022, .22, 8), pretzel, [side * .1, .52, 0], [1, 1, 1], [0, 0, -side * .4]);
    add(new THREE.CylinderGeometry(.013, .016, .11, 8), pretzel, [side * .17, .56, 0], [1, 1, 1], [0, 0, -side * 1.15]);
    add(new THREE.CylinderGeometry(.013, .016, .09, 8), pretzel, [side * .14, .62, 0], [1, 1, 1], [0, 0, -side * .1]);
  }
  const eyes = faceParts(rig, { y: .27, z: .232, spread: .075, eye: .03 });
  const nose = add(new THREE.SphereGeometry(.046, 18, 14), new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2020, emissiveIntensity: .7, roughness: .2 }), [0, .18, .262]);
  return { group, rig, eyes, nose };
}
function makeCloud() {
  const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
  const foam = creamy(0xfff8ec, { roughness: .62, clearcoat: .1 }), tea = creamy(0xdfb07e, { roughness: .4, clearcoat: .5 });
  const ball = new THREE.SphereGeometry(1, 26, 18);
  for (const [x, y, z, r] of [[0, 0, 0, .32], [-.31, -.06, 0, .24], [.31, -.05, .02, .25], [-.13, .17, -.02, .22], [.16, .15, -.03, .2], [0, -.08, .1, .24]]) {
    const mesh = new THREE.Mesh(ball, foam); mesh.position.set(x, y, z); mesh.scale.setScalar(r); rig.add(mesh);
  }
  const base = new THREE.Mesh(ball, tea); base.position.set(0, -.21, .02); base.scale.set(.6, .13, .34); rig.add(base);
  const lineMaterial = new THREE.MeshBasicMaterial({ color: 0x3a2a20 });
  const eyes = [];
  for (const side of [-1, 1]) {
    const lid = new THREE.Mesh(new THREE.TorusGeometry(.036, .009, 6, 16, Math.PI), lineMaterial); lid.position.set(side * .1, .03, .31); lid.rotation.z = Math.PI; rig.add(lid); eyes.push(lid);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(.04, 16), new THREE.MeshBasicMaterial({ color: 0xff98a2, transparent: true, opacity: .55, depthWrite: false })); cheek.position.set(side * .17, -.03, .3); cheek.scale.y = .6; cheek.rotation.y = side * .4; rig.add(cheek);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(.02, .007, 6, 12, Math.PI), lineMaterial); mouth.position.set(0, -.02, .325); mouth.rotation.z = Math.PI; rig.add(mouth);
  return { group, rig, eyes, mouth };
}

export function createTreeScene(stage) {
  const query = new URLSearchParams(location.search), forcedQuality = query.get('fx'), timeScale = Math.min(20, Math.max(.1, Number(query.get('timescale')) || 1));
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  const mobile = matchMedia('(max-width: 700px)').matches, finePointer = matchMedia('(pointer: fine)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 1.8));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  renderer.domElement.className = 'tree-canvas'; renderer.domElement.setAttribute('aria-hidden', 'true'); stage.prepend(renderer.domElement);
  renderer.domElement.style.opacity = '0';
  // The canvas bleeds past the stage so glow can fade out softly instead of being cut by the stage box.
  // `camera` frames exactly the stage (picking and ornament buttons use it); `renderCamera` covers the whole canvas.
  const bleed = mobile ? { x: 0, y: .1 } : { x: .07, y: .13 };
  Object.assign(renderer.domElement.style, { left: -bleed.x * 100 + '%', top: -bleed.y * 100 + '%', width: (1 + 2 * bleed.x) * 100 + '%', height: (1 + 2 * bleed.y) * 100 + '%' });
  const renderCamera = new THREE.PerspectiveCamera(35, 1, .1, 60);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 60);
  const cameraBase = new THREE.Vector3(0, 4.05, 14.5), lookTarget = new THREE.Vector3(0, 3.55, 0);
  // Where the camera aims. On a phone the title floats over the sky, so the tree is framed below it.
  let lookY = 3.55, pxPerUnit = 40;
  camera.position.copy(cameraBase); camera.lookAt(lookTarget);
  const tree = new THREE.Group(); scene.add(tree);
  const body = new THREE.Group(); tree.add(body); // Grows during the opening; ornaments stay in `tree`.
  // Ornaments live on `surface`. On a phone the body and the surface are widened together (treeWiden) so the
  // tree reads as a broad tree rather than a slim cone; each ornament is scaled back so its art is never stretched.
  const surface = new THREE.Group(); tree.add(surface); let treeWiden = 1;
  const theme = THEMES.forest;

  // Light: one warm key that casts the shadows, a soft cool rim, and a studio environment for reflections.
  const hemi = new THREE.HemisphereLight(0xfff1df, 0x2a2430, .55); scene.add(hemi);
  const warm = new THREE.DirectionalLight(0xffe2bf, 2.1); warm.position.set(-3.2, 7.5, 6); warm.castShadow = true;
  warm.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048); Object.assign(warm.shadow.camera, { left: -4, right: 4, top: 8, bottom: -2.5, near: 1, far: 25 });
  warm.shadow.bias = -.0015; warm.shadow.normalBias = .02; warm.shadow.radius = 4; scene.add(warm);
  const rim = new THREE.DirectionalLight(theme.rim, 1.6); rim.position.set(4, 5, -4); scene.add(rim);
  const fill = new THREE.PointLight(0xffc98a, 3.2, 9, 2); fill.position.set(1.8, 2.4, 3.6); scene.add(fill);
  const bounce = new THREE.PointLight(0xffe7c8, .35, 4, 2); bounce.position.set(0, .7, 2.2); scene.add(bounce);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let environment = null;
  import(new URL('./vendor/three/addons/environments/RoomEnvironment.js', import.meta.url).href).then(({ RoomEnvironment }) => {
    if (!alive) return;
    const room = new RoomEnvironment(); environment = pmrem.fromScene(room, .04).texture; room.dispose?.();
    scene.environment = environment; scene.environmentIntensity = .24; requestRender();
  }).catch(() => {});

  // The tree: matcha cream tiers, piped whipped-cream borders and icing drips.
  const tierMaterial = new THREE.MeshPhysicalMaterial({ color: theme.tier, vertexColors: true, roughness: .66, sheen: .35, sheenColor: 0xf3f0d8, sheenRoughness: .7, clearcoat: .05 });
  const tiersMeshes = tiers.map(tier => {
    const mesh = new THREE.Mesh(makeTier(tier), tierMaterial); mesh.position.y = tier.y; mesh.castShadow = true; mesh.receiveShadow = true; body.add(mesh); return mesh;
  });
  const creamMaterial = new THREE.MeshPhysicalMaterial({ color: theme.cream, roughness: .45, sheen: .3, sheenColor: 0xffffff, clearcoat: .25, clearcoatRoughness: .4 });
  let seed = 17;
  const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const dummy = new THREE.Object3D();
  const beadsPerTier = tiers.map(tier => Math.round(tier.r * 2 * Math.PI / .115));
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), creamMaterial, beadsPerTier.reduce((a, b) => a + b, 0));
  const dripCounts = tiers.map(tier => Math.round(tier.r * 6));
  const drips = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.05, 1, 6, 12), creamMaterial, dripCounts.reduce((a, b) => a + b, 0));
  let beadIndex = 0, dripIndex = 0;
  tiers.forEach((tier, t) => {
    const rimRadius = tier.r * .955, rimY = tier.y - .02;
    for (let i = 0; i < beadsPerTier[t]; i++) {
      const a = i / beadsPerTier[t] * Math.PI * 2, size = .052 + random() * .01;
      dummy.position.set(Math.sin(a) * rimRadius, rimY + .01, Math.cos(a) * rimRadius); dummy.rotation.set(0, a, 0); dummy.scale.set(size * 1.15, size * .82, size); dummy.updateMatrix();
      beads.setMatrixAt(beadIndex++, dummy.matrix);
    }
    for (let i = 0; i < dripCounts[t]; i++) {
      const a = (i + random() * .6) / dripCounts[t] * Math.PI * 2, length = .02 + random() ** 2 * .1;
      dummy.position.set(Math.sin(a) * (rimRadius - .01), rimY - length / 2 - .01, Math.cos(a) * (rimRadius - .01)); dummy.rotation.set(0, a, 0); dummy.scale.set(1, length, 1); dummy.updateMatrix();
      drips.setMatrixAt(dripIndex++, dummy.matrix);
    }
  });
  beads.instanceMatrix.needsUpdate = true; drips.instanceMatrix.needsUpdate = true; beads.castShadow = drips.castShadow = true; body.add(beads, drips);
  // A swirl of cream at the very top, under the star.
  const swirl = new THREE.Group(); swirl.position.y = 6.18; body.add(swirl);
  [[.17, .055, 0], [.13, .05, .07], [.09, .045, .13], [.05, .04, .18]].forEach(([radius, tube, y]) => { const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 12, 28), creamMaterial); ring.rotation.x = Math.PI / 2; ring.position.y = y; swirl.add(ring); });
  // Sugar pearls in gold and white, and a few glossy berries.
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xe6c27c, metalness: 1, roughness: .22, clearcoat: .4 });
  const pearlWhite = new THREE.MeshPhysicalMaterial({ color: 0xfff8ee, metalness: 0, roughness: .2, clearcoat: 1, sheen: .5 });
  const berry = new THREE.MeshPhysicalMaterial({ color: 0xb3263a, roughness: .18, clearcoat: 1, clearcoatRoughness: .05 });
  const surfacePoint = (output, offset = .01) => {
    const tier = tiers[Math.floor(random() ** 1.3 * tiers.length)], t = .12 + random() * .72, a = (random() - .5) * Math.PI * 1.9;
    const r = tier.r * (1 - t) ** .79 + offset; output.set(Math.sin(a) * r, tier.y + t * tier.h, Math.cos(a) * r); return a;
  };
  const scatter = (geometry, mat, count, size, offset) => {
    const mesh = new THREE.InstancedMesh(geometry, mat, count);
    for (let i = 0; i < count; i++) { const a = surfacePoint(dummy.position, offset); dummy.rotation.set(0, a, 0); dummy.scale.setScalar(size * (.8 + random() * .45)); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); }
    mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; body.add(mesh); return mesh;
  };
  const ball = new THREE.SphereGeometry(1, 16, 12);
  const goldPearls = scatter(ball, gold, mobile ? 70 : 110, .024, .015);
  const whitePearls = scatter(ball, pearlWhite, mobile ? 40 : 60, .03, .02);
  const berries = scatter(ball, berry, 14, .065, .05);
  // Little macarons tucked into the cream.
  const shellGeometry = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), fillingGeometry = new THREE.CylinderGeometry(1, 1, 1, 24);
  const shellMaterial = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .55, sheen: .5, sheenColor: 0xffffff });
  const fillingMaterial = creamy(0xfff6ea);
  function macaronSet(count, place) {
    const top = new THREE.InstancedMesh(shellGeometry, shellMaterial, count), bottom = new THREE.InstancedMesh(shellGeometry, shellMaterial, count), middle = new THREE.InstancedMesh(fillingGeometry, fillingMaterial, count);
    const color = new THREE.Color(), parts = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const frame = place(i); color.set(MACARON_COLORS[i % MACARON_COLORS.length]);
      for (const [mesh, y, sx, sy, flip] of [[top, .02, 1, .62, false], [bottom, -.02, 1, .5, true], [middle, 0, .9, .045, false]]) {
        parts.position.set(0, y, 0); parts.rotation.set(flip ? Math.PI : 0, 0, 0); parts.scale.set(sx, sy, sx); parts.updateMatrix();
        mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(frame, parts.matrix)); if (mesh !== middle) mesh.setColorAt(i, color);
      }
    }
    for (const mesh of [top, bottom, middle]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; mesh.castShadow = true; }
    return [top, bottom, middle];
  }
  const treeMacarons = macaronSet(mobile ? 10 : 14, () => {
    const a = surfacePoint(dummy.position, .06); dummy.rotation.set(Math.PI / 2 - .35, a, 0, 'YXZ'); dummy.scale.setScalar(.085); dummy.updateMatrix(); return dummy.matrix.clone();
  });
  body.add(...treeMacarons);

  // Chocolate-stick trunk in a gold-rimmed porcelain pot.
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.14, .18, 1.3, 20), new THREE.MeshPhysicalMaterial({ color: 0x4a2b1d, roughness: .35, clearcoat: .6 })); trunk.position.y = .95; body.add(trunk);
  const porcelain = new THREE.MeshPhysicalMaterial({ color: 0xfbf7f0, roughness: .14, clearcoat: 1, clearcoatRoughness: .05 });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(.46, .34, .5, 48), porcelain); pot.position.y = .42; pot.castShadow = true; pot.receiveShadow = true; tree.add(pot);
  const potRim = new THREE.Mesh(new THREE.TorusGeometry(.46, .028, 10, 64), gold); potRim.rotation.x = Math.PI / 2; potRim.position.y = .67; tree.add(potRim);
  const potBand = new THREE.Mesh(new THREE.TorusGeometry(.4, .012, 8, 64), gold); potBand.rotation.x = Math.PI / 2; potBand.position.y = .3; tree.add(potBand);

  // Fairy lights on a fine gold wire.
  const glow = glowTexture(), spark = sparkTexture(), bokeh = bokehTexture(), ring = ringTexture(), meteorMap = meteorTexture(), blob = shadowTexture();
  const glowMaterial = new THREE.PointsMaterial({ map: glow, color: 0xffffff, vertexColors: true, size: .36 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .7 });
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, depthWrite: false });
  const bulbCount = 140, points = [];
  for (let i = 0; i < 460; i++) {
    const t = i / 459, y = 1.0 + t * 5.15, a = t * Math.PI * 2 * 4.5 + .5;
    const r = radiusAt(y) + .07; points.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
  }
  const garland = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 459, .006, 5, false), gold); body.add(garland);
  const garlandIndices = garland.geometry.index.count;
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.026, 8, 6), bulbMaterial, bulbCount);
  const glowPositions = new Float32Array(bulbCount * 3), glowColors = new Float32Array(bulbCount * 3);
  const bulbBase = [], bulbColor = new THREE.Color(), partyColor = new THREE.Color();
  for (let i = 0; i < bulbCount; i++) {
    const p = points[Math.floor(i / (bulbCount - 1) * (points.length - 1))];
    dummy.position.copy(p); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bulbs.setMatrixAt(i, dummy.matrix);
    glowPositions.set([p.x, p.y, p.z], i * 3);
    bulbBase.push(new THREE.Color(BULB_COLORS[(i * 3 + (i % 2)) % BULB_COLORS.length])); bulbs.setColorAt(i, bulbBase[i]);
  }
  const glowGeometry = new THREE.BufferGeometry(); glowGeometry.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
  glowGeometry.setAttribute('color', new THREE.BufferAttribute(glowColors, 3).setUsage(THREE.DynamicDrawUsage));
  const glowGroup = new THREE.Points(glowGeometry, glowMaterial); body.add(glowGroup);
  bulbs.instanceMatrix.needsUpdate = true; body.add(bulbs);

  // A polished gold star: the one hero light of the scene.
  const starGroup = new THREE.Group(); starGroup.position.set(0, 6.66, 0); tree.add(starGroup);
  const topperMaterial = new THREE.MeshPhysicalMaterial({ color: 0xf2cf86, metalness: 1, roughness: .18, emissive: 0xffb45a, emissiveIntensity: .3, clearcoat: .6 });
  const starGeometry = new THREE.ExtrudeGeometry(starShape(.4), { depth: .1, bevelEnabled: true, bevelSegments: 4, steps: 1, bevelSize: .05, bevelThickness: .05 }); starGeometry.center();
  const topper = new THREE.Mesh(starGeometry, topperMaterial); topper.castShadow = true; starGroup.add(topper);
  const additive = (map, color, opacity) => new THREE.SpriteMaterial({ map, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity });
  const starGlow = new THREE.Sprite(additive(glow, theme.glow, .32)); starGlow.position.z = -.15; starGlow.scale.setScalar(1.7); starGroup.add(starGlow);
  const shock = new THREE.Sprite(additive(ring, 0xfff0c8, 0)); shock.visible = false; starGroup.add(shock);
  const starLight = new THREE.PointLight(0xffd792, 3, 4.5); starLight.position.set(0, -.15, .6); starGroup.add(starLight);
  const halo = new THREE.Sprite(additive(glow, 0xffd9a0, .06)); halo.position.set(0, 3.9, -2.4); halo.scale.set(6.5, 7.5, 1); scene.add(halo);

  // Powdered-sugar snow on the ground, with a warm pool of light under the tree.
  const groundMaterial = new THREE.MeshPhysicalMaterial({ color: theme.ground, roughness: .95, sheen: .2, sheenColor: 0xffffff });
  const ground = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 24), groundMaterial); ground.scale.set(2.95, .14, 2.05); ground.position.y = .08; ground.receiveShadow = true; scene.add(ground);
  const warmPool = new THREE.Sprite(additive(glow, 0xffc77a, .08)); warmPool.position.set(0, .26, .5); warmPool.scale.set(6, 1.4, 1); scene.add(warmPool);
  // Out-of-focus fairy lights far behind: depth without clutter.
  const distantLights = new THREE.Group(); scene.add(distantLights);
  for (let i = 0; i < 10; i++) {
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: i % 3 ? glow : bokeh, color: [0xffcf8a, 0xffb98c, 0xf6dcb4, 0xe7b6c4][i % 4], opacity: .025 + random() * .035, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    haze.userData.opacity = haze.material.opacity; haze.userData.phase = random() * 6.28; haze.userData.y = .8 + random() * 6.4;
    const side = i % 2 ? 1 : -1; haze.position.set(side * (2.2 + random() * 3), haze.userData.y, -4.5 - random() * 2.5); haze.scale.setScalar(.4 + random() * .7); distantLights.add(haze);
  }
  // Dessert props: a cup of cocoa, a stack of macarons, a cream gift box.
  const props = new THREE.Group(); scene.add(props);
  const mug = new THREE.Group(); mug.position.set(-.98, groundY(-.98, 1.12), 1.12); mug.rotation.y = .5; props.add(mug);
  const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(.19, .16, .3, 40, 1, true), new THREE.MeshPhysicalMaterial({ color: 0x9a3b44, roughness: .2, clearcoat: 1, side: THREE.DoubleSide })); mugBody.position.y = .15; mugBody.castShadow = true; mug.add(mugBody);
  const mugBottom = new THREE.Mesh(new THREE.CircleGeometry(.16, 32), mugBody.material); mugBottom.rotation.x = -Math.PI / 2; mugBottom.position.y = .002; mug.add(mugBottom);
  const cocoa = new THREE.Mesh(new THREE.CircleGeometry(.18, 32), new THREE.MeshPhysicalMaterial({ color: 0x5a3322, roughness: .3, clearcoat: .8 })); cocoa.rotation.x = -Math.PI / 2; cocoa.position.y = .26; mug.add(cocoa);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(.08, .022, 10, 24), mugBody.material); handle.position.set(.2, .15, 0); mug.add(handle);
  for (const [x, z, r] of [[-.05, .03, .05], [.06, -.04, .045], [.02, .08, .04]]) { const marshmallow = new THREE.Mesh(new THREE.BoxGeometry(r * 1.6, r, r * 1.6), creamy(0xfffaf3)); marshmallow.position.set(x, .28, z); marshmallow.rotation.set(random(), random(), random()); mug.add(marshmallow); }
  const stack = macaronSet(3, i => { dummy.position.set(-1.88, groundY(-1.88, -.02) + .06 + i * .085, -.02); dummy.rotation.set(0, i * .7, (i - 1) * .06); dummy.scale.setScalar(.14); dummy.updateMatrix(); return dummy.matrix.clone(); });
  props.add(...stack);
  const gift = new THREE.Group(); gift.position.set(1.5, groundY(1.5, -.32), -.32); gift.rotation.y = -.35; props.add(gift);
  const boxMaterial = new THREE.MeshPhysicalMaterial({ color: 0xf3e6d2, roughness: .45, sheen: .5 }), ribbon = new THREE.MeshPhysicalMaterial({ color: 0xb8474f, roughness: .3, sheen: 1, sheenColor: 0xffb3b8 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(.6, .5, .5), boxMaterial); box.position.y = .25; box.castShadow = true; box.receiveShadow = true; gift.add(box);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(.64, .08, .54), boxMaterial); lid.position.y = .52; lid.castShadow = true; gift.add(lid);
  for (const [w, d] of [[.1, .55], [.65, .1]]) { const band = new THREE.Mesh(new THREE.BoxGeometry(w, .58, d), ribbon); band.position.y = .28; gift.add(band); }

  // GPU particles: a little drifting sugar dust, and glints in the snow.
  const dustCount = mobile ? 140 : 220, dustSeeds = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) dustSeeds.set([random(), random(), random()], i * 3);
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dustCount * 3), 3));
  dustGeometry.setAttribute('seed', new THREE.BufferAttribute(dustSeeds, 3));
  const fxUniforms = { uTime: { value: 0 }, uIntro: { value: 0 }, uParty: { value: 0 }, uSpeed: { value: 1 }, uScale: { value: 300 }, uLight: { value: 1 }, uMap: { value: spark } };
  const pointFragment = `uniform sampler2D uMap; varying float vAlpha; varying vec3 vColor;
    void main() { vec4 tex = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vColor * tex.rgb * vAlpha, tex.a * vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`;
  const dust = new THREE.Points(dustGeometry, new THREE.ShaderMaterial({
    uniforms: fxUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 seed; uniform float uTime, uIntro, uParty, uSpeed, uScale, uLight; varying float vAlpha; varying vec3 vColor;
      void main() {
        float h = fract(seed.x + uTime * (.012 + seed.z * .016) * uSpeed);
        float y = .5 + h * 7.;
        float r = mix(3.1, .9, h) + (seed.y - .5) * 1.4;
        float a = seed.y * 6.2831 + uTime * (.1 + seed.z * .1) * uSpeed + h * 4.;
        vec4 mv = modelViewMatrix * vec4(sin(a) * r, y, cos(a) * r - .3, 1.);
        gl_Position = projectionMatrix * mv;
        float twinkle = .6 + .4 * sin(uTime * 3. + seed.x * 60.);
        gl_PointSize = (.03 + seed.z * .04) * twinkle * uScale / -mv.z;
        vAlpha = smoothstep(0., .12, h) * (1. - smoothstep(.75, 1., h)) * uIntro * (.35 + .65 * uLight) * .7;
        vColor = mix(vec3(1., .84, .6), vec3(1., .97, .9), seed.z) * 1.3;
        vColor = mix(vColor, (.55 + .45 * cos(6.2831 * (seed.x + uTime * .35 + vec3(0., .33, .67)))) * 2., uParty);
      }`,
    fragmentShader: pointFragment,
  }));
  dust.frustumCulled = false; scene.add(dust);
  const glitterCount = mobile ? 120 : 200, glitterPositions = new Float32Array(glitterCount * 3), glitterSeeds = new Float32Array(glitterCount * 3);
  for (let i = 0; i < glitterCount; i++) {
    const a = random() * Math.PI * 2, d = Math.sqrt(random()) * .97, x = Math.sin(a) * d * 2.95, z = Math.cos(a) * d * 2.05;
    glitterPositions.set([x, groundY(x, z) + .012, z], i * 3); glitterSeeds.set([random(), .5 + random() * 1.2, random()], i * 3);
  }
  const glitterGeometry = new THREE.BufferGeometry();
  glitterGeometry.setAttribute('position', new THREE.BufferAttribute(glitterPositions, 3)); glitterGeometry.setAttribute('seed', new THREE.BufferAttribute(glitterSeeds, 3));
  const glitter = new THREE.Points(glitterGeometry, new THREE.ShaderMaterial({
    uniforms: fxUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 seed; uniform float uTime, uIntro, uScale; varying float vAlpha; varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
        float flash = pow(max(0., sin(uTime * seed.y * 1.4 + seed.x * 50.)), 18.);
        gl_PointSize = (.04 + seed.z * .04) * (.3 + flash) * uScale / -mv.z;
        vAlpha = (.08 + flash) * uIntro; vColor = vec3(1., .95, .85) * 1.6;
      }`,
    fragmentShader: pointFragment,
  }));
  glitter.frustumCulled = false; scene.add(glitter);
  const pointScale = 1 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const sparks = particlePool(160, .12 * pointScale, spark), flakes = particlePool(180, .08 * pointScale, spark);
  scene.add(sparks.points, flakes.points);

  const meteors = Array.from({ length: 6 }, () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, .06), new THREE.MeshBasicMaterial({ map: meteorMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    mesh.visible = false; mesh.userData = { life: 0, velocity: new THREE.Vector3() }; scene.add(mesh); return mesh;
  });

  // Original milk-dessert friends: the foam penguin slides past now and then, the pudding reindeer pops
  // out of the snow, and the milk-tea cloud floats near the top.
  const penguin = makePenguin(), pudding = makePudding(), cloud = makeCloud();
  for (const creature of [penguin, pudding]) {
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(.3, 24), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; scene.add(shadow); creature.shadow = shadow;
  }
  scene.add(penguin.group, pudding.group, cloud.group);
  penguin.group.scale.setScalar(.95); pudding.group.scale.setScalar(.95); penguin.group.visible = false;
  const penguinState = { active: false, t: 0, dir: 1, next: 7, jump: 0, jumpVelocity: 0, spin: 0 };
  // Pop-up spots in the open snow, clear of the props and standees.
  const puddingSpots = [[.25, 1.6], [-1.5, 1.3], [1.7, 1.25]];
  const puddingState = { phase: 'hidden', time: 0, wait: 6, spot: 0, wobble: 0, hits: 0, rise: 0 };
  const cloudState = { sneeze: 14, squash: 0, enter: 0 };
  const isChristmas = (() => { const d = new Date(); return d.getMonth() === 11 && (d.getDate() === 24 || d.getDate() === 25); })();
  if (isChristmas) {
    const hat = new THREE.Group(); hat.position.set(.12, .3, 0); hat.rotation.z = -.35; cloud.rig.add(hat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(.12, .24, 20), material(0xd2343f)); cone.position.y = .12; hat.add(cone);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(.11, .035, 8, 20), creamy(0xffffff)); brim.rotation.x = Math.PI / 2; hat.add(brim);
    const bobble = new THREE.Mesh(new THREE.SphereGeometry(.045, 12, 8), creamy(0xffffff)); bobble.position.y = .26; hat.add(bobble);
  }

  const textureLoader = new THREE.TextureLoader(), textures = new Map(), objects = new Map();
  const surfacePicker = createTreeSurfacePicker(camera, surface), projected = new THREE.Vector3();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let buttons = new Map(), anchors = new Map(), turn = 0, targetTurn = 0, turnTau = MOTION.follow, lightsOn = true;
  let alive = true, contextLost = false, visible = true, width = 0, height = 0, animationFrame = 0;
  let dirty = true, projectionDirty = true, threadsDirty = true, hasSynced = false, sceneRevealed = false;
  let previous = 0, lastRenderTime = 0, pendingTextures = 0, lightAmount = 1;
  let themeName = 'forest', appearanceName = 'dark';
  let clock = 0, introStart = -1, introDone = false, flashed = false, flash = 0;
  let starAngle = 0, partyUntil = 0, partyAmount = 0, meteorUntil = 0, nextMeteor = 9, shake = 0, starSpin = 0, shadowTick = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const appearance = { ...APPEARANCES.dark };
  const colorTargets = [
    [tierMaterial.color, new THREE.Color(theme.tier)], [creamMaterial.color, new THREE.Color(theme.cream)],
    [rim.color, new THREE.Color(theme.rim)], [groundMaterial.color, new THREE.Color(theme.ground)],
    [starGlow.material.color, new THREE.Color(theme.glow)],
  ];
  const revealAnimations = new Set();

  function loadTexture(url, onLoad, onError) {
    pendingTextures++;
    const texture = textureLoader.load(url, loaded => { pendingTextures--; loaded.userData.ready = true; onLoad?.(loaded); if (alive) requestRender(); else loaded.dispose(); },
      undefined, () => { pendingTextures--; texture.userData.failed = true; onError?.(texture); if (alive) requestRender(); });
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.userData.ready = false; return texture;
  }
  // Standees: the owner's own artwork cut out to its outline, casting a shadow in its own shape.
  const standees = {};
  for (const [name, spec] of Object.entries(STANDEES)) {
    const root = new THREE.Group(), pivot = new THREE.Group(), leanGroup = new THREE.Group();
    root.position.set(spec.x, (spec.base ?? 0) + groundY(spec.x, spec.z) - .01, spec.z); root.rotation.y = spec.yaw;
    scene.add(root); root.add(pivot); pivot.add(leanGroup);
    const standee = standees[name] = { name, spec, root, pivot, leanGroup, art: null, hop: 0, hopVelocity: 0, spin: 0, spinTarget: 0, wobble: 0, leanAmount: 0, leanTarget: 0, hide: 0, hideTarget: 0, swap: null, ready: false };
    const artMaterial = new THREE.MeshStandardMaterial({ alphaTest: .5, roughness: .55, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: .1 });
    const build = texture => {
      const aspect = texture.image.width / texture.image.height, h = spec.height, w = h * aspect;
      artMaterial.map = artMaterial.emissiveMap = texture; artMaterial.needsUpdate = true;
      const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), artMaterial); art.position.set(0, h / 2 - .01, 0); art.castShadow = true;
      art.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texture, alphaTest: .5 });
      leanGroup.add(art); standee.art = art; standee.ready = true; standee.size = { w, h };
      renderer.shadowMap.needsUpdate = true;
    };
    standee.texture = loadTexture(BASE_PATH + spec.image, build); standee.artMaterial = artMaterial;
  }
  // Swap the printed artwork on 奶蛙's standee halfway through a spin, when it is edge-on.
  const poseTextures = {};
  for (const pose of NAIWA_POSES) poseTextures[pose] = pose === 'east' ? standees.naiwa.texture : textureLoader.load(BASE_PATH + `assets/ui/christmas/${pose}.webp`, texture => { texture.userData.ready = true; });
  for (const texture of Object.values(poseTextures)) texture.colorSpace = THREE.SRGBColorSpace;
  let naiwaPose = 0;

  // All hanging threads share one draw call, including their individual fade opacity.
  let threadCapacity = 32;
  const threadGeometry = new THREE.BufferGeometry();
  const threadMaterial = new THREE.LineBasicMaterial({ color: 0xd9c189, vertexColors: true, transparent: true, opacity: .8, depthWrite: false });
  const threads = new THREE.LineSegments(threadGeometry, threadMaterial); threads.frustumCulled = false; surface.add(threads);
  function allocateThreads() {
    while (threadCapacity < objects.size) threadCapacity *= 2;
    threadGeometry.dispose();
    threadGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(threadCapacity * 6), 3).setUsage(THREE.DynamicDrawUsage));
    threadGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(threadCapacity * 8), 4).setUsage(THREE.DynamicDrawUsage));
    threadsDirty = true;
  }
  allocateThreads();

  // Glow post-processing loads lazily; until then (or on slow devices) the scene renders directly.
  let composer = null, bloomPass = null;
  let quality = forcedQuality === 'low' ? 0 : forcedQuality === 'high' ? 2 : mobile ? 1 : 2;
  const perf = { sum: 0, count: 0 };
  const addon = name => import(new URL('./vendor/three/addons/' + name, import.meta.url).href);
  Promise.all(['postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/UnrealBloomPass.js', 'postprocessing/OutputPass.js'].map(addon))
    .then(([{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }]) => {
      if (!alive) return;
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, renderCamera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), .5, .3, 1.05); composer.addPass(bloomPass);
      // Glow adds light but never opacity, so it stays additive over the page behind the transparent canvas.
      Object.assign(bloomPass.blendMaterial, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      composer.addPass(new OutputPass());
      sizeComposer(); requestRender();
    }).catch(error => { console.warn('辉光效果暂不可用', error?.message); });
  function pixelRatio() {
    const cap = quality === 2 ? (width <= 430 ? 1.5 : 1.8) : quality === 1 ? 1.25 : 1;
    return Math.min(devicePixelRatio || 1, cap);
  }
  const canvasSize = () => [Math.round(width * (1 + 2 * bleed.x)), Math.round(height * (1 + 2 * bleed.y))];
  function sizeComposer() {
    if (!composer || !width || !height) return;
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(...canvasSize());
  }
  function lowerQuality() {
    if (quality === 0 || forcedQuality) return;
    quality--; renderer.setPixelRatio(pixelRatio()); renderer.setSize(...canvasSize(), false); sizeComposer();
    if (quality === 0) dustGeometry.setDrawRange(0, Math.floor(dustCount * .5));
    stage.dataset.quality = String(quality);
  }

  const intervals = [], costs = [];
  let renderedFrames = 0, lastStatsTime = 0;
  const percentile = (values, quantile) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return Number(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * quantile))].toFixed(2));
  };
  function publishStats(mode) {
    renderer.domElement.dataset.renderStats = JSON.stringify({
      frames: renderedFrames, windowFrames: costs.length,
      intervalP50Ms: percentile(intervals, .5), intervalP95Ms: percentile(intervals, .95),
      over33msRatio: intervals.length ? Number((intervals.filter(ms => ms > 33).length / intervals.length).toFixed(4)) : 0,
      cpuP50Ms: percentile(costs, .5), cpuP95Ms: percentile(costs, .95),
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(), quality, bloom: Boolean(composer && quality > 0), mode,
    });
  }
  const canRender = () => alive && !contextLost && !document.hidden && visible && width > 0 && height > 0;
  const ambient = () => !motion.matches;
  function queueFrame() { if (canRender() && !animationFrame) animationFrame = requestAnimationFrame(frame); }
  function requestRender(project = false) { dirty = true; projectionDirty ||= project; queueFrame(); }
  function stopFrame(mode) {
    cancelAnimationFrame(animationFrame); animationFrame = 0; previous = 0; lastRenderTime = 0;
    publishStats(mode);
  }

  function fallbackTexture() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 96;
    const context = canvas.getContext('2d'), gradient = context.createRadialGradient(33, 29, 3, 48, 50, 39);
    gradient.addColorStop(0, '#fff8df'); gradient.addColorStop(.4, '#e8c883'); gradient.addColorStop(1, '#b48a4d');
    context.fillStyle = gradient; context.beginPath(); context.arc(48, 52, 37, 0, Math.PI * 2); context.fill();
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.userData.ready = true;
    return texture;
  }
  function getTexture(type, color) {
    let url = TYPES[type]?.image;
    const key = url || `${type}:${color}`;
    if (textures.has(key)) return textures.get(key);
    if (!url) {
      const svg = ornamentArt(type, color).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" ');
      url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }
    // If a picture fails to load, its ornaments switch to a plain gold bauble instead of staying invisible.
    const texture = loadTexture(url, () => { for (const entry of objects.values()) if (entry.texture === texture) fitArt(entry); }, failed => {
      const fallback = fallbackTexture(); textures.set(key, fallback);
      for (const entry of objects.values()) if (entry.texture === failed) { entry.texture = fallback; entry.art.material.map = entry.art.material.emissiveMap = fallback; entry.art.material.needsUpdate = true; fitArt(entry); }
    });
    texture.userData.key = key; textures.set(key, texture);
    return texture;
  }

  // Ornaments are cut-out charms: the artwork itself on a gold jump ring (no clear border around it),
  // and a small paper tag when the charm carries a message.
  const artGeometry = new THREE.PlaneGeometry(1, 1), ringGeometry = new THREE.TorusGeometry(.036, .008, 8, 20);
  // A wish carries a small envelope with a wax seal; a decoration has none. That is the whole visual rule.
  const envelopeGeometry = new THREE.BoxGeometry(.25, .17, .01);
  const envelopeFace = seal => canvasTexture(256, (context, w, h) => {
    context.fillStyle = '#fbf3e4'; context.fillRect(0, 0, w, h);
    context.fillStyle = '#efe1c8'; context.beginPath(); context.moveTo(0, 0); context.lineTo(w, 0); context.lineTo(w / 2, h * .58); context.closePath(); context.fill();
    context.strokeStyle = '#c7ab83'; context.lineWidth = 5; context.beginPath(); context.moveTo(4, 4); context.lineTo(w / 2, h * .58); context.lineTo(w - 4, 4); context.stroke();
    context.lineWidth = 3; context.globalAlpha = .55; context.beginPath(); context.moveTo(4, h - 4); context.lineTo(w * .4, h * .5); context.moveTo(w - 4, h - 4); context.lineTo(w * .6, h * .5); context.stroke(); context.globalAlpha = 1;
    context.strokeStyle = '#d9c2a0'; context.lineWidth = 6; context.strokeRect(3, 3, w - 6, h - 6);
    const x = w / 2, y = h * .56, r = 30;
    context.fillStyle = seal[0]; context.beginPath(); context.arc(x, y, r, 0, Math.PI * 2); context.fill();
    context.fillStyle = seal[1]; context.beginPath(); context.moveTo(x, y + 12); context.bezierCurveTo(x - 22, y - 2, x - 10, y - 20, x, y - 8); context.bezierCurveTo(x + 10, y - 20, x + 22, y - 2, x, y + 12); context.fill();
    context.strokeStyle = 'rgba(255,255,255,.35)'; context.lineWidth = 3; context.beginPath(); context.arc(x, y, r - 4, Math.PI * 1.1, Math.PI * 1.6); context.stroke();
  }, 174);
  const paperMaterial = new THREE.MeshStandardMaterial({ color: 0xfbf3e4, roughness: .8 });
  const letterFace = new THREE.MeshStandardMaterial({ map: envelopeFace(['#b02a36', '#e3707a']), roughness: .75 });
  const welcomeFace = new THREE.MeshStandardMaterial({ map: envelopeFace(['#c9993f', '#f4d58c']), roughness: .6, metalness: .1 });
  const letterMaterials = [paperMaterial, paperMaterial, paperMaterial, paperMaterial, letterFace, paperMaterial];
  const welcomeMaterials = [paperMaterial, paperMaterial, paperMaterial, paperMaterial, welcomeFace, paperMaterial];
  const CHARM = .27;
  function fitArt(entry) {
    const image = entry.texture.image, aspect = image?.width && image?.height ? image.width / image.height : 1;
    const box = CHARM * 1.9, maxHeight = aspect < .78 ? box * 1.25 : box;
    const height = Math.min(box / aspect, maxHeight), width = height * aspect; entry.art.scale.set(width, height, 1);
    entry.top = height / 2 + .02;
    entry.ring.position.y = entry.top; entry.tag.position.set(width * .3, -height * .34, .03);
    entry.charm.position.y = -entry.top; entry.swing.position.y = entry.top;
    threadsDirty = true;
  }
  function makeCharm(item) {
    const group = new THREE.Group(), holder = new THREE.Group(), swing = new THREE.Group(), charm = new THREE.Group();
    group.add(holder); holder.add(swing); swing.add(charm); surface.add(group); group.scale.set(1 / treeWiden, 1, 1 / treeWiden);
    const texture = getTexture(item.type, item.color);
    const art = new THREE.Mesh(artGeometry, new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: .12, transparent: true, alphaTest: .45, roughness: .5, side: THREE.DoubleSide }));
    const jumpRing = new THREE.Mesh(ringGeometry, gold); jumpRing.rotation.y = Math.PI / 2;
    const tag = new THREE.Group(), card = new THREE.Mesh(envelopeGeometry, item.welcome ? welcomeMaterials : letterMaterials); card.castShadow = true;
    tag.add(card); tag.rotation.z = .16; tag.scale.setScalar((item.welcome ? 1.15 : 1) * envelopeBoost); tag.visible = Boolean(item.message);
    charm.add(art, jumpRing, tag);
    return { group, holder, swing, charm, art, ring: jumpRing, tag, texture, top: CHARM };
  }
  // On a phone the tree is small in the hand, so decorations are drawn larger and envelopes larger still:
  // where the letters are should be readable at a glance. The saved size of each item never changes.
  let charmBoost = 1, envelopeBoost = 1, phoneLayout = false;
  function setPhoneScale(phone) {
    phoneLayout = phone;
    const charm = phone ? 1.7 : 1, envelope = phone ? 1.35 : 1, wide = phone ? 1.15 : 1;
    if (charm === charmBoost && envelope === envelopeBoost && wide === treeWiden) return;
    charmBoost = charm; envelopeBoost = envelope; treeWiden = wide;
    surface.scale.set(treeWiden, 1, treeWiden);
    for (const [name, standee] of Object.entries(standees)) {
      const spec = standee.spec, spot = phone ? PHONE_SPOTS[name] : null, x = spot?.x ?? spec.x, z = spot?.z ?? spec.z;
      const base = spot && 'base' in spot ? spot.base : spec.base ?? 0;
      standee.root.position.set(x, base + groundY(x, z) - .01, z); standee.size3d = spot?.scale ?? 1;
      if (introDone) standee.root.scale.setScalar(standee.size3d);
    }
    if (introDone) { body.scale.x = treeWiden; body.scale.z = treeWiden; }
    for (const entry of objects.values()) { entry.group.scale.set(1 / treeWiden, 1, 1 / treeWiden); entry.tag.scale.setScalar((entry.item?.welcome ? 1.15 : 1) * envelopeBoost); applyEntry(entry); }
    threadsDirty = true; projectionDirty = true; renderer.shadowMap.needsUpdate = true;
  }
  function applyEntry(entry) {
    const s = entry.scale.x * entry.pop * charmBoost;
    entry.holder.scale.setScalar(Math.max(.0001, s));
    entry.swing.rotation.z = entry.rotation + entry.sway;
    entry.swing.rotation.y = entry.twist;
  }
  function targetEntry(entry, immediate = false) {
    const item = { ...entry.item, ...entry.previewPatch };
    positionOf(item, entry.targetPosition);
    entry.targetScale.setScalar(item.size);
    entry.targetRotation = -item.rotation * Math.PI / 180;
    // Face outward from the cream, mostly toward the viewer.
    entry.holder.rotation.y = Math.atan2(entry.targetPosition.x, entry.targetPosition.z) * .55;
    entry.holder.position.set(Math.sin(entry.holder.rotation.y) * .1, 0, Math.cos(entry.holder.rotation.y) * .1);
    if (immediate || motion.matches) {
      entry.group.position.copy(entry.targetPosition); entry.scale.copy(entry.targetScale);
      entry.rotation = entry.targetRotation; applyEntry(entry);
    }
    projectionDirty = true; threadsDirty = true;
  }
  function setEntryOpacity(entry, value) {
    entry.opacity = value; entry.art.material.opacity = value;
    entry.ring.visible = value > .05; entry.tag.visible = value > .05 && Boolean(entry.item?.message);
  }
  function removeEntry(id, entry) {
    tree.remove(entry.group); entry.art.material.dispose(); objects.delete(id);
    threadsDirty = true; projectionDirty = true;
  }
  function sync(items) {
    if (!alive) return;
    buttons = new Map([...stage.querySelectorAll('[data-ornament-id]')].map(el => [el.dataset.ornamentId, el]));
    const ids = new Set(items.map(item => item.id));
    for (const [id, entry] of objects) if (!ids.has(id)) {
      entry.removing = true; entry.targetOpacity = 0;
      if (motion.matches || !sceneRevealed) removeEntry(id, entry);
    }
    for (const item of items) {
      let entry = objects.get(item.id);
      const isNew = !entry;
      if (!entry) {
        const growIn = sceneRevealed && !motion.matches;
        entry = { ...makeCharm(item), targetPosition: new THREE.Vector3(), targetScale: new THREE.Vector3(), targetRotation: 0, scale: new THREE.Vector3(1, 1, 1), rotation: 0,
          sway: 0, twist: 0, kick: 0, phase: hash(item.id) * 6.28, pop: growIn ? 0 : 1, popStart: growIn ? clock : -1,
          opacity: 1, targetOpacity: 1, previewPatch: {}, removing: false, item };
        setEntryOpacity(entry, growIn ? 0 : 1);
        objects.set(item.id, entry);
        if (entry.texture.userData.ready) fitArt(entry);
        if (growIn && introDone) burstAt(entry, 16);
      } else if (entry.item.type !== item.type || entry.item.color !== item.color) {
        entry.texture = getTexture(item.type, item.color); entry.art.material.map = entry.art.material.emissiveMap = entry.texture; entry.art.material.needsUpdate = true;
        if (entry.texture.userData.ready) fitArt(entry);
      }
      for (const property of Object.keys(entry.previewPatch)) {
        if (Math.abs(item[property] - entry.previewPatch[property]) < .0001) delete entry.previewPatch[property];
      }
      entry.item = { ...item }; entry.removing = false; entry.targetOpacity = 1; entry.tag.visible = Boolean(item.message) && entry.opacity > .05;
      targetEntry(entry, isNew || !sceneRevealed);
      const button = buttons.get(item.id); if (button) button.classList.add('ornament-3d');
    }
    if (objects.size > threadCapacity) allocateThreads();
    hasSynced = true; requestRender(true);
  }
  // Dragging follows the finger exactly; a tap-to-move or arrow key glides the ornament to its new spot.
  function preview(id, patch, { immediate = true } = {}) {
    const entry = objects.get(id); if (!alive || !entry || entry.removing) return false;
    if (patch == null) entry.previewPatch = {};
    else for (const property of ['x', 'y', 'size', 'rotation']) {
      if (Number.isFinite(patch[property])) entry.previewPatch[property] = patch[property];
    }
    targetEntry(entry, patch != null && immediate);
    updateProjection(); requestRender(); return true;
  }
  const anchorPoint = new THREE.Vector3();
  // The invisible hit buttons follow their 3D ornaments with a compositor-friendly translate, written only when
  // they actually move by half a pixel. Wishes stack above decorations, so an envelope can always be opened.
  const placed = new WeakMap(), worldPoint = new THREE.Vector3(), treeCentre = new THREE.Vector3();
  // Name tags hang under wishes, like the paper tag on a present. Where two would overlap, the one nearer the
  // viewer keeps its tag and the other goes without, so a full tree never turns into a pile of labels.
  function placeLabels(labels) {
    labels.sort((a, b) => a.z - b.z); const kept = [];
    for (const item of labels) {
      const { label, button } = item; let width = Number(label.dataset.w);
      if (!width) { width = label.offsetWidth || 48; label.dataset.w = String(width); }
      const top = item.y + item.drop, box = { l: item.x - width / 2 - 3, r: item.x + width / 2 + 3, t: top - 2, b: top + 24 };
      const show = !item.back && sceneRevealed && !kept.some(o => o.l < box.r && box.l < o.r && o.t < box.b && box.t < o.b);
      if (show) kept.push(box);
      const drop = Math.round(item.drop) + 'px';
      if (button.style.getPropertyValue('--label-drop') !== drop) button.style.setProperty('--label-drop', drop);
      if (label.dataset.shown !== String(show)) label.dataset.shown = String(show);
    }
  }
  function updateProjection() {
    tree.updateMatrixWorld(true); camera.updateMatrixWorld(); tree.getWorldPosition(treeCentre);
    const camX = camera.position.x - treeCentre.x, camZ = camera.position.z - treeCentre.z, camLength = Math.hypot(camX, camZ) || 1;
    const labels = [];
    for (const [id, entry] of objects) {
      const button = buttons.get(id); if (!button) continue;
      const last = placed.get(button), wishBoost = entry.item.message ? 20000 : 0;
      if (!sceneRevealed) {
        const left = (entry.previewPatch.x ?? entry.item.x) + '%', top = (entry.previewPatch.y ?? entry.item.y) + '%';
        if (button.style.left !== left) button.style.left = left;
        if (button.style.top !== top) button.style.top = top;
        if (last) { button.style.translate = ''; placed.delete(button); }
        button.style.zIndex = String(wishBoost ? 2 : 1);
        if (button.dataset.facing) delete button.dataset.facing;
        continue;
      }
      // Decorations turned round to the far side of the tree are hidden by it, so they stop taking taps.
      entry.group.getWorldPosition(worldPoint);
      const offX = worldPoint.x - treeCentre.x, offZ = worldPoint.z - treeCentre.z, offLength = Math.hypot(offX, offZ);
      const facing = offLength > .25 && (offX * camX + offZ * camZ) / (offLength * camLength) < -.1 ? 'back' : 'front';
      if (button.dataset.facing !== facing) button.dataset.facing = facing;
      projected.copy(worldPoint).project(camera);
      const x = (projected.x * .5 + .5) * width, y = (-projected.y * .5 + .5) * height, zIndex = String(Math.round((1 - projected.z) * 10000) + wishBoost);
      if (!last) { button.style.left = '0'; button.style.top = '0'; }
      if (!last || Math.abs(last.x - x) > .5 || Math.abs(last.y - y) > .5) { button.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`; placed.set(button, { x, y }); }
      if (button.style.zIndex !== zIndex) button.style.zIndex = zIndex;
      const label = button.querySelector('.ornament-name');
      if (label) labels.push({ label, button, x, y, z: projected.z, back: facing === 'back', drop: (entry.top + .04) * entry.scale.x * charmBoost * pxPerUnit });
    }
    placeLabels(labels);
    updateAnchors();
    projectionDirty = false;
  }
  // Keyboard-reachable buttons follow the characters they stand for: the standees, and the star, cloud, pudding
  // and penguin. A character that is away (the penguin between slides, the pudding under the snow) takes its button with it.
  const creatureShown = name => name === 'penguin' ? penguinState.active : name === 'pudding' ? puddingState.phase !== 'hidden' : true;
  function updateAnchors() {
    for (const [name, element] of anchors) {
      const standee = standees[name];
      if (standee) {
        if (!standee.ready) continue;
        standee.root.updateMatrixWorld(true); anchorPoint.set(0, standee.size.h * .5, 0).applyMatrix4(standee.root.matrixWorld).project(camera);
      } else {
        const object = targets[name], shown = sceneRevealed && creatureShown(name); if (element.hidden !== !shown) element.hidden = !shown;
        if (!object || !shown) continue;
        object.updateMatrixWorld(true); anchorPoint.set(0, anchorOffsets[name][1] * .45, 0).applyMatrix4(object.matrixWorld).project(camera);
      }
      const x = (anchorPoint.x * .5 + .5) * width, y = (-anchorPoint.y * .5 + .5) * height, last = placed.get(element);
      if (!last) { element.style.left = '0'; element.style.top = '0'; }
      if (!last || Math.abs(last.x - x) > .5 || Math.abs(last.y - y) > .5) { element.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`; placed.set(element, { x, y }); }
    }
  }
  function updateThreads() {
    const positions = threadGeometry.attributes.position.array, colors = threadGeometry.attributes.color.array;
    let index = 0;
    for (const entry of objects.values()) {
      const p = entry.group.position, offset = index * 6, colorOffset = index * 8, top = (entry.top + .03) * entry.scale.x * entry.pop * charmBoost;
      positions[offset] = p.x + entry.holder.position.x; positions[offset + 1] = p.y + top; positions[offset + 2] = p.z + entry.holder.position.z;
      positions[offset + 3] = p.x; positions[offset + 4] = p.y + .55; positions[offset + 5] = p.z - .17;
      for (let vertex = 0; vertex < 2; vertex++) {
        const at = colorOffset + vertex * 4;
        colors[at] = colors[at + 1] = colors[at + 2] = 1; colors[at + 3] = entry.opacity * Math.min(1, entry.pop);
      }
      index++;
    }
    threadGeometry.setDrawRange(0, index * 2);
    threadGeometry.attributes.position.needsUpdate = true; threadGeometry.attributes.color.needsUpdate = true;
    threads.visible = index > 0; threadsDirty = false;
  }
  function setThemeTargets() {
    const next = THEMES[themeName];
    [next.tier, next.cream, next.rim, next.ground, next.glow].forEach((value, i) => colorTargets[i][1].set(value));
  }
  function applyAtmosphere() {
    const lit = lightAmount > 0;
    glowGroup.visible = bulbs.visible = starLight.visible = distantLights.visible = halo.visible = lit;
    glowMaterial.opacity = .7 * lightAmount; bulbMaterial.opacity = lightAmount;
    starGlow.material.opacity = (composer && quality > 0 ? (mobile ? .07 : .12) : .4) * lightAmount; starLight.intensity = 3 * lightAmount;
    halo.material.opacity = .04 * lightAmount * appearance.haze; warmPool.material.opacity = .07 * lightAmount * appearance.haze;
    pudding.nose.material.emissiveIntensity = .7 + 2.6 * (1 - lightAmount);
    fxUniforms.uLight.value = lightAmount;
    for (const haze of distantLights.children) haze.material.opacity = haze.userData.opacity * lightAmount * appearance.haze;
    hemi.intensity = appearance.hemisphere; warm.intensity = appearance.warm; rim.intensity = appearance.rim; fill.intensity = appearance.fill * (.4 + .6 * lightAmount);
    renderer.toneMappingExposure = appearance.exposure;
  }
  function finishIntro() {
    introDone = true; flash = 0; shock.visible = false;
    body.scale.set(treeWiden, 1, treeWiden); body.rotation.set(0, 0, 0); starGroup.position.y = 6.66; starGroup.visible = true;
    for (const mesh of tiersMeshes) mesh.scale.set(1, 1, 1);
    for (const mesh of decorations) mesh.scale.setScalar(1);
    garland.geometry.setDrawRange(0, garlandIndices); fxUniforms.uIntro.value = 1; stage.classList.remove('is-intro');
    for (const entry of objects.values()) { entry.pop = 1; entry.popStart = -1; }
    for (const standee of Object.values(standees)) standee.root.scale.setScalar(standee.size3d ?? 1);
    renderer.shadowMap.needsUpdate = true;
  }
  const decorations = [beads, drips, swirl, goldPearls, whitePearls, berries, ...treeMacarons];
  function settleMotion() {
    if (turn !== targetTurn) renderer.shadowMap.needsUpdate = true;
    turn = targetTurn; tree.rotation.y = turn;
    if (!introDone && (motion.matches || introStart >= 0)) finishIntro();
    for (const [id, entry] of objects) {
      if (entry.removing) { removeEntry(id, entry); continue; }
      entry.sway = 0; entry.twist = 0; entry.pop = 1; entry.popStart = -1;
      targetEntry(entry, true); setEntryOpacity(entry, entry.texture.userData.ready ? 1 : 0);
    }
    for (const [current, target] of colorTargets) current.copy(target);
    Object.assign(appearance, APPEARANCES[appearanceName]);
    lightAmount = lightsOn ? 1 : 0;
    if (motion.matches) { updateLights(0); sparks.clear(); flakes.clear(); cloudState.enter = 1; updateCreatures(0, 0); }
    applyAtmosphere(); projectionDirty = true; threadsDirty = true;
  }

  function burstAt(entry, count) {
    entry.group.getWorldPosition(projected);
    emitBurst(projected, count, [0xffe4a3, 0xffffff, 0xffd0d6]);
  }
  const velocity = new THREE.Vector3(), origin = new THREE.Vector3();
  function emitBurst(position, count, palette, speed = 1.5, gravity = 1.2) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), s = speed * (.4 + Math.random() * .8);
      velocity.set(Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s + .4, Math.sin(b) * Math.sin(a) * s * .6);
      sparks.emit(position, velocity, palette[i % palette.length], .7 + Math.random() * .7, gravity, 1.4);
    }
  }
  const rimPoints = tiers.map(tier => ({ y: tier.y, r: tier.r * .95 }));
  function snowPuff(count) {
    for (let i = 0; i < count; i++) {
      const rimPoint = rimPoints[Math.floor(Math.random() * rimPoints.length)], a = (Math.random() - .5) * Math.PI * 1.6;
      origin.set(Math.sin(a) * rimPoint.r, rimPoint.y, Math.cos(a) * rimPoint.r).applyMatrix4(body.matrixWorld);
      velocity.set((Math.random() - .5) * .8, Math.random() * .5, (Math.random() - .5) * .5 + .3);
      flakes.emit(origin, velocity, 0xfff6ea, 1.2 + Math.random() * .8, 2.2, .9);
    }
  }
  function glitterRain(count) {
    for (let i = 0; i < count; i++) {
      origin.set((Math.random() - .5) * 4.2, 7.2 + Math.random() * 1.2, (Math.random() - .3) * 2);
      velocity.set((Math.random() - .5) * .3, -.6 - Math.random() * .8, 0);
      sparks.emit(origin, velocity, [0xffd36e, 0xfff4d6, 0xffc2cf][i % 3], 2.4 + Math.random(), .9, .3);
    }
  }
  function launchMeteor() {
    const mesh = meteors.find(entry => !entry.visible); if (!mesh) return;
    const startX = -5 + Math.random() * 6, startY = 7 + Math.random() * 1.4;
    const angle = -(.35 + Math.random() * .35), speed = 7 + Math.random() * 4;
    mesh.position.set(startX, startY, -3.8 - Math.random()); mesh.rotation.z = angle;
    mesh.userData.velocity.set(Math.cos(angle) * speed, Math.sin(angle) * speed, 0); mesh.userData.life = mesh.userData.max = .9 + Math.random() * .4;
    mesh.visible = true;
  }

  function updateLights(t) {
    const party = partyAmount;
    // During the opening the bulbs switch on one by one, following the gold wire as it is drawn.
    const litCount = introDone ? bulbCount : Math.floor(bulbCount * easeInOut(segment(t, .95, 1.2)));
    if (bulbs.count !== litCount) { bulbs.count = litCount; glowGeometry.setDrawRange(0, litCount); }
    for (let i = 0; i < bulbCount; i++) {
      // A slow candle-like breathing rather than a chase: calm and warm.
      const breathe = .72 + .28 * Math.sin(t * 1.3 + i * 2.39) * Math.sin(t * .7 + i * 1.13);
      let intensity = motion.matches ? .9 : breathe;
      bulbColor.copy(bulbBase[i]);
      if (party > 0) {
        partyColor.setHSL((t * .45 + i * .045) % 1, 1, .6);
        bulbColor.lerp(partyColor, party);
        intensity = intensity * (1 - party) + party * (Math.sin(t * 10 - i * .8) > .1 ? 1.25 : .2);
      }
      if (shake > 0) intensity *= .6 + .8 * Math.abs(Math.sin(t * 40 + i));
      bulbColor.multiplyScalar(intensity * 2.6);
      bulbs.setColorAt(i, bulbColor);
      glowColors[i * 3] = bulbColor.r / 2.6 * .8; glowColors[i * 3 + 1] = bulbColor.g / 2.6 * .8; glowColors[i * 3 + 2] = bulbColor.b / 2.6 * .8;
    }
    bulbs.instanceColor.needsUpdate = true; glowGeometry.attributes.color.needsUpdate = true;
  }
  function updateIntro(t) {
    const grow = easeOutBack(segment(t, 0, 1.25), 1.2), widen = easeOutBack(segment(t, .1, 1.3), 1.5);
    body.scale.set(Math.max(.001, widen * treeWiden), Math.max(.001, grow), Math.max(.001, widen * treeWiden));
    body.rotation.y = -(1 - easeOutCubic(segment(t, 0, 1.7))) * 2.2;
    tiersMeshes.forEach((mesh, i) => { const s = easeOutBack(segment(t, .15 + i * .13, .65), 2.2); mesh.scale.setScalar(Math.max(.001, s)); });
    const sprinkle = easeOutBack(segment(t, .8, .6), 1.8);
    for (const mesh of decorations) mesh.scale.setScalar(Math.max(.001, sprinkle));
    garland.geometry.setDrawRange(0, Math.floor(garlandIndices * easeInOut(segment(t, .9, 1.2)) / 3) * 3);
    const drop = segment(t, 1.75, .85);
    starGroup.position.y = 6.66 + (1 - easeOutBounce(drop)) * 4.2; starGroup.visible = drop > 0;
    if (!flashed && t >= 1.95) { flashed = true; flash = 1; shock.visible = true; emitBurst(starGroup.getWorldPosition(origin), mobile ? 40 : 70, [0xfff1c4, 0xffd36e, 0xffffff, 0xffd0d6], 2.8, 1.4); }
    fxUniforms.uIntro.value = segment(t, 1.5, 1.4);
    // Ornaments pop in from the top down within one shared window, so a full tree finishes as gracefully as an empty one.
    const order = [...objects.values()].sort((a, b) => b.targetPosition.y - a.targetPosition.y), n = order.length, span = Math.min(.8, n * .045);
    order.forEach((entry, i) => { if (entry.popStart < 0 || entry.popStart >= introStart) entry.pop = easeOutBack(segment(t, 2.3 + (n > 1 ? i / (n - 1) * span : 0), .45), 1.4); });
    Object.values(standees).forEach((standee, i) => standee.root.scale.setScalar(Math.max(.001, easeOutBack(segment(t, 2.0 + i * .09, .45), 1.6) * (standee.size3d ?? 1))));
    renderer.shadowMap.needsUpdate = true; threadsDirty = true; projectionDirty = true;
    if (t > INTRO + .6) finishIntro();
  }
  // Standees move like real cut-outs: they hop, spin on the spot, rock and lean.
  function updateStandees(seconds, t) {
    let moving = false;
    for (const standee of Object.values(standees)) {
      if (standee.hop > 0 || standee.hopVelocity > 0) {
        standee.hopVelocity -= 11 * seconds; standee.hop = Math.max(0, standee.hop + standee.hopVelocity * seconds);
        if (!standee.hop) { standee.hopVelocity = 0; standee.wobble = Math.max(standee.wobble, .5); if (standee.queue?.length) standee.queue.shift()(); }
      }
      if (standee.spin !== standee.spinTarget) {
        const before = standee.spin; standee.spin = damp(standee.spin, standee.spinTarget, seconds, .12, .002);
        // Change the picture exactly when the cut-out is edge-on, so the swap is never seen.
        if (standee.swap && Math.floor((before - Math.PI / 2) / Math.PI) !== Math.floor((standee.spin - Math.PI / 2) / Math.PI)) { standee.swap(); standee.swap = null; }
      }
      standee.wobble *= Math.exp(-seconds * 2.4);
      standee.leanAmount = damp(standee.leanAmount, standee.leanTarget, seconds, .12, .001);
      standee.hide = damp(standee.hide, standee.hideTarget, seconds, .14, .001);
      const party = partyAmount * Math.max(0, Math.sin(t * 8 + standee.spec.x));
      standee.pivot.position.y = standee.hop + party * .12 - standee.hide * standee.spec.height * .9;
      standee.pivot.rotation.y = standee.spin + (finePointer && standee.name === 'naiwa' ? pointer.sx * .12 : 0);
      standee.leanGroup.rotation.z = standee.wobble * Math.sin(t * 13) * .16 + standee.leanAmount;
      standee.leanGroup.rotation.x = standee.name === 'naiwa' && standee.sleep ? -.16 - Math.sin(t * 1.6) * .02 : 0;
      if (standee.hop || standee.wobble > .01 || standee.spin !== standee.spinTarget || Math.abs(standee.leanAmount - standee.leanTarget) > .001 || party) { moving = true; }
    }
    if (moving && ++shadowTick % 2 === 0) renderer.shadowMap.needsUpdate = true;
  }
  function updateCreatures(seconds, t) {
    const party = partyAmount;
    // Foam penguin: zooms across the front on its belly every now and then.
    const p = penguinState;
    if (!p.active && introDone && (p.next -= seconds) <= 0) { p.active = true; p.t = 0; p.dir = Math.random() < .5 ? 1 : -1; penguin.group.visible = true; }
    if (p.active) {
      p.t += seconds / 4.2;
      const theta = p.dir * (-1.62 + p.t * 3.24), px = Math.sin(theta) * 2.72, pz = Math.cos(theta) * 1.86 + .1;
      penguin.group.position.set(px, groundY(px, pz), pz);
      penguin.group.rotation.y = Math.atan2(p.dir * Math.cos(theta) * 2.72, -p.dir * Math.sin(theta) * 1.86) + p.spin;
      penguin.rig.rotation.x = 1.3; penguin.rig.position.y = .1 + p.jump;
      for (const [i, flipper] of penguin.flippers.entries()) flipper.rotation.z = (i ? -1 : 1) * 1.2;
      if (Math.random() < .5) { origin.set(px, groundY(px, pz) + .05, pz); velocity.set((Math.random() - .5) * .6, .4 + Math.random() * .4, (Math.random() - .5) * .6); flakes.emit(origin, velocity, 0xfff8ee, .6, 2.5, 1); }
      penguin.shadow.visible = true; penguin.shadow.position.set(px, groundY(px, pz) + .008, pz); penguin.shadow.scale.setScalar(1.25);
      if (p.t >= 1) { p.active = false; p.next = 18 + Math.random() * 14; penguin.group.visible = penguin.shadow.visible = false; }
    } else penguin.shadow.visible = false;
    if (p.jump > 0 || p.jumpVelocity) { p.jumpVelocity -= 9.8 * seconds; p.jump = Math.max(0, p.jump + p.jumpVelocity * seconds); if (!p.jump) p.jumpVelocity = 0; }
    if (p.spin) p.spin = p.spin > .01 ? p.spin * Math.exp(-seconds * 3) : 0;
    for (const eye of penguin.eyes) eye.scale.y = (t % 3.7) < .12 ? .15 : 1;

    // Pudding reindeer: pops out of the snow like a game of whack-a-mole.
    const d = puddingState; d.time += seconds; d.wobble *= Math.exp(-seconds * 3.2);
    if (d.phase === 'hidden' && introDone && d.time > d.wait) {
      const away = puddingSpots.map(([x, z], i) => ({ i, distance: p.active ? Math.hypot(x - penguin.group.position.x, z - penguin.group.position.z) : 9 })).filter(entry => entry.i !== d.spot && entry.distance > 1);
      d.spot = (away[Math.floor(Math.random() * away.length)] || { i: 0 }).i; d.phase = 'rising'; d.time = 0; d.wobble = 1;
      const [x, z] = puddingSpots[d.spot]; origin.set(x, groundY(x, z) + .05, z);
      for (let i = 0; i < 22; i++) { velocity.set((Math.random() - .5) * 1.4, .8 + Math.random() * 1.2, (Math.random() - .5) * 1.2); flakes.emit(origin, velocity, 0xfff8ee, .9, 3, .8); }
    }
    if (d.phase === 'rising') { d.rise = easeOutBack(Math.min(1, d.time / .45), 2.2); if (d.time > .45) { d.phase = 'peek'; d.time = 0; } }
    if (d.phase === 'peek' && d.time > (party ? 5 : 2.6)) { d.phase = 'sinking'; d.time = 0; }
    if (d.phase === 'sinking') { d.rise = 1 - easeOutCubic(segment(d.time, 0, .35)); if (d.time > .35) { d.phase = 'hidden'; d.time = 0; d.wait = 4 + Math.random() * 6; } }
    const [sx, sz] = puddingSpots[d.spot];
    pudding.group.visible = d.phase !== 'hidden';
    pudding.group.position.set(sx, groundY(sx, sz) - .62 * (1 - d.rise), sz);
    pudding.group.rotation.y = Math.atan2(-sx, 13 - sz) + (d.phase === 'peek' ? Math.sin(d.time * 3) * .45 : 0);
    const jelly = d.wobble * Math.sin(d.time * 26) * .22 + party * Math.sin(t * 16) * .08;
    pudding.rig.scale.set(1 + jelly, 1 - jelly, 1 + jelly);
    for (const eye of pudding.eyes) eye.scale.y = (d.time % 2.3) < .1 ? .15 : 1;
    pudding.shadow.visible = pudding.group.visible; pudding.shadow.position.set(sx, groundY(sx, sz) + .008, sz); pudding.shadow.scale.setScalar(.35 + d.rise * .75);

    // Milk-tea cloud: bobs near the tree top and sneezes a little snow.
    const c = cloudState; c.enter = Math.min(1, c.enter + seconds * (introDone ? .6 : 0)); c.sneeze -= seconds; c.squash *= Math.exp(-seconds * 4);
    if (c.sneeze <= 0) { c.sneeze = 16 + Math.random() * 10; c.squash = 1; cloud.group.getWorldPosition(origin); for (let i = 0; i < 30; i++) { velocity.set((Math.random() - .5) * 1.2, -.2 - Math.random() * .7, (Math.random() - .5) * .6); flakes.emit(origin, velocity, 0xffffff, 1.8, 1.2, .6); } }
    const enter = easeOutCubic(c.enter);
    cloud.group.position.set((phoneLayout ? -1.9 : -2.25) - (1 - enter) * 3 + Math.sin(t * .37) * .18, 6.02 + Math.sin(t * 1.1) * .12 + party * Math.abs(Math.sin(t * 8)) * .25, .4);
    cloud.group.rotation.z = Math.sin(t * .8) * .06;
    const sq = c.squash * Math.sin(c.squash * 9);
    cloud.rig.scale.set(1 + sq * .25, 1 - sq * .3, 1);
    cloud.mouth.scale.set(1 + c.squash * 1.2, 1 + c.squash * 2, 1);
  }

  function advance(seconds, now) {
    if (motion.matches) { settleMotion(); return false; }
    let moving = false;
    clock += seconds; const t = clock;
    const follow = 1 - Math.exp(-seconds / MOTION.follow), tint = 1 - Math.exp(-seconds / MOTION.color);
    if (turn !== targetTurn) {
      turn = damp(turn, targetTurn, seconds, turnTau, .0002); tree.rotation.y = turn;
      renderer.shadowMap.needsUpdate = true; projectionDirty = true; moving ||= turn !== targetTurn;
    }
    if (introStart >= 0 && !introDone) updateIntro(t - introStart);
    shake = Math.max(0, shake - seconds * 1.1);
    const partyTarget = clock < partyUntil ? 1 : 0; partyAmount = damp(partyAmount, partyTarget, seconds, .25, .005);
    fxUniforms.uParty.value = partyAmount; fxUniforms.uSpeed.value = 1 + partyAmount * 3; fxUniforms.uTime.value = t;
    if (shake > 0 || partyAmount > 0) {
      body.rotation.z = Math.sin(t * 24) * .028 * shake * shake;
      if (introDone) body.scale.y = 1 + partyAmount * Math.abs(Math.sin(t * 8)) * .025;
      if (++shadowTick % 3 === 0) renderer.shadowMap.needsUpdate = true;
    } else if (introDone && (body.rotation.z || body.scale.y !== 1)) { body.rotation.z = 0; body.scale.y = 1; renderer.shadowMap.needsUpdate = true; }
    for (const [id, entry] of objects) {
      if (!entry.group.position.equals(entry.targetPosition)) {
        if (entry.group.position.distanceToSquared(entry.targetPosition) < .000001) entry.group.position.copy(entry.targetPosition);
        else entry.group.position.lerp(entry.targetPosition, follow);
        projectionDirty = true; threadsDirty = true; moving = true;
      }
      if (!entry.scale.equals(entry.targetScale)) {
        if (entry.scale.distanceToSquared(entry.targetScale) < .000001) entry.scale.copy(entry.targetScale);
        else entry.scale.lerp(entry.targetScale, follow);
        threadsDirty = true; moving = true;
      }
      if (entry.rotation !== entry.targetRotation) { entry.rotation = damp(entry.rotation, entry.targetRotation, seconds, MOTION.follow); moving = true; }
      // A new ornament lands with a small, settled overshoot; a leaving one shrinks a little as it fades.
      if (entry.popStart >= 0 && introDone) { entry.pop = easeOutBack(segment(t, entry.popStart, .45), 1.4); if (entry.pop >= 1) { entry.pop = 1; entry.popStart = -1; } threadsDirty = true; }
      if (entry.removing && entry.pop > .821) { entry.pop = damp(entry.pop, .82, seconds, MOTION.fade, .001); threadsDirty = true; moving = true; }
      // Charms swing a little on their rings; a shake sets them swinging hard.
      entry.kick *= Math.exp(-seconds * 2.6);
      entry.sway = Math.sin(t * 1.4 + entry.phase) * .05 + Math.sin(t * 15 + entry.phase) * .35 * shake * shake + partyAmount * Math.sin(t * 9 + entry.phase) * .25 + entry.kick * Math.sin(t * 11 + entry.phase) * .5;
      entry.twist = Math.sin(t * .9 + entry.phase * 1.7) * .22;
      applyEntry(entry);
      const opacityTarget = entry.texture.userData.ready ? entry.targetOpacity : 0;
      if (entry.opacity !== opacityTarget) { setEntryOpacity(entry, damp(entry.opacity, opacityTarget, seconds, MOTION.fade, .005)); threadsDirty = true; moving = true; }
      if (entry.removing && entry.opacity === 0) removeEntry(id, entry);
    }
    for (const [current, target] of colorTargets) if (!current.equals(target)) {
      if (Math.abs(current.r - target.r) + Math.abs(current.g - target.g) + Math.abs(current.b - target.b) < .002) current.copy(target);
      else current.lerp(target, tint);
      moving = true;
    }
    for (const key of Object.keys(appearance)) if (appearance[key] !== APPEARANCES[appearanceName][key]) {
      appearance[key] = damp(appearance[key], APPEARANCES[appearanceName][key], seconds, MOTION.color);
      moving = true;
    }
    const nextLight = lightsOn ? 1 : 0;
    if (lightAmount !== nextLight) { lightAmount = damp(lightAmount, nextLight, seconds, MOTION.fade, .005); moving = true; }
    applyAtmosphere();
    if (sceneRevealed) {
      updateLights(t);
      starSpin *= Math.exp(-seconds * 1.6); starAngle += seconds * (starSpin + partyAmount * 6);
      if (starSpin < 1.5 && partyAmount < .05) starAngle = damp(starAngle, Math.round(starAngle / (Math.PI * 2)) * Math.PI * 2, seconds, .35);
      topper.rotation.y = Math.sin(t * .5) * .35 + starAngle;
      const breathe = .5 + .5 * Math.sin(t * 1.6);
      topperMaterial.emissiveIntensity = (.1 + .12 * breathe + flash * 1.3 + partyAmount * .5) * lightAmount + .04;
      if (flash > 0) { flash = Math.max(0, flash - seconds * 1.25); const k = 1 - flash; shock.scale.setScalar(.5 + k * 6); shock.material.opacity = flash * .7; if (!flash) shock.visible = false; }
      if (bloomPass) bloomPass.strength = (mobile ? .36 : .5) + flash * .8 + partyAmount * .3;
      for (const haze of distantLights.children) {
        haze.position.y = haze.userData.y + Math.sin(t * .25 + haze.userData.phase) * .2;
        haze.material.opacity = haze.userData.opacity * lightAmount * appearance.haze * (.65 + .35 * Math.sin(t * .7 + haze.userData.phase));
      }
      updateStandees(seconds, t); updateCreatures(seconds, t);
      if (Math.random() < seconds * 2) { origin.set(-.98 + (Math.random() - .5) * .1, .5, 1.12); velocity.set((Math.random() - .5) * .05, .25, 0); flakes.emit(origin, velocity, 0x7d6a5c, 1.6, -.05, .2); }
      nextMeteor -= seconds;
      if (nextMeteor <= 0 && introDone) { launchMeteor(); nextMeteor = clock < meteorUntil ? .15 + Math.random() * .3 : 14 + Math.random() * 14; }
      for (const mesh of meteors) if (mesh.visible) {
        mesh.userData.life -= seconds; mesh.position.addScaledVector(mesh.userData.velocity, seconds);
        const k = mesh.userData.life / mesh.userData.max; mesh.material.opacity = Math.sin(Math.max(0, k) * Math.PI) * .8 * (.5 + .5 * lightAmount);
        if (mesh.userData.life <= 0) mesh.visible = false;
      }
      sparks.update(seconds); flakes.update(seconds);
    }
    // Camera: a short cinematic pull-back on open, then subtle mouse parallax.
    pointer.sx = damp(pointer.sx, pointer.x, seconds, .35); pointer.sy = damp(pointer.sy, pointer.y, seconds, .35);
    const dolly = introDone || introStart < 0 ? 0 : 1 - easeInOut(segment(t - introStart, 0, 2.6));
    camera.position.set(cameraBase.x + pointer.sx * .45, cameraBase.y + pointer.sy * .22 - dolly * 1.4, cameraBase.z - dolly * 3.2);
    lookTarget.set(pointer.sx * .1, lookY - dolly * .6, 0); camera.lookAt(lookTarget);
    if (dolly || Math.abs(pointer.sx - pointer.x) > .0005 || Math.abs(pointer.sy - pointer.y) > .0005) { projectionDirty = true; moving = true; }
    if (anchors.size && Object.values(standees).some(standee => standee.hop || standee.wobble > .01 || standee.spin !== standee.spinTarget || Math.abs(standee.leanAmount - standee.leanTarget) > .001)) projectionDirty = true;
    // The floating characters drift on their own, so their few buttons are kept in step every frame (writes are thresholded).
    else if (sceneRevealed && [...anchors.keys()].some(name => !standees[name])) updateAnchors();
    return moving;
  }
  function cancelReveal() { for (const animation of revealAnimations) animation.cancel(); revealAnimations.clear(); }
  // The building-the-tree film plays once per device. After that (or when the illustration was already on screen,
  // or with Reduce Motion) the finished tree simply crossfades in: repeat visits should be quick.
  const introSeen = () => { try { return localStorage.getItem('naiwa-christmas-intro-seen') === '1'; } catch { return false; } };
  function revealScene() {
    sceneRevealed = true; renderer.domElement.style.opacity = '1';
    const film = !motion.matches && !introSeen() && !stage.classList.contains('show-art');
    stage.classList.add('has-3d'); stage.dataset.sceneReady = 'true'; stage.dispatchEvent(new Event('scene-ready'));
    updateProjection();
    if (!film) finishIntro(); else { introStart = clock; stage.classList.add('is-intro'); updateIntro(0); try { localStorage.setItem('naiwa-christmas-intro-seen', '1'); } catch {} }
    const animation = renderer.domElement.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.matches ? 140 : 360, easing: film ? 'cubic-bezier(.22,1,.36,1)' : 'cubic-bezier(.65,0,.35,1)' });
    revealAnimations.add(animation);
    animation.finished.then(() => revealAnimations.delete(animation), () => revealAnimations.delete(animation));
  }
  const coveringDialog = () => document.querySelector('dialog[open]:not(#workshop-dialog):not(#messages-dialog)');
  function frame(now) {
    animationFrame = 0;
    if (!canRender()) { previous = 0; lastRenderTime = 0; return; }
    const covered = sceneRevealed && coveringDialog();
    if (covered && lastRenderTime && now - lastRenderTime < 66) { queueFrame(); return; }
    const started = performance.now(), seconds = (previous ? Math.min((now - previous) / 1000, .05) : 1 / 60) * timeScale;
    previous = now;
    const moving = advance(seconds, now);
    const reveal = !sceneRevealed && hasSynced && pendingTextures === 0;
    if (reveal) for (const entry of objects.values()) { setEntryOpacity(entry, entry.targetOpacity); threadsDirty = true; }
    if (projectionDirty) updateProjection();
    if (threadsDirty) updateThreads();
    dirty = false;
    renderCamera.position.copy(camera.position); renderCamera.quaternion.copy(camera.quaternion);
    if (composer && quality > 0) composer.render(seconds); else renderer.render(scene, renderCamera);
    if (lastRenderTime) {
      const interval = started - lastRenderTime; intervals.push(interval); if (intervals.length > 600) intervals.shift();
      if (introDone && !covered && ambient()) { perf.sum += interval; perf.count++; if (perf.count >= 120) { if (perf.sum / perf.count > 26) lowerQuality(); perf.sum = perf.count = 0; } }
    }
    lastRenderTime = started; renderedFrames++;
    costs.push(performance.now() - started); if (costs.length > 600) costs.shift();
    if (reveal) revealScene();
    const continuing = moving || dirty || (sceneRevealed && ambient()) || !sceneRevealed && hasSynced;
    if (now - lastStatsTime > 500 || !continuing) { publishStats(continuing ? 'active' : 'idle'); lastStatsTime = now; }
    if (continuing) queueFrame(); else { previous = 0; lastRenderTime = 0; }
  }
  function resize() {
    if (!alive) return;
    width = stage.clientWidth; height = stage.clientHeight;
    if (!width || !height) { stopFrame('offscreen'); return; }
    const ratio = pixelRatio();
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(...canvasSize(), false); camera.aspect = width / height; sizeComposer();
    const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (1 + 2 * bleed.y);
    renderCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan)); renderCamera.aspect = width * (1 + 2 * bleed.x) / (height * (1 + 2 * bleed.y)); renderCamera.updateProjectionMatrix();
    fxUniforms.uScale.value = height * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    glowMaterial.size = .36 / halfTan; sparks.points.material.size = .12 / halfTan; flakes.points.material.size = .08 / halfTan;
    // Fit the complete snow base and tree independently of the mobile sheet height. A portrait phone is
    // narrow, so fitting the whole snow base to its width leaves the tree small: there the camera comes in
    // closer and lets the outer rim of the snow run off the sides, keeping the tree and the friends at its feet.
    // Browser toolbars can make a portrait phone's stage quite short; keep its wider tree and larger charms.
    const phone = matchMedia('(max-width: 600px) and (orientation: portrait)').matches || width < 700 && camera.aspect < .9; setPhoneScale(phone);
    // The page can lay things over the top and bottom of the stage (such as the title over the sky).
    // --fit-top / --fit-bottom say how many pixels; the tree is fitted into what is left and
    // the whole view slides so the tree sits in the middle of that space.
    const style = getComputedStyle(stage), insetTop = (parseFloat(style.getPropertyValue('--fit-top')) || 0) + (phone ? 4 : 0);
    const insetBottom = parseFloat(style.getPropertyValue('--fit-bottom')) || 0, usable = Math.max(height * .5, height - insetTop - insetBottom);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max((phone ? 8.6 : 8.75) * height / usable, 6.6 / camera.aspect) / (2 * tanHalf);
    pxPerUnit = height / (2 * distance * tanHalf);
    lookY = 3.55 + (2 * distance * tanHalf / height) * (insetTop - insetBottom) / 2;
    cameraBase.set(0, 4.05 + lookY - 3.55, distance); camera.position.copy(cameraBase); camera.lookAt(0, lookY, 0); camera.updateProjectionMatrix();
    requestRender(true);
  }
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(stage);
  const visibilityObserver = new IntersectionObserver(entries => {
    const wasVisible = visible; visible = entries[0].isIntersecting;
    if (!visible) stopFrame('offscreen');
    else { if (!wasVisible) settleMotion(); requestRender(true); }
  }, { rootMargin: '80px' }); visibilityObserver.observe(stage);
  function onVisibilityChange() { if (document.hidden) stopFrame('hidden'); else { settleMotion(); requestRender(true); } }
  function onMotionChange() { cancelReveal(); settleMotion(); requestRender(true); }
  function onContextLost(event) {
    event.preventDefault(); contextLost = true; stopFrame('context-lost'); cancelReveal();
    // While the 3D context is gone, the illustration stands in rather than leaving an empty stage.
    sceneRevealed = false; renderer.domElement.style.opacity = '0'; stage.classList.remove('has-3d'); stage.classList.add('show-art');
    delete stage.dataset.sceneReady; updateProjection();
  }
  function onContextRestored() { if (!alive) return; contextLost = false; renderer.shadowMap.needsUpdate = true; settleMotion(); requestRender(true); }
  // Parallax follows the mouse over the tree only, and drifts back to centre when it leaves.
  function onPointerMove(event) {
    if (!finePointer || motion.matches || event.pointerType === 'touch') return;
    const box = stage.getBoundingClientRect();
    pointer.x = clamp((event.clientX - box.left) / box.width * 2 - 1, -1, 1); pointer.y = clamp(-((event.clientY - box.top) / box.height * 2 - 1), -1, 1); requestRender();
  }
  function onPointerLeave() { pointer.x = pointer.y = 0; requestRender(); }
  document.addEventListener('visibilitychange', onVisibilityChange);
  stage.addEventListener('pointermove', onPointerMove, { passive: true }); stage.addEventListener('pointerleave', onPointerLeave);
  motion.addEventListener('change', onMotionChange);
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
  resize();

  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const targets = { star: starGroup, penguin: penguin.group, pudding: pudding.group, cloud: cloud.group, ...Object.fromEntries(Object.entries(standees).map(([name, standee]) => [name, standee.root])) };
  const anchorOffsets = { star: [0, .55, 0], penguin: [0, 1.0, 0], pudding: [0, .85, 0], cloud: [0, .55, 0] };
  const hop = (standee, velocity = 3.6) => { standee.hopVelocity = velocity; standee.hop = .001; };
  return {
    sync, preview,
    refit() { if (alive) resize(); },
    turnBy(angle) { if (!alive) return; turnTau = .12; targetTurn = clamp(targetTurn + angle, -.6, .6); requestRender(); },
    resetView() { if (!alive) return; turnTau = .12; targetTurn = 0; requestRender(); },
    // A flick keeps the tree turning and lets it coast to rest: exponential decay whose starting speed equals the
    // finger's, so the hand-off is seamless. Touching the tree again catches it where it is.
    release(velocity) { if (!alive) return; turnTau = .3; targetTurn = clamp(turn + (Number.isFinite(velocity) && !motion.matches ? velocity : 0) * turnTau, -.6, .6); requestRender(); },
    hold() { if (!alive) return; targetTurn = turn; },
    get angle() { return turn; },
    set angle(value) {
      if (!alive || !Number.isFinite(value)) return;
      const next = clamp(value, -.6, .6); if (turn === next && targetTurn === next) return;
      turn = targetTurn = next; tree.rotation.y = turn; renderer.shadowMap.needsUpdate = true;
      requestRender(true);
    },
    pick(clientX, clientY, hint) { return surfacePicker.pick(clientX, clientY, stage.getBoundingClientRect(), hint); },
    project(point) { return surfacePicker.project(point); },
    // Which playful object, if any, is under the pointer.
    hit(clientX, clientY) {
      if (!alive || !sceneRevealed) return null;
      const box = stage.getBoundingClientRect(); if (!box.width) return null;
      ndc.set((clientX - box.left) / box.width * 2 - 1, -((clientY - box.top) / box.height * 2 - 1)); raycaster.setFromCamera(ndc, camera);
      let best = null;
      for (const [name, object] of Object.entries(targets)) {
        if (!object.visible || (name === 'pudding' && puddingState.phase === 'hidden')) continue;
        const hit = raycaster.intersectObject(object, true).find(entry => entry.object.visible && (!entry.object.material?.alphaTest || entry.uv && hitsArt(entry)));
        if (hit && (!best || hit.distance < best.distance)) best = { name, distance: hit.distance };
      }
      return best?.name || null;
    },
    // Screen position (percent of the stage) just above a playful object, for speech bubbles.
    screenOf(name) {
      const object = targets[name]; if (!object) return null;
      object.updateMatrixWorld(true);
      const offset = standees[name] ? [0, (standees[name].size?.h || standees[name].spec.height) + .08, 0] : anchorOffsets[name];
      origin.set(...offset).applyMatrix4(standees[name] ? standees[name].pivot.matrixWorld : object.matrixWorld).project(camera);
      return { x: (origin.x * .5 + .5) * 100, y: (-origin.y * .5 + .5) * 100 };
    },
    // A gentle swing when someone taps a decoration that has nothing to read.
    nudge(id) { const entry = objects.get(id); if (entry && !motion.matches) { entry.kick = 1; requestRender(); } },
    bindAnchor(name, element) { if ((standees[name] || targets[name]) && element) { anchors.set(name, element); projectionDirty = true; } },
    poke(name) {
      if (!alive || motion.matches) return null;
      const standee = standees[name];
      if (name === 'star') { starSpin += 14; emitBurst(starGroup.getWorldPosition(origin), 24, [0xfff1c4, 0xffd36e, 0xffffff], 2); flash = Math.max(flash, .3); shock.visible = true; }
      if (name === 'penguin' && !penguinState.jump) { penguinState.jumpVelocity = 3.4; penguinState.jump = .001; penguinState.spin = Math.PI * 2; }
      if (name === 'pudding' && puddingState.phase !== 'hidden') {
        puddingState.wobble = 2.2; puddingState.hits++; puddingState.phase = 'sinking'; puddingState.time = -.5;
        emitBurst(pudding.group.getWorldPosition(origin).add(new THREE.Vector3(0, .4, 0)), 20, [0xffd36e, 0x9c4d15, 0xffffff], 1.6);
        return puddingState.hits;
      }
      if (name === 'cloud') { cloudState.squash = 1; glitterRain(mobile ? 60 : 100); }
      if (name === 'naiwa' && standee?.ready) {
        // A full turn on the spot; the picture changes to the next pose while edge-on.
        naiwaPose = (naiwaPose + 1) % NAIWA_POSES.length; const pose = NAIWA_POSES[naiwaPose];
        standee.spinTarget += Math.PI * 2; hop(standee, 3);
        standee.swap = () => {
          const texture = poseTextures[pose]; if (!texture?.userData.ready) return;
          standee.artMaterial.map = standee.artMaterial.emissiveMap = texture; standee.art.customDepthMaterial.map = texture; standee.artMaterial.needsUpdate = true; standee.art.customDepthMaterial.needsUpdate = true;
          // Each pose picture has its own proportions: keep the height, follow the new width.
          const aspect = texture.image.width / texture.image.height; standee.art.scale.x = aspect * standee.size.h / standee.size.w; standee.size.aspect = aspect;
        };
        requestRender(); return pose;
      }
      if (name === 'dog' && standee?.ready) {
        // Chasing its tail: two hops, two full turns, then a dizzy rock on the base.
        if (standee.hop) return null;
        standee.spinTarget += Math.PI * 2; hop(standee, 3.8);
        standee.queue = [() => { standee.spinTarget += Math.PI * 2; hop(standee, 3.4); }, () => { standee.wobble = 1.6; }];
      }
      if (name === 'cat' && standee?.ready) { hop(standee, 2.2); standee.wobble = 1; }
      if (name === 'mouse' && standee?.ready) {
        // Ducks behind the cocoa, then peeks back out.
        standee.hideTarget = 1; standee.leanTarget = .25; clearTimeout(standee.timer);
        standee.timer = setTimeout(() => { standee.hideTarget = 0; standee.leanTarget = 0; standee.wobble = .8; requestRender(); }, 1800);
      }
      if (name === 'chick' && standee?.ready) { hop(standee, 3.2); standee.queue = [() => hop(standee, 2.6), () => { standees.egg.wobble = 1.8; }]; }
      if (name === 'egg' && standee?.ready) standee.wobble = 2.2;
      requestRender(); return true;
    },
    lean(name, amount) { const standee = standees[name]; if (!standee) return; standee.leanTarget = amount; requestRender(); },
    sleep(name, sleeping) { const standee = standees[name]; if (standee) { standee.sleep = sleeping; requestRender(); } },
    shake(strength = 1) {
      if (!alive || motion.matches) return;
      shake = Math.min(1.4, shake + strength); snowPuff(mobile ? 36 : 60);
      for (const standee of Object.values(standees)) standee.wobble = Math.max(standee.wobble, .6);
      requestRender();
    },
    party(seconds = 8) { if (!alive || motion.matches) return; partyUntil = clock + seconds; emitBurst(starGroup.getWorldPosition(origin), 70, [0xff4d5e, 0x62ffb0, 0x63b9ff, 0xffc23d, 0xff7ad9], 3.2); requestRender(); },
    meteorShower(seconds = 6) { if (!alive || motion.matches) return; meteorUntil = clock + seconds; nextMeteor = 0; requestRender(); },
    confetti() { if (!alive || motion.matches) return; emitBurst(origin.set(0, 4.2, .8), mobile ? 70 : 120, [0xff6b6b, 0xffd36e, 0x7ee0a8, 0x8fc7ff, 0xffffff], 3.4, 2); requestRender(); },
    get partying() { return clock < partyUntil; },
    setTheme(name) { if (!alive) return; themeName = Object.hasOwn(THEMES, name) ? name : 'forest'; setThemeTargets(); requestRender(); },
    setAppearance(name) { if (!alive) return; appearanceName = name === 'light' ? 'light' : 'dark'; setThemeTargets(); requestRender(); },
    setLights(lights) { if (!alive) return; const next = Boolean(lights); if (next === lightsOn) return; lightsOn = next; requestRender(); },
    destroy() {
      if (!alive) return;
      alive = false; stopFrame('destroyed'); cancelReveal(); resizeObserver.disconnect(); visibilityObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange); motion.removeEventListener('change', onMotionChange);
      stage.removeEventListener('pointermove', onPointerMove); stage.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost); renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      sceneRevealed = false; stage.classList.remove('has-3d'); delete stage.dataset.sceneReady; updateProjection();
      const geometries = new Set(), materials = new Set();
      scene.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) for (const entry of Array.isArray(object.material) ? object.material : [object.material]) materials.add(entry);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const entry of materials) entry.dispose();
      for (const texture of new Set([glow, spark, bokeh, ring, meteorMap, blob, ...textures.values(), ...Object.values(poseTextures)])) texture.dispose();
      composer?.dispose(); environment?.dispose(); pmrem.dispose();
      warm.shadow.dispose(); surfacePicker.dispose(); objects.clear(); textures.clear();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
  // Raycasts against artwork count only where the picture is opaque, not its transparent corners.
  function hitsArt(entry) {
    const image = entry.object.material.map?.image; if (!image) return true;
    try {
      hitCanvas.width = 1; hitCanvas.height = 1; const context = hitCanvas.getContext('2d', { willReadFrequently: true });
      context.clearRect(0, 0, 1, 1); context.drawImage(image, entry.uv.x * image.width, (1 - entry.uv.y) * image.height, 1, 1, 0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] > 100;
    } catch { return true; }
  }
}
const hitCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
