'use strict';
const { typewriter } = require('./typewriter');
const { bindWindowBacking } = require('./window-backing');
const { tr } = require('./i18n');
const { div, notify, act } = require('./ui');
const { textStats, count, clamp } = require('./core');
const { renderWriting, reading, updateChapter } = require('./writing-ui');
const { WritingSpace } = require('./writing-space');
const { validateFile, editorMatches } = require('./edits');

// Mark only the splits and tabs that contain the active editor.
function markWritingPath(imm, surface) {
  for (const node of imm.writingPath || []) node.classList.remove('ns-writing-path');
  imm.writingPath = [];
  for (let node = surface; node && !node.matches('.mod-root'); node = node.parentElement) {
    if (!node.matches('.workspace-tabs, .workspace-split')) continue;
    node.classList.add('ns-writing-path');
    imm.writingPath.push(node);
  }
}

class Writer {
  constructor(view) { this.v = view; this.imm = null; this.switching = false; }
  get active() { return !!this.imm; }
  get doc() { return this.imm?.doc || null; }
  get editor() { return this.imm?.leaf.view?.editor; }
  get editorDoc() {
    return this.imm?.note ? this.v.editorDocument(this.imm.file) : this.doc;
  }
  async openNote(note) {
    if (!this.active || !note?.doc?.file || note.disposed || this.switching || note.saving) return;
    if (note.doc.draft) {
      await note.save();
      if (note.doc.draft || note.disposed) return;
    }
    note.doc.assertCurrent();
    return this.open(this.doc, null, note.doc);
  }
  returnToChapter() {
    if (this.imm?.note) return this.open(this.doc, this.imm.chapterCursor);
  }
  get options() { return this.v.settings.writing; }
  get space() { return this.imm?.space; }

  cover(chapterOnly = false) {
    const {doc} = this.v;
    const layer = div(doc.body, 'ns-writing-transition' + (chapterOnly ? ' is-chapter' : ''));
    if (chapterOnly) {
      const source=this.imm?.surface?.querySelector('.cm-scroller');
      if (source && source.querySelector('.cm-content')) {
        const frame=source.cloneNode(true);
        frame.inert=true;
        frame.setAttribute('aria-hidden','true');
        frame.removeAttribute('tabindex');
        layer.classList.add('ns-writing-leaf');
        layer.appendChild(frame);
        frame.scrollTop=source.scrollTop;
      }
    }
    this.transition = layer;
    return () => {
      const finish = () => {
        layer.remove();
        if (this.transition === layer) this.transition = null;
      };
      if (this.v.closed || doc.hidden) return finish();
      const timeout = setTimeout(finish, 150);
      doc.defaultView.requestAnimationFrame(() => {
        const editor=this.editor?.cm;
        editor?.requestMeasure?.();
        doc.defaultView.requestAnimationFrame(()=>{
          clearTimeout(timeout);
          finish();
        });
      });
    };
  }

  async open(doc, cursor = null, note = null) {
    const v = this.v, { workspace } = v.app;
    if (this.switching) return;
    if (v.review.busy) throw Error(tr('请先完成审阅'));
    if (v.chapterPosition(doc.rel_path) < 0) throw Error(tr('请选择当前作品的正文'));
    const file = note?.file || v.fileFor(doc);
    if (!file) throw Error(tr('找不到章节，请更新索引'));
    if (note) note.assertCurrent();
    else validateFile(v.vaultBase(), v.activeProject(), doc, file);
    this.space?.restore();
    const entering = !this.active;
    if (!entering && this.imm.file===file) {
      this.setReading(false);
      if (cursor) this.position(cursor);
      this.editor?.focus(); return;
    }
    this.switching = true;
    const epoch = v.epoch;
    let leaf, release;
    const wasReading = this.imm?.reading;
    const wasNote = this.imm?.note;
    try {
      if (!entering) {
        await this.flush();
        this.remember();
        if (note && !wasNote) this.imm.chapterCursor=this.editor.getCursor();
        leaf = this.imm.leaf;
      }
      const initial = await v.app.vault.read(file);
      if (note) {
        note.assertCurrent();
        if (note.draft || initial!==note.original) throw Error(tr('原文已变化'));
        editorMatches(v.app,file,initial);
      }
      if (v.closed || v.epoch !== epoch) throw Error(tr('作品已切换'));
      release = this.cover(!entering);
      if (entering) leaf = workspace.getLeaf('tab');
      await leaf.openFile(file, { active: !entering, state: { mode: 'source' } });
      if (leaf.view?.getMode?.() === 'preview') {
        const state = leaf.getViewState();
        await leaf.setViewState({ ...state, active: !entering, state: { ...state.state, mode: 'source' } });
      }
      if (v.closed || v.epoch !== epoch || !leaf.view?.editor || leaf.view.file?.path !== file.path) throw Error(tr('未能打开原生编辑器'));
      if (entering) {
        const root = div(v.doc.body, 'ns-native-imm ns-surface');
        const cancel = new AbortController();
        const win = v.doc.defaultView;
        this.imm = { root, leaf, cancel, menu: null, doc, epoch, lastAt: v.at, original: v.expanded };
        this.imm.space = new WritingSpace(this);
        v.root.hidden = true;
        v.doc.body.classList.add('ns-immersive-mode');
        v.doc.documentElement.classList.add('ns-writing-window');
        const opts = { signal: cancel.signal };
        bindWindowBacking(v.doc, v.app.vault, cancel.signal);
        win.addEventListener('resize', () => this.fit(), opts);
        const resume = () => {
          if (v.doc.hidden || !this.imm) return;
          this.editor?.cm?.requestMeasure?.();
        };
        win.addEventListener('focus', resume, opts);
        v.doc.addEventListener('visibilitychange', resume, opts);
        v.doc.addEventListener('pointerdown', e => {
          if (this.space?.geometry?.overlay && !e.target.closest('.ns-flow-rail,.ns-flow-stage,.ns-ni-top,.modal-container,.ns-dialog')) this.space.hideDrawer();
          if (this.imm?.menu && !e.target.closest('.ns-flyout, .ns-menu-trigger, .modal-container')) this.closeMenu();
        }, opts);
        v.doc.addEventListener('fullscreenchange', () => {
          if (this.imm?.ownsFullscreen && !v.doc.fullscreenElement) {
            this.imm.ownsFullscreen = false;
            this.fit();
          }
        }, opts);
        v.doc.addEventListener('click', act(event => {
          const current = this.imm;
          if (!current?.surface?.contains(event.target)) return;
          const link = event.target.closest('a.internal-link, .cm-hmd-internal-link');
          if (!link || (!event.ctrlKey && !event.metaKey && link.tagName !== 'A')) return;
          const target = link.dataset.href || link.textContent;
          const [path, heading] = target.split('#');
          const file = v.app.metadataCache?.getFirstLinkpathDest(path, current.file.path);
          if (!file || file.extension !== 'md') return;
          event.preventDefault();
          event.stopPropagation();
          current.space.openFile(file, {heading});
        }), { ...opts, capture: true });
      }
      const imm = this.imm;
      if (!imm || v.closed) return;
      this.clearTimers(imm);
      const surface = leaf.view.containerEl.closest('.workspace-leaf') || leaf.view.containerEl;
      if (imm.surface !== surface) {
        imm.surface?.classList.remove('ns-writing-leaf', 'ns-fade');
        imm.follow?.pause();
        imm.surface = surface;
        imm.follow = typewriter(this, imm);
      }
      imm.follow.pause();
      imm.surface.classList.add('ns-writing-leaf');
      markWritingPath(imm, surface);
      imm.doc = doc; imm.file = file; imm.dirty = false; imm.stats = null;
      imm.note = note;
      imm.baseline = initial;
      this.closeMenu();
      imm.reading = false;
      v.lastDoc = doc; v.at = doc.chapter_no ?? null;
      const saved = v.settings.recent[v.activeProjectId];
      const target = cursor || (!note && saved?.path === doc.rel_path ? saved.cursor : null);
      if (entering || wasReading || note || wasNote) this.render();
      else {
        updateChapter(this);
        this.space.refresh('chapter');
      }
      workspace.setActiveLeaf(leaf, { focus: true });
      if (entering && this.options.fullscreen && !v.doc.fullscreenElement && v.doc.documentElement.requestFullscreen) {
        try {
          await v.doc.documentElement.requestFullscreen();
          if (this.imm === imm) imm.ownsFullscreen = true;
          else if (v.doc.fullscreenElement) await v.doc.exitFullscreen();
        } catch (_) { /* The native editor also works in a window. */ }
      }
      if (this.imm !== imm || v.closed) return;
      this.position(target || { line: 0, ch: 0 });
      this.editor.focus();
      this.remember();
      this.updateStats();
      v.assistant.refreshContext();
    } catch (error) {
      if (entering) {
        if (this.imm) this.unmount();
        if (leaf && (!leaf.view?.file || leaf.view.file === file)) leaf.detach();
      } else if (this.imm && leaf && leaf.view?.file !== this.imm.file) this.unmount();
      throw error;
    } finally {
      this.switching = false;
      release?.();
    }
  }

  position(pos) {
    const ed = this.editor;
    if (!ed) return;
    const line = clamp(Math.floor(pos.line), 0, ed.lineCount() - 1);
    const point = { line, ch: clamp(Math.floor(pos.ch), 0, ed.getLine(line).length) };
    ed.setCursor(point);
    if (line) ed.scrollIntoView({ from: point, to: point }, true);
    else ed.scrollTo(null, 0);
  }
  remember() {
    const v = this.v, imm = this.imm;
    if (!imm?.doc || imm.note || imm.leaf.view?.file !== imm.file || !this.editor) return;
    v.settings.recent[v.activeProjectId] = { path: imm.doc.rel_path, cursor: this.editor.getCursor(), time: Date.now() };
    v.settings.lastProject = v.activeProjectId;
    v.plugin.saveSettings().catch(notify);
  }
  async flush() {
    const imm = this.imm;
    if (!imm || imm.leaf.view?.file !== imm.file) return;
    const text = this.editor.getValue();
    const normal = value => value.replace(/\r\n/g, '\n');
    const disk = await this.v.app.vault.read(imm.file);
    const needsSave = normal(disk) !== normal(text);
    if (needsSave) {
      if (!imm.dirty || normal(disk) !== normal(imm.baseline)) throw Error(tr('文件在编辑器外发生更改，请先检查原文。'));
      if (this.editor.getValue() !== text) throw Error(tr('正在输入，请稍后再切换'));
      await imm.leaf.view.save();
    }
    const saved = needsSave ? await this.v.app.vault.read(imm.file) : disk;
    if (normal(saved) !== normal(this.editor.getValue())) throw Error(tr('保存未完成，编辑器将保持打开。'));
    imm.baseline = saved; imm.dirty = false;
    const stats = this.updateStats(saved);
    if (this.editorDoc) this.v.updateCount(this.editorDoc, saved, stats?.characters);
    this.status(tr('已保存'));
  }
  changed(editor, info) {
    const imm = this.imm;
    if (!imm || this.switching || editor !== this.editor || info.file?.path !== imm.file?.path) return;
    if (!imm.dirty) this.status(tr('保存中'));
    imm.dirty = true;
    clearTimeout(imm.countTimer);
    imm.countTimer = setTimeout(() => this.updateStats(), 160);
    imm.follow?.update();
  }
  async saved(file) {
    const imm = this.imm;
    this.space?.fileChanged(file);
    if (!imm || imm.file !== file) return;
    try {
      const text = await this.v.app.vault.read(file);
      if (this.imm !== imm || imm.file !== file) return;
      const matched = text.replace(/\r\n/g, '\n') === this.editor?.getValue().replace(/\r\n/g, '\n');
      if (matched || !imm.dirty) imm.baseline = text;
      if (matched) { imm.dirty = false; this.status(tr('已保存')); }
      const stats = this.updateStats(matched ? text : undefined);
      if (this.editorDoc) this.v.updateCount(this.editorDoc, text, matched ? stats?.characters : null);
    } catch (e) { this.status(tr('请核对文件')); }
  }
  status(text) {
    const node = this.imm?.root.querySelector('.ns-save-status');
    if (node && node.textContent !== text) node.textContent = text;
  }
  updateStats(markdown) {
    const imm = this.imm;
    if (!imm || !this.editor) return;
    clearTimeout(imm.countTimer);
    imm.countTimer = null;
    const editor = this.editor;
    // CodeMirror's immutable document also changes for edits made while
    // switching, when the normal editor-change handler deliberately ignores them.
    const document = editor.cm?.state?.doc;
    const text = document ? markdown : markdown ?? editor.getValue();
    const source = document ?? text;
    if (!imm.stats || imm.statsSource !== source) {
      imm.stats = textStats(text ?? editor.getValue());
      imm.statsSource = source;
    }
    const stats = imm.stats;
    const n = count(stats.characters) + tr(' 字');
    for (const node of imm.root.querySelectorAll('.ns-ni-wc')) if (node.textContent !== n) node.textContent = n;
    const para = imm.root.querySelector('.ns-para');
    if (para) {
      const label = count(stats.nonemptyLines) + tr(' 个非空行');
      if (para.textContent !== label) para.textContent = label;
    }
    this.status(imm.dirty ? tr('保存中') : tr('已保存'));
    return stats;
  }

  refreshCatalog(changes = {}) {
    if (!this.imm) return;
    const index = this.v.chapterPosition(this.doc.rel_path);
    if (index >= 0) {
      const previous = this.imm.doc;
      this.imm.doc = this.v.chapters()[index];
      if (this.v.at === (previous.chapter_no ?? null)) this.v.at = this.imm.doc.chapter_no ?? null;
      updateChapter(this);
    }
    this.space.refresh('index', changes);
  }
  render() {
    if (!this.imm) return;
    if (!this.options.focus) this.resumePanel();
    renderWriting(this); this.fit(); this.updateStats();
  }
  fit() {
    const imm = this.imm;
    if (!imm) return;
    const w = this.v.doc.defaultView.innerWidth;
    const focus = !!this.options.focus;
    const dock = this.v.assistant.panel?.hidden ? 0 : this.v.assistant.dockWidth || 0;
    const top = !focus && this.options.toolbar && !imm.reading ? 94 : 54;
    const {left,right} = this.space.fit(w,this.v.doc.defaultView.innerHeight-top,dock,focus);
    const body = this.v.doc.body;
    const vars = {
      left: left + 'px', right: right + 'px', top: top + 'px',
      width: clamp(this.options.width, 460, 1140) + 'px', size: clamp(this.options.size, 14, 30) + 'px',
      leading: clamp(this.options.leading, 1.35, 2.6),
      font: ({ serif:'"Noto Serif SC", "Songti SC", SimSun, serif', sans:'"Noto Sans SC", "Microsoft YaHei", sans-serif',
        kai:'"吴玉生行楷2.0", KaiTi, STKaiti, serif', native:'var(--font-text)' })[this.options.font],
    };
    for (const [k, val] of Object.entries(vars)) body.style.setProperty('--ns-write-' + k, val);
    body.classList.toggle('ns-typewriter', !!this.options.typewriter && !imm.reading);
    const follow = imm.root.querySelector('.ns-typewriter-toggle');
    follow?.classList.toggle('is-on', !!this.options.typewriter);
    follow?.setAttribute('aria-pressed', String(!!this.options.typewriter));
    if (!this.options.typewriter || imm.reading) imm.follow?.pause();
    imm.root.classList.toggle('is-focus', focus);
    imm.root.classList.toggle('has-menu', !!imm.menu);
    imm.surface?.classList.toggle('ns-fade', !!this.options.fade);
    imm.leaf.view?.editor?.cm?.requestMeasure?.();
  }
  closeMenu() {
    const imm = this.imm;
    if (!imm?.menu) return;
    if (imm.menu==='more') {
      const trigger=imm.root.querySelector('.ns-writing-more');
      trigger?.setAttribute('aria-expanded','false');
      if (imm.root.querySelector('.ns-writing-actions')?.contains(this.v.doc.activeElement)) trigger?.focus({preventScroll:true});
    }
    imm.menu = null; imm.root.querySelector('.ns-flyout')?.remove(); this.fit();
  }
  async toggleTypewriter() {
    this.options.typewriter=!this.options.typewriter;
    this.fit();
    this.editor?.focus();
    await this.v.plugin.saveSettings();
  }
  async toggleFocus() {
    this.options.focus = !this.options.focus;
    const assistant=this.v.assistant;
    if (this.options.focus && assistant.panel && !assistant.busy && !assistant.cancelPoint) {
      this.imm.suspended=assistant.panel;
      assistant.panel.hidden=true;
    }
    this.imm.menu = null; this.render();
    this.editor?.focus();
    await this.v.plugin.saveSettings();
  }
  resumePanel() {
    const panel=this.imm?.suspended;
    if (!panel) return;
    if (this.v.assistant.panel===panel) panel.hidden=false;
    this.imm.suspended=null;
  }
  async setReading(on) {
    const imm = this.imm;
    if (!imm || !!imm.reading === on) return;
    if (on && imm.note) return this.returnToChapter();
    if (on) await this.flush();
    if (imm !== this.imm) return;
    imm.reading = on; imm.menu = null;
    this.render();
    if (on) await reading(this);
    else this.editor?.focus();
  }
  async step(delta) {
    const chapters = this.v.chapters();
    const index = this.v.chapterPosition(this.doc?.rel_path);
    if (index >= 0 && chapters[index + delta]) return this.open(chapters[index + delta]);
  }
  escape(e) {
    if (this.v.doc.querySelector('.suggestion-container, .document-search-container:not([style*="display: none"]), .prompt')) return;
    e.preventDefault(); e.stopPropagation();
    if (this.imm.menu) return this.closeMenu();
    if (this.space.wide) return this.space.restore();
    if (this.space.geometry?.overlay) return this.space.hideDrawer();
    if (this.imm.reading) return this.setReading(false);
    if (this.imm.note) return this.returnToChapter();
    return this.exit();
  }
  keydown(e) {
    if (!this.active || e.target?.closest?.('.modal-container')) return;
    if (e.key==='F8' && !this.space.wide) { e.preventDefault();e.stopPropagation();return this.toggleFocus(); }
    if (this.v.assistant.panel?.contains(e.target)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault(); e.stopPropagation();
      const rec=this.space.recordFor(e.target);
      if (rec?.note?.field) return rec.note.save();
      if (rec?.item.kind==='widget') return this.v.plugin.saveSettings();
      return this.flush();
    }
    if (this.space.wide) return;
    if (e.altKey && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation(); return this.step(e.key === 'ArrowRight' ? 1 : -1);
    }
  }
  clearTimers(imm) { clearTimeout(imm.countTimer); imm.follow?.pause(); imm.readerCleanup?.(); }
  unmount() {
    const imm = this.imm;
    if (!imm) return;
    this.resumePanel();
    imm.space?.dispose();
    this.imm = null;
    this.clearTimers(imm);
    imm.cancel.abort(); imm.root.remove();
    imm.surface?.classList.remove('ns-writing-leaf', 'ns-fade');
    const { body } = this.v.doc;
    markWritingPath(imm, null);
    body.classList.remove('ns-immersive-mode','ns-typewriter');
    this.v.doc.documentElement.classList.remove('ns-writing-window');
    for (const k of ['left','right','top','width','size','leading','font']) body.style.removeProperty('--ns-write-' + k);
    if (imm.ownsFullscreen && this.v.doc.fullscreenElement) this.v.doc.exitFullscreen().catch(() => {});
    this.v.root.hidden = false;
    this.v.assistant.fit();
    this.v.assistant.refreshContext();
    return imm;
  }
  async exit() {
    if (this.switching || !this.imm) return;
    this.switching = true;
    let release;
    try {
      await this.flush();
      this.remember();
      const v = this.v;
      release = this.cover();
      await v.app.workspace.revealLeaf(v.leaf);
      const imm = this.unmount();
      if (!imm) return;
      v.render();
      if (imm.leaf.view?.file === imm.file) imm.leaf.detach();
    } finally {
      this.switching = false;
      release?.();
    }
  }
  leaveBackground() {
    // A tab change or external navigation should never close someone else's editor.
    this.remember(); this.unmount(); this.v.render();
  }
  dispose() {
    this.transition?.remove();
    if (!this.imm) return;
    this.remember();
    const imm = this.unmount();
    if (!imm.dirty && imm.leaf.view?.file === imm.file) imm.leaf.detach();
  }
}
module.exports = { Writer };
