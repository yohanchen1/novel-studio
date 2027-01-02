'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { loadSettings } = require('../src/core');
const { SettingsWriter } = require('../src/settings-writer');

const original = Module._load;
Module._load = function (name) {
  if (name === 'obsidian') return {
    Plugin: class {}, PluginSettingTab: class {}, ItemView: class {}, setIcon() {},
    Notice: class { constructor(message) { throw Error(message); } },
  };
  if (name === 'http') return { createServer: () => ({ on() {}, listen() {} }) };
  return original.apply(this, arguments);
};
const { StudioView } = require('../src/view');
const { renderDesk } = require('../src/board');
const BundledPlugin = require('../main.js');
Module._load = original;

// Render the actual entry points with a small, in-memory DOM. Never touch a vault or a running app.
class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.style = { setProperty() {} };
    this.classList = { add() {}, toggle() {}, remove() {} };
    this.events = {};
    this.ownerDocument = { createElement: name => new Element(name) };
    this.clientWidth = 840;
  }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  appendChild(child) { this.children.push(child); child.parentNode = this; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() {
    if (!this.parentNode) return null;
    return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] || null;
  }
  insertBefore(child, reference) {
    if (child === reference) return child;
    child.remove();
    const index = reference ? this.children.indexOf(reference) : this.children.length;
    if (index < 0) throw Error('Reference child is missing');
    this.children.splice(index, 0, child); child.parentNode = this;
    return child;
  }
  prepend(child) { this.insertBefore(child, this.firstElementChild); }
  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children, index = siblings.indexOf(this);
    if (index >= 0) siblings.splice(index, 1);
    this.parentNode = null;
  }
  contains(child) { return child === this || this.children.some(node => node.contains(child)); }
  focus() {}
  getBoundingClientRect() { return { top: 0, height: 36 }; }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(name, handler) {
    const previous = this.events[name];
    this.events[name] = event => { previous?.(event); return handler(event); };
  }
  removeEventListener(name) { delete this.events[name]; }
  querySelector(selector) { return this.byClass(selector.slice(1))[0] || null; }
  byClass(name) {
    const children = this.children.flatMap(child => child.byClass(name));
    return (this.className || '').split(' ').includes(name) ? [this, ...children] : children;
  }
}
function sample(t, createView = plugin => new StudioView({}, plugin)) {
  const prev = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  t.after(() => { globalThis.ResizeObserver = prev; });
  const settings = loadSettings({ covers: { p: 'data:image/png;base64,AA==' }, layouts: {
    p: { custom: [{ name: '素材卡', type: 'library' }, { name: '备忘', type: 'notes' }], notes: { 备忘: '保留这段话' } },
  } });
  const store = new SettingsWriter(settings,async () => {});
  const v = createView({ settings, store, callEngine: async () => ({ entities: [], events: [] }), saveSettings:async () => {} });
  v.root = new Element('section');
  v.projects = [{ id: 'p', name: '测试作品' }];
  v.index.set('p', { documents: [
    { doc_type: 'chapter', rel_path: '正文/第一章.md', chapter_no: 1, char_len: 90 },
    { doc_type: 'setting', rel_path: '设定/人物.md', char_len: 16 },
    { doc_type: 'outline', rel_path: '大纲/总纲.md', char_len: 12 },
  ] });
  t.after(async () => { v.cleanup(); await store.flush(); });
  return v;
}

test('Studio mounts the loading shell, book shelf, chapters, component manager and desk together', t => {
  const v = sample(t);
  v.loading = true;
  v.render();
  assert.ok(v.root.querySelector('.ns-shell'));
  v.loading = false;
  v.render();
  assert.equal(v.root.byClass('ns-book').length, 1);
  v.activeProjectId = 'p';
  v.go('chapters');
  assert.equal(v.root.byClass('ns-doc').length, 1);
  v.vaultRelOf = path => '本书/' + path;
  assert.equal(v.editorDocument({path:'本书/设定/人物.md'}).doc_type,'setting');
  assert.equal(v.editorDocument({path:'他书/设定/人物.md'}),null);
  v.index.get('p').stats = { chapter_chars:90 };
  v.updateCount(v.documents[1],'更新注释');
  assert.equal(v.index.get('p').stats.chapter_chars,90);
  v.go('components');
  assert.ok(v.root.querySelector('.ns-block'));
  v.go('desk');
  assert.equal(v.root.byClass('ns-widget').length, 8);
  assert.equal(v.root.byClass('ns-library-item').length, 4);
  assert.ok(v.root.byClass('ns-note').some(el => el.value === '保留这段话'));
  assert.ok(v.root.querySelector('.ns-fab'));
});

test('material widget renders and filters documents without disrupting adjacent widgets', t => {
  const v = sample(t);
  v.activeProjectId = 'p';
  renderDesk(v, v.root);
  const filter = v.root.byClass('ns-select').find(node => node.title === '筛选资料类型');
  assert.ok(filter);
  assert.equal(v.root.byClass('ns-library-item').length, 4);
  filter.value = 'setting';
  filter.events.change();
  assert.equal(v.root.byClass('ns-library-item').length, 3);
  assert.equal(v.root.byClass('ns-library-type')[0].textContent, '设定');
  assert.equal(v.root.byClass('ns-size-grip').length, 8);
});

test('the shipped main.js registers a working shelf and material widget without a running vault', async t => {
  const plugin = new BundledPlugin();
  let create;
  Object.assign(plugin, {
    app: { workspace: { onLayoutReady() {} } },
    loadData: async () => ({}), applyTheme() {}, registerView(id, factory) { create = factory; },
    addRibbonIcon() {}, addCommand() {}, addSettingTab() {},
  });
  await plugin.onload();
  const v = sample(t, props => { Object.assign(plugin, props); return create({}); });
  v.render();
  assert.ok(v.root.querySelector('.ns-book'));
  v.activeProjectId = 'p';
  v.go('desk');
  assert.equal(v.root.byClass('ns-library-item').length, 4);
  assert.equal(v.root.byClass('ns-widget').length, 8);
  assert.equal((await v.bridgeTool('studio_library_list', { project_id: 'p' })).count, 2);
});

test('a bad card cannot break the desk, the editor for other notes, or the component manager', t => {
  const v = sample(t);
  v.activeProjectId = 'p';
  v.layout().custom.unshift(null, { name:'新功能', type:'future' }, { name:'备忘', type:'notes' });
  const before = JSON.stringify(v.layout());
  v.go('desk');
  assert.equal(v.root.byClass('ns-widget-error').length, 1);
  assert.equal(v.root.byClass('ns-library-item').length, 4);
  assert.equal(v.root.byClass('ns-size-grip').length, 9);
  assert.ok(v.root.byClass('ns-note').some(elem => elem.value === '保留这段话'));
  v.go('components');
  assert.equal(v.root.byClass('ns-check').length, 9);
  assert.equal(JSON.stringify(v.layout()), before);
});

test('the material list opens by default, retains editable notes, and updates when the index changes', t => {
  const v = sample(t);
  v.activeProjectId = 'p';
  v.layout().notes.素材卡 = '原笔记';
  v.go('desk');
  const hidden = () => v.root.byClass('ns-note').find(n => n['aria-label'] === '素材卡笔记');
  const tabs = () => v.root.byClass('ns-library-tab').slice(-2);
  assert.equal(hidden().value, '原笔记');
  assert.equal(hidden().hidden, true);
  tabs()[1].events.click();
  const area = hidden();
  assert.equal(area.hidden, false);
  area.value += '续写';
  area.parentNode.isConnected = true;
  area.events.input();
  assert.equal(v.layout().notes.素材卡, '原笔记续写');
  v.render();
  assert.equal(hidden().hidden, false);
  tabs()[0].events.click();
  v.documents.push({ doc_type:'note', rel_path:'子目录/另一层/资料.md' });
  v.render();
  assert.equal(v.root.byClass('ns-library-item').length, 6);
  assert.equal(v.root.byClass('ns-material-row').filter(r => v.assistant.points.has(r)).length, 6);
  assert.equal(hidden().value, '原笔记续写');
  assert.ok(v.root.byClass('ns-library-folder').some(e => e.title.includes('子目录/另一层')));
});

test('Alt+K and the editor menu capture an exact material range only in the selected book', async t => {
  const v = sample(t), events = {}, pinned = [];
  const file = {path:'本书/设定/人物.md'};
  const editor = {
    hasFocus:()=>true, getValue:()=>'雨雨雨', getCursor:side=>({line:0,ch:side==='to'?2:1}),
  };
  const listen = (name, fn) => { events[name] = fn; };
  const view = { file, editor, containerEl:{contains:()=>true} };
  v.app = { workspace:{on:listen,activeLeaf:{view}}, vault:{on:listen} };
  v.activeProjectId = 'p';
  v.vaultRelOf = path => '本书/' + path;
  v.registerEvent = () => {};
  v.registerDomEvent = (doc, key, fn) => listen(key, fn);
  v.contentEl = Object.assign(new Element('section'), { empty(){}, addClass(){} });
  v.reloadProjects = async () => {};
  v.assistant.pin = target => pinned.push(target);
  await v.onOpen();
  v.doc.querySelector = () => null;
  v.root.contains = () => false;
  const key = { key:'k', altKey:true, preventDefault(){}, stopPropagation(){} };
  events.keydown(key);
  const item = { setTitle(){return this;},setIcon(){return this;},onClick(fn){fn();} };
  events['editor-menu']({ addItem:run=>run(item) }, editor, view);
  assert.equal(pinned.length,2);
  assert.ok(pinned.every(t => t.material==='setting' && t.from.ch===1 && t.to.ch===2 && t.text==='雨'));
  view.file = {path:'别的作品/设定/人物.md'};
  events.keydown(key);
  events['editor-menu']({ addItem:run=>run(item) }, editor, view);
  assert.equal(pinned.length,2);
});
