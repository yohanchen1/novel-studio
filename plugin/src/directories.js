'use strict';
const { tr } = require('./i18n');
const path = require('path');
const fs = require('fs');
const { within } = require('./core');
const { el, div, field, enter, select, button, tool, actions, dialog, confirmAction, empty, notify } = require('./ui');

function cleanDirectory(text) {
  const value = text.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!value || /[:*?"<>|\x00-\x1f]/.test(value) || value.split('/').some(s => !s || s.startsWith('.') || s.endsWith('.'))) {
    throw Error(tr('请使用库内的相对目录，如「写作/小说」'));
  }
  return value;
}
function localDirectory(v, raw) {
  const folder = cleanDirectory(raw);
  const root = fs.realpathSync(v.vaultBase());
  const absolute = path.resolve(root, folder);
  if (!within(root, absolute) || !fs.existsSync(absolute) || !fs.statSync(absolute).isDirectory() ||
      path.relative(absolute, fs.realpathSync(absolute))) throw Error(tr('请检查目录是否存在且位于当前库内'));
  return absolute;
}
function projectFolder(v, raw) {
  const dir = localDirectory(v, raw);
  if (v.projects.some(p => !path.relative(dir, p.root_path) || within(p.root_path, dir) || within(dir, p.root_path))) {
    throw Error(tr('请避免重复添加作品或使用嵌套作品目录'));
  }
  return dir;
}

async function register(v, raw) {
  const folder = projectFolder(v, raw);
  const p = await v.plugin.callEngine('project_add', { root: folder });
  try { await v.plugin.callEngine('index_project', { project: p.id }); }
  finally { await v.reloadProjects(); }
  return p;
}

function manageBooks(v) {
  return dialog(v.app, tr('添加作品'), (body, close) => {
    const mode = select(body, tr('添加方式'), [['existing', tr('添加已有作品')], ['new', tr('创建新作品')]], 'existing', draw);
    const form = div(body, 'ns-form');
    function draw() {
      const create = mode.value === 'new';
      form.replaceChildren();
      div(form, 'ns-line-title', create ? tr('上级目录') : tr('作品文件夹'));
      const folder = field(form, tr('相对于当前知识库的目录'), create ? v.settings.scanRoots[0] || '' : '');
      const list = el(form, 'datalist');
      list.id = 'ns-folders-' + Date.now();
      folder.setAttribute('list', list.id);
      const folders = v.app.vault.getAllLoadedFiles().filter(f => f.children && f.path !== '/' && !f.path.startsWith('.'));
      for (const f of folders) el(list, 'option').value = f.path;
      let name;
      if (create) {
        div(form, 'ns-line-title', tr('作品名'));
        name = field(form, tr('输入书名'));
      }
      div(form, 'ns-detail', create ? tr('将在所选目录中新建同名文件夹、Index.md、正文、大纲和设定集。') :
        tr('选择单部作品的目录。已有 Markdown 文件不会被修改。'));
      const preview = div(form, 'ns-detail');
      const update = () => {
        preview.textContent = '';
        if (!folder.value.trim()) return;
        if (create) preview.textContent = folder.value.replace(/\/$/, '') + '/' + name.value;
        else {
          const prefix = folder.value.replace(/\\/g, '/').replace(/\/$/, '') + '/';
          preview.textContent = tr('包含 ') + v.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(prefix)).length + tr(' 份 Markdown 文档');
        }
      };
      folder.oninput = update;
      if (name) name.oninput = update;
      update();
      actions(form, close, create ? tr('创建作品') : tr('加入作品库'), async () => {
        const parent = cleanDirectory(folder.value);
        let dir = parent;
        localDirectory(v, parent);
        if (create) {
          const title = cleanDirectory(name.value);
          if (title.includes('/') || title.length > 72 || /[\\/]/.test(name.value)) throw Error(tr('请填写有效书名'));
          dir += '/' + title;
          const full = path.resolve(v.vaultBase(), dir);
          if (fs.existsSync(full) || v.projects.some(p => within(p.root_path, full))) throw Error(tr('目录已存在或在另一部作品内'));
          await v.app.vault.createFolder(dir);
          const folders = v.settings.language === 'en' ? ['Chapters', 'Outlines', 'Worldbuilding'] : ['正文', '大纲', '设定集'];
          for (const sub of folders) await v.app.vault.createFolder(dir + '/' + sub);
          await v.app.vault.create(dir + '/Index.md', '# ' + title + '\n');
        }
        const p = await register(v, dir);
        close(true);
        await v.openWorkbench(p.id);
      });
      if (!create) button(form, tr('批量扫描目录'), 'folder-search', () => { close(); v.goDirectories(); }, 'ns-quiet');
    }
    draw();
  });
}

function scanWorks(v) {
  const found = new Set();
  const files = v.app.vault.getMarkdownFiles();
  for (const raw of v.settings.scanRoots) {
    const root = cleanDirectory(raw);
    for (const f of files) {
      if (!f.path.startsWith(root + '/')) continue;
      const pieces = f.path.slice(root.length + 1).split('/');
      if (pieces.length < 2 || pieces.some(s => s.startsWith('.'))) continue;
      const index = pieces.findIndex(part => part === '正文' || part.toLowerCase() === 'chapters');
      if (index > 0) found.add(root + '/' + pieces.slice(0, index).join('/'));
      else if (/^index\.md$/i.test(pieces.at(-1))) found.add(root + '/' + pieces.slice(0, -1).join('/'));
    }
  }
  const matches = [...found].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return matches.filter(dir => !matches.some(other => dir.startsWith(other + '/')) &&
    !v.projects.some(p => dir.startsWith(v.projectDir(p) + '/')));
}

function renderDirectories(v, page) {
  const head = div(page, 'ns-page-heading');
  el(head, 'h1', 'ns-heading', tr('目录管理'));
  div(head, 'ns-space');
  button(head, tr('添加作品'), 'plus', () => manageBooks(v), 'ns-primary');
  div(page, 'ns-explanation', tr('扫描包含「正文」文件夹或 Index.md 的目录。只有你选择的作品才会加入书架。'));
  const area = div(page, 'ns-block');
  el(area, 'h2', 'ns-section', tr('扫描范围'));
  for (const dir of v.settings.scanRoots) {
    const line = div(area, 'ns-line');
    div(line, 'ns-grow', dir);
    tool(line, 'x', tr('从扫描范围移除'), async () => {
      v.settings.scanRoots = v.settings.scanRoots.filter(s => s !== dir);
      await v.plugin.saveSettings(); v.render();
    });
  }
  const add = div(area, 'ns-row ns-wrap');
  const input = field(add, tr('添加库内的上级目录'));
  const addFolder = async () => {
    const folder = cleanDirectory(input.value);
    localDirectory(v, folder);
    if (!v.settings.scanRoots.includes(folder)) v.settings.scanRoots.push(folder);
    await v.plugin.saveSettings(); v.render();
  };
  enter(input, addFolder);
  button(add, tr('添加目录'), 'folder-plus', addFolder);
  const results = div(page, 'ns-block');
  const title = div(results, 'ns-row');
  el(title, 'h2', 'ns-section', tr('扫描结果'));
  div(title, 'ns-space');
  button(title, tr('重新扫描'), 'refresh-cw', () => v.render(), 'ns-quiet');
  const folders = scanWorks(v);
  if (!folders.length) empty(results, 'folder-search', tr('暂未发现作品'), tr('可以手动添加已有作品文件夹。'));
  for (const dir of folders) {
    const line = div(results, 'ns-line');
    const name = dir.split('/').at(-1);
    const text = div(line, 'ns-grow');
    div(text, 'ns-line-title', name); div(text, 'ns-detail', dir);
    const p = v.projects.find(p => v.projectDir(p) === dir);
    if (p) button(line, tr('已加入'), 'check', () => v.openWorkbench(p.id), 'ns-quiet');
    else button(line, tr('加入作品库'), 'plus', async () => {
      if (!await confirmAction(v.app, tr('加入《') + name + '》', tr('确认索引 ') + dir + tr(' 中的文档？'), tr('加入作品库'))) return;
      await register(v, dir); notify(tr('已加入《') + name + '》');
    });
  }
}
module.exports = { manageBooks, renderDirectories, cleanDirectory, scanWorks };
