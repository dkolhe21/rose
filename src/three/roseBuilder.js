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
        if (!gl_FrontFacing) col *= 0.45;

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

  // Shrink a word to its slot, but allow up to 1.7x slot-width overflow (dense
  // sheet beats gaps); never below 55% of base height unless the cap forces it.
  function fitSize(base, slot, aspect) {
    const fit = slot / aspect;
    const sz = Math.min(base, Math.max(fit, base * 0.55));
    return Math.min(sz, (slot * 1.7) / aspect);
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

  // 1. PHYLLOTAXIS ROSE PETALS (28-34 individual curved 3D sheets)
  // u in [0, 1] (base -> rim), v in [-1, 1] (across petal).
  // Spine is a circular arc in the (rho, y) plane: walls start near-vertical
  // (goblet cup) and flare outward toward the rim — outer tips ~78 deg.
  const petalInstances = [];
  const N = tier.petals;
  const rows = tier.petalRows;
  const cols = tier.petalCols;

  function evalPetalPoint(i, t, theta, u, v) {
    const a0 = THREE.MathUtils.degToRad(10 + 28 * t); // base tilt from vertical
    const a1 = THREE.MathUtils.degToRad(32 + 46 * Math.pow(t, 0.8)); // rim tilt
    const L = (0.72 + 0.13 * t) * scale;
    const r0 = (0.03 + 0.23 * Math.pow(t, 1.25)) * scale;
    const y0 = (0.36 - 0.36 * t) * scale;
    const W = (0.26 + 0.32 * t) * scale; // petal half-width at its broadest

    const k = (a1 - a0) / L;
    const a = a0 + (a1 - a0) * u;
    let rho = r0 + (Math.cos(a0) - Math.cos(a)) / k;
    let y = y0 + (Math.sin(a) - Math.sin(a0)) / k;

    // Bud petals curl inward at the tip so the centre closes into a swirl point
    if (t < 0.3 && u > 0.65) {
      const curl = Math.pow((u - 0.65) / 0.35, 2) * (0.3 - t) * 0.4 * scale;
      rho -= curl;
      y += curl * 0.35;
    }

    // Width w(u) = W * sin(pi * u^0.6), clamped so the tip stays blunt (not a needle)
    const wu = W * Math.sin(Math.PI * Math.min(Math.pow(Math.max(u, 0.02), 0.6), 0.86));

    // Scalloped wavy rim on outer petals
    y += t > 0.35 ? Math.pow(u, 3) * Math.sin(v * 4.2 + i * 1.7) * 0.032 * t * scale : 0;
    // Petal edges dish up/inward across v (cupped sheet)
    y += v * v * wu * 0.3;

    // Wrap laterally around the flower axis
    const arc = THREE.MathUtils.clamp((v * wu) / Math.max(rho, 0.1 * scale), -0.85, 0.85);
    const phi = theta + arc;

    return new THREE.Vector3(Math.sin(phi) * rho, y, Math.cos(phi) * rho);
  }

  const eps = 0.02;
  for (let i = 0; i < N; i++) {
    const t = N > 1 ? i / (N - 1) : 0;
    const theta = i * GOLDEN_ANGLE + seedOffset * 0.2;

    for (let rIdx = 0; rIdx < rows; rIdx++) {
      const u = 0.15 + ((rIdx + 0.5) / rows) * 0.73;

      for (let cIdx = 0; cIdx < cols; cIdx++) {
        // Margin at v = +/-1 leaves small gaps between petals (visible layering)
        const v = cols > 1 ? (cIdx / (cols - 1) - 0.5) * 1.7 : 0;

        const pos = evalPetalPoint(i, t, theta, u, v);
        const pV = evalPetalPoint(i, t, theta, u, v + eps).sub(pos);
        const pU = evalPetalPoint(i, t, theta, u + eps, v).sub(pos);

        // Surface normal pointing outward from the goblet cup
        const n = new THREE.Vector3().crossVectors(pV, pU).normalize();
        if (n.x * pos.x + n.z * pos.z < 0) n.negate();
        // Tiny per-word lift so overlapping words don't z-fight
        const surfPos = pos.clone();
        pos.addScaledVector(n, 0.003 + ((i * 7 + rIdx * 3 + cIdx) % 5) * 0.0015);

        const entryIndex = (i * 5 + rIdx * 3 + cIdx + seedOffset) % entries.length;

        // Word size shrinks toward bud centre & petal base, larger at the rims
        const baseH = (0.09 + 0.05 * t) * (0.7 + 0.5 * u) * scale;
        const wu = (0.26 + 0.32 * t) * scale * Math.sin(Math.PI * Math.min(Math.pow(u, 0.6), 0.86));
        const slotW = (2 * wu * 1.05) / Math.max(1, cols);
        const sz = fitSize(baseH, Math.max(0.07 * scale, slotW), entries[entryIndex].aspect);

        // Gradient: #5a0012 (base) -> #d1122f (mid) -> #ff4d6d (rim)
        if (u < 0.55) {
          tmpColor.copy(cBase).lerp(cMid, u / 0.55);
        } else {
          tmpColor.copy(cMid).lerp(cRim, (u - 0.55) / 0.45);
        }
        // Fake AO: darken inner bud & petal bases underneath
        const ao = (0.68 + 0.32 * t) * (0.72 + 0.28 * u);
        tmpColor.multiplyScalar(ao);

        petalInstances.push({
          pos,
          quat: makeQuatFromBasis(pV, n),
          sx: sz * entries[entryIndex].aspect,
          sy: sz,
          color: tmpColor.clone(),
          entryIndex,
          phase: seedOffset + theta * 0.4 + u * 0.6,
          bend: 0.35 + t * 0.65, // Outer petals breathe (+/-3 deg) more than the tight bud
        });

        // Same words on the petal's inner face (what front/top cameras actually see),
        // basis flipped so the text reads correctly instead of mirrored.
        const innerIndex = (entryIndex + 37) % entries.length;
        const innerSz = fitSize(baseH, Math.max(0.07 * scale, slotW), entries[innerIndex].aspect);
        petalInstances.push({
          pos: surfPos.clone().addScaledVector(n, -0.004),
          quat: makeQuatFromBasis(pV.clone().negate(), n.clone().negate()),
          sx: innerSz * entries[innerIndex].aspect,
          sy: innerSz,
          color: tmpColor.clone(),
          entryIndex: innerIndex,
          phase: seedOffset + theta * 0.4 + u * 0.6,
          bend: 0.35 + t * 0.65,
        });
      }
    }
  }
  buildPartMesh(petalInstances, headGroup);

  // Solid petal sheets under the words: occlude deeper layers so only the top
  // petal's words show, and petal edges/gaps read as dark layering.
  {
    const NU = 10; // along u (base -> rim)
    const NV = 10; // across v
    const posArr = [];
    const colArr = [];
    const idxArr = [];
    const sheetColor = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const t = N > 1 ? i / (N - 1) : 0;
      const theta = i * GOLDEN_ANGLE + seedOffset * 0.2;
      const vBase = posArr.length / 3;
      for (let ui = 0; ui < NU; ui++) {
        const u = 0.12 + (ui / (NU - 1)) * 0.83;
        for (let vi = 0; vi < NV; vi++) {
          const v = ((vi / (NV - 1)) * 2 - 1) * 0.85;
          const p = evalPetalPoint(i, t, theta, u, v);
          posArr.push(p.x, p.y, p.z);
          if (u < 0.55) sheetColor.copy(cBase).lerp(cMid, u / 0.55);
          else sheetColor.copy(cMid).lerp(cRim, (u - 0.55) / 0.45);
          sheetColor.multiplyScalar((0.2 + 0.2 * t) * (0.35 + 0.65 * u));
          colArr.push(sheetColor.r, sheetColor.g, sheetColor.b);
        }
      }
      for (let ui = 0; ui < NU - 1; ui++) {
        for (let vi = 0; vi < NV - 1; vi++) {
          const a = vBase + ui * NV + vi;
          const b = a + NV;
          idxArr.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const sheetGeo = new THREE.BufferGeometry();
    sheetGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    sheetGeo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    sheetGeo.setIndex(idxArr);
    // Translucent: words on covered petals read through it dimmed instead of vanishing
    const sheetMesh = new THREE.Mesh(
      sheetGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: true,
      })
    );
    sheetMesh.frustumCulled = false;
    headGroup.add(sheetMesh);
  }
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
