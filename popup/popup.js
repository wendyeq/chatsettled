(async function () {
  'use strict';

  const STORAGE_KEY_PREFIX = 'gemini_settled_v1::';

  const versionEl = document.getElementById('version-badge');
  const countEl = document.getElementById('settled-count');
  const labelEl = document.getElementById('settled-label');
  const shortcutEl = document.getElementById('shortcut-kbd');

  // Show macOS-friendly shortcut label when on Apple platforms
  const isMac = /mac/i.test(navigator.platform || navigator.userAgent);
  if (shortcutEl && isMac) {
    shortcutEl.textContent = 'Option + S';
  }

  try {
    const manifest = chrome.runtime?.getManifest?.();
    if (versionEl && manifest?.version) {
      versionEl.textContent = `v${manifest.version}`;
    }
  } catch (_) {
    // Ignore outside extension context
  }

  try {
    if (chrome.storage?.local) {
      const all = await chrome.storage.local.get(null);
      let total = 0;
      for (const [key, value] of Object.entries(all || {})) {
        if (!key.startsWith(STORAGE_KEY_PREFIX)) continue;
        if (value && typeof value === 'object' && value.items && typeof value.items === 'object') {
          total += Object.keys(value.items).length;
        }
      }
      if (countEl) countEl.textContent = String(total);
      if (labelEl) {
        labelEl.textContent =
          total === 1 ? 'settled chat stored locally' : 'settled chats stored locally';
      }
    }
  } catch (_) {
    // Keep default 0 display on storage read failure
  }
})();
