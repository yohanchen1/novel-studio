'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { catalogWindow, columnsFor, windowRange, WINDOW_THRESHOLD } = require('../src/chapter-window');

// A small DOM fixture with a bounded scroll viewport. No browser or Obsidian is required.
class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc; this.tagName = tag; this.children = []; this.dataset = {};
    this.className = ''; this.listeners = new Map(); this.attributes = new Map(); this._scrollTop = 0;
    this.clientHeight = 360; this.clientWidth = 700; this.clientTop = 0; this.value = '';
    this.style = { setProperty(name, value) { this[name] = value; },
      removeProperty(name) { delete this[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())]; } };
    const names = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      contains: name => names().has(name),
      toggle: (name, force) => {
        const list = names(), add = force === undefined ? !list.has(name) : force;
        if (add) list.add(name); else list.delete(name);
        this.className = [...list].join(' '); return add;
      },
      add: name => this.classList.toggle(name, true),
      remove: name => this.classList.toggle(name, false),
    };
  }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() {
    if (!this.parentElement) return null;
    return this.parentElement.children[this.parentElement.children.indexOf(this) + 1] || null;
  }
  get textContent() { return this._text || ''; }
  set textContent(text) { this._text = String(text); }
  appendChild(child) { return this.insertBefore(child, null); }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    for (const child of children) this.appendChild(child);
  }
  insertBefore(child, ref) {
    if (child === ref) return child;
    child.remove();
    const at = ref ? this.children.indexOf(ref) : this.children.length;
    if (at < 0) throw Error('Reference is not a child');
    this.children.splice(at, 0, child); child.parentElement = this; return child;
  }
  remove() {
    if (!this.parentElement) return;
    const list = this.parentElement.children; list.splice(list.indexOf(this), 1); this.parentElement = null;
  }
  contains(node) { return !!node && (node === this || this.children.some(child => child.contains(node))); }
  matches(selector) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector === '[data-catalog-index]') return this.dataset.catalogIndex !== undefined;
    return this.tagName === selector;
  }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) || null; }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) return child;
      const nested = child.querySelector(selector); if (nested) return nested;
    }
    return null;
  }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  removeAttribute(key) { this.attributes.delete(key); }
  addEventListener(key, fn) {
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
  }
  removeEventListener(key, fn) { this.listeners.get(key)?.delete(fn); }
  dispatch(key, values = {}) {
    const event = { target: this, key: values.key, ...values, preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; } };
    for (let el = this; el; el = event.stopped ? null : el.parentElement) {
      for (const fn of el.listeners.get(key) || []) fn(event);
    }
    return event;
  }
  click() { this.dispatch('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  get scrollTop() { return this._scrollTop; }
  set scrollTop(value) {
    let max = Infinity;
    if (this.classList.contains('ns-ni-list')) {
      max = Math.max(0, (parseFloat(this.style['--ns-catalog-before']) || parseFloat(this.style.paddingTop) || 0) +
        (parseFloat(this.style['--ns-catalog-after']) || parseFloat(this.style.paddingBottom) || 0) +
        this.children.length * 36 - this.clientHeight);
    }
    this._scrollTop = Math.max(0, Math.min(max, value));
  }
  getBoundingClientRect() {
    const p = this.parentElement;
    if (this.classList.contains('ns-catalog')) {
      let root = this;
      while (root.parentElement) root = root.parentElement;
      return { top: 120 - root.scrollTop, height: this.clientHeight };
    }
    if (p?.classList.contains('ns-ni-list')) {
      const top = (parseFloat(p.style.paddingTop) || 0) + p.children.indexOf(this) * 36 - p.scrollTop;
      return { top, height: 36 };
    }
    return { top: 0, height: this.clientHeight };
  }
}
function fixture() {
  const doc = { activeElement: null, observers: [], createElement(tag) { return new Element(this, tag); } };
  doc.defaultView = { innerHeight: 800, ResizeObserver: class {
    constructor(callback) { this.callback = callback; doc.observers.push(this); }
    observe() {} disconnect() { this.disconnected = true; }
  } };
  return { doc, root: doc.createElement('div') };
}
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === 'obsidian') return { setIcon() {} };
  if (name === './art') return { cover() {} };
  if (name === './assistant-context') return { pointDoc() { return () => {}; } };
  return originalLoad.call(this, name, ...args);
};
const { writingPanel } = require('../src/writing-panels');
const { renderChapters } = require('../src/chapters');
Module._load = originalLoad;
const chapters = n => Array.from({ length: n }, (_, i) => ({ doc_type: 'chapter', chapter_no: i + 1,
  rel_path: '正文/' + (i + 1) + '.md', title: 'Moon ' + (i + 1), char_len: 800 }));
function studio(docs) {
  const v = { chapters: () => docs, documents: docs, filters: {}, settings: { recent: {}, covers: {} },
    cleanups: [], activeProject: () => ({ id: 'p', name: 'Book' }), index: new Map(), preset: () => ({ mode: '小说' }) };
  const writer = { v, imm: { doc: docs[0] }, get doc() { return this.imm.doc; },
    async open(doc) { this.imm.doc = doc; }, space: { hideDrawer() {} } };
  v.writer = writer;
  return { v, writer };
}

test('window geometry covers edges, buffers, and responsive grid rows', () => {
  assert.equal(columnsFor(0), 1); assert.equal(columnsFor(658), 3); assert.equal(columnsFor(657), 2);
  assert.deepEqual(windowRange(0, 1, 0, 360, 36, 0), { first: 0, end: 0, start: 0, stop: 0, total: 0 });
  const r = windowRange(3000, 3, 1340, 400, 120, 14);
  assert.equal(r.start % 3, 0); assert.ok(r.stop < 100); assert.equal(r.total, 1000);
  assert.equal(windowRange(3000, 1, 3000 * 36, 360, 36, 0).stop, 3000);
  assert.ok(WINDOW_THRESHOLD > 40 && WINDOW_THRESHOLD < 3000);
});

test('rail filters all chapters, centers far results, navigates and refreshes in-place changes', async () => {
  const docs = chapters(3000), { writer } = studio(docs), { doc, root } = fixture();
  writer.imm.doc = docs.at(-1);
  const refresh = writingPanel(writer, 'chapters', root);
  const body = root.querySelector('.ns-ni-list'), input = root.querySelector('input');
  assert.ok(body.children.length < 50); assert.ok(body.scrollTop > 90000);
  assert.equal(body.querySelector('.is-active')?.attributes.get('aria-current'), 'page');
  input.value = 'Moon 3000'; input.dispatch('input');
  assert.equal(body.children.length, 1); assert.ok(body.querySelector('.is-active'));
  input.value = ''; input.dispatch('input'); input.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(doc.activeElement, body.querySelector('.ns-ni-chapter'));
  doc.activeElement.dispatch('keydown', { key: 'End' });
  assert.equal(doc.activeElement.parentElement.catalogEntry.rel_path, docs.at(-1).rel_path);
  doc.activeElement.dispatch('keydown', { key: 'Home' });
  assert.equal(doc.activeElement.parentElement.catalogEntry.rel_path, docs[0].rel_path);
  docs[2999] = { ...docs[2999], title: 'Renamed moon' };
  docs.splice(5, 0, { ...docs[5], rel_path: '正文/insert.md', title: 'Inserted' });
  refresh('index');
  input.value = 'Renamed moon'; input.dispatch('input');
  assert.equal(body.children.length, 1); assert.equal(body.children[0].catalogEntry.doc, docs.at(-1));
  input.value = 'Inserted'; input.dispatch('input'); input.dispatch('keydown', { key: 'Enter' });
  await Promise.resolve();
  assert.equal(writer.doc.rel_path, '正文/insert.md');
  refresh('chapter'); assert.ok(body.querySelector('.is-active'));
  refresh.dispose(); assert.equal(doc.observers[0].disconnected, true);
});

test('small rail keeps all rows and only changes the active pair on a chapter switch', () => {
  const docs = chapters(40), { writer } = studio(docs), { root } = fixture();
  const refresh = writingPanel(writer, 'chapters', root);
  const body = root.querySelector('.ns-ni-list'), input = root.querySelector('input');
  assert.equal(body.children.length, 40);
  const old = body.children[0].querySelector('.ns-ni-chapter');
  const next = body.children[17].querySelector('.ns-ni-chapter');
  writer.imm.doc = docs[17]; refresh('chapter');
  assert.equal(old.attributes.has('aria-current'), false); assert.equal(next.attributes.get('aria-current'), 'page');
  input.value = 'Moon 18'; input.dispatch('input');
  assert.equal(body.children.length, 40);
  assert.equal(body.children.filter(row => !row.hidden).length, 1);
  assert.equal(body.children[17].querySelector('.is-active')?.attributes.get('aria-current'), 'page');
  input.value = ''; input.dispatch('input'); assert.equal(body.children.length, 40);
  assert.equal(body.children.filter(row => !row.hidden).length, 40);
  assert.equal(body.children[0].querySelector('.ns-ni-chapter'), old);
  refresh.dispose();
});

test('desk list and cards keep bounded matches and release observers on cleanup', () => {
  for (const style of ['list', 'grid']) {
    const docs = chapters(3000), { v } = studio(docs), { root, doc } = fixture();
    v.settings.chapterStyle = style; v.lastDoc = docs[0];
    renderChapters(v, root);
    const wrap = root.querySelector('.ns-catalog'), input = root.querySelector('input');
    assert.ok(wrap.children.length < 60);
    assert.equal(wrap.classList.contains('is-grid'), style === 'grid');
    input.value = 'Moon 3000'; input.dispatch('input'); assert.equal(wrap.children.length, 1);
    assert.equal(wrap.children[0].querySelector('.ns-doc-link').title, docs.at(-1).rel_path);
    input.value = ''; input.dispatch('input'); assert.ok(wrap.children.length < 60);
    input.dispatch('keydown', { key: 'ArrowDown' });
    doc.activeElement.dispatch('keydown', { key: 'End' });
    assert.equal(doc.activeElement.title, docs.at(-1).rel_path);
    doc.activeElement.dispatch('keydown', { key: 'Home' });
    assert.equal(doc.activeElement.title, docs[0].rel_path);
    v.cleanups.forEach(clean => clean()); assert.ok(doc.observers.every(o => o.disconnected));
  }
});

test('grid resize remeasures columns and preserves the logical anchor', () => {
  const { doc, root } = fixture();
  const host = doc.createElement('div'); root.appendChild(host);
  const docs = chapters(3000);
  const win = catalogWindow({ host, scroller: root, rowHeight: 120, gap: 14, grid: true, horizontal: true,
    renderItem(item) { const row = doc.createElement('div'); row.title = item.rel_path; host.appendChild(row); return row; } });
  win.setItems(docs); root.scrollTop = 1340; root.dispatch('scroll');
  host.clientWidth = 440; doc.observers[0].callback();
  assert.equal(host.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
  assert.ok(root.scrollTop >= 1340); assert.ok(host.children.length < 50);
  win.dispose();
});
