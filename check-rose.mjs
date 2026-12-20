import * as THREE from 'three';
import { createRose } from './src/three/roseBuilder.js';
import { TIERS } from './src/three/qualityTiers.js';

const entries = Array.from({ length: 95 }, (_, i) => ({
  index: i,
  uvRect: new THREE.Vector4(0.1, 0.1, 0.2, 0.2),
  aspect: [1.6, 2.8, 3.5, 4.6, 5.8, 7.2, 9.5, 11.5][i % 8],
}));
const atlas = { texture: new THREE.Texture(), entries };
const uniforms = {
  uTime: { value: 0 },
  uSwayStrength: { value: 0.35 },
  uFilterActive: { value: 0 },
};

let failures = 0;
const fail = (msg) => {
  failures++;
  console.error('FAIL:', msg);
};

for (const tier of Object.values(TIERS)) {
  const { group, pickables } = createRose({
    headPos: new THREE.Vector3(0, 0.45, 0),
    basePos: new THREE.Vector3(-0.18, -3.1, -0.1),
    scale: 1.05,
    atlas,
    tier,
    uniforms,
    seedOffset: 0,
  });
  group.updateMatrixWorld(true);

  // Bloom words are sampled on the surface; nodes on the axis are skipped, so
  // the count is an upper bound: 2 faces * theta * x.
  const petalTotal = tier.bloomTheta * tier.bloomX * 2; // both petal faces (max)
  const sepalTotal = Math.floor(tier.sepalWords / 5) * 5;
  const compoundLeaves = 2;
  const leaflets = 3;
  const wordsPerLeaflet = Math.floor(Math.floor(tier.leafWords / compoundLeaves) / leaflets);
  const leafTotal = compoundLeaves * leaflets * wordsPerLeaflet;
  const expected = petalTotal + sepalTotal + tier.stemWords + tier.thornWords + leafTotal;

  if (pickables.length !== expected) {
    fail(`${tier.name}: pickables ${pickables.length} != expected ${expected}`);
  }

  let maxY = -Infinity;
  let minHeadY = Infinity;
  let maxR = 0;
  let maxSX = 0;
  let maxSY = 0;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();

  group.traverse((o) => {
    if (!o.isInstancedMesh) return;
    const isHead = o.parent !== group;
    const arr = o.instanceMatrix.array;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) fail(`${tier.name}: non-finite matrix value at [${i}]`);
    }
    for (let i = 0; i < o.count; i++) {
      m.fromArray(arr, i * 16);
      p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
      if (isHead) {
        maxY = Math.max(maxY, p.y);
        minHeadY = Math.min(minHeadY, p.y);
        maxR = Math.max(maxR, Math.hypot(p.x, p.z));
        // Column lengths of R*S are the true local scales (elements[0]/[5] mix rotation in)
        maxSX = Math.max(maxSX, Math.hypot(m.elements[0], m.elements[1], m.elements[2]));
        maxSY = Math.max(maxSY, Math.hypot(m.elements[4], m.elements[5], m.elements[6]));
      }
    }
  });

  const gobletH = maxY - minHeadY;
  // Goblet, not a disc: head must be taller than its radius and narrower than tall-ish
  if (gobletH < maxR) fail(`${tier.name}: height ${gobletH.toFixed(3)} <= radius ${maxR.toFixed(3)} (flat disc)`);
  if (maxR > 1.3) fail(`${tier.name}: head radius ${maxR.toFixed(3)} too wide (minDistance 1.45 unsafe)`);
  // Rim words must actually be large/readable, not needle lines
  if (maxSY < 0.09) fail(`${tier.name}: tallest word ${maxSY.toFixed(3)} too small`);

  console.log(
    `PASS ${tier.name}: pickables=${pickables.length} gobletH=${gobletH.toFixed(3)} maxR=${maxR.toFixed(3)} maxWordW=${maxSX.toFixed(2)} maxWordH=${maxSY.toFixed(3)}`
  );
}

if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('all geometry invariants hold');
