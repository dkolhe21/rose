import * as THREE from 'three';
import { createRose } from './src/three/roseBuilder.js';
import { TIERS } from './src/three/qualityTiers.js';

// Mirror real aspect distribution: short phrases ~1.5, long scripts up to ~12
const entries = Array.from({ length: 95 }, (_, i) => ({
  index: i,
  uvRect: new THREE.Vector4(0.1, 0.1, 0.2, 0.2),
  aspect: [1.6, 2.8, 3.5, 4.6, 5.8, 7.2, 9.5, 11.5][i % 8],
}));
const atlas = { texture: new THREE.Texture(), entries };
const uniforms = {
  uTime: { value: 0 },
  uSwayStrength: { value: 0 },
  uFilterActive: { value: 0 },
};

const TARGET = new THREE.Vector3(0, 0.3, 0); // orbit target in sceneManager
let failures = 0;
const fail = (msg) => {
  failures++;
  console.error('FAIL:', msg);
};

for (const tier of Object.values(TIERS)) {
  const { group, pickables } = createRose({
    headPos: new THREE.Vector3(0, 0.45, 0),
    basePos: new THREE.Vector3(-0.25, -3.6, -0.35),
    lookTarget: new THREE.Vector3(0, 0.55, 4.0),
    scale: 1.05,
    atlas,
    tier,
    uniforms,
    seedOffset: 0,
  });
  group.updateMatrixWorld(true);

  // Instance wiring: pickables = bud + petals + stem + leaves (glow copies excluded)
  const petalTotal = tier.whorls.reduce((acc, w) => acc + w.count * w.cols * w.rows, 0);
  const sepalTotal = Math.floor(tier.sepalWords / 5) * 5;
  const expected =
    tier.budCount +
    petalTotal +
    sepalTotal +
    tier.stemWords +
    Math.floor(tier.leafWords / 2) * 2;
  if (pickables.length !== expected) {
    fail(`${tier.name}: pickables ${pickables.length} != expected ${expected}`);
  }

  let headMaxDist = 0;
  let maxZ = -Infinity;
  let maxSX = 0;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();

  group.traverse((o) => {
    if (!o.isInstancedMesh) return;
    // Bud & petals are parented to headGroup; the stem hangs 3.6 below and is excluded
    const isHead = o.parent !== group;
    const arr = o.instanceMatrix.array;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) fail(`${tier.name}: non-finite matrix value at [${i}]`);
    }
    for (let i = 0; i < o.count; i++) {
      m.fromArray(arr, i * 16);
      p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
      if (isHead) {
        headMaxDist = Math.max(headMaxDist, p.distanceTo(TARGET));
        maxSX = Math.max(maxSX, m.elements[0]); // x scale = sx * glow
      }
      maxZ = Math.max(maxZ, p.z);
    }
  });

  // minDistance 1.55 must clear the bloom: head extent from orbit target < 1.5
  if (headMaxDist >= 1.5) fail(`${tier.name}: head reaches ${headMaxDist.toFixed(3)} from target (minDistance 1.55 unsafe)`);
  // Bud dome must rise toward the viewer (front of flower, not flat)
  if (maxZ < 0.45) fail(`${tier.name}: bud peak z=${maxZ.toFixed(3)} — dome not raised`);
  // fitSize cap must not let a word run away across the flower
  if (maxSX > 1.4) fail(`${tier.name}: widest word sx=${maxSX.toFixed(2)} exceeds 1.4`);

  console.log(
    `PASS ${tier.name}: pickables=${pickables.length} headDist=${headMaxDist.toFixed(3)} ` +
      `budZ=${maxZ.toFixed(3)} maxWordW=${maxSX.toFixed(2)}`
  );
}

if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('all geometry invariants hold');
