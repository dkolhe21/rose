# I Love You — 3D Word Rose

A 3D rose composed of colorful words saying *"I love you"* across 95 world
languages, standing under a twinkling nightscape of stars and fireflies.

## Features

- **Word atlas** — every phrase drawn once into a 2048×2048 mipmapped texture
  with tight glyph UV rects, so text renders undistorted at any zoom.
- **Golden-angle rose** — a raised center bud swirl plus a spiral of cupped
  petals that reflex back at the rim, all built from instanced word quads.
- **Quality tiers** — laptop / phone / phone-low profiles with adaptive pixel
  ratio, bloom vs fake glow, and a 30 fps battery mode on phones.
- **Interactions** — tap a word to read it, double-tap to focus, language
  filter, auto-orbit, reset view, optional device-tilt parallax.
- **PWA** — manifest + network-first service worker (`rose-v1` cache).

## Dev

```bash
npm ci
npm run dev      # dev server
npm run build    # production build to dist/
npm run preview  # serve dist/ on :4173
```

Deploys to GitHub Pages on push to `main` via `.github/workflows/deploy.yml`.
