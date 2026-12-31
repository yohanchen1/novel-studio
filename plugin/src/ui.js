'use strict';
const { tr } = require('./i18n');
const { Modal, Notice, setIcon } = require('obsidian');

function notify(error) {
  new Notice(error?.message || String(error), 6200);
}

function act(handler) {
  return function (event) {
    try { Promise.resolve(handler(event)).catch(notify); }
    catch (error) { notify(error); }
  };
}

function el(parent, tag, cls = '', text = null) {
  const element = parent.ownerDocument.createElement(tag);
  if (cls) element.className = cls;
  if (text != null) element.textContent = text;
  parent.appendChild(element);
  return element;
}
function div(parent, cls, text) { return el(parent, 'div', cls, text); }
function span(parent, cls, text) { return el(parent, 'span', cls, text); }
function icon(parent, name) {
  const node = span(parent, 'ns-icon');
  node.setAttribute('aria-hidden', 'true');
  setIcon(node, name);
  return node;
}
function button(parent, label, glyph, handler, cls = '') {
  const b = el(parent, 'button', 'ns-button ' + cls);
  b.type = 'button';
  if (glyph) icon(b, glyph);
  if (label) span(b, 'ns-label', label);
  if (handler) b.addEventListener('click', act(handler));
  return b;
}
function tool(parent, glyph, title, handler, cls = '') {
  const b = button(parent, '', glyph, handler, 'ns-tool ' + cls);
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
}
function field(parent, placeholder, value = '', cls = '') {
  const input = el(parent, 'input', 'ns-field ' + cls);
  input.type = 'text';
  input.placeholder = placeholder;
  input.value = value;
  input.setAttribute('aria-label', placeholder);
  return input;
}
function enter(input, handler) {
  input.addEventListener('keydown', act(e => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    return handler(e);
  }));
}
function searchBox(parent, placeholder, value, onInput) {
  const box = div(parent, 'ns-search');
  icon(box, 'search');
  const input = field(box, placeholder, value);
  input.type = 'search';
  input.addEventListener('input', () => onInput(input.value));
  return input;
}
function select(parent, label, items, value, handler) {
  const s = el(parent, 'select', 'ns-select');
  s.title = label;
  s.setAttribute('aria-label', label);
  for (const [key, title] of items) el(s, 'option', '', title).value = key;
  s.value = String(value);
  if (handler) s.addEventListener('change', act(() => handler(s.value)));
  return s;
}
function check(parent, label, selected, handler) {
  const line = el(parent, 'label', 'ns-check');
  const cb = el(line, 'input');
  cb.type = 'checkbox';
  cb.checked = !!selected;
  span(line, '', label);
  cb.addEventListener('change', act(() => handler(cb.checked)));
  return cb;
}
function empty(parent, glyph, title, detail) {
  const box = div(parent, 'ns-empty');
  icon(box, glyph);
  div(box, 'ns-empty-title', title);
  if (detail) div(box, 'ns-detail', detail);
  return box;
}

// Obsidian's modal owns focus, backdrop and Escape. Closing is never approval.
function dialog(app, title, build, cls = '') {
  return new Promise((resolve, reject) => {
    const modal = new Modal(app);
    let answer = null;
    modal.onClose = () => resolve(answer);
    modal.onOpen = () => {
      modal.modalEl.classList.add('ns-dialog', 'ns-surface');
      if (cls) modal.modalEl.classList.add(...cls.trim().split(/\s+/));
      modal.setTitle(title);
      const finish = result => { answer = result; modal.close(); };
      try { build(modal.contentEl, finish, modal); }
      catch (e) { reject(e); modal.close(); }
    };
    modal.open();
  });
}

function actions(body, close, label, handler, cancel = tr('取消'), alternate = null) {
  const row = div(body, 'ns-actions');
  button(row, cancel, '', () => close(null));
  if (alternate) button(row,alternate.label,alternate.glyph,alternate.run,'ns-quiet ns-place-other');
  const ok = button(row, label, '', async () => {
    if (ok.disabled) return;
    ok.disabled = true;
    try { await handler(); } finally { ok.disabled = false; }
  }, 'ns-primary');
  return ok;
}

function confirmAction(app, title, text, label) {
  return dialog(app, title, (body, close) => {
    div(body, 'ns-explanation', text);
    actions(body, close, label, () => close(true));
  });
}

// Pointer capture may end on blur, cancellation or DOM removal. Only pointerup commits
// a reversible drag. Window capture lets Escape cancel before the writer handles it.
function drag(handle, start, move, end, rollback) {
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const state = start(event);
    if (!state) return;
    const { pointerId, clientX, clientY } = event;
    event.preventDefault();
    handle.setPointerCapture(pointerId);
    const win = handle.ownerDocument.defaultView;
    const controller = new win.AbortController();
    const options = { capture: true, signal: controller.signal };
    let moved = false;
    const update = e => {
      if (e.pointerId !== pointerId) return;
      const x = e.clientX - clientX, y = e.clientY - clientY;
      if (!moved && Math.hypot(x, y) < 4) return;
      moved = true;
      move(state, x, y);
    };
    const finish = (cancelled, e) => {
      if (controller.signal.aborted || (e && e.pointerId !== pointerId)) return;
      controller.abort();
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      if (moved) {
        // A title is both a drag handle and a toggle. Ignore its synthesized click.
        const suppress = click => { click.preventDefault(); click.stopImmediatePropagation(); };
        handle.addEventListener('click', suppress, { capture: true, once: true });
        const restore = () => handle.removeEventListener('click', suppress, true);
        if (cancelled) {
          win.addEventListener('pointerup', () => win.setTimeout(restore, 0), { once:true });
          win.addEventListener('pointerdown', restore, { capture:true, once:true });
        } else win.setTimeout(restore, 0);
        act(cancelled && rollback ? rollback : end)(state);
      }
    };
    win.addEventListener('pointermove', update, options);
    win.addEventListener('pointerup', e => finish(false, e), options);
    win.addEventListener('pointercancel', e => finish(true, e), options);
    win.addEventListener('blur', e => { if (e.target === win) finish(true); }, options);
    handle.addEventListener('lostpointercapture', e => finish(true, e), options);
    if (rollback) win.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !moved) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(true);
    }, options);
  });
}

module.exports = { el, div, span, icon, button, tool, field, check, select, searchBox,
  enter, empty, dialog, actions, confirmAction, drag, act, notify };
