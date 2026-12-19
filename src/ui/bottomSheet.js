/**
 * Minimal bottom-sheet UI, tap-to-pick word tooltip, and stats overlay.
 */
export function initBottomSheet({ onAutoRotate, onLanguageFilter, onTiltToggle, onResetView, totalLanguages, totalScripts }) {
  const sheetToggle = document.getElementById('sheet-toggle');
  const sheet = document.getElementById('bottom-sheet');
  const searchInput = document.getElementById('lang-search');
  const clearBtn = document.getElementById('clear-filter');
  const resetViewBtn = document.getElementById('btn-reset-view');
  const autoOrbitBtn = document.getElementById('btn-auto-orbit');
  const tiltBtn = document.getElementById('btn-tilt');
  const statsBtn = document.getElementById('btn-stats');
  const statsOverlay = document.getElementById('stats-overlay');
  const bottomAnnotation = document.getElementById('bottom-annotation');

  if (bottomAnnotation) {
    bottomAnnotation.textContent = `${totalLanguages} languages · ${totalScripts} writing systems saying “I love you” · pinch or scroll to zoom in`;
  }

  const tooltip = document.getElementById('word-tooltip');
  const tooltipNative = document.getElementById('tooltip-native');
  const tooltipLang = document.getElementById('tooltip-lang');
  const tooltipRoman = document.getElementById('tooltip-roman');

  let sheetOpen = false;
  let autoOrbit = false;
  let tiltActive = false;
  let statsVisible = false;
  let tooltipTimer = null;

  // Show tilt button only on devices that support DeviceOrientationEvent
  if ('DeviceOrientationEvent' in window && 'ontouchstart' in window) {
    tiltBtn.classList.remove('hidden');
  }

  sheetToggle.addEventListener('click', () => {
    sheetOpen = !sheetOpen;
    sheet.classList.toggle('hidden', !sheetOpen);
    sheetToggle.setAttribute('aria-expanded', String(sheetOpen));
  });

  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    clearBtn.classList.toggle('hidden', !val);
    onLanguageFilter(val);
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.classList.add('hidden');
    onLanguageFilter('');
    searchInput.focus();
  });

  resetViewBtn?.addEventListener('click', () => {
    onResetView?.();
  });

  autoOrbitBtn.addEventListener('click', () => {
    autoOrbit = !autoOrbit;
    autoOrbitBtn.classList.toggle('active', autoOrbit);
    onAutoRotate(autoOrbit);
  });

  tiltBtn.addEventListener('click', async () => {
    if (!tiltActive && typeof DeviceOrientationEvent?.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return;
      } catch {
        return;
      }
    }
    tiltActive = !tiltActive;
    tiltBtn.classList.toggle('active', tiltActive);
    onTiltToggle(tiltActive);
  });

  statsBtn.addEventListener('click', () => {
    statsVisible = !statsVisible;
    statsBtn.classList.toggle('active', statsVisible);
    statsOverlay.classList.toggle('hidden', !statsVisible);
  });

  function showPickedWord(entry, clientX, clientY) {
    if (tooltipTimer) clearTimeout(tooltipTimer);
    if (!entry) {
      tooltip.classList.add('hidden');
      return;
    }

    tooltipNative.textContent = entry.native;
    tooltipLang.textContent = entry.lang;
    tooltipRoman.textContent =
      entry.romanized && entry.romanized !== entry.native ? `· ${entry.romanized}` : '';

    // Position safely inside viewport bounds
    const pad = 16;
    const x = Math.min(Math.max(clientX, 110), window.innerWidth - 110);
    const y = Math.max(pad + 56, clientY - 22);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
    tooltip.classList.remove('hidden');

    tooltipTimer = setTimeout(() => {
      tooltip.classList.add('hidden');
    }, 3600);
  }

  function updateStats(stats) {
    if (!statsVisible) return;
    statsOverlay.textContent = `${stats.fps} fps · ${stats.drawCalls} calls · ${stats.instances} words · ${stats.tier} (${stats.pixelRatio}x)`;
  }

  return { showPickedWord, updateStats };
}
