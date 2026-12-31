'use strict';

// CodeMirror reports viewport coordinates. Only follow an edit past the midpoint,
// or an edit on a line that was already being followed (including a deletion).
function scrollDelta(caret, bounds, height, following) {
  if (!caret || !bounds.height) return 0;
  const middle = Math.max(bounds.top, Math.min(height / 2, bounds.bottom));
  const delta = (caret.top + caret.bottom) / 2 - middle;
  return following || delta >= 0 ? delta : 0;
}

function typewriter(writer, imm) {
  const win = writer.v.doc.defaultView;
  const opts = {signal:imm.cancel.signal, capture:true, passive:true};
  let frame, following = false, composing = false;
  function pause() {
    if (frame != null) win.cancelAnimationFrame(frame);
    frame = null;
    following = false;
  }
  function update() {
    if (!writer.options.typewriter || imm.reading || composing || frame != null) return;
    frame = win.requestAnimationFrame(() => {
      frame = null;
      const editor = writer.editor, cm = editor?.cm;
      if (writer.imm !== imm || !writer.options.typewriter || imm.reading || composing ||
          !editor?.hasFocus() || editor.somethingSelected()) return pause();
      const scroller = cm?.scrollDOM || imm.surface.querySelector('.cm-scroller');
      if (!scroller || !cm?.coordsAtPos) return;
      const caret = cm.coordsAtPos(cm.state.selection.main.head);
      const delta = scrollDelta(caret, scroller.getBoundingClientRect(), win.innerHeight, following);
      if (Math.abs(delta) >= 1) {
        scroller.scrollTop += delta;
        following = true;
      }
    });
  }
  const surface = imm.surface;
  for (const event of ['wheel','touchstart','pointerdown','blur']) surface.addEventListener(event, pause, opts);
  surface.addEventListener('keydown', e => {
    if (e.shiftKey || /^(PageUp|PageDown|Arrow|Home|End)/.test(e.key)) pause();
  }, opts);
  surface.addEventListener('compositionstart', () => { composing = true; pause(); }, opts);
  surface.addEventListener('compositionend', () => { composing = false; update(); }, opts);
  imm.cancel.signal.addEventListener('abort', pause, {once:true});
  return {update,pause};
}

module.exports = {typewriter,scrollDelta};
