import * as THREE from 'three';

/**
 * Twinkling starfield on a deep sphere (1 draw call).
 */
export function createStarfield(count, timeUniform) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const colors = new Float32Array(count * 3);

  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    // Uniform distribution on spherical shell r = [32, 85]
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    const r = 32 + Math.random() * 53;

    positions[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);

    sizes[i] = 0.8 + Math.random() * 2.2;
    phases[i] = Math.random() * Math.PI * 2;

    // Subtle cool blue-white to warm ivory star tints
    const tint = Math.random();
    if (tint < 0.25) tmp.setHex(0xbcd4ff);
    else if (tint < 0.8) tmp.setHex(0xf6f7ff);
    else tmp.setHex(0xffe6b3);

    colors[i * 3 + 0] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: timeUniform },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = aColor;
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.4 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (180.0 / -mvPosition.z) * (0.75 + 0.25 * vTwinkle);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.05, d) * vTwinkle;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return new THREE.Points(geo, mat);
}

/**
 * Drifting golden fireflies & pollen motes around the word rose (1 draw call).
 */
export function createFireflies(count, timeUniform) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    // Concentrated around the central facing corridor & blooms
    positions[i * 3 + 0] = (Math.random() - 0.5) * 11.5;
    positions[i * 3 + 1] = -2.2 + Math.random() * 7.2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 7.0;

    seeds[i * 3 + 0] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.4 + Math.random() * 0.9;
    seeds[i * 3 + 2] = 1.2 + Math.random() * 2.2;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: timeUniform },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vGlow;

      void main() {
        vec3 p = position;
        float t = uTime * aSeed.y + aSeed.x;
        p.x += sin(t * 0.7) * 0.65;
        p.y += cos(t * 0.55 + 1.1) * 0.55;
        p.z += sin(t * 0.6 + 2.4) * 0.5;

        vGlow = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 2.2 + aSeed.x * 3.0));
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSeed.z * (95.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlow;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.0, d);
        vec3 gold = mix(vec3(1.0, 0.68, 0.15), vec3(1.0, 0.95, 0.65), core);
        gl_FragColor = vec4(gold, core * core * vGlow);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return new THREE.Points(geo, mat);
}
