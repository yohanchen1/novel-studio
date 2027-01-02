'use strict';
const { tr, setLanguage } = require('./i18n');
const { Plugin } = require('obsidian');
const { Settings } = require('./settings');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { VIEW, loadSettings, palettes } = require('./core');
const { StudioBridge } = require('./bridge');
const { LocalIndex } = require('./local-index');
const { SettingsWriter } = require('./settings-writer');
const { StudioView } = require('./view');
const { renameWritingFiles } = require('./writing-files');
const { act, notify } = require('./ui');

module.exports = class NovelStudioPlugin extends Plugin {
  async onload() {
    this.settings = loadSettings(await this.loadData());
    setLanguage(this.settings.language);
    const vault = this.app.vault;
    if (vault) {
      const storage = path.join(vault.adapter.getBasePath(), vault.configDir, 'plugins', this.manifest.id);
      this.settings.dbPath = path.join(storage, 'memory.sqlite');
      this.settings.bridgeFile = path.join(storage, 'bridge.json');
    }
    this.localIndex = this.settings.enginePath ? null : new LocalIndex(this);
    this.enginePath = this.settings.enginePath;
    this.store = new SettingsWriter(this.settings, data => this.saveData(data));
    this.timers = new Map();
    this.jobs = new Map();
    this.queue = [];
    this.nRunning = 0;
    this.disposed = false;
    this.applyTheme();
    this.registerView(VIEW, leaf => new StudioView(leaf, this));
    this.addRibbonIcon('book-open', tr('Novel Studio · 侧栏'), act(() => this.activateView('left')));
    this.addRibbonIcon('library-big', tr('Novel Studio · 创作空间'), act(() => this.activateView('main')));
    this.addCommand({ id: 'open-workspace', name: tr('打开 Novel Studio 创作空间'), callback: act(() => this.activateView('main')) });
    this.addCommand({ id: 'open-sidebar', name: tr('打开作品侧栏'), callback: act(() => this.activateView('left')) });
    this.addCommand({id:'toggle-typewriter',name:tr('打字机居中'),callback:act(()=>{
      const writer=this.getStudioView()?.writer;
      if (writer?.active) return writer.toggleTypewriter();
    })});
    this.addCommand({id:'open-assistant',name:tr('呼出写作助手'),callback:act(async()=>{
      const v=this.getStudioView() || await this.activateView('left');
      await v.ready;
      if (!v.closed) v.assistant.open(false);
    })});
    this.addCommand({ id: 'resume-writing', name: tr('继续上次写作'), callback: act(async () => {
      const v = await this.activateView('main'); await v.ready;
      if (!v.writer.active && v.featured()) await v.openWorkbench(v.featured().id, true);
    }) });
    this.addCommand({ id: 'review-history', name: tr('查看工作室修改记录'), callback: act(() => {
      const v = this.getStudioView();
      if (!v?.activeProject()) throw Error(tr('请先打开一部作品'));
      return v.review.history();
    }) });
    this.addSettingTab(new Settings(this.app, this));
    this.bridge = new StudioBridge(this);
    if (this.settings.bridgeEnabled === true && this.settings.bridgeFile) this.bridge.start();
    const onChange = filePath => {
      if (!this.settings.autoIndex || !/\.md$/i.test(filePath)) return;
      const view = this.getStudioView();
      const p = view?.projects.find(p => {
        const dir = view.projectDir(p);
        return dir && filePath.startsWith(dir + '/');
      });
      if (p) this.queueIndex(p.id);
    };
    this.app.workspace.onLayoutReady(() => {
      if (this.disposed) return;
      for (const name of ['modify', 'create', 'delete']) {
        this.registerEvent(this.app.vault.on(name, file => onChange(file.path)));
      }
      this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
        onChange(oldPath); onChange(file.path);
        if (this.renamingBook) return;
        const space=this.getStudioView()?.writer.space;
        if (renameWritingFiles(this.settings,oldPath,file.path,space?.previous)) {
          this.saveSettings().catch(notify);
          space?.refresh('rename');
        }
      }));
    });
  }

  onunload() {
    this.disposed = true;
    this.store?.flush().catch(notify);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.bridge.stop();
    this.getStudioView()?.dispose();
    this.app.workspace.detachLeavesOfType(VIEW);
    for (const key of Object.keys(palettes.dark)) document.documentElement.style.removeProperty('--ns-user-' + key);
  }

  getStudioView() {
    const v = this.app.workspace.getLeavesOfType(VIEW)[0]?.view;
    return v instanceof StudioView && !v.closed ? v : null;
  }

  async activateView(mode = 'main') {
    const w = this.app.workspace;
    let leaf = w.getLeavesOfType(VIEW)[0];
    if (leaf?.isDeferred) await leaf.loadIfDeferred();
    const v = this.getStudioView();
    if (v?.writer.active) { await w.revealLeaf(v.writer.imm.leaf); return v; }
    if (v?.review.busy) return v;
    if (mode === 'left' && leaf && leaf.getRoot() !== w.leftSplit) {
      if (v?.assistant.busy) throw Error(tr('请等待当前会话结束后再移入侧栏'));
      leaf.detach(); leaf = null;
    }
    if (!leaf) {
      if (mode === 'left') leaf = w.getLeftLeaf(false);
      if (!leaf) leaf = w.getLeaf('tab');
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await w.revealLeaf(leaf);
    const view = leaf.view;
    if (!(view instanceof StudioView)) throw Error(tr('工作室加载失败，请重新打开'));
    view.expand(mode === 'main');
    return view;
  }

  showSettings() {
    this.app.setting.open();
    this.app.setting.openTabById(this.manifest.id);
  }

  async setPalette(name) {
    if (!Object.hasOwn(palettes, name) && name !== 'custom') return;
    this.settings.themePreset = name;
    if (palettes[name]) this.settings.theme = { ...palettes[name] };
    this.applyTheme();
    await this.saveSettings();
  }
  applyTheme() {
    for (const [key, value] of Object.entries(this.settings.theme)) {
      if (Object.hasOwn(palettes.dark, key) && /^#[\da-f]{6}$/i.test(value)) document.documentElement.style.setProperty('--ns-user-' + key, value);
    }
  }
  saveSettings() {
    return this.store.save();
  }

  queueIndex(id) {
    if (!this.settings.autoIndex || this.disposed) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      this.index(id).catch(notify);
    }, 2000));
  }
  async index(id) {
    // An explicit refresh also covers saves waiting for the idle timer.
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    const previous = this.jobs.get(id);
    if (previous) { await previous; return this.index(id); }
    const task = this.callEngine('index_project', this.localIndex ? { project: id } : { project: id, include_catalog: true });
    this.jobs.set(id, task);
    try {
      const result = await task;
      const view = this.getStudioView();
      const { catalog, ...report } = result;
      if (view) await view.refreshProject(id, true, this.localIndex?.catalog(id) || catalog);
      return report;
    } finally { if (this.jobs.get(id) === task) this.jobs.delete(id); }
  }

  callEngine(op, args) {
    return new Promise((resolve, reject) => {
      this.queue.push({ op, args, resolve, reject });
      this.drain();
    });
  }
  drain() {
    while (this.nRunning < 3 && this.queue.length) {
      const job = this.queue.shift();
      if (this.disposed) { job.reject(Error(tr('工作室已关闭'))); continue; }
      this.nRunning++;
      this.runEngine(job.op, job.args).then(job.resolve, job.reject).finally(() => { this.nRunning--; this.drain(); });
    }
  }
  async runEngine(op, args) {
    if (this.localIndex) return this.localIndex.run(op, args);
    if (!path.isAbsolute(this.enginePath)) throw Error(tr('请在设置中指定记忆引擎的绝对路径'));
    const file = path.join(os.tmpdir(), 'ns-' + crypto.randomUUID() + '.json');
    await fs.promises.writeFile(file, JSON.stringify(args), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    try {
      const result = await new Promise((resolve, reject) => {
        execFile(this.enginePath, ['call', op, '@' + file], {
          env: { ...process.env, NOVEL_MEMORY_DB: this.settings.dbPath },
          encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: op === 'index_project' ? 180000 : 30000,
          windowsHide: true, shell: false,
        }, (error, stdout, stderr) => {
          if (error) reject(Error((stderr || stdout || error.message).trim().slice(0, 460)));
          else resolve(stdout);
        });
      });
      return JSON.parse(result);
    } finally { await fs.promises.unlink(file).catch(() => {}); }
  }
};
