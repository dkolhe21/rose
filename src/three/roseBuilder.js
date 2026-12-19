import * as THREE from 'three';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~137.508 deg
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * Shared custom ShaderMaterial for instanced word quads.
 * - Atlas UV slicing via aUvRect (u0, v0, u1, v1)
 * - Per-instance tinting via instanceColor
 * - Vertex-shader wind sway via uTime, aPhase, aBendFactor
 * - Language filter dimming/highlighting via aHighlight & uFilterActive
 * - Cheap transparency: alphaTest, depthWrite true, DoubleSide
 */
export function createWordMaterial(atlasTexture, uniforms, { additiveGlow = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTexture },
      uTime: uniforms.uTime,
      uSwayStrength: uniforms.uSwayStrength,
      uFilterActive: uniforms.uFilterActive,
      uOpacity: { value: additiveGlow ? 0.2 : 1.0 },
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

        vec4 worldPos = instanceMatrix * vec4(position, 1.0);
        worldPos = modelMatrix * worldPos;

        // Smooth GPU wind sway scaled by height/bend factor (uSwayStrength is 0: scene is static)
        float t = uTime * 1.15 + aPhase;
        float swayX = sin(t) * 0.14 + sin(t * 2.1 + 1.3) * 0.05;
        float swayZ = cos(t * 0.85 + 0.7) * 0.10;
        worldPos.x += swayX * aBendFactor * uSwayStrength;
        worldPos.z += swayZ * aBendFactor * uSwayStrength;
        worldPos.y += sin(t * 1.6) * 0.03 * aBendFactor * uSwayStrength;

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

        // When a language filter is active, dim non-matching words and boost matching ones
        float dim = mix(1.0, mix(0.14, 1.45, vHighlight), uFilterActive);
        vec3 col = vColor * dim;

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
 * Builds one 3D word-rose with 3 InstancedMeshes:
 * 1. Center bud — tight golden-angle swirl raised into a dome
 * 2. Petals — golden-angle spiral, cupped forward at the center and
 *    reflexing back at the rim, word strips laid tangentially across each petal
 * 3. Stem & leaves (Bezier curve + leaf clusters)
 * Returns { group, pickables, setLanguageFilter(matchingIndicesSet|null) }
 */
export function createRose({
  headPos,
  basePos,
  lookTarget,
  scale = 1.0,
  atlas,
  tier,
  uniforms,
  seedOffset = 0,
}) {
  const group = new THREE.Group();
  const baseGeo = new THREE.PlaneGeometry(1, 1); // words sized by entry.aspect in instance scale

  const headGroup = new THREE.Group();
  headGroup.position.copy(headPos);
  headGroup.lookAt(lookTarget);
  headGroup.rotateX(-0.08);
  group.add(headGroup);

  const entries = atlas.entries;
  const pickables = []; // { worldPos: THREE.Vector3, entryIndex: number }
  const meshes = [];

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const worldVec = new THREE.Vector3();
  const qAlign = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();

  function makeQuat(normal, spin) {
    qAlign.setFromUnitVectors(Z_AXIS, normal);
    qSpin.setFromAxisAngle(Z_AXIS, spin);
    return new THREE.Quaternion().copy(qAlign).multiply(qSpin);
  }

  // Word quad oriented so local +X follows tangentU and local +Z follows normal.
  const _basisM = new THREE.Matrix4();
  const _orthoU = new THREE.Vector3();
  const _orthoV = new THREE.Vector3();
  function makeQuatFromBasis(tangentU, normal) {
    _orthoU.copy(tangentU).normalize();
    _orthoV.crossVectors(normal, _orthoU).normalize();
    _orthoU.crossVectors(_orthoV, normal).normalize();
    _basisM.makeBasis(_orthoU, _orthoV, normal);
    return new THREE.Quaternion().setFromRotationMatrix(_basisM);
  }

  // Shrink a word until it fits its slot (30% overflow allowed); floor at 55% of
  // base height for legibility, but never let the strip exceed 1.3× the slot width.
  function fitSize(base, slot, aspect) {
    const sz = base * aspect > slot ? Math.max(base * 0.55, slot / aspect) : base;
    return Math.min(sz, (slot * 1.3) / aspect);
  }

  // Helper to allocate & populate an InstancedMesh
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
      const glowScale = additiveGlow ? 1.18 : 1.0;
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

  // 1. CENTER BUD — tight upright spiral cone inside the rose heart
  const budInstances = [];
  for (let i = 0; i < tier.budCount; i++) {
    const frac = i / Math.max(1, tier.budCount - 1);
    const theta = i * GOLDEN_ANGLE + seedOffset;
    const r = (0.018 + 0.11 * Math.sqrt(frac)) * scale;
    const z = (0.64 - 0.26 * frac) * scale;

    const n = new THREE.Vector3(Math.cos(theta) * (0.4 + 0.45 * frac), Math.sin(theta) * (0.4 + 0.45 * frac), 0.82).normalize();
    const tU = new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0);

    const entryIndex = (i + seedOffset) % entries.length;
    const slot = Math.max(0.11, 2 * Math.PI * r * 0.6);
    const sz = fitSize((0.036 + 0.02 * frac) * scale, slot, entries[entryIndex].aspect);

    // Deep velvety crimson heart
    tmpColor.setHSL(0.972, 0.84, 0.15 + frac * 0.14);

    budInstances.push({
      pos: new THREE.Vector3(Math.cos(theta) * r, Math.sin(theta) * r, z),
      quat: makeQuatFromBasis(tU, n),
      sx: sz * entries[entryIndex].aspect,
      sy: sz,
      color: tmpColor.clone(),
      entryIndex,
      phase: seedOffset + frac * 1.4,
      bend: 1.0 + frac * 0.4,
    });
  }
  buildPartMesh(budInstances, headGroup);

  // 2. DISTINCT CONCENTRIC ROSE WHORLS — broad, cupped, overlapping petals with curled lips
  const petalInstances = [];
  const totalWhorls = tier.whorls.length;

  function evalWhorlPetal(whorl, wFrac, theta, u, v) {
    // Heart-like rounded rose petal silhouette: narrow base, wide upper belly, softly notched/rounded lip
    const widthShape = Math.sin(v * Math.PI * 0.82);
    const rhoBase = whorl.rBase * scale;
    const cupSwirl = Math.sin(v * Math.PI * 0.72) * whorl.rFlare * scale;
    // Outer lip curls/reflexes gracefully outward
    const lipCurl = Math.pow(Math.max(0, v - 0.68) / 0.32, 1.8) * whorl.curl * scale;
    const rho = rhoBase + cupSwirl + lipCurl;

    // Height rises to a rounded upper edge, dipping slightly at the side corners of each petal
    const edgeDrop = 1.0 - 0.24 * u * u;
    const z = (0.04 + v * whorl.h * scale - lipCurl * 0.65) * edgeDrop;

    // Subtle spiral offset across u so overlapping petals shingle naturally
    const phi = theta + u * whorl.span * (0.42 + 0.58 * widthShape);
    return new THREE.Vector3(Math.cos(phi) * rho, Math.sin(phi) * rho, z);
  }

  const eps = 0.02;
  for (let wIdx = 0; wIdx < totalWhorls; wIdx++) {
    const whorl = tier.whorls[wIdx];
    const wFrac = totalWhorls > 1 ? wIdx / (totalWhorls - 1) : 0;
    const whorlAngleOffset = wIdx * (Math.PI / whorl.count) * 1.15 + seedOffset * 0.2;

    for (let p = 0; p < whorl.count; p++) {
      const theta = (p / whorl.count) * Math.PI * 2 + whorlAngleOffset;
      const hue = 0.985 - wFrac * 0.022;
      const sat = 0.92 - wFrac * 0.08;

      for (let rIdx = 0; rIdx < whorl.rows; rIdx++) {
        const v = (rIdx + 0.5) / whorl.rows;
        for (let cIdx = 0; cIdx < whorl.cols; cIdx++) {
          const u = whorl.cols > 1 ? (cIdx / (whorl.cols - 1) - 0.5) * 0.84 : 0;

          const pos = evalWhorlPetal(whorl, wFrac, theta, u, v);
          const pU = evalWhorlPetal(whorl, wFrac, theta, u + eps, v).sub(pos);
          const pV = evalWhorlPetal(whorl, wFrac, theta, u, v + eps).sub(pos);
          const n = new THREE.Vector3().crossVectors(pU, pV).normalize();
          if (n.x * pos.x + n.y * pos.y < 0) n.negate();

          const entryIndex = (wIdx * 11 + p * 5 + rIdx * 3 + cIdx + seedOffset) % entries.length;
          const arcW = ((whorl.rBase + whorl.rFlare * 0.7) * whorl.span * scale) / Math.max(1, whorl.cols * 0.85);
          const rowH = (whorl.h * scale) / whorl.rows;
          const sz = fitSize(rowH * 0.78, arcW, entries[entryIndex].aspect);

          // Deep wine-crimson inside lower cup -> rich velvety red -> bright ruby-rose curled rim
          const rimBoost = v > 0.72 ? (v - 0.72) * 0.55 : 0;
          const light = 0.16 + wFrac * 0.10 + v * 0.22 + rimBoost;
          tmpColor.setHSL(hue, sat, Math.min(0.62, light));

          petalInstances.push({
            pos,
            quat: makeQuatFromBasis(pU, n),
            sx: sz * entries[entryIndex].aspect,
            sy: sz,
            color: tmpColor.clone(),
            entryIndex,
            phase: seedOffset + theta * 0.5 + v * 0.8,
            bend: 1.0 + v * 0.55,
          });
        }
      }
    }
  }
  buildPartMesh(petalInstances, headGroup);
  if (tier.useFakeGlow) {
    buildPartMesh(petalInstances, headGroup, { additiveGlow: true });
  }

  // 2b. GREEN CALYX SEPALS — 5 pointed sepals cupping the base of the rose head
  const sepalInstances = [];
  const sepalCount = 5;
  const wordsPerSepal = Math.floor(tier.sepalWords / sepalCount);
  for (let s = 0; s < sepalCount; s++) {
    const theta = (s / sepalCount) * Math.PI * 2 + 0.3;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    for (let k = 0; k < wordsPerSepal; k++) {
      const f = (k + 0.5) / wordsPerSepal;
      const r = (0.16 + f * 0.52) * scale;
      const z = (0.04 - f * 0.14 - f * f * 0.12) * scale;
      const pos = new THREE.Vector3(cosT * r, sinT * r, z);
      const tU = new THREE.Vector3(cosT, sinT, -0.35 - f * 0.3).normalize();
      const n = new THREE.Vector3(cosT * 0.35, sinT * 0.35, 0.9).normalize();

      const entryIndex = (s * 7 + k + seedOffset) % entries.length;
      const sz = fitSize((0.045 - f * 0.014) * scale, 0.22 * scale, entries[entryIndex].aspect);
      tmpColor.setHSL(0.30, 0.68, 0.25 + f * 0.12);

      sepalInstances.push({
        pos,
        quat: makeQuatFromBasis(tU, n),
        sx: sz * entries[entryIndex].aspect,
        sy: sz,
        color: tmpColor.clone(),
        entryIndex,
        phase: seedOffset + s,
        bend: 1.0 + f * 0.3,
      });
    }
  }
  buildPartMesh(sepalInstances, headGroup);

  // 3. STEM & LEAVES (Delicate, natural green curve)
  const stemInstances = [];
  const stemStart = basePos.clone();
  const stemEnd = headPos.clone().add(new THREE.Vector3(0, -0.35 * scale, 0));
  const midCtrl = stemStart
    .clone()
    .lerp(stemEnd, 0.52)
    .add(new THREE.Vector3(Math.sign(basePos.x) * 0.4, 0.25, -0.25));
  const stemCurve = new THREE.QuadraticBezierCurve3(stemStart, midCtrl, stemEnd);

  const faceNormal = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < tier.stemWords; i++) {
    const t = i / Math.max(1, tier.stemWords - 1);
    const pt = stemCurve.getPoint(t);
    const tangent = stemCurve.getTangent(t);
    const jitterAngle = (i * 2.39996) % (Math.PI * 2);
    const thick = (0.065 - t * 0.015) * scale;
    pt.x += Math.cos(jitterAngle) * thick;
    pt.z += Math.sin(jitterAngle) * thick;

    tmpColor.setHSL(0.32 + (i % 4) * 0.012, 0.58, 0.24 + t * 0.12);

    const stemTiltZ = Math.atan2(tangent.y, tangent.x);
    const entryIndex = (i + seedOffset * 5) % entries.length;
    const sz = fitSize(0.045 * scale, 0.12 * scale, entries[entryIndex].aspect);

    stemInstances.push({
      pos: pt,
      quat: makeQuat(faceNormal, stemTiltZ),
      sx: sz * entries[entryIndex].aspect,
      sy: sz,
      color: tmpColor.clone(),
      entryIndex,
      phase: seedOffset + t * 0.4,
      bend: t,
    });
  }

  // Two delicate word-leaves along the stem
  const leafConfigs = [
    { t: 0.36, side: -Math.sign(headPos.x || 1), tilt: 0.35 },
    { t: 0.6, side: Math.sign(headPos.x || 1), tilt: -0.3 },
  ];
  const wordsPerLeaf = Math.floor(tier.leafWords / leafConfigs.length);

  for (const leaf of leafConfigs) {
    const anchor = stemCurve.getPoint(leaf.t);
    for (let i = 0; i < wordsPerLeaf; i++) {
      const f = (i + 1) / wordsPerLeaf;
      const spread = Math.sin(f * Math.PI) * 0.28 * scale;
      const lx = anchor.x + leaf.side * f * 1.05 * scale;
      const ly =
        anchor.y +
        Math.sin(f * Math.PI * 0.7) * 0.32 * scale +
        (i % 2 === 0 ? spread * 0.45 : -spread * 0.45);
      const lz = anchor.z + ((i % 3) - 1) * 0.1 * scale;

      tmpColor.setHSL(0.3 + f * 0.035, 0.65, 0.26 + f * 0.14);

      const entryIndex = (i * 3 + seedOffset) % entries.length;
      const base = (0.05 + Math.sin(f * Math.PI) * 0.025) * scale;
      const sz = fitSize(base, 0.18 * scale, entries[entryIndex].aspect);

      stemInstances.push({
        pos: new THREE.Vector3(lx, ly, lz),
        quat: makeQuat(
          new THREE.Vector3(0.2 * leaf.side, 0.1, 1).normalize(),
          leaf.side * 0.28
        ),
        sx: sz * entries[entryIndex].aspect,
        sy: sz,
        color: tmpColor.clone(),
        entryIndex,
        phase: seedOffset + leaf.t + f * 0.5,
        bend: leaf.t + f * 0.22,
      });
    }
  }

  buildPartMesh(stemInstances, group);

  /**
   * Filters highlighted languages by updating only the aHighlight buffer attribute.
   */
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
