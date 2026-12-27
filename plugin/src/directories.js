'use strict';
const path = require('path');
const fs = require('fs');
const { within } = require('./core');
const { el, div, field, enter, select, button, tool, actions, dialog, confirmAction, empty, notify } = require('./ui');

function cleanDirectory(text) {
  const value = text.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!value || /[:*?"<>|\x00-\x1f]/.test(value) || value.split('/').some(s => !s || s.startsWith('.') || s.endsWith('.'))) {
    throw Error('请使用库内的相对目录，如「写作/小说」');
  }
  return value;
}
function localDirectory(v, raw) {
  const folder = cleanDirectory(raw);
  const root = fs.realpathSync(v.vaultBase());
  const absolute = path.resolve(root, folder);
  if (!within(root, absolute) || !fs.existsSync(absolute) || !fs.statSync(absolute).isDirectory() ||
      path.relative(absolute, fs.realpathSync(absolute))) throw Error('请检查目录是否存在且位于当前库内');
  return absolute;
}
function projectFolder(v, raw) {
  const dir = localDirectory(v, raw);
  if (v.projects.some(p => !path.relative(dir, p.root_path) || within(p.root_path, dir) || within(dir, p.root_path))) {
    throw Error('请避免重复添加作品或使用嵌套作品目录');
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
  return dialog(v.app, '添加作品', (body, close) => {
    const mode = select(body, '添加方式', [['existing', '添加已有作品'], ['new', '创建新作品']], 'existing', draw);
    const form = div(body, 'ns-form');
    function draw() {
      const create = mode.value === 'new';
      form.replaceChildren();
      div(form, 'ns-line-title', create ? '上级目录' : '作品文件夹');
      const folder = field(form, '相对于当前知识库的目录', create ? v.settings.scanRoots[0] || '' : '');
      const list = el(form, 'datalist');
      list.id = 'ns-folders-' + Date.now();
      folder.setAttribute('list', list.id);
      const folders = v.app.vault.getAllLoadedFiles().filter(f => f.children && f.path !== '/' && !f.path.startsWith('.'));
      for (const f of folders) el(list, 'option').value = f.path;
      let name;
      if (create) {
        div(form, 'ns-line-title', '作品名');
        name = field(form, '输入书名');
      }
      div(form, 'ns-detail', create ? '将在所选目录中新建同名文件夹、Index.md、正文、大纲和设定集。' :
        '选择单部作品的目录。已有 Markdown 文件不会被修改。');
      const preview = div(form, 'ns-detail');
      const update = () => {
        preview.textContent = '';
        if (!folder.value.trim()) return;
        if (create) preview.textContent = folder.value.replace(/\/$/, '') + '/' + name.value;
        else {
          const prefix = folder.value.replace(/\\/g, '/').replace(/\/$/, '') + '/';
          preview.textContent = '包含 ' + v.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(prefix)).length + ' 份 Markdown 文档';
        }
      };
      folder.oninput = update;
      if (name) name.oninput = update;
      update();
      actions(form, close, create ? '创建作品' : '加入作品库', async () => {
        const parent = cleanDirectory(folder.value);
        let dir = parent;
        localDirectory(v, parent);
        if (create) {
          const title = cleanDirectory(name.value);
          if (title.includes('/') || title.length > 72 || /[\\/]/.test(name.value)) throw Error('请填写有效书名');
          dir += '/' + title;
          const full = path.resolve(v.vaultBase(), dir);
          if (fs.existsSync(full) || v.projects.some(p => within(p.root_path, full))) throw Error('目录已存在或在另一部作品内');
          await v.app.vault.createFolder(dir);
          for (const sub of ['正文', '大纲', '设定集']) await v.app.vault.createFolder(dir + '/' + sub);
          await v.app.vault.create(dir + '/Index.md', '# ' + title + '\n');
        }
        const p = await register(v, dir);
        close(true);
        await v.openWorkbench(p.id);
      });
      if (!create) button(form, '批量扫描目录', 'folder-search', () => { close(); v.goDirectories(); }, 'ns-quiet');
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
      const index = pieces.indexOf('正文');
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
  el(head, 'h1', 'ns-heading', '目录管理');
  div(head, 'ns-space');
  button(head, '添加作品', 'plus', () => manageBooks(v), 'ns-primary');
  div(page, 'ns-explanation', '扫描包含「正文」文件夹或 Index.md 的目录。只有你选择的作品才会加入书架。');
  const area = div(page, 'ns-block');
  el(area, 'h2', 'ns-section', '扫描范围');
  for (const dir of v.settings.scanRoots) {
    const line = div(area, 'ns-line');
    div(line, 'ns-grow', dir);
    tool(line, 'x', '从扫描范围移除', async () => {
      v.settings.scanRoots = v.settings.scanRoots.filter(s => s !== dir);
      await v.plugin.saveSettings(); v.render();
    });
  }
  const add = div(area, 'ns-row ns-wrap');
  const input = field(add, '添加库内的上级目录');
  const addFolder = async () => {
    const folder = cleanDirectory(input.value);
    localDirectory(v, folder);
    if (!v.settings.scanRoots.includes(folder)) v.settings.scanRoots.push(folder);
    await v.plugin.saveSettings(); v.render();
  };
  enter(input, addFolder);
  button(add, '添加目录', 'folder-plus', addFolder);
  const results = div(page, 'ns-block');
  const title = div(results, 'ns-row');
  el(title, 'h2', 'ns-section', '扫描结果');
  div(title, 'ns-space');
  button(title, '重新扫描', 'refresh-cw', () => v.render(), 'ns-quiet');
  const folders = scanWorks(v);
  if (!folders.length) empty(results, 'folder-search', '暂未发现作品', '可以手动添加已有作品文件夹。');
  for (const dir of folders) {
    const line = div(results, 'ns-line');
    const name = dir.split('/').at(-1);
    const text = div(line, 'ns-grow');
    div(text, 'ns-line-title', name); div(text, 'ns-detail', dir);
    const p = v.projects.find(p => v.projectDir(p) === dir);
    if (p) button(line, '已加入', 'check', () => v.openWorkbench(p.id), 'ns-quiet');
    else button(line, '加入作品库', 'plus', async () => {
      if (!await confirmAction(v.app, '加入《' + name + '》', '确认索引 ' + dir + ' 中的文档？', '加入作品库')) return;
      await register(v, dir); notify('已加入《' + name + '》');
    });
  }
}
module.exports = { manageBooks, renderDirectories, cleanDirectory, scanWorks };
