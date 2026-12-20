/**
 * Quality tiers for Laptop vs Phone, plus portrait detection.
 * Bloom words sampled on the Nylander rose surface: theta along the petal
 * spiral, x across each petal. Counts scale with device power.
 */
export const TIERS = {
  laptop: {
    name: 'laptop',
    bloomTheta: 110, // words along the petal spiral (bud -> rim)
    bloomX: 8, // words across each petal (attachment -> margin)
    sepalWords: 40,
    stemWords: 95,
    thornWords: 6,
    leafWords: 96, // 2 compound leaves * 3 leaflets * (midrib + blade)
    pixelRatioCap: 2.0,
    bloomScale: 0.5,
    bloomMips: 5,
    stars: 3500,
    fireflies: 110,
    targetFps: 60,
    useFakeGlow: false,
  },
  phone: {
    name: 'phone',
    bloomTheta: 90,
    bloomX: 7,
    sepalWords: 25,
    stemWords: 65,
    thornWords: 4,
    leafWords: 66,
    pixelRatioCap: 1.5,
    bloomScale: 0.25,
    bloomMips: 3,
    stars: 1400,
    fireflies: 55,
    targetFps: 60,
    useFakeGlow: false,
  },
  phoneLow: {
    name: 'phoneLow',
    bloomTheta: 70,
    bloomX: 5,
    sepalWords: 15,
    stemWords: 45,
    thornWords: 4,
    leafWords: 48,
    pixelRatioCap: 1.0,
    bloomScale: 0.25,
    bloomMips: 2,
    stars: 800,
    fireflies: 35,
    targetFps: 30,
    useFakeGlow: true,
  },
};

export function detectInitialTier() {
  const isTouch =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 820;
  const lowCores = navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4;

  if (isTouch || smallScreen || lowCores) {
    return TIERS.phone;
  }
  return TIERS.laptop;
}

export function isPortraitViewport() {
  return window.innerHeight > window.innerWidth;
}
