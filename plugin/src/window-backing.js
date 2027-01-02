'use strict';

// Windows can expose a Mica frame before Chromium repaints the editor.
// Keep the native backing opaque throughout the immersive session, including native restores that skip visibility events.
function bindWindowBacking(doc, vault, signal, nativeWindow) {
  if (signal.aborted) return;
  if (!nativeWindow) {
    if (process.platform !== 'win32' || doc !== globalThis.document) return;
    try { nativeWindow = require('electron').remote?.getCurrentWindow?.(); }
    catch { return; }
  }
  if (!nativeWindow?.getBackgroundColor || !nativeWindow.setBackgroundColor) return;
  const win = doc.defaultView;
  let saved = null;

  function restore() {
    const previous = saved;
    saved = null;
    if (!previous) return;
    try {
      if (nativeWindow.isDestroyed?.()) return;
      const color = nativeWindow.getBackgroundColor();
      if (previous.material && vault.getConfig?.('translucency') === true) {
        nativeWindow.setBackgroundMaterial(previous.material);
      }
      // Changing the material can reset Electron's background color. Reapply
      // a newer host color if it changed while the editor was open.
      const target = color.toLowerCase() === previous.paper ? previous.color : color;
      if (target !== nativeWindow.getBackgroundColor()) nativeWindow.setBackgroundColor(target);
    } catch { /* The host may have closed the window. */ }
  }

  function change() {
    try {
      if (nativeWindow.isDestroyed?.()) return;
      const paper = win.getComputedStyle(doc.documentElement).getPropertyValue('--ns-user-bg').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(paper)) return;
      if (!saved) {
        const color = nativeWindow.getBackgroundColor();
        if (!/^#[0-9a-f]{6}$/i.test(color)) return;
        // Obsidian uses Mica for translucent Windows 11 windows. Electron 39
        // offers a setter only, so limit the fallback to that explicit setting.
        const material = nativeWindow.setBackgroundMaterial && vault.getConfig?.('translucency') === true
          ? nativeWindow.getBackgroundMaterial?.() ?? 'mica' : null;
        saved = { color, material, paper };
      }
      if (saved.material) nativeWindow.setBackgroundMaterial('none');
      nativeWindow.setBackgroundColor(paper);
      saved.paper = paper;
    } catch { restore(); }
  }

  doc.addEventListener('visibilitychange', change, { signal });
  signal.addEventListener('abort', restore, { once: true });
  change();
}

module.exports = { bindWindowBacking };
