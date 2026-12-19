/**
 * Quality tiers for Laptop vs Phone, plus portrait detection.
 * Structured as concentric rose whorls so each petal reads as a distinct cupped shell.
 */
export const TIERS = {
  laptop: {
    name: 'laptop',
    budCount: 95,
    whorls: [
      { count: 4, rBase: 0.14, rFlare: 0.12, h: 0.62, span: 1.45, curl: 0.04, cols: 3, rows: 4 },
      { count: 5, rBase: 0.22, rFlare: 0.22, h: 0.68, span: 1.28, curl: 0.10, cols: 4, rows: 4 },
      { count: 6, rBase: 0.30, rFlare: 0.34, h: 0.66, span: 1.15, curl: 0.18, cols: 4, rows: 5 },
      { count: 7, rBase: 0.36, rFlare: 0.46, h: 0.56, span: 1.05, curl: 0.28, cols: 5, rows: 5 },
    ],
    stemWords: 110,
    leafWords: 80,
    sepalWords: 35,
    pixelRatioCap: 2.0,
    bloomScale: 0.5,
    bloomMips: 5,
    stars: 3500,
    fireflies: 120,
    targetFps: 60,
    useFakeGlow: false,
  },
  phone: {
    name: 'phone',
    budCount: 65,
    whorls: [
      { count: 4, rBase: 0.14, rFlare: 0.12, h: 0.62, span: 1.45, curl: 0.04, cols: 2, rows: 3 },
      { count: 5, rBase: 0.22, rFlare: 0.22, h: 0.68, span: 1.28, curl: 0.10, cols: 3, rows: 3 },
      { count: 6, rBase: 0.30, rFlare: 0.34, h: 0.66, span: 1.15, curl: 0.18, cols: 3, rows: 4 },
      { count: 7, rBase: 0.36, rFlare: 0.46, h: 0.56, span: 1.05, curl: 0.28, cols: 4, rows: 4 },
    ],
    stemWords: 70,
    leafWords: 52,
    sepalWords: 25,
    pixelRatioCap: 1.5,
    bloomScale: 0.25,
    bloomMips: 3,
    stars: 1400,
    fireflies: 60,
    targetFps: 60,
    useFakeGlow: false,
  },
  phoneLow: {
    name: 'phoneLow',
    budCount: 45,
    whorls: [
      { count: 4, rBase: 0.14, rFlare: 0.12, h: 0.62, span: 1.45, curl: 0.04, cols: 2, rows: 2 },
      { count: 5, rBase: 0.22, rFlare: 0.22, h: 0.68, span: 1.28, curl: 0.10, cols: 2, rows: 3 },
      { count: 6, rBase: 0.32, rFlare: 0.38, h: 0.60, span: 1.12, curl: 0.22, cols: 3, rows: 3 },
    ],
    stemWords: 50,
    leafWords: 36,
    sepalWords: 20,
    pixelRatioCap: 1.0,
    bloomScale: 0.25,
    bloomMips: 2,
    stars: 800,
    fireflies: 40,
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
