import * as THREE from './vendor/three/three.module.js';
import { TYPES, clamp, treePoint } from './shared.js';
import { ornamentArt } from './art.js';

const THEMES = {
  forest: { leaf: 0x174b40, tips: 0x4d836b, rim: 0x8bc9d4, snow: 0xb3cad3, glow: 0xffd995 },
  pink: { leaf: 0x975e80, tips: 0xe3a8bf, rim: 0xe2aecf, snow: 0xd2c0d1, glow: 0xffd5a5 },
  blue: { leaf: 0x4e809a, tips: 0xa7d5e4, rim: 0x91c7ff, snow: 0xc2d6e7, glow: 0xe1edff },
};
const APPEARANCES = {
  dark: { exposure: .95, hemisphere: 1.15, warm: 2.3, rim: 2.9, fill: 5, floor: .18, haze: 1 },
  light: { exposure: 1.02, hemisphere: 1.65, warm: 1.9, rim: 2.2, fill: 3.8, floor: .09, haze: .6 },
};
const MOTION = { follow: .055, fade: .042, color: .06 };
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
function makeBough({ y, h, r }) {
  const geometry = new THREE.ConeGeometry(r, h, 64, 22, false);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i), py = positions.getY(i);
    const t = clamp((h / 2 - py) / h, 0, 1), angle = Math.atan2(z, x);
    const oldRadius = Math.hypot(x, z);
    const newRadius = r * Math.pow(t, .79) * (1 + .036 * Math.sin(angle * 12 + t * 4) + .021 * Math.cos(angle * 21));
    if (oldRadius > .001) positions.setXYZ(i, x / oldRadius * newRadius, py + y + h / 2 + Math.sin(angle * 12) * .05 * t ** 4, z / oldRadius * newRadius);
    else positions.setY(i, py + y + h / 2);
  }
  geometry.computeVertexNormals();
  return geometry;
}
function starShape(radius = .4) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? radius * .45 : radius;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath(); return shape;
}
function glowTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d'), g = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.08, 'rgba(255,246,218,.96)');
  g.addColorStop(.2, 'rgba(255,233,190,.3)'); g.addColorStop(.5, 'rgba(255,223,164,.06)'); g.addColorStop(1, 'rgba(255,223,164,0)');
  context.fillStyle = g; context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
const material = (color, extras = {}) => new THREE.MeshStandardMaterial({ color, roughness: .65, metalness: .06, ...extras });

export function createTreeScene(stage) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  const mobile = matchMedia('(max-width: 700px)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.5 : 1.8));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  renderer.domElement.className = 'tree-canvas'; renderer.domElement.setAttribute('aria-hidden', 'true'); stage.prepend(renderer.domElement);
  renderer.domElement.style.opacity = '0';
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, .1, 60);
  camera.position.set(0, 3.9, 13.9); camera.lookAt(0, 3.35, 0);
  const tree = new THREE.Group(); scene.add(tree);
  const theme = THEMES.forest;
  const hemi = new THREE.HemisphereLight(0xc6e7ff, 0x203338, 1.15); scene.add(hemi);
  const warm = new THREE.DirectionalLight(0xffe0b5, 2.3); warm.position.set(-3, 7, 5); warm.castShadow = true;
  warm.shadow.mapSize.set(1024, 1024); warm.shadow.camera.left = -4; warm.shadow.camera.right = 4; warm.shadow.camera.top = 8; warm.shadow.camera.bottom = -3; warm.shadow.bias = -.002; scene.add(warm);
  const rim = new THREE.DirectionalLight(theme.rim, 2.9); rim.position.set(4, 5, -3); scene.add(rim);
  const fill = new THREE.PointLight(0xffca78, 5, 8, 2); fill.position.set(-1.6, 3.1, 3.3); scene.add(fill);
  const foliageMaterial = material(theme.leaf, { roughness: .8, metalness: .08 });
  const boughs = tiers.map(tier => {
    const mesh = new THREE.Mesh(makeBough(tier), foliageMaterial); mesh.castShadow = true; mesh.receiveShadow = true; tree.add(mesh); return mesh;
  });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.17, .25, 1.5, 16), material(0x765942)); trunk.position.y = .9; tree.add(trunk);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(.44, .33, .52, 32), material(0x8d554e, { metalness: .25 })); pot.position.y = .4; pot.castShadow = true; tree.add(pot);
  const potRim = new THREE.Mesh(new THREE.TorusGeometry(.44, .035, 8, 48), material(0xd5b784, { metalness: .65, roughness: .3 })); potRim.rotation.x = Math.PI / 2; potRim.position.y = .65; tree.add(potRim);

  let seed = 17;
  const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const needleCount = mobile ? 1600 : 2400;
  const needles = new THREE.InstancedMesh(new THREE.SphereGeometry(.016, 6, 4), material(theme.tips, { roughness: .95 }), needleCount);
  const dummy = new THREE.Object3D(), shade = new THREE.Color();
  for (let i = 0; i < needleCount; i++) {
    const tier = tiers[Math.floor(random() ** 1.4 * tiers.length)];
    const t = random() ** 1.8, y = tier.y + t * tier.h, a = random() * Math.PI * 2;
    const r = tier.r * Math.pow(1 - t, .79) * (1 + random() * .045);
    dummy.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
    dummy.rotation.set(Math.cos(a) * .9, a, -Math.sin(a) * .9);
    const scale = .7 + random() * .75; dummy.scale.set(scale, scale * .65, scale); dummy.updateMatrix(); needles.setMatrixAt(i, dummy.matrix);
    shade.setHSL(.4 + random() * .025, .18 + random() * .12, .43 + random() * .16); needles.setColorAt(i, shade);
  }
  needles.instanceMatrix.needsUpdate = true; needles.instanceColor.needsUpdate = true; tree.add(needles);

  const snowMaterial = material(theme.snow, { roughness: .94, metalness: 0 });
  const snowCaps = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), snowMaterial, 65);
  for (let i = 0; i < 65; i++) {
    const tier = tiers[Math.floor(random() * tiers.length)], a = random() * Math.PI * 2, t = .1 + random() * .25;
    const r = tier.r * (1 - t) ** .79;
    dummy.position.set(Math.sin(a) * r, tier.y + t * tier.h + .015, Math.cos(a) * r);
    dummy.rotation.set(0, -a, -.12); dummy.scale.set(.045 + random() * .06, .035, .045 + random() * .06); dummy.updateMatrix(); snowCaps.setMatrixAt(i, dummy.matrix);
  }
  snowCaps.instanceMatrix.needsUpdate = true; tree.add(snowCaps);

  const glow = glowTexture();
  const glowMaterial = new THREE.PointsMaterial({ map: glow, color: 0xffd695, size: .35 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .78 });
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffe3aa, toneMapped: false, transparent: true, depthWrite: false });
  const gold = material(0xe7c279, { metalness: .65, roughness: .25 });
  const bulbCount = 155, points = [];
  for (let i = 0; i < 460; i++) {
    const t = i / 459, y = 1.02 + t * 5.1, a = t * Math.PI * 2 * 4.75 + .5;
    const r = radiusAt(y) + .11; points.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
  }
  const garland = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 459, .012, 5, false), gold); tree.add(garland);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.032, 7, 6), bulbMaterial, bulbCount);
  const glowPositions = new Float32Array(bulbCount * 3);
  for (let i = 0; i < bulbCount; i++) {
    const p = points[Math.floor(i / (bulbCount - 1) * (points.length - 1))];
    dummy.position.copy(p); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bulbs.setMatrixAt(i, dummy.matrix);
    glowPositions.set([p.x, p.y, p.z], i * 3);
  }
  const glowGeometry = new THREE.BufferGeometry(); glowGeometry.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
  const glowGroup = new THREE.Points(glowGeometry, glowMaterial); tree.add(glowGroup);
  bulbs.instanceMatrix.needsUpdate = true; tree.add(bulbs);
  const topper = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape(.42), { depth: .12, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .045, bevelThickness: .04 }), material(0xffd988, { metalness: .5, roughness: .22, emissive: 0xffb74b, emissiveIntensity: .55 }));
  topper.position.set(0, 6.66, 0); topper.rotation.y = -.16; tree.add(topper);
  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffcb79, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .64 }));
  starGlow.position.set(0, 6.68, -.12); starGlow.scale.setScalar(2.4); tree.add(starGlow);
  const starLight = new THREE.PointLight(0xffd792, 4, 4); starLight.position.set(0, 6.55, .5); tree.add(starLight);

  const baubleMaterials = [material(0xe8c78a, { metalness: .7, roughness: .2 }), material(0xae4e58, { metalness: .38, roughness: .24 }), material(0xd4e3e1, { metalness: .35, roughness: .18 })];
  const sphere = new THREE.SphereGeometry(1, 16, 12);
  const baubles = baubleMaterials.map((entry, i) => {
    const mesh = new THREE.InstancedMesh(sphere, entry, Math.ceil((34 - i) / 3)); mesh.castShadow = true; tree.add(mesh); return mesh;
  });
  for (let i = 0; i < 34; i++) {
    const y = 1.1 + random() * 4.6, a = random() * Math.PI * 2, radius = radiusAt(y) + .12, size = .075 + random() * .055;
    dummy.position.set(Math.sin(a) * radius, y, Math.cos(a) * radius); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(size); dummy.updateMatrix();
    baubles[i % 3].setMatrixAt(Math.floor(i / 3), dummy.matrix);
  }
  for (const mesh of baubles) mesh.instanceMatrix.needsUpdate = true;
  const ground = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), snowMaterial); ground.scale.set(2.95, .14, 2.05); ground.position.y = .08; ground.receiveShadow = true; scene.add(ground);
  const floorGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x77a5b9, opacity: .18, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  floorGlow.position.set(0, .15, -1.2); floorGlow.scale.set(10, 2.7, 1); scene.add(floorGlow);
  const distantLights = new THREE.Group(); scene.add(distantLights);
  for (let i = 0; i < 18; i++) {
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: i % 3 === 0 ? 0x87bbd9 : 0xf8d18f, opacity: .12 + random() * .14, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    haze.userData.opacity = haze.material.opacity;
    haze.position.set((random() - .5) * 9, .6 + random() * 6.5, -3 - random() * 2); haze.scale.setScalar(.35 + random() * .9); distantLights.add(haze);
  }
  function giftBox(x, z, width, height, boxColor) {
    const group = new THREE.Group(); const boxMaterial = material(boxColor, { roughness: .36, metalness: .12 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, width * .85), boxMaterial); body.position.y = height / 2; body.castShadow = true; group.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(width + .045, .075, width * .85 + .045), boxMaterial); lid.position.y = height + .015; group.add(lid);
    const ribbon1 = new THREE.Mesh(new THREE.BoxGeometry(width * .16, height + .1, width * .86), gold); ribbon1.position.y = height / 2; group.add(ribbon1);
    const ribbon2 = new THREE.Mesh(new THREE.BoxGeometry(width + .01, height + .105, width * .14), gold); ribbon2.position.y = height / 2; group.add(ribbon2);
    for (let side of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(width * .13, .025, 7, 20), gold); loop.position.set(side * width * .11, height + .13, 0); loop.rotation.set(.2, side * .25, side * -.5); loop.scale.y = .6; group.add(loop);
    }
    group.position.set(x, .15, z); group.rotation.y = (random() - .5) * .5; scene.add(group);
  }
  giftBox(-1.55, 1.12, .65, .57, 0x934b5b); giftBox(1.35, 1.05, .59, .39, 0xc2a371); giftBox(1.78, .58, .43, .68, 0x527b7d);

  const snowCount = 180, snowPositions = new Float32Array(snowCount * 3), snowSpeeds = [];
  for (let i = 0; i < snowCount; i++) { snowPositions[i * 3] = (random() - .5) * 11; snowPositions[i * 3 + 1] = random() * 9; snowPositions[i * 3 + 2] = (random() - .5) * 8; snowSpeeds.push(.003 + random() * .006); }
  const snowGeometry = new THREE.BufferGeometry(); snowGeometry.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowflakes = new THREE.Points(snowGeometry, new THREE.PointsMaterial({ color: 0xeaf4ff, size: .065, map: glow, transparent: true, opacity: .65, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(snowflakes);
  const textureLoader = new THREE.TextureLoader(), textures = new Map(), objects = new Map();
  const surfacePicker = createTreeSurfacePicker(camera, tree), projected = new THREE.Vector3();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let buttons = new Map(), turn = 0, targetTurn = 0, snowOn = true, lightsOn = true;
  let alive = true, contextLost = false, visible = true, width = 0, height = 0, animationFrame = 0;
  let dirty = true, projectionDirty = true, threadsDirty = true, hasSynced = false, sceneRevealed = false;
  let previous = 0, lastRenderTime = 0, pendingTextures = 0, snowAmount = motion.matches ? 0 : 1, lightAmount = 1;
  let themeName = 'forest', appearanceName = 'dark';
  const appearance = { ...APPEARANCES.dark };
  const colorTargets = [
    [foliageMaterial.color, new THREE.Color(theme.leaf)], [needles.material.color, new THREE.Color(theme.tips)],
    [rim.color, new THREE.Color(theme.rim)], [snowMaterial.color, new THREE.Color(theme.snow)],
    [glowMaterial.color, new THREE.Color(theme.glow)],
  ];
  const revealAnimations = new Set();

  // All hanging threads share one draw call, including their individual fade opacity.
  let threadCapacity = 32;
  const threadGeometry = new THREE.BufferGeometry();
  const threadMaterial = new THREE.LineBasicMaterial({ color: 0xd9c189, vertexColors: true, transparent: true, opacity: .85, depthWrite: false });
  const threads = new THREE.LineSegments(threadGeometry, threadMaterial); threads.frustumCulled = false; tree.add(threads);
  function allocateThreads() {
    while (threadCapacity < objects.size) threadCapacity *= 2;
    // Release old attribute buffers when the shared capacity grows.
    threadGeometry.dispose();
    threadGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(threadCapacity * 6), 3).setUsage(THREE.DynamicDrawUsage));
    threadGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(threadCapacity * 8), 4).setUsage(THREE.DynamicDrawUsage));
    threadsDirty = true;
  }
  allocateThreads();

  // These samples surround actual renderer.render calls, not an independent RAF clock.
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
      points: renderer.info.render.points, lines: renderer.info.render.lines,
      pixelRatio: renderer.getPixelRatio(), mode,
    });
  }
  const canRender = () => alive && !contextLost && !document.hidden && visible && width > 0 && height > 0;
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
    context.fillStyle = '#e8cf9a'; context.fillRect(41, 6, 14, 12);
    context.fillStyle = gradient; context.beginPath(); context.arc(48, 52, 37, 0, Math.PI * 2); context.fill();
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.userData.ready = true;
    return texture;
  }
  function getTexture(type, color) {
    let url = TYPES[type].image;
    // Character assets do not vary by ornament color, so reuse their GPU texture.
    const key = url || `${type}:${color}`;
    if (textures.has(key)) return textures.get(key);
    if (!url) {
      const svg = ornamentArt(type, color).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" ');
      url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }
    pendingTextures++;
    const texture = textureLoader.load(url, loaded => {
      pendingTextures--; loaded.userData.ready = true;
      if (alive) requestRender(); else loaded.dispose();
    }, undefined, () => {
      pendingTextures--; texture.dispose();
      if (!alive) return;
      const fallback = fallbackTexture(); textures.set(key, fallback);
      for (const entry of objects.values()) if (entry.sprite.material.map === texture) entry.sprite.material.map = fallback;
      stage.dataset.textureFallback = 'true'; requestRender();
    });
    texture.colorSpace = THREE.SRGBColorSpace; texture.userData.ready = false; textures.set(key, texture); return texture;
  }
  function targetEntry(entry, immediate = false) {
    const item = { ...entry.item, ...entry.previewPatch };
    positionOf(item, entry.targetPosition);
    const size = .59 * item.size;
    entry.targetScale.set(size * (item.type === 'stand' ? .65 : 1), size * (item.type === 'stand' ? 1.18 : 1), 1);
    entry.targetRotation = -item.rotation * Math.PI / 180;
    if (immediate || motion.matches) {
      entry.group.position.copy(entry.targetPosition); entry.sprite.scale.copy(entry.targetScale);
      entry.sprite.material.rotation = entry.targetRotation;
    }
    projectionDirty = true; threadsDirty = true;
  }
  function removeEntry(id, entry) {
    tree.remove(entry.group); entry.sprite.material.dispose(); objects.delete(id);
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
        const group = new THREE.Group();
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: getTexture(item.type, item.color), transparent: true, depthWrite: false, depthTest: false }));
        group.add(sprite); tree.add(group);
        entry = { group, sprite, targetPosition: new THREE.Vector3(), targetScale: new THREE.Vector3(), targetRotation: 0,
          opacity: sceneRevealed && !motion.matches ? 0 : 1, targetOpacity: 1, previewPatch: {}, removing: false };
        objects.set(item.id, entry);
      } else if (entry.item.type !== item.type || entry.item.color !== item.color) {
        entry.sprite.material.map = getTexture(item.type, item.color);
      }
      // Unrelated SSE updates must not overwrite an in-progress local manipulation.
      for (const property of Object.keys(entry.previewPatch)) {
        if (Math.abs(item[property] - entry.previewPatch[property]) < .0001) delete entry.previewPatch[property];
      }
      entry.item = { ...item }; entry.removing = false; entry.targetOpacity = 1;
      targetEntry(entry, isNew || !sceneRevealed);
      const button = buttons.get(item.id); if (button) button.classList.add('ornament-3d');
    }
    if (objects.size > threadCapacity) allocateThreads();
    hasSynced = true; requestRender(true);
  }
  function preview(id, patch) {
    const entry = objects.get(id); if (!alive || !entry || entry.removing) return false;
    if (patch == null) entry.previewPatch = {};
    else for (const property of ['x', 'y', 'size', 'rotation']) {
      if (Number.isFinite(patch[property])) entry.previewPatch[property] = patch[property];
    }
    targetEntry(entry, patch != null);
    updateProjection(); requestRender(); return true;
  }
  function updateProjection() {
    tree.updateMatrixWorld(true); camera.updateMatrixWorld();
    for (const [id, entry] of objects) {
      const button = buttons.get(id); if (!button) continue;
      let left, top, zIndex = '';
      if (!sceneRevealed) {
        left = (entry.previewPatch.x ?? entry.item.x) + '%'; top = (entry.previewPatch.y ?? entry.item.y) + '%';
      } else {
        entry.group.getWorldPosition(projected); projected.project(camera);
        left = ((projected.x * .5 + .5) * 100).toFixed(4) + '%'; top = ((-projected.y * .5 + .5) * 100).toFixed(4) + '%';
        zIndex = String(Math.round((1 - projected.z) * 10000));
      }
      if (button.style.left !== left) button.style.left = left;
      if (button.style.top !== top) button.style.top = top;
      if (button.style.zIndex !== zIndex) button.style.zIndex = zIndex;
    }
    projectionDirty = false;
  }
  function updateThreads() {
    const positions = threadGeometry.attributes.position.array, colors = threadGeometry.attributes.color.array;
    let index = 0;
    for (const entry of objects.values()) {
      const p = entry.group.position, offset = index * 6, colorOffset = index * 8;
      positions[offset] = p.x; positions[offset + 1] = p.y + .18; positions[offset + 2] = p.z - .04;
      positions[offset + 3] = p.x; positions[offset + 4] = p.y + .55; positions[offset + 5] = p.z - .17;
      for (let vertex = 0; vertex < 2; vertex++) {
        const at = colorOffset + vertex * 4;
        colors[at] = colors[at + 1] = colors[at + 2] = 1; colors[at + 3] = entry.opacity;
      }
      index++;
    }
    threadGeometry.setDrawRange(0, index * 2);
    threadGeometry.attributes.position.needsUpdate = true; threadGeometry.attributes.color.needsUpdate = true;
    threads.visible = index > 0; threadsDirty = false;
  }
  function setThemeTargets() {
    const next = THEMES[themeName];
    [next.leaf, next.tips, next.rim, next.snow, next.glow].forEach((value, i) => colorTargets[i][1].set(value));
    if (appearanceName === 'light') colorTargets[3][1].lerp(new THREE.Color(0xffffff), .17);
  }
  function applyAtmosphere() {
    snowflakes.visible = snowAmount > 0 && !motion.matches; snowflakes.material.opacity = .65 * snowAmount;
    const lit = lightAmount > 0;
    glowGroup.visible = bulbs.visible = starGlow.visible = starLight.visible = distantLights.visible = lit;
    glowMaterial.opacity = .78 * lightAmount; bulbMaterial.opacity = lightAmount;
    starGlow.material.opacity = .64 * lightAmount; starLight.intensity = 4 * lightAmount;
    topper.material.emissiveIntensity = .12 + .43 * lightAmount;
    for (const haze of distantLights.children) haze.material.opacity = haze.userData.opacity * lightAmount * appearance.haze;
    hemi.intensity = appearance.hemisphere; warm.intensity = appearance.warm; rim.intensity = appearance.rim; fill.intensity = appearance.fill;
    floorGlow.material.opacity = appearance.floor; renderer.toneMappingExposure = appearance.exposure;
  }
  function settleMotion() {
    if (turn !== targetTurn) renderer.shadowMap.needsUpdate = true;
    turn = targetTurn; tree.rotation.y = turn;
    for (const [id, entry] of objects) {
      if (entry.removing) { removeEntry(id, entry); continue; }
      targetEntry(entry, true); entry.opacity = entry.sprite.material.map.userData.ready ? 1 : 0;
      entry.sprite.material.opacity = entry.opacity;
    }
    for (const [current, target] of colorTargets) current.copy(target);
    Object.assign(appearance, APPEARANCES[appearanceName]);
    lightAmount = lightsOn ? 1 : 0; snowAmount = snowOn && !motion.matches ? 1 : 0;
    applyAtmosphere(); projectionDirty = true; threadsDirty = true;
  }
  function advance(seconds, now) {
    if (motion.matches) { settleMotion(); return false; }
    let moving = false;
    const follow = 1 - Math.exp(-seconds / MOTION.follow), tint = 1 - Math.exp(-seconds / MOTION.color);
    if (turn !== targetTurn) {
      turn = damp(turn, targetTurn, seconds, MOTION.follow, .0002); tree.rotation.y = turn;
      renderer.shadowMap.needsUpdate = true; projectionDirty = true; moving ||= turn !== targetTurn;
    }
    for (const [id, entry] of objects) {
      const positionChanged = !entry.group.position.equals(entry.targetPosition), scaleChanged = !entry.sprite.scale.equals(entry.targetScale);
      if (positionChanged) {
        if (entry.group.position.distanceToSquared(entry.targetPosition) < .000001) entry.group.position.copy(entry.targetPosition);
        else entry.group.position.lerp(entry.targetPosition, follow);
        projectionDirty = true; threadsDirty = true; moving = true;
      }
      if (scaleChanged) {
        if (entry.sprite.scale.distanceToSquared(entry.targetScale) < .000001) entry.sprite.scale.copy(entry.targetScale);
        else entry.sprite.scale.lerp(entry.targetScale, follow);
        moving = true;
      }
      if (entry.sprite.material.rotation !== entry.targetRotation) {
        entry.sprite.material.rotation = damp(entry.sprite.material.rotation, entry.targetRotation, seconds, MOTION.follow);
        moving = true;
      }
      const opacityTarget = entry.sprite.material.map.userData.ready ? entry.targetOpacity : 0;
      if (entry.opacity !== opacityTarget) {
        entry.opacity = damp(entry.opacity, opacityTarget, seconds, MOTION.fade, .005);
        entry.sprite.material.opacity = entry.opacity; threadsDirty = true; moving = true;
      }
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
    const nextSnow = snowOn ? 1 : 0, nextLight = lightsOn ? 1 : 0;
    if (snowAmount !== nextSnow || lightAmount !== nextLight) {
      snowAmount = damp(snowAmount, nextSnow, seconds, MOTION.fade, .005);
      lightAmount = damp(lightAmount, nextLight, seconds, MOTION.fade, .005); moving = true;
    }
    applyAtmosphere();
    if (sceneRevealed && snowAmount > 0) {
      const p = snowGeometry.attributes.position.array, delta = seconds * 60;
      for (let i = 0; i < snowCount; i++) {
        p[i * 3 + 1] -= snowSpeeds[i] * delta;
        p[i * 3] += Math.sin(now * .0003 + i) * .0008 * delta;
        if (p[i * 3 + 1] < .1) p[i * 3 + 1] = 9;
      }
      snowGeometry.attributes.position.needsUpdate = true;
    }
    return moving;
  }
  function cancelReveal() { for (const animation of revealAnimations) animation.cancel(); revealAnimations.clear(); }
  function revealScene() {
    sceneRevealed = true; renderer.domElement.style.opacity = '1';
    stage.classList.add('has-3d'); stage.dataset.sceneReady = 'true';
    updateProjection();
    if (motion.matches) return;
    const animation = renderer.domElement.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.22,1,.36,1)' });
    revealAnimations.add(animation);
    animation.finished.then(() => revealAnimations.delete(animation), () => revealAnimations.delete(animation));
  }
  function frame(now) {
    animationFrame = 0;
    if (!canRender()) { previous = 0; lastRenderTime = 0; return; }
    const started = performance.now(), seconds = previous ? Math.min((now - previous) / 1000, .05) : 1 / 60;
    previous = now;
    const moving = advance(seconds, now);
    const reveal = !sceneRevealed && hasSynced && pendingTextures === 0;
    if (reveal) for (const entry of objects.values()) {
      entry.opacity = entry.targetOpacity; entry.sprite.material.opacity = entry.opacity; threadsDirty = true;
    }
    if (projectionDirty) updateProjection();
    if (threadsDirty) updateThreads();
    dirty = false;
    renderer.render(scene, camera);
    if (lastRenderTime) { intervals.push(started - lastRenderTime); if (intervals.length > 600) intervals.shift(); }
    lastRenderTime = started; renderedFrames++;
    costs.push(performance.now() - started); if (costs.length > 600) costs.shift();
    if (reveal) revealScene();
    const continuing = moving || dirty || (sceneRevealed && snowAmount > 0 && !motion.matches);
    if (now - lastStatsTime > 500 || !continuing) { publishStats(continuing ? 'active' : 'idle'); lastStatsTime = now; }
    if (continuing) queueFrame(); else { previous = 0; lastRenderTime = 0; }
  }
  function resize() {
    if (!alive) return;
    width = stage.clientWidth; height = stage.clientHeight;
    if (!width || !height) { stopFrame('offscreen'); return; }
    const pixelRatio = Math.min(devicePixelRatio || 1, width <= 430 ? 1.5 : 1.8);
    if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false); camera.aspect = width / height;
    // Fit the complete snow base and tree independently of the mobile sheet height.
    const distance = Math.max(8.2, 6.15 / camera.aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.set(0, 3.9, distance); camera.lookAt(0, 3.35, 0); camera.updateProjectionMatrix();
    requestRender(true);
  }
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(stage);
  const visibilityObserver = new IntersectionObserver(entries => {
    const wasVisible = visible; visible = entries[0].isIntersecting;
    if (!visible) stopFrame('offscreen');
    else { if (!wasVisible) settleMotion(); requestRender(true); }
  }, { rootMargin: '80px' }); visibilityObserver.observe(stage);
  function onVisibilityChange() {
    if (document.hidden) stopFrame('hidden'); else { settleMotion(); requestRender(true); }
  }
  function onMotionChange() { cancelReveal(); settleMotion(); requestRender(true); }
  function onContextLost(event) {
    event.preventDefault(); contextLost = true; stopFrame('context-lost'); cancelReveal();
    sceneRevealed = false; renderer.domElement.style.opacity = '0'; stage.classList.remove('has-3d');
    delete stage.dataset.sceneReady; updateProjection();
  }
  function onContextRestored() {
    if (!alive) return;
    contextLost = false; renderer.shadowMap.needsUpdate = true; settleMotion(); requestRender(true);
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  motion.addEventListener('change', onMotionChange);
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
  resize();
  return {
    sync, preview,
    turnBy(angle) { if (!alive) return; targetTurn = clamp(targetTurn + angle, -.6, .6); requestRender(); },
    resetView() { if (!alive) return; targetTurn = 0; requestRender(); },
    get angle() { return turn; },
    set angle(value) {
      if (!alive || !Number.isFinite(value)) return;
      turn = targetTurn = clamp(value, -.6, .6); tree.rotation.y = turn; renderer.shadowMap.needsUpdate = true;
      updateProjection(); requestRender();
    },
    pick(clientX, clientY, hint) { return surfacePicker.pick(clientX, clientY, stage.getBoundingClientRect(), hint); },
    project(point) { return surfacePicker.project(point); },
    setTheme(name) {
      if (!alive) return;
      themeName = Object.hasOwn(THEMES, name) ? name : 'forest'; setThemeTargets(); requestRender();
    },
    setAppearance(name) {
      if (!alive) return;
      appearanceName = name === 'light' ? 'light' : 'dark'; setThemeTargets(); requestRender();
    },
    setAtmosphere(snow, lights) {
      if (!alive) return;
      snowOn = Boolean(snow); lightsOn = Boolean(lights); requestRender();
    },
    destroy() {
      if (!alive) return;
      alive = false; stopFrame('destroyed'); cancelReveal(); resizeObserver.disconnect(); visibilityObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange); motion.removeEventListener('change', onMotionChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost); renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      sceneRevealed = false; stage.classList.remove('has-3d'); delete stage.dataset.sceneReady; updateProjection();
      const geometries = new Set(), materials = new Set();
      scene.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) for (const entry of Array.isArray(object.material) ? object.material : [object.material]) materials.add(entry);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const entry of materials) entry.dispose();
      for (const texture of new Set([glow, ...textures.values()])) texture.dispose();
      warm.shadow.dispose(); surfacePicker.dispose(); objects.clear(); textures.clear();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}
