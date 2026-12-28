'use strict';
const { tr, setLanguage } = require('./i18n');
const { Plugin, PluginSettingTab, Setting } = require('obsidian');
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

class Settings extends PluginSettingTab {
  display() {
    const { containerEl: box, plugin: p } = this;
    const s = p.settings;
    box.empty();
    new Setting(box).setName(tr('界面语言')).addDropdown(dropdown => dropdown
      .addOption('zh', '简体中文').addOption('en', 'English')
      .setValue(s.language).onChange(act(async value => {
        const before = s.language;
        s.language = value;
        try { await p.saveSettings(); }
        catch (error) { s.language = before; throw error; }
        setLanguage(value);
        this.display();
        const view = p.getStudioView();
        if (view?.writer.active) {
          view.writer.space.refresh('language');
          view.writer.render();
        }
        else view?.render();
        notify(tr('语言已更新。重载插件后，命令面板也会使用新语言。'));
      })));
    box.createEl('p', { text: tr('作品库和写作空间的默认设置') });
    new Setting(box).setName(tr('工作室配色')).addDropdown(d => d.addOptions({
      dark: tr('夜航'), light: tr('晨光'), paper: tr('暖纸'), custom: tr('自定义'),
    }).setValue(s.themePreset).onChange(act(async value => { await p.setPalette(value); this.display(); })));
    const fields = { bg: tr('背景'), bg2: tr('侧栏'), panel: tr('卡片'), border: tr('边线'), text: tr('正文'),
      dim: tr('次要文字'), faint: tr('辅助文字'), accent: tr('强调色') };
    for (const [key, title] of Object.entries(fields)) {
      new Setting(box).setName(title).addColorPicker(c => c.setValue(s.theme[key]).onChange(act(async color => {
        s.themePreset = 'custom'; s.theme[key] = color; p.applyTheme(); await p.saveSettings();
      })));
    }
    box.createEl('h3', { text: tr('沉浸写作') });
    new Setting(box).setName(tr('写作时进入全屏')).setDesc(tr('关闭后仍会隐藏无关面板，保留系统窗口。'))
      .addToggle(t => t.setValue(s.writing.fullscreen).onChange(act(value => {
        s.writing.fullscreen = value; return p.saveSettings();
      })));
    for (const [key, label] of [['left', tr('左栏宽度')], ['right', tr('右栏宽度')]]) {
      const active=p.getStudioView()?.writer.space;
      new Setting(box).setName(label).setDesc(active?tr('调整当前作品的写作空间。'):tr('新写作空间的默认宽度，已保存的布局单独记忆。'))
        .addSlider(sl => sl.setLimits(228, 840, 1)
        .setValue(active?.state[key].width ?? s.immersiveWidths[key]).setDynamicTooltip().onChange(act(value => {
          if (active?.active) {
            active.state[key].width=value;
            active.writer.fit();
            return active.save();
          }
          s.immersiveWidths[key]=value;
          return p.saveSettings();
        })));
    }
    box.createEl('h3', { text: tr('作品与索引') });
    new Setting(box).setName(tr('自动更新索引')).setDesc(tr('作品内的 Markdown 保存后，空闲时更新本地索引。'))
      .addToggle(t => t.setValue(s.autoIndex).onChange(act(value => {
        s.autoIndex = value; return p.saveSettings();
      })));
    new Setting(box).setName(tr('外部记忆引擎')).setDesc(tr('可选。填入你自行编译的可执行文件绝对路径，重载插件后切换到独立的引擎书架。清空后恢复本地书架。'))
      .addText(t => t.setValue(s.enginePath).onChange(act(value => {
        s.enginePath = value.trim();
        return p.saveSettings();
      })));
    new Setting(box).setName(tr('本地 Studio Bridge')).setDesc(tr('仅用于 CLI 或 MCP。开启后重载插件，在本地回环地址启动服务。连接文件位于插件目录。'))
      .addToggle(t => t.setValue(s.bridgeEnabled).onChange(act(value => {
        s.bridgeEnabled = value;
        return p.saveSettings();
      })));
    for (const [key, label] of [
      ['defaultProject', tr('默认作品')], ['scanRoots', tr('扫描目录（以逗号分隔）')]]) {
      new Setting(box).setName(label).addText(t => t.setValue(key === 'scanRoots' ? s[key].join(', ') : s[key])
        .onChange(act(value => {
          s[key] = key === 'scanRoots' ? value.split(/[,，]/).map(x => x.trim().replace(/\\/g, '/')).filter(Boolean) : value.trim();
          return p.saveSettings();
        })));
    }
  }
}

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
    const previous = this.jobs.get(id);
    if (previous) { await previous; return this.index(id); }
    const task = this.callEngine('index_project', { project: id });
    this.jobs.set(id, task);
    try {
      const result = await task;
      const view = this.getStudioView();
      if (view) await view.refreshProject(id);
      return result;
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
          windowsHide: true,
        }, (error, stdout, stderr) => {
          if (error) reject(Error((stderr || stdout || error.message).trim().slice(0, 460)));
          else resolve(stdout);
        });
      });
      return JSON.parse(result);
    } finally { await fs.promises.unlink(file).catch(() => {}); }
  }
};
