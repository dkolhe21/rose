import * as THREE from 'three';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~137.508 deg
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Shared custom ShaderMaterial for instanced word quads.
 * - Atlas UV slicing via aUvRect (u0, v0, u1, v1)
 * - Per-instance tinting via instanceColor
 * - Gentle GPU sway + slow petal breathing (+/- 3 deg) via uTime, aPhase, aBendFactor
 * - Language filter dimming/highlighting via aHighlight & uFilterActive
 */
export function createWordMaterial(atlasTexture, uniforms, { additiveGlow = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTexture },
      uTime: uniforms.uTime,
      uSwayStrength: uniforms.uSwayStrength,
      uFilterActive: uniforms.uFilterActive,
      uOpacity: { value: additiveGlow ? 0.16 : 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aUvRect;
      attribute float aPhase;
      attribute float aBendFactor;
      attribute float aHighlight;

      uniform float uTime;
      uniform float uSwayStrength;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vHighlight;

      void main() {
        vUv = mix(aUvRect.xy, aUvRect.zw, uv);
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif
        vHighlight = aHighlight;

        vec4 localPos = instanceMatrix * vec4(position, 1.0);

        // Slow petal breathing (+/- ~3 deg radial open/close)
        float breath = sin(uTime * 0.75 + aPhase) * 0.048 * aBendFactor;
        localPos.xz *= (1.0 + breath);
        localPos.y -= abs(breath) * 0.18 * aBendFactor;

        vec4 worldPos = modelMatrix * localPos;

        // Gentle breeze sway scaled by height
        float t = uTime * 0.85 + aPhase * 0.5;
        worldPos.x += sin(t) * 0.035 * aBendFactor * uSwayStrength;
        worldPos.z += cos(t * 0.75 + 0.8) * 0.025 * aBendFactor * uSwayStrength;

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform float uFilterActive;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vHighlight;

      void main() {
        vec4 tex = texture2D(uAtlas, vUv);
        if (tex.a < ${additiveGlow ? '0.15' : '0.26'}) discard;

        float dim = mix(1.0, mix(0.14, 1.45, vHighlight), uFilterActive);
        vec3 col = vColor * dim;
        // Backfaces (far-side petals seen through gaps) stay muted so layering reads
        if (!gl_FrontFacing) col *= 0.7;

        gl_FragColor = vec4(col, tex.a * uOpacity);
      }
    `,
    side: THREE.DoubleSide,
    transparent: additiveGlow,
    depthWrite: !additiveGlow,
    blending: additiveGlow ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/**
 * Builds one 3D word-rose (+Y is up along the flower axis):
 * 1. Phyllotaxis cupped petals (~28-32 individual curved 3D sheets)
 * 2. 5 pointed green calyx sepals curling downward under the hip
 * 3. S-curve stem with small word-thorns & compound 3-leaflet leaves with midribs
 */
export function createRose({
  headPos,
  basePos,
  scale = 1.0,
  atlas,
  tier,
  uniforms,
  seedOffset = 0,
}) {
  const group = new THREE.Group();
  const baseGeo = new THREE.PlaneGeometry(1, 1);

  // Flower head sits at headPos with +Y straight up along the goblet axis
  const headGroup = new THREE.Group();
  headGroup.position.copy(headPos);
  group.add(headGroup);

  const entries = atlas.entries;
  const pickables = [];
  const meshes = [];

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const worldVec = new THREE.Vector3();
  const qAlign = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();

  const _basisM = new THREE.Matrix4();
  const _orthoU = new THREE.Vector3();
  const _orthoV = new THREE.Vector3();
  function makeQuatFromBasis(tangentX, normalZ) {
    _orthoU.copy(tangentX).normalize();
    _orthoV.crossVectors(normalZ, _orthoU).normalize();
    _orthoU.crossVectors(_orthoV, normalZ).normalize();
    _basisM.makeBasis(_orthoU, _orthoV, normalZ);
    return new THREE.Quaternion().setFromRotationMatrix(_basisM);
  }

  function makeQuat(normal, spin) {
    qAlign.setFromUnitVectors(Z_AXIS, normal);
    qSpin.setFromAxisAngle(Z_AXIS, spin);
    return new THREE.Quaternion().copy(qAlign).multiply(qSpin);
  }

  // Size a word to fill its slot (slight overlap packs the petal surface solid).
  function fitSize(base, slot, aspect) {
    const fit = slot / aspect;
    const sz = Math.min(base, Math.max(fit, base * 0.55));
    return Math.min(sz, (slot * 1.9) / aspect);
  }

  function buildPartMesh(instances, parentGroup, { additiveGlow = false } = {}) {
    const count = instances.length;
    const mat = createWordMaterial(atlas.texture, uniforms, { additiveGlow });
    const mesh = new THREE.InstancedMesh(baseGeo, mat, count);

    const uvRects = new Float32Array(count * 4);
    const phases = new Float32Array(count);
    const bends = new Float32Array(count);
    const highlights = new Float32Array(count);
    const entryIndices = new Uint16Array(count);

    parentGroup.updateMatrixWorld(true);

    for (let i = 0; i < count; i++) {
      const inst = instances[i];
      const entry = entries[inst.entryIndex];

      dummy.position.copy(inst.pos);
      dummy.quaternion.copy(inst.quat);
      const glowScale = additiveGlow ? 1.12 : 1.0;
      dummy.scale.set(inst.sx * glowScale, inst.sy * glowScale, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, inst.color);

      uvRects[i * 4 + 0] = entry.uvRect.x;
      uvRects[i * 4 + 1] = entry.uvRect.y;
      uvRects[i * 4 + 2] = entry.uvRect.z;
      uvRects[i * 4 + 3] = entry.uvRect.w;

      phases[i] = inst.phase;
      bends[i] = inst.bend;
      highlights[i] = 1.0;
      entryIndices[i] = inst.entryIndex;

      if (!additiveGlow) {
        worldVec.copy(inst.pos).applyMatrix4(parentGroup.matrixWorld);
        pickables.push({
          worldPos: worldVec.clone(),
          entryIndex: inst.entryIndex,
        });
      }
    }

    mesh.geometry = baseGeo.clone();
    mesh.geometry.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(uvRects, 4));
    mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    mesh.geometry.setAttribute('aBendFactor', new THREE.InstancedBufferAttribute(bends, 1));
    const hlAttr = new THREE.InstancedBufferAttribute(highlights, 1);
    mesh.geometry.setAttribute('aHighlight', hlAttr);

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;

    parentGroup.add(mesh);
    meshes.push({ mesh, entryIndices, hlAttr });
    return mesh;
  }

  // Color palette: deep crimson (#5a0012) -> rich red (#d1122f) -> rose-pink (#ff4d6d)
  const cBase = new THREE.Color(0x5a0012);
  const cMid = new THREE.Color(0xd1122f);
  const cRim = new THREE.Color(0xff4d6d);

  // 1. BLOOM — words sampled on Paul Nylander's parametric rose surface
  // (https://nylander.wordpress.com/2006/06/21/rose-shaped-parametric-surface/):
  // theta sweeps the petal spiral from the bud out to the open rim, x runs across
  // each petal from its attachment to its free margin. Math only, re-implemented.
  const THETA_MAX = 15 * Math.PI;
  const PHI_MAX = Math.PI / 2;

  function rosePoint(x, theta) {
    const phi = PHI_MAX * Math.exp(-theta / (8 * Math.PI));
    const m = ((3.6 * theta) % (2 * Math.PI)) / Math.PI; // 0..2, one petal lobe per turn
    const X = 1 - 0.5 * (1.25 * (1 - m) ** 2 - 0.25) ** 2;
    const yy = 1.95653 * x * x * (1.27689 * x - 1) ** 2 * Math.sin(phi);
    const r = X * (x * Math.sin(phi) + yy * Math.cos(phi));
    // Height along the flower axis: the sheet stands near-vertical in the bud
    // (phi ~ 90deg) and flattens outward, so the cup opens upward.
    const h = X * (x * Math.cos(phi) - yy * Math.sin(phi));
    return new THREE.Vector3(r * Math.sin(theta), h, r * Math.cos(theta));
  }

  // Normalize the surface to a ~1-unit-radius bloom centered on the head origin
  let rawMaxR = 0;
  let rawMinH = Infinity;
  for (let ti = 0; ti <= 200; ti++) {
    const theta = (ti / 200) * THETA_MAX;
    for (let xi = 0; xi <= 8; xi++) {
      const p = rosePoint(xi / 8, theta);
      rawMaxR = Math.max(rawMaxR, Math.hypot(p.x, p.z));
      rawMinH = Math.min(rawMinH, p.y);
    }
  }
  const bloomScale = (1.0 * scale) / Math.max(rawMaxR, 1e-3);
  const bloomLift = -rawMinH * bloomScale;

  function bloomPoint(x, theta) {
    const p = rosePoint(x, theta);
    p.multiplyScalar(bloomScale);
    p.y += bloomLift;
    return p;
  }

  const petalInstances = [];
  const thetaSteps = tier.bloomTheta;
  const xSteps = tier.bloomX;
  const eps2 = 1e-3;

  for (let ti = 0; ti < thetaSteps; ti++) {
    const theta = ((ti + 0.5) / thetaSteps) * THETA_MAX;
    const tr = theta / THETA_MAX; // 0 = bud centre, 1 = open rim

    for (let xi = 0; xi < xSteps; xi++) {
      const x = (xi + 0.5) / xSteps;

      // Skip nodes where the petal margin folds past the axis (negative radius)
      const p = bloomPoint(x, theta);
      if (Math.hypot(p.x, p.z) < 1e-3) continue;

      const pX = bloomPoint(Math.min(1, x + eps2), theta).sub(p);
      const pT = bloomPoint(x, theta + eps2).sub(p);

      // Surface normal, flipped to face outward/upward (away from the axis)
      const n = new THREE.Vector3().crossVectors(pX, pT).normalize();
      const radial = new THREE.Vector3(p.x, 0.55 * scale, p.z);
      if (n.dot(radial) < 0) n.negate();

      // Local cell size decides the word size so the surface packs densely:
      // neighbor spacing = derivative length * parameter step
      const dT = (pT.length() / eps2) * (THETA_MAX / thetaSteps);
      // Spacing along the spiral governs word size; rows may overlap slightly
      // across the petal width, which packs the surface solid.
      const slotW = dT * 1.25;
      const entryIndex = (ti * xSteps + xi + seedOffset) % entries.length;
      const aspect = entries[entryIndex].aspect;
      const baseH = 0.09 * scale;
      const sz = Math.max(0.02 * scale, Math.min(baseH, slotW / aspect));

      // Depth grading: dark velvety heart -> rich red body -> bright rim
      // tr grades bud -> rim; x grades attachment -> petal margin.
      if (tr < 0.45 && x < 0.5) {
        tmpColor.copy(cBase).lerp(cMid, Math.max(tr / 0.45, x / 0.5) * 0.7);
      } else if (tr < 0.8) {
        tmpColor.copy(cMid).lerp(cRim, (tr - 0.45) / 0.35);
      } else {
        tmpColor.copy(cRim);
      }
      const depth = (0.45 + 0.55 * Math.pow(tr, 0.8)) * (0.55 + 0.45 * Math.pow(x, 0.6));
      const light = 0.68 + 0.32 * Math.max(0, n.x * 0.2 + n.y * 0.75 + n.z * 0.45);
      tmpColor.multiplyScalar(depth * light);
      if (tr > 0.85) tmpColor.lerp(cRim, (tr - 0.85) / 0.15 * 0.3);

      const pos = p.clone().addScaledVector(n, 0.002 + ((ti * 3 + xi) % 5) * 0.001);

      // Words run along the spiral (petal length); stack across the petal width
      petalInstances.push({
        pos,
        quat: makeQuatFromBasis(pT, n),
        sx: sz * aspect,
        sy: sz,
        color: tmpColor.clone(),
        entryIndex,
        phase: seedOffset + theta * 0.4 + x * 0.6,
        bend: 0.35 + tr * 0.65,
      });

      // Inner face so the cup reads from front and top views too
      const innerIndex = (entryIndex + 37) % entries.length;
      const innerAspect = entries[innerIndex].aspect;
      const innerSz = Math.max(0.02 * scale, Math.min(baseH, slotW / innerAspect));
      petalInstances.push({
        pos: p.clone().addScaledVector(n, -0.003),
        quat: makeQuatFromBasis(pT.clone().negate(), n.clone().negate()),
        sx: innerSz * innerAspect,
        sy: innerSz,
        color: tmpColor.clone(),
        entryIndex: innerIndex,
        phase: seedOffset + theta * 0.4 + x * 0.6,
        bend: 0.35 + tr * 0.65,
      });
    }
  }
  buildPartMesh(petalInstances, headGroup);
  if (tier.useFakeGlow) {
    buildPartMesh(petalInstances, headGroup, { additiveGlow: true });
  }

  // 2. 5 POINTED GREEN CALYX SEPALS curling downward under the bloom
  const sepalInstances = [];
  const sepalCount = 5;
  const wordsPerSepal = Math.floor(tier.sepalWords / sepalCount);
  for (let s = 0; s < sepalCount; s++) {
    const theta = (s / sepalCount) * Math.PI * 2 + 0.25;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let k = 0; k < wordsPerSepal; k++) {
      const f = (k + 0.5) / wordsPerSepal;
      const r = (0.14 + f * 0.48) * scale;
      const y = (-0.06 - f * 0.14 - f * f * 0.18) * scale;
      const pos = new THREE.Vector3(sinT * r, y, cosT * r);
      const tOut = new THREE.Vector3(sinT, -0.35 - f * 0.45, cosT).normalize();
      const n = new THREE.Vector3(sinT * 0.3, 0.9, cosT * 0.3).normalize();

      const entryIndex = (s * 7 + k + seedOffset) % entries.length;
      const sz = fitSize((0.062 - f * 0.02) * scale, 0.22 * scale, entries[entryIndex].aspect);
      tmpColor.setHSL(0.30, 0.72, 0.22 + f * 0.12);

      sepalInstances.push({
        pos,
        quat: makeQuatFromBasis(tOut, n),
        sx: sz * entries[entryIndex].aspect,
        sy: sz,
        color: tmpColor.clone(),
        entryIndex,
        phase: seedOffset + s,
        bend: 0.3,
      });
    }
  }
  buildPartMesh(sepalInstances, headGroup);

  // 3. S-CURVE STEM, THORNS & COMPOUND 3-LEAFLET LEAVES WITH MIDRIBS
  const stemInstances = [];
  const stemTop = headPos.clone().add(new THREE.Vector3(0, -0.06 * scale, 0));
  const stemCtrl1 = stemTop.clone().add(new THREE.Vector3(0.28 * scale, -1.1 * scale, 0.12));
  const stemCtrl2 = basePos.clone().add(new THREE.Vector3(-0.32 * scale, 1.2 * scale, -0.1));
  const stemCurve = new THREE.CubicBezierCurve3(stemTop, stemCtrl1, stemCtrl2, basePos);

  const faceNormal = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < tier.stemWords; i++) {
    const t = i / Math.max(1, tier.stemWords - 1);
    const pt = stemCurve.getPoint(t);
    const tangent = stemCurve.getTangent(t);
    const jitterAngle = (i * 2.39996) % (Math.PI * 2);
    const thick = (0.042 + t * 0.014) * scale;
    pt.x += Math.cos(jitterAngle) * thick;
    pt.z += Math.sin(jitterAngle) * thick;

    tmpColor.setHSL(0.31 + (i % 4) * 0.012, 0.62, 0.22 + (1 - t) * 0.12);

    const stemTiltZ = Math.atan2(tangent.y, tangent.x);
    const entryIndex = (i + seedOffset * 5) % entries.length;
    const sz = fitSize(0.042 * scale, 0.11 * scale, entries[entryIndex].aspect);

    stemInstances.push({
      pos: pt,
      quat: makeQuat(faceNormal, stemTiltZ),
      sx: sz * entries[entryIndex].aspect,
      sy: sz,
      color: tmpColor.clone(),
      entryIndex,
      phase: seedOffset + t * 0.4,
      bend: (1 - t) * 0.35,
    });
  }

  // Small thorns made of short bright words along the stem
  for (let i = 0; i < tier.thornWords; i++) {
    const t = 0.18 + (i / Math.max(1, tier.thornWords - 1)) * 0.64;
    const pt = stemCurve.getPoint(t);
    const side = i % 2 === 0 ? 1 : -1;
    pt.x += side * 0.08 * scale;
    const entryIndex = (i * 13 + seedOffset) % entries.length;
    const sz = fitSize(0.036 * scale, 0.10 * scale, entries[entryIndex].aspect);
    tmpColor.setHSL(0.24, 0.55, 0.48);

    stemInstances.push({
      pos: pt,
      quat: makeQuat(faceNormal, side * 0.45),
      sx: sz * entries[entryIndex].aspect,
      sy: sz,
      color: tmpColor.clone(),
      entryIndex,
      phase: seedOffset + t,
      bend: (1 - t) * 0.35,
    });
  }

  // 2 compound leaves, each with 3 serrated oval leaflets + visible center midrib
  const compoundLeaves = [
    { t: 0.34, side: -1 },
    { t: 0.58, side: 1 },
  ];
  const wordsPerCompound = Math.floor(tier.leafWords / compoundLeaves.length);
  const leaflets = [
    { ang: 0.0, len: 0.95, wid: 0.28, offset: 0.42 }, // terminal leaflet
    { ang: 0.68, len: 0.68, wid: 0.22, offset: 0.20 }, // upper side leaflet
    { ang: -0.68, len: 0.68, wid: 0.22, offset: 0.20 }, // lower side leaflet
  ];
  const wordsPerLeaflet = Math.floor(wordsPerCompound / leaflets.length);

  for (const cl of compoundLeaves) {
    const anchor = stemCurve.getPoint(cl.t);
    for (let lIdx = 0; lIdx < leaflets.length; lIdx++) {
      const lf = leaflets[lIdx];
      const baseAngle = (cl.side > 0 ? 0.25 : Math.PI - 0.25) + cl.side * lf.ang * 0.65;
      const dirX = Math.cos(baseAngle);
      const dirY = Math.sin(baseAngle) * 0.55 - 0.12;
      const perpX = -dirY;
      const perpY = dirX;

      const lfOrigin = anchor.clone().add(
        new THREE.Vector3(cl.side * lf.offset * scale, -0.05 * lIdx * scale, 0.03 * lIdx)
      );

      for (let k = 0; k < wordsPerLeaflet; k++) {
        const f = (k + 0.5) / wordsPerLeaflet;
        const isMidrib = k % 3 === 0;
        const oval = Math.sin(f * Math.PI);
        // Serrated edge notches on non-midrib blade words
        const serrate = isMidrib ? 0 : (k % 2 === 0 ? 1 : -1) * oval * lf.wid * (0.65 + 0.22 * Math.sin(f * 18)) * scale;

        const lx = lfOrigin.x + dirX * f * lf.len * scale + perpX * serrate;
        const ly = lfOrigin.y + dirY * f * lf.len * scale + perpY * serrate;
        const lz = lfOrigin.z + (isMidrib ? 0.015 : 0) * scale;

        // Midrib slightly brighter lime-green so the central vein is clearly visible
        tmpColor.setHSL(0.30, isMidrib ? 0.72 : 0.65, isMidrib ? 0.42 : 0.25 + f * 0.12);

        const entryIndex = (k * 3 + lIdx * 7 + seedOffset) % entries.length;
        const sz = fitSize((isMidrib ? 0.034 : 0.044) * scale, 0.16 * scale, entries[entryIndex].aspect);

        stemInstances.push({
          pos: new THREE.Vector3(lx, ly, lz),
          quat: makeQuat(new THREE.Vector3(0.15 * cl.side, 0.2, 0.96).normalize(), Math.atan2(dirY, dirX)),
          sx: sz * entries[entryIndex].aspect,
          sy: sz,
          color: tmpColor.clone(),
          entryIndex,
          phase: seedOffset + cl.t + f * 0.3,
          bend: (1 - cl.t) * 0.35,
        });
      }
    }
  }

  buildPartMesh(stemInstances, group);

  function setLanguageFilter(matchingIndicesSet) {
    const active = matchingIndicesSet !== null;
    for (const { entryIndices, hlAttr } of meshes) {
      const arr = hlAttr.array;
      for (let i = 0; i < arr.length; i++) {
        arr[i] = !active || matchingIndicesSet.has(entryIndices[i]) ? 1.0 : 0.0;
      }
      hlAttr.needsUpdate = true;
    }
  }

  return { group, pickables, setLanguageFilter };
}
