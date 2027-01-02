'use strict';
const { displayBook } = require('./book-title');
const { tr } = require('./i18n');
const { ItemView } = require('obsidian');
const path = require('path');
const { VIEW, sortedProjects, chapters, isChapter, presetFor, vaultPath, within, textStats } = require('./core');
const { isLibraryDoc } = require('./materials');
const { div, empty, button, notify, act, dialog, el } = require('./ui');
const { Writer } = require('./writer');
const { Assistant } = require('./assistant');
const { shortcut,editorAction } = require('./assistant-invoke');
const { Review } = require('./review');
const { state, run } = require('./bridge');
const { renderShell, renderLibrary, renderDirectories } = require('./library');
const { renderChapters, createChapter } = require('./chapters');
const { renderMemory } = require('./memory');
const { renderDesk, renderComponents } = require('./board');

// Material cards display titles, paths, types and character totals. A chapter
// body edit alone does not change those cards.
function materialsChanged(before, after) {
  if (!before) return true;
  const prior = new Map(before.filter(isLibraryDoc).map(doc => [doc.rel_path, doc]));
  const next = after.filter(isLibraryDoc);
  if (prior.size !== next.length) return true;
  return next.some(doc => {
    const old = prior.get(doc.rel_path);
    return !old || old.doc_type !== doc.doc_type || old.title !== doc.title || old.char_len !== doc.char_len;
  });
}

class StudioView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.screen = 'library';
    this.projects = [];
    this.index = new Map();
    this.revisions = new Map();
    this.activeProjectId = null;
    this.epoch = 0;
    this.memoryRevision = 0;
    this.writer = new Writer(this);
    this.assistant = new Assistant(this);
    this.review = new Review(this);
    this.filters = {};
    this.scroll = {};
    this.cleanups = [];
    this.serial = 0;
  }
  get settings() { return this.plugin.settings; }
  get documents() { return this.index.get(this.activeProjectId)?.documents || []; }
  get nativeImm() { return this.writer.imm; }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Novel Studio'; }
  getIcon() { return 'book-open'; }
  activeProject() { return this.projects.find(p => p.id === this.activeProjectId) || null; }
  preset() { return presetFor(this.activeProject()?.name); }
  layout() { return this.settings.layouts[this.activeProjectId] || {}; }
  chapters() {
    const documents = this.documents;
    if (this.chapterList?.documents !== documents || this.chapterList.length !== documents.length) {
      const sorted = chapters(documents);
      this.chapterList = { documents, length: documents.length, sorted,
        positions: new Map(sorted.map((doc, index) => [doc.rel_path, index])) };
    }
    return this.chapterList.sorted;
  }
  chapterPosition(path) {
    this.chapters();
    return this.chapterList.positions.get(path) ?? -1;
  }
  vaultBase() { return this.app.vault.adapter.getBasePath?.() || this.app.vault.adapter.basePath; }
  projectDir(p) {
    const base = this.vaultBase();
    return base && within(base, p.root_path) ? path.relative(base, p.root_path).split(path.sep).join('/') : null;
  }
  vaultRelOf(rel) { return vaultPath(this.vaultBase(), this.activeProject(), rel); }
  fileFor(doc) {
    const rel = doc && this.vaultRelOf(doc.rel_path);
    return rel && this.app.vault.getAbstractFileByPath(rel);
  }
  async resolveMaterial(doc) {
    const current=this.fileFor(doc);
    if (current || !isLibraryDoc(doc)) return current;
    const vault=this.app.vault, epoch=this.epoch, project=this.activeProject();
    const path=this.vaultRelOf(doc.rel_path);
    if (!path || !vault.adapter.reconcileInternalFile || !await vault.adapter.exists(path)) return null;
    if (this.closed || epoch!==this.epoch || !this.documents.some(d=>d.rel_path===doc.rel_path)) return null;
    // An external writer can finish before the vault watcher notices a new file.
    await vault.adapter.reconcileInternalFile(path);
    if (this.closed || epoch!==this.epoch || project!==this.activeProject()) return null;
    return this.fileFor(doc);
  }
  editorDocument(file) {
    if (!file?.path || !this.activeProjectId) return null;
    return this.documents.find(d => (isChapter(d) || isLibraryDoc(d)) && this.vaultRelOf(d.rel_path) === file.path) || null;
  }
  featured() {
    return this.projects.find(p => p.id === this.settings.lastProject) ||
      this.projects.find(p => p.name === this.settings.defaultProject) || this.projects[0];
  }
  resume(p) {
    const list = chapters(this.index.get(p.id)?.documents || []);
    const recent = this.settings.recent[p.id];
    return list.find(d => d.rel_path === recent?.path) || list[0] || null;
  }
  async onOpen() {
    this.closed = false;
    this.contentEl.empty();
    this.contentEl.addClass('ns-host');
    this.root = div(this.contentEl, 'ns-root ns-surface');
    this.doc = this.root.ownerDocument;
    this.registerDomEvent(this.doc, 'keydown', act(e => {
      if (e.isComposing || e.defaultPrevented || this.doc.querySelector('.modal-container')) return;
      if (e.key === 'Escape') {
        if ((this.assistant.panel && !this.assistant.panel.hidden) || this.assistant.cancelPoint) {
          this.assistant.escape(); e.preventDefault(); e.stopPropagation(); return;
        }
        if (this.writer.active) return this.writer.escape(e);
        if (this.expanded) { e.preventDefault(); this.expand(false); }
      } else if (e.altKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase()==='k') {
        return shortcut(this.assistant,e);
      } else if (this.writer.active) return this.writer.keydown(e);
    }), true);
    this.registerDomEvent(this.doc,'pointerdown',e=>{
      if (this.assistant.hint?.contains(e.target) || e.target.closest?.('.ns-assistant-trigger,.ns-fab')) return;
      this.assistant.lastPoint=e.target.closest?.('[data-ns-point],.ns-flow-card,.ns-flow-stage') || null;
      this.assistant.hint?.remove();
    },true);
    this.registerDomEvent(this.doc,'selectionchange',()=>this.assistant.selectionChanged());
    this.registerDomEvent(this.doc,'scroll',e=>{
      if (!this.assistant.panel?.contains(e.target)) this.assistant.hint?.remove();
    },true);
    this.registerEvent(this.app.workspace.on('editor-menu',(menu,editor,info)=>{
      const doc=this.editorDocument(info?.file), epoch=this.epoch;
      if (!doc) return;
      const action=(title,glyph,ask)=>menu.addItem(item=>item.setTitle(title)
        .setIcon(glyph).onClick(act(()=>{
          if (this.epoch!==epoch || this.closed || this.editorDocument(info.file)?.rel_path !== doc.rel_path) throw Error(tr('目标文件已变化'));
          return editorAction(this.assistant,editor,doc,ask);
        })));
      if (editor.somethingSelected?.()) action(tr('用 Novel Studio 询问选区'),'message-circle',true);
      action(isLibraryDoc(doc) ? tr('指定资料片段给 Novel Studio 助手') : tr('指定给 Novel Studio 助手'),'sparkles',false);
    }));
    const resume = () => this.assistant.resumeConnection();
    this.registerDomEvent(this.doc.defaultView,'focus',resume);
    this.registerDomEvent(this.doc,'visibilitychange',resume);
    this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
      if (this.closed || !leaf || this.writer.switching) return;
      if (this.writer.active && leaf !== this.writer.imm.leaf) this.writer.leaveBackground();
      if (!this.writer.active && leaf !== this.leaf) {
        if (this.expanded) this.expand(false);
        if (leaf.getRoot() === this.app.workspace.rootSplit) this.assistant.close();
      }
    }));
    this.registerEvent(this.app.workspace.on('editor-change', (editor, info) => this.writer.changed(editor, info)));
    this.registerEvent(this.app.vault.on('modify', file => this.writer.saved(file)));
    this.registerEvent(this.app.vault.on('delete', file=>this.writer.space?.fileChanged(file)));
    this.ready = this.reloadProjects();
    await this.ready;
  }
  async onClose() { this.dispose(); }
  dispose() {
    if (this.closed) return;
    this.closed = true; this.epoch++;
    this.review.cancel();
    this.assistant.dispose();
    this.writer.dispose();
    this.plugin.store?.flush?.().catch(notify);
    this.cleanup();
    this.root?.remove();
    this.contentEl.removeClass('ns-host');
  }
  cleanup() { this.cleanups.splice(0).forEach(fn => fn()); }
  expand(value) {
    if (!this.root || this.closed || !!this.expanded === value) return;
    this.expanded = value;
    (value ? this.doc.body : this.contentEl).appendChild(this.root);
    this.root.classList.toggle('is-expanded', value);
    this.render();
  }

  async reloadProjects() {
    const epoch = ++this.listRequest || (this.listRequest = 1);
    this.loading = true; this.failure = null; this.render();
    try {
      const items = await this.plugin.callEngine('project_list', {});
      if (epoch !== this.listRequest || this.closed) return;
      this.projects = sortedProjects(items.filter(p => this.projectDir(p)), this.settings.bookOrder)
        .map(p => displayBook(p, this.settings.bookTitles));
      if (this.activeProjectId && !this.activeProject() && !this.writer.active) {
        this.switchProject(null);
        this.screen = 'library';
      }
      await Promise.all(this.projects.map(p => this.refreshProject(p.id, false)));
    } catch (error) {
      if (epoch === this.listRequest) this.failure = error.message;
    } finally {
      if (!this.closed && epoch === this.listRequest) { this.loading = false; this.render(); }
    }
  }
  async refreshProject(id, update = true, indexed = null) {
    const request = (this.revisions.get(id) || 0) + 1;
    this.revisions.set(id, request);
    const result = indexed || await this.plugin.callEngine('project_show', { project: id });
    if (this.closed || request !== this.revisions.get(id)) return;
    const previous = this.index.get(id);
    const materials = id === this.activeProjectId && this.writer.active &&
      materialsChanged(previous?.documents, result.documents);
    this.index.set(id, result);
    if (id === this.activeProjectId) this.chapterList = null;
    if (id === this.activeProjectId) {
      this.lastDoc = this.chapters().find(d => d.rel_path === this.lastDoc?.rel_path) || this.resume(this.activeProject());
      this.memoryCache = null;
      this.memoryRevision++;
      if (this.writer.active) this.writer.refreshCatalog({ materials });
    }
    if (update && !this.writer.active && !this.root.querySelector('textarea:focus, input:focus') &&
      (this.screen === 'library' || this.activeProjectId === id)) this.render();
  }
  updateCount(doc, markdown, characters = null) {
    const d = this.documents.find(d => d.rel_path === doc.rel_path);
    if (!d) return;
    const n = characters ?? textStats(markdown).characters;
    const stats = this.index.get(this.activeProjectId)?.stats;
    if (stats && isChapter(d)) stats.chapter_chars += n - d.char_len;
    d.char_len = n;
  }
  switchProject(id) {
    if (this.activeProjectId === id) return;
    if (this.writer.active || this.writer.switching || this.review.busy) throw Error(tr('请先结束当前写作或审阅'));
    if (this.assistant.busy || this.assistant.changing) throw Error(tr('请先停止助手或等待当前会话完成，再切换作品'));
    this.assistant.reset();
    this.epoch++;
    this.activeProjectId = id;
    this.lastDoc = id ? this.resume(this.activeProject()) : null;
    this.memoryCache = null;
    this.at = this.settings.recent[id]?.path ? this.lastDoc?.chapter_no ?? null : null;
    this.filters = {};
    this.scroll = {};
  }
  async openWorkbench(id, write = false) {
    if (!this.projects.some(p => p.id === id)) throw Error(tr('作品已不在当前库中'));
    if (this.loading) await this.ready;
    this.switchProject(id);
    if (!this.index.has(id)) await this.refreshProject(id, false);
    if (this.activeProjectId !== id || this.closed) return;
    if (this.leaf.getRoot() === this.app.workspace.leftSplit && !this.expanded) this.expand(true);
    if (!write || !this.lastDoc) {
      this.go('chapters');
      if (write) await this.openImmersive();
      return;
    }
    this.screen = 'chapters';
    try { await this.openImmersive(); }
    catch (error) { this.render(); throw error; }
  }
  openImmersive(doc = null) {
    const target = doc || this.lastDoc || this.chapters()[0];
    return target ? this.writer.open(target) : createChapter(this);
  }
  exitNativeImmersive() { return this.writer.exit(); }
  nativeOpenDoc(doc) { return this.writer.open(doc); }
  toggleAcpPanel() { this.assistant.toggle(); }
  bridgeTool(name, args) { return run(this, name, args); }
  bridgeState() { return state(this); }
  goLibrary() { this.go('library'); }
  goDirectories() { this.go('directories'); }
  openMemory() { this.go('memory'); }
  go(screen) {
    if (this.writer.active || this.writer.switching) return;
    if (['chapters', 'desk', 'memory', 'components'].includes(screen) && !this.activeProjectId) screen = 'library';
    if (screen === 'library' || screen === 'directories') this.switchProject(null);
    this.screen = screen;
    this.render();
    this.assistant.refreshContext();
  }
  async openRelPath(rel, line = 1, quote = null, selection = {}) {
    const epoch = this.epoch;
    const doc = this.documents.find(d => d.rel_path === rel);
    const file = this.fileFor(doc) || await this.resolveMaterial(doc);
    if (!file) throw Error(tr('当前作品没有这个文件'));
    if (quote) {
      const text = (await this.app.vault.read(file)).replace(/\r\n/g, '\n');
      const pos = text.indexOf(quote);
      if (pos < 0) throw Error(tr('原文已变化，未找到该引文'));
      line = text.slice(0, pos).split('\n').length;
    }
    if (this.closed || this.epoch !== epoch) throw Error(tr('作品已切换'));
    const location = {line, quote, ...selection};
    if (this.writer.space) return this.writer.space.openFile(file, location);
    if (isChapter(doc)) return this.writer.open(doc, {line: Math.max(0, line - 1), ch: 0});
    const chapter = this.lastDoc || this.chapters()[0];
    if (!chapter) {
      const text = await this.app.vault.read(file);
      if (this.closed || this.epoch !== epoch) return;
      return dialog(this.app, file.basename, (body, close) => {
        const preview = el(body, 'pre', 'ns-material-preview', text);
        preview.tabIndex = 0;
        button(body, tr('关闭'), 'x', () => close(true), 'ns-quiet');
      });
    }
    await this.writer.open(chapter);
    if (this.epoch === epoch) return this.writer.space?.openFile(file, location);
  }
  async openInObsidian(rel, line = 1) {
    const file = this.fileFor(this.documents.find(d => d.rel_path === rel));
    if (!file) throw Error(tr('当前作品没有这个文件'));
    if (this.writer.active) await this.writer.exit();
    this.expand(false);
    const w = this.app.workspace;
    const leaf = w.getLeavesOfType('markdown').find(l => l.view.file?.path === file.path) || w.getLeaf('tab');
    await leaf.openFile(file);
    await w.revealLeaf(leaf);
    const ed = leaf.view.editor;
    const start = { line: Math.max(0, line - 1), ch: 0 };
    ed?.setCursor(start); ed?.scrollIntoView({ from: start, to: start }, true);
    return ed;
  }
  async memory(at = this.at, refresh = false) {
    const project = this.activeProjectId;
    if (!project) throw Error(tr('未选择作品'));
    if (!this.memoryCache || this.memoryCache.project !== project) {
      this.memoryCache = new Map();
      this.memoryCache.project = project;
    }
    const cache = this.memoryCache;
    const key = at == null ? null : Number(at);
    if (refresh || !cache.has(key)) {
      const request = this.plugin.callEngine('memory_snapshot', { project, at: key });
      cache.set(key, request);
      // Keep frequently used time points shared without retaining every chapter.
      if (cache.size > 3) cache.delete(cache.keys().next().value);
      request.catch(() => { if (cache.get(key) === request) cache.delete(key); });
    }
    return cache.get(key);
  }

  render() {
    if (this.closed || !this.root) return;
    if (this.writer.space) {
      this.writer.space.refresh('layout');
      this.assistant.refreshContext();
      return;
    }
    const old = this.root.querySelector('.ns-page');
    if (old && this.renderedKey && old.clientHeight) this.scroll[this.renderedKey] = old.scrollTop;
    this.cleanup();
    this.root.replaceChildren();
    this.serial++;
    const page = renderShell(this);
    const key = this.renderedKey = this.activeProjectId + '/' + this.screen;
    const renderer = { library: renderLibrary, directories: renderDirectories, chapters: renderChapters,
      desk: renderDesk, memory: renderMemory, components: renderComponents }[this.screen];
    if (this.failure) {
      const box = empty(page, 'alert-circle', tr('无法连接记忆引擎'), this.failure);
      button(box, tr('重试'), 'refresh-cw', () => this.reloadProjects());
      button(box, tr('检查设置'), 'settings', () => this.plugin.showSettings());
    } else if (this.loading && !this.projects.length) {
      empty(page, 'book-open', tr('正在读取作品…'));
    } else if (renderer) {
      try { renderer(this, page); } catch (e) { notify(e); console.error(e); }
    }
    this.assistant.fab(this.root);
    this.assistant.refreshContext();
    if (this.scroll[key]) page.scrollTop = this.scroll[key];
  }
}
module.exports = { StudioView, materialsChanged };
