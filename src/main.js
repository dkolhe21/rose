import './fonts.css';
import './style.css';
import { TRANSLATIONS } from './data/translations.js';
import { createSceneManager } from './three/sceneManager.js';
import { initBottomSheet } from './ui/bottomSheet.js';

async function bootstrap() {
  const statusEl = document.getElementById('loading-status');
  const loadingScreen = document.getElementById('loading-screen');

  // Wait for bundled/subsetted fonts before drawing the 2048x2048 word atlas
  try {
    await document.fonts.ready;
  } catch {
    // Proceed with fallback fonts if FontFaceSet rejects
  }

  if (statusEl) statusEl.textContent = 'Growing a rose from words…';

  let sceneMgr = null;
  const ui = initBottomSheet({
    onAutoRotate: (enabled) => sceneMgr?.setAutoRotate(enabled),
    onLanguageFilter: (query) => sceneMgr?.setLanguageFilter(query),
    onTiltToggle: (enabled) => sceneMgr?.setTiltEnabled(enabled),
    onResetView: () => sceneMgr?.focusView(),
    totalLanguages: TRANSLATIONS.length,
    totalScripts: 21,
  });

  const canvas = document.getElementById('scene-canvas');
  sceneMgr = createSceneManager({
    canvas,
    translations: TRANSLATIONS,
    onPickWord: ui.showPickedWord,
    onStats: ui.updateStats,
  });

  // Dismiss loading screen after first frame settles
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      loadingScreen?.classList.add('fade-out');
    });
  });

  // Register PWA service worker if supported
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
