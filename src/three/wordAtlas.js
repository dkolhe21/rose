import * as THREE from 'three';

const ATLAS_SIZE = 2048;
const COLS = 5;
const ROWS = 26; // 130 slots for 120+ translations
const CELL_W = Math.floor(ATLAS_SIZE / COLS); // 409
const CELL_H = Math.floor(ATLAS_SIZE / ROWS); // 78

/**
 * Builds a single 2048x2048 white-text mipmapped CanvasTexture atlas
 * containing every translation once, plus normalized UV rects per entry.
 */
export function createWordAtlas(translations, maxAnisotropy = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const entries = [];
  const fontStack =
    '"RoseNoto", "Noto Sans", "Noto Sans Devanagari", "Noto Sans Arabic", "Noto Sans JP", "Noto Sans KR", "Noto Sans SC", system-ui, -apple-system, sans-serif';

  for (let i = 0; i < translations.length; i++) {
    const item = translations[i];
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x0 = col * CELL_W;
    const y0 = row * CELL_H;
    const cx = x0 + CELL_W * 0.5;
    const cy = y0 + CELL_H * 0.5;

    // Fit text inside cell with comfortable padding
    let fontSize = 32;
    const maxTextW = CELL_W - 22;
    ctx.font = `600 ${fontSize}px ${fontStack}`;
    let measured = ctx.measureText(item.native).width;
    while (measured > maxTextW && fontSize > 14) {
      fontSize -= 1;
      ctx.font = `600 ${fontSize}px ${fontStack}`;
      measured = ctx.measureText(item.native).width;
    }

    ctx.fillText(item.native, cx, cy);

    // Tight UV rect around the actual glyphs (not the whole cell) so the quad's
    // aspect matches the text — full-cell rects rendered every word stretched.
    const m = ctx.measureText(item.native);
    const tw = m.width + 4;
    const th =
      (m.actualBoundingBoxAscent || fontSize * 0.75) +
      (m.actualBoundingBoxDescent || fontSize * 0.25) + 2;

    // Three.js V=0 is bottom of canvas, V=1 is top
    const u0 = (cx - tw / 2) / ATLAS_SIZE;
    const u1 = (cx + tw / 2) / ATLAS_SIZE;
    const v1 = 1.0 - (cy - th / 2) / ATLAS_SIZE;
    const v0 = 1.0 - (cy + th / 2) / ATLAS_SIZE;

    entries.push({
      index: i,
      translation: item,
      uvRect: new THREE.Vector4(u0, v0, u1, v1),
      // Exact glyph aspect by construction; callers fit size to their slot.
      aspect: tw / th,
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;

  return { texture, entries, atlasSize: ATLAS_SIZE };
}
