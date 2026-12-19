import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { createWordAtlas } from './wordAtlas.js';
import { createRose } from './roseBuilder.js';
import { createStarfield, createFireflies } from './nightscape.js';
import { TIERS, detectInitialTier, isPortraitViewport } from './qualityTiers.js';

export function createSceneManager({ canvas, translations, onPickWord, onStats }) {
  let tier = detectInitialTier();
  let currentPixelRatio = Math.min(window.devicePixelRatio || 1, tier.pixelRatioCap);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // Disabled since EffectComposer handles post-processing
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(currentPixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020206);
  scene.fog = new THREE.FogExp2(0x020206, 0.014);

  const portrait = isPortraitViewport();
  const camera = new THREE.PerspectiveCamera(
    portrait ? 54 : 44,
    window.innerWidth / window.innerHeight,
    0.02,
    140
  );

  // Support ?view=front|side|top for inspection; default is ~25 deg elevation
  const viewParam = new URLSearchParams(window.location.search).get('view');
  const dist = portrait ? 4.3 : 3.45;
  if (viewParam === 'side') {
    camera.position.set(dist, 0.45, 0.1);
  } else if (viewParam === 'top') {
    camera.position.set(0.01, 0.45 + dist * 0.85, 0.05);
  } else if (viewParam === 'front') {
    camera.position.set(0, 0.65, dist);
  } else {
    // ~25 deg elevation above the flower so bud swirl & goblet depth are both visible
    camera.position.set(0.25, 0.45 + dist * Math.sin(Math.PI * 0.14), dist * Math.cos(Math.PI * 0.14));
  }

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.42, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  // Bloom reaches ~1.25 from the orbit target (rim + word half-widths), so a closer
  // stop puts the camera inside the petals instead of in front of them.
  controls.minDistance = 1.45;
  // Past ~6.5 the words mip below the alpha test and the flower fades to a dark dot.
  controls.maxDistance = 6.5;
  controls.minPolarAngle = Math.PI * 0.04;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 0.28;
  controls.update();

  const uniforms = {
    uTime: { value: 0 },
    uSwayStrength: { value: 0.35 },
    uFilterActive: { value: 0.0 },
  };

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const atlas = createWordAtlas(translations, maxAniso);

  // Scene groups
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  let flowers = [];
  let pickables = [];
  let starfield = null;
  let fireflies = null;
  let composer = null;
  let bloomPass = null;

  function buildFlowersAndSky() {
    // Dispose old objects if rebuilding on tier step-down
    while (worldGroup.children.length > 0) {
      const child = worldGroup.children[0];
      worldGroup.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
    flowers = [];
    pickables = [];

    const isPort = isPortraitViewport();
    const headPos = new THREE.Vector3(0, 0.45, 0);
    const basePos = new THREE.Vector3(-0.18, -3.1, -0.1);

    const flower = createRose({
      headPos,
      basePos,
      scale: isPort ? 0.92 : 1.05,
      atlas,
      tier,
      uniforms,
      seedOffset: 0,
    });

    flowers.push(flower);
    pickables.push(...flower.pickables);
    worldGroup.add(flower.group);

    starfield = createStarfield(tier.stars, uniforms.uTime);
    fireflies = createFireflies(tier.fireflies, uniforms.uTime);
    worldGroup.add(starfield, fireflies);
  }

  function setupComposer() {
    if (composer) {
      composer.dispose();
      composer = null;
      bloomPass = null;
    }
    if (tier.useFakeGlow) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const isPhone = tier.name !== 'laptop';
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(w * currentPixelRatio)),
      Math.max(1, Math.floor(h * currentPixelRatio)),
      {
        type: isPhone ? THREE.UnsignedByteType : THREE.HalfFloatType,
        samples: 0,
      }
    );

    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(w * tier.bloomScale)),
        Math.max(1, Math.floor(h * tier.bloomScale))
      ),
      isPhone ? 0.26 : 0.34, // lower bloom so petal edges stay crisp & readable
      0.45, // radius
      0.34 // threshold
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  buildFlowersAndSky();
  setupComposer();

  // Language filter
  let activeFilter = '';
  function setLanguageFilter(query) {
    activeFilter = (query || '').trim().toLowerCase();
    if (!activeFilter) {
      uniforms.uFilterActive.value = 0.0;
      flowers.forEach((f) => f.setLanguageFilter(null));
      return;
    }

    const matching = new Set();
    translations.forEach((t, idx) => {
      if (
        t.lang.toLowerCase().includes(activeFilter) ||
        t.native.toLowerCase().includes(activeFilter) ||
        t.romanized.toLowerCase().includes(activeFilter)
      ) {
        matching.add(idx);
      }
    });
    uniforms.uFilterActive.value = 1.0;
    flowers.forEach((f) => f.setLanguageFilter(matching));
  }

  // Tap / Click picking via screen-space projection (zero per-frame raycasting)
  let pointerDownInfo = null;
  let lastTapTime = 0;
  let focusTarget = null;
  let focusCamPos = null;
  const projVec = new THREE.Vector3();

  function focusView() {
    const isPort = isPortraitViewport();
    const dist = isPort ? 4.3 : 3.45;
    focusTarget = new THREE.Vector3(0, 0.42, 0);
    focusCamPos = new THREE.Vector3(
      0.25,
      0.45 + dist * Math.sin(Math.PI * 0.14),
      dist * Math.cos(Math.PI * 0.14)
    );
  }

  function findNearestPickable(clientX, clientY) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    let bestDistSq = 38 * 38;
    let bestPick = null;

    for (let i = 0; i < pickables.length; i++) {
      const p = pickables[i];
      projVec.copy(p.worldPos).project(camera);
      if (projVec.z > 1) continue; // Behind camera
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;
      const distSq = (sx - clientX) ** 2 + (sy - clientY) ** 2;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestPick = p;
      }
    }
    return bestPick;
  }

  canvas.addEventListener('pointerdown', (e) => {
    focusTarget = null; // Cancel smooth focus if user grabs camera
    focusCamPos = null;
    pointerDownInfo = { x: e.clientX, y: e.clientY, time: performance.now() };
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!pointerDownInfo) return;
    const dx = e.clientX - pointerDownInfo.x;
    const dy = e.clientY - pointerDownInfo.y;
    const dt = performance.now() - pointerDownInfo.time;
    pointerDownInfo = null;

    if (Math.hypot(dx, dy) > 8 || dt > 320) return; // Was a drag, not a tap

    const bestPick = findNearestPickable(e.clientX, e.clientY);
    const now = performance.now();
    const isDoubleTap = now - lastTapTime < 340;
    lastTapTime = now;

    // Double-tap / double-click focuses camera target on that word so you can zoom right in
    if (isDoubleTap && bestPick) {
      focusTarget = bestPick.worldPos.clone();
    }

    if (onPickWord) {
      onPickWord(bestPick ? translations[bestPick.entryIndex] : null, e.clientX, e.clientY);
    }
  });

  // Device-tilt parallax (optional)
  let tiltEnabled = false;
  let tiltX = 0;
  let tiltY = 0;
  function handleOrientation(e) {
    if (!tiltEnabled) return;
    const gamma = THREE.MathUtils.clamp((e.gamma || 0) / 35, -1, 1);
    const beta = THREE.MathUtils.clamp(((e.beta || 45) - 45) / 35, -1, 1);
    tiltX = gamma * 0.35;
    tiltY = beta * 0.22;
  }
  window.addEventListener('deviceorientation', handleOrientation);

  function setTiltEnabled(enabled) {
    tiltEnabled = enabled;
    if (!enabled) {
      tiltX = 0;
      tiltY = 0;
    }
  }

  // Resize handling
  function handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isPort = isPortraitViewport();
    camera.fov = isPort ? 58 : 48;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(currentPixelRatio);
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setSize(w, h);
      if (bloomPass) {
        bloomPass.setSize(
          Math.max(1, Math.floor(w * tier.bloomScale)),
          Math.max(1, Math.floor(h * tier.bloomScale))
        );
      }
    }
  }
  window.addEventListener('resize', handleResize);

  // Adaptive performance & animation loop
  let rafId = null;
  let paused = false;
  let lastTime = performance.now();
  let startTime = lastTime;
  let bootSampleFrames = 0;
  let bootSampleMs = 0;
  let bootEvaluated = false;

  let fpsFrames = 0;
  let fpsTimer = 0;
  let currentFps = 60;
  let phoneBatteryMode = false;

  function stepDownTier() {
    if (tier.name === 'laptop') tier = TIERS.phone;
    else if (tier.name === 'phone') tier = TIERS.phoneLow;
    else return;

    currentPixelRatio = Math.min(currentPixelRatio, tier.pixelRatioCap);
    renderer.setPixelRatio(currentPixelRatio);
    buildFlowersAndSky();
    setupComposer();
    if (activeFilter) setLanguageFilter(activeFilter);
  }

  function animate(now) {
    if (paused) return;
    rafId = requestAnimationFrame(animate);

    const dtMs = now - lastTime;
    const targetFps = phoneBatteryMode ? 30 : tier.targetFps;
    if (targetFps === 30 && dtMs < 31) return;

    lastTime = now;
    const dt = Math.min(dtMs / 1000, 0.1);
    uniforms.uTime.value += dt;

    // 2-second boot frame-time check
    const elapsedSec = (now - startTime) / 1000;
    if (!bootEvaluated) {
      bootSampleFrames++;
      bootSampleMs += dtMs;
      if (elapsedSec >= 2.0) {
        bootEvaluated = true;
        const avgMs = bootSampleMs / Math.max(1, bootSampleFrames);
        if (avgMs > 20.5) {
          stepDownTier();
        }
      }
    }

    // Drop phone to 30fps after 60s to save battery & heat
    if (tier.name !== 'laptop' && !phoneBatteryMode && elapsedSec > 60) {
      phoneBatteryMode = true;
    }

    // Subtle parallax from device tilt
    worldGroup.rotation.y = THREE.MathUtils.lerp(worldGroup.rotation.y, tiltX, 0.06);
    worldGroup.rotation.x = THREE.MathUtils.lerp(worldGroup.rotation.x, tiltY, 0.06);

    // Smoothly glide orbit target & camera preset
    if (focusTarget) {
      controls.target.lerp(focusTarget, 0.08);
      if (controls.target.distanceTo(focusTarget) < 0.02) {
        controls.target.copy(focusTarget);
        focusTarget = null;
      }
    }
    if (focusCamPos) {
      camera.position.lerp(focusCamPos, 0.08);
      if (camera.position.distanceTo(focusCamPos) < 0.04) {
        camera.position.copy(focusCamPos);
        focusCamPos = null;
      }
    }
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -6, 6);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, -4, 5);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -5, 5);

    controls.update();

    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    // Rolling 1-second FPS & dynamic pixel ratio adjustment
    fpsFrames++;
    fpsTimer += dtMs;
    if (fpsTimer >= 1000) {
      currentFps = Math.round((fpsFrames * 1000) / fpsTimer);
      fpsFrames = 0;
      fpsTimer = 0;

      if (currentFps < targetFps * 0.82 && currentPixelRatio > 1.0) {
        currentPixelRatio = Math.max(1.0, Number((currentPixelRatio - 0.15).toFixed(2)));
        handleResize();
      } else if (currentFps >= targetFps - 2 && currentPixelRatio < tier.pixelRatioCap) {
        currentPixelRatio = Math.min(tier.pixelRatioCap, Number((currentPixelRatio + 0.1).toFixed(2)));
        handleResize();
      }

      if (onStats) {
        onStats({
          fps: currentFps,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          instances: pickables.length,
          tier: tier.name,
          pixelRatio: currentPixelRatio,
        });
      }
    }
  }

  // Pause on visibilitychange
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      paused = true;
      if (rafId) cancelAnimationFrame(rafId);
    } else {
      paused = false;
      lastTime = performance.now();
      rafId = requestAnimationFrame(animate);
    }
  });

  // WebGL context loss & restore (iOS Safari backgrounding)
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    paused = true;
    if (rafId) cancelAnimationFrame(rafId);
  });

  canvas.addEventListener('webglcontextrestored', () => {
    paused = false;
    setupComposer();
    lastTime = performance.now();
    rafId = requestAnimationFrame(animate);
  });

  rafId = requestAnimationFrame(animate);

  return {
    setAutoRotate: (v) => {
      controls.autoRotate = v;
    },
    focusView,
    setLanguageFilter,
    setTiltEnabled,
    dispose: () => {
      paused = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('deviceorientation', handleOrientation);
      controls.dispose();
      if (composer) composer.dispose();
      atlas.texture.dispose();
      renderer.dispose();
    },
  };
}
