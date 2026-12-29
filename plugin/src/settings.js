'use strict';

const { PluginSettingTab, Setting } = require('obsidian');
const path = require('node:path');
const { tr, setLanguage } = require('./i18n');
const { act, el, div, span, notify } = require('./ui');

const sections = [
  ['appearance', '外观'], ['writing', '沉浸写作'], ['books', '作品与记忆'], ['assistant', '写作助手'],
];

function switcher(parent, label, options, selected, select) {
  const group = div(parent, 'ns-settings-switch');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  for (const [key, title] of options) {
    const button = el(group, 'button', '', title);
    button.type = 'button';
    button.dataset.value = key;
    button.setAttribute('aria-pressed', String(key === selected));
    button.onclick = act(() => select(key, group));
  }
  return group;
}

function slider(parent, title, value, limits, change, unit = ' px') {
  const row = new Setting(parent).setName(title);
  const output = el(row.controlEl, 'output', 'ns-settings-value', value + unit);
  row.addSlider(control => {
    control.sliderEl.setAttribute('aria-label', title);
    control.setLimits(...limits).setValue(value).onChange(act(next => {
      output.textContent = next + unit;
      return change(next);
    }));
  });
}

function toggle(parent, title, value, change, description) {
  const row = new Setting(parent).setName(title);
  if (description) row.setDesc(description);
  row.addToggle(control => control.setValue(value).onChange(act(change)));
}

function textField(parent, title, description, value, change) {
  new Setting(parent).setName(title).setDesc(description).addText(control => {
    control.inputEl.setAttribute('aria-label', title);
    control.setValue(value).onChange(act(change));
  });
}

class Settings extends PluginSettingTab {
  display() {
    const box = this.containerEl;
    box.empty();
    const root = div(box, 'ns-settings');
    const header = div(root, 'ns-settings-head');
    span(header, '', tr('界面语言'));
    switcher(header, tr('界面语言'), [['zh', '简体中文'], ['en', 'English']],
      this.plugin.settings.language, (value, group) => this.changeLanguage(value, group));

    if (!sections.some(([key]) => key === this.section)) this.section = 'appearance';
    const nav = switcher(root, tr('设置分类'), sections.map(([key, title]) => [key, tr(title)]),
      this.section, key => {
        this.section = key;
        this.renderSection();
        for (const button of root.querySelectorAll('.ns-settings-nav button')) {
          button.setAttribute('aria-pressed', String(button.dataset.value === key));
        }
      });
    nav.classList.add('ns-settings-nav');
    this.body = div(root, 'ns-settings-body');
    this.renderSection();
  }

  renderSection() {
    this.body.replaceChildren();
    this[this.section](this.body, this.plugin.settings);
  }

  async changeLanguage(value, group) {
    const p = this.plugin;
    const before = p.settings.language;
    if (before === value) return;
    for (const button of group.children) button.disabled = true;
    p.settings.language = value;
    try { await p.saveSettings(); }
    catch (error) {
      p.settings.language = before;
      for (const button of group.children) button.disabled = false;
      throw error;
    }
    setLanguage(value);
    if (group.isConnected) {
      this.display();
      this.containerEl.querySelector('.ns-settings-head [aria-pressed="true"]').focus();
    }
    const view = p.getStudioView();
    if (view?.writer.active) {
      view.writer.space.refresh('language');
      view.writer.render();
    } else view?.render();
    notify(tr('语言已更新。重载插件后，命令面板也会使用新语言。'));
  }

  appearance(box, s) {
    const p = this.plugin;
    const pickers = new Map();
    const options = { dark: tr('夜航'), light: tr('晨光'), paper: tr('暖纸'), custom: tr('自定义') };
    const theme = new Setting(box).setName(tr('工作室配色')).setDesc(tr('配色用于书架、工作台和写作空间。'));
    const preview = div(box, 'ns-settings-preview');
    const paper = div(preview, 'ns-settings-paper');
    el(paper, 'strong', '', tr('正文预览'));
    el(paper, 'p', '', tr('雨停了，窗台上还留着一滴水。'));
    const card = div(preview, 'ns-settings-card');
    span(card, '', tr('写作笔记'));
    el(card, 'p', '', tr('从窗外传来的声音'));
    const paint = () => {
      for (const [key, color] of Object.entries(s.theme)) {
        if (/^#[\da-f]{6}$/i.test(color)) preview.style.setProperty('--ns-preview-' + key, color);
      }
    };
    paint();
    let preset;
    theme.addDropdown(control => {
      preset = control;
      control.addOptions(options).setValue(s.themePreset).onChange(act(async value => {
        const saved = p.setPalette(value);
        paint();
        for (const [key, picker] of pickers) picker.setValue(s.theme[key]);
        await saved;
      }));
    });
    const fields = { bg: '背景', bg2: '侧栏', panel: '卡片', border: '边线', text: '正文',
      dim: '次要文字', faint: '辅助文字', accent: '强调色' };
    const grid = div(box, 'ns-settings-colors');
    for (const [key, name] of Object.entries(fields)) {
      const row = new Setting(grid).setName(tr(name));
      row.addColorPicker(control => {
        pickers.set(key, control);
        row.controlEl.querySelector('input[type="color"]')?.setAttribute('aria-label', tr(name));
        control.setValue(s.theme[key]).onChange(act(color => {
          s.themePreset = 'custom';
          s.theme[key] = color;
          preset.setValue('custom');
          p.applyTheme();
          paint();
          return p.saveSettings();
        }));
      });
    }
  }

  writing(box, s) {
    const p = this.plugin;
    const update = (key, value) => {
      s.writing[key] = value;
      const writer = p.getStudioView()?.writer;
      if (writer?.active) {
        if (key === 'toolbar') writer.render();
        else writer.fit();
      }
      return p.saveSettings();
    };
    new Setting(box).setName(tr('正文字体')).addDropdown(control => control.addOptions({
      serif: tr('宋体 · Noto Serif SC'), sans: tr('黑体 · Noto Sans SC'), kai: tr('行楷'), native: tr('跟随 Obsidian'),
    }).setValue(s.writing.font).onChange(act(value => update('font', value))));
    for (const [key, title, limits] of [
      ['size', '字号', [14, 30, 1]], ['leading', '行距', [1.35, 2.6, 0.05]], ['width', '行宽', [460, 1140, 1]],
    ]) {
      slider(box, tr(title), s.writing[key], limits, value => update(key, value), key === 'leading' ? '' : ' px');
    }
    for (const [key, label] of [['toolbar', '格式工具栏'], ['fade', '淡化非当前段落'], ['typewriter', '打字机居中']]) {
      toggle(box, tr(label), s.writing[key], value => update(key, value));
    }
    toggle(box, tr('写作时进入全屏'), s.writing.fullscreen, value => update('fullscreen', value),
      tr('下次进入沉浸写作时生效。'));
    const space = p.getStudioView()?.writer.space;
    const current = space?.active;
    div(box, 'ns-settings-hint', current ? tr('调整当前作品的写作空间。') : tr('新写作空间的默认宽度，已保存的布局单独记忆。'));
    for (const [key, label] of [['left', '左栏宽度'], ['right', '右栏宽度']]) {
      const width = current ? space.state[key].width : s.immersiveWidths[key];
      slider(box, tr(label), width, [228, 840, 1], value => {
        if (current && space.active) {
          space.state[key].width = value;
          space.writer.fit();
          return space.save();
        }
        if (!current) {
          s.immersiveWidths[key] = value;
          return p.saveSettings();
        }
      });
    }
  }

  books(box, s) {
    const p = this.plugin;
    const view = p.getStudioView();
    const update = (key, value) => {
      s[key] = value;
      return p.saveSettings();
    };
    const title = tr('默认作品');
    const book = new Setting(box).setName(title).setDesc(tr('优先打开上次写作的作品。没有最近记录时，使用这里的选择。'));
    if (view?.projects.length) {
      book.addDropdown(control => {
        control.addOption('', tr('按书架顺序'));
        const names = new Set(view.projects.map(item => item.name));
        if (s.defaultProject) names.add(s.defaultProject);
        for (const name of names) control.addOption(name, name);
        control.setValue(s.defaultProject).onChange(act(value => update('defaultProject', value)));
      });
    } else {
      book.addText(control => {
        control.inputEl.setAttribute('aria-label', title);
        control.setValue(s.defaultProject).onChange(act(value => update('defaultProject', value.trim())));
      });
    }
    textField(box, tr('扫描目录（以逗号分隔）'), tr('填写知识库内的相对路径。到目录管理中选择要加入书架的作品。'),
      s.scanRoots.join(', '), value => update('scanRoots', value.split(/[,，]/)
        .map(item => item.trim().replace(/\\/g, '/')).filter(Boolean)));
    toggle(box, tr('自动更新索引'), s.autoIndex, value => update('autoIndex', value),
      tr('作品内的 Markdown 保存后，空闲时更新本地索引。'));
    this.memory(box, s, update);
  }

  memory(box, s, update) {
    const p = this.plugin;
    const active = p.enginePath || '';
    const status = new Setting(box).setName(tr('当前记忆模式'));
    status.setDesc(active
      ? tr('Rust 引擎使用独立书架和 SQLite 数据库。')
      : tr('内置索引读取 Markdown 中的 novel_memory 记录。'));
    span(status.controlEl, 'ns-settings-mode', active ? 'Rust · SQLite' : tr('内置索引'));
    if (active) {
      div(box, 'ns-settings-path', active);
      div(box, 'ns-settings-path', s.dbPath);
    }
    const details = el(box, 'details', 'ns-settings-engine');
    details.open = Boolean(s.enginePath || active);
    el(details, 'summary', '', tr('外部记忆引擎'));
    div(details, 'ns-settings-hint', tr('可选。选择自行编译的程序后，重载插件并重新添加作品。两种书架的记忆记录独立保存。'));
    const row = new Setting(details).setName(tr('可执行文件路径'));
    const pending = div(details, 'ns-settings-hint');
    const sync = () => {
      pending.textContent = s.enginePath === active ? '' : tr('已保存。重载插件后切换记忆模式。');
    };
    sync();
    let input;
    row.addText(control => {
      input = control;
      input.inputEl.setAttribute('aria-label', tr('可执行文件路径'));
      input.setPlaceholder(tr('留空使用内置索引')).setValue(s.enginePath);
    });
    const save = async value => {
      if (value && !path.isAbsolute(value)) throw Error(tr('请在设置中指定记忆引擎的绝对路径'));
      const before = s.enginePath;
      try { await update('enginePath', value); }
      catch (error) { s.enginePath = before; throw error; }
      input.setValue(value);
      sync();
    };
    row.addButton(button => button.setButtonText(tr('保存')).onClick(act(() => save(input.getValue().trim()))));
    row.addButton(button => button.setButtonText(tr('使用内置索引')).onClick(act(() => save(''))));
  }

  bridge(box, s) {
    const p = this.plugin;
    const running = Boolean(p.bridge?.port);
    const description = tr('仅供本机 CLI 和 MCP 使用。重载插件后生效。');
    toggle(box, tr('本地 Studio Bridge'), s.bridgeEnabled, value => {
      s.bridgeEnabled = value;
      return p.saveSettings();
    }, description);
    if (running) div(box, 'ns-settings-path', s.bridgeFile);
  }

  assistant(box, s) {
    const p = this.plugin;
    const assistant = p.getStudioView()?.assistant;
    const host = p.app.plugins?.plugins?.['agent-client'];
    const connection = new Setting(box).setName('Agent Client');
    if (host) {
      connection.setDesc(assistant?.channel.agentId
        ? tr('当前助手') + ' · ' + assistant.agentName
        : tr('在写作助手中选择此作品使用的助手。'));
      connection.addButton(button => button.setButtonText(tr('打开设置')).onClick(act(() => {
        p.app.setting.openTabById('agent-client');
      })));
    } else {
      connection.setDesc(tr('安装并启用 Agent Client 后，才能连接写作助手。'));
    }
    const update = (key, value) => {
      s.assistantPanel[key] = value;
      if (assistant?.panel) assistant.fit();
      return p.saveSettings();
    };
    toggle(box, tr('停靠在右侧'), s.assistantPanel.dock, value => update('dock', value),
      tr('窗口较窄时，助手会自动改为浮窗。'));
    slider(box, tr('助手宽度'), s.assistantPanel.width, [332, 670, 1], value => update('width', value));
    const shortcuts = div(box, 'ns-settings-shortcuts');
    for (const [key, title] of [['Alt + Shift + K', '询问选区'], ['Alt + K', '修改选区'], ['F8', '专注写作']]) {
      const line = div(shortcuts, '');
      span(line, '', tr(title));
      el(line, 'kbd', '', key);
    }
    this.bridge(box, s);
  }
}

module.exports = { Settings };
