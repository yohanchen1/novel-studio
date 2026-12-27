'use strict';
const { div, el, span, tool, button, icon, searchBox, empty, drag, actions, dialog, notify } = require('./ui');
const { presetFor, sortedProjects, count, chapterName, clamp } = require('./core');
const { renderDirectories, manageBooks } = require('./directories');
const { cover } = require('./art');

const navigation = [
  ['chapters', '章节', 'book-open-text'], ['desk', '工作台', 'panels-top-left'],
  ['memory', '记忆', 'brain'], ['components', '组件', 'blocks'],
];

function renderShell(v) {
  const root = v.root, p = v.activeProject();
  const shell = div(root, 'ns-shell');
  const side = el(shell, 'nav', 'ns-rail');
  const logo = button(side, 'Novel Studio', 'feather', () => v.goLibrary(), 'ns-brand');
  logo.title = '回到作品库';
  const nav = div(side, 'ns-rail-group');
  const item = (parent, key, text, glyph, onClick) => {
    const b = button(parent, text, glyph, onClick, 'ns-nav-item');
    if (v.screen === key) b.setAttribute('aria-current', 'page');
    b.title = text; b.setAttribute('aria-label', text); return b;
  };
  item(nav, 'library', '作品库', 'library', () => v.goLibrary());
  item(nav, 'directories', '目录管理', 'folder-open', () => v.goDirectories());
  if (p) {
    div(side, 'ns-group-title', p.name);
    const list = div(side, 'ns-rail-group');
    for (const [id, label, glyph] of navigation) {
      item(list, id, { chapters: '章节目录', memory: '记忆中心', components: '组件中心' }[id] || label, glyph, () => v.go(id));
    }
    item(list, 'history', '修改记录', 'history', () => v.review.history());
  }
  if (v.projects.length) {
    div(side, 'ns-group-title', p ? '切换作品' : '我的作品');
    const switcher = div(side, 'ns-book-list');
    for (const book of v.projects) {
      const b = button(switcher, '', '', () => v.openWorkbench(book.id), 'ns-book-link');
      if (p?.id === book.id) b.classList.add('is-active');
      cover(b, book, v.settings, false, true);
      span(b, 'ns-label', book.name);
      b.title = book.name;
    }
  }
  const footer = div(side, 'ns-rail-group ns-bottom');
  item(footer, 'theme', '外观', 'palette', () => appearance(v));
  item(footer, 'settings', '设置', 'settings-2', () => v.plugin.showSettings());
  const main = div(shell, 'ns-main');
  const bar = div(main, 'ns-top');
  button(bar, '作品库', 'library', () => v.goLibrary(), 'ns-breadcrumb');
  if (p || v.screen === 'directories') {
    icon(bar, 'chevron-right');
    span(bar, 'ns-crumb', p ? p.name : '目录管理');
  }
  div(bar, 'ns-space');
  if (p) tool(bar, 'history', '查看修改记录', () => v.review.history(), 'ns-compact');
  else tool(bar, 'folder-open', '目录管理', () => v.goDirectories(), 'ns-compact');
  tool(bar, 'palette', '外观', () => appearance(v), 'ns-compact');
  tool(bar, 'settings-2', '工作室设置', () => v.plugin.showSettings(), 'ns-compact');
  tool(bar, 'refresh-cw', p ? '更新本书索引' : '刷新作品库', async e => {
    const b = e.currentTarget; b.disabled = true; b.classList.add('is-busy');
    try {
      if (p) {
        const result = await v.plugin.index(p.id);
        notify('索引已更新 · ' + result.scanned + ' 个文件，' + result.updated + ' 个变化');
      } else await v.reloadProjects();
    } finally { b.disabled = false; b.classList.remove('is-busy'); }
  });
  tool(bar, v.expanded ? 'minimize-2' : 'maximize-2', v.expanded ? '返回 Obsidian · Esc' : '展开创作空间', () => v.expand(!v.expanded));
  if (p) {
    const tabs = el(main, 'nav', 'ns-compact-tabs');
    for (const [id, label, glyph] of navigation) item(tabs, id, label, glyph, () => v.go(id));
  }
  return el(main, 'main', 'ns-page ns-screen-' + v.screen);
}

function appearance(v) {
  return dialog(v.app, '工作室外观', body => {
    for (const [name, label] of [['dark', '夜航'], ['light', '晨光'], ['paper', '暖纸']]) {
      const row = button(body, '', '', async () => {
        await v.plugin.setPalette(name);
        for (const b of body.querySelectorAll('.ns-theme-row')) b.setAttribute('aria-pressed', String(row === b));
      }, 'ns-theme-row');
      row.setAttribute('aria-pressed', String(v.settings.themePreset === name));
      const swatches = span(row, 'ns-swatches');
      const { palettes } = require('./core');
      for (const key of ['bg', 'panel', 'dim', 'accent']) span(swatches, '').style.backgroundColor = palettes[name][key];
      span(row, 'ns-grow', label); icon(row, 'check');
    }
    div(body, 'ns-detail', '自定义颜色可在 Novel Studio 设置中调整。');
  });
}

function renderLibrary(v, page) {
  const title = div(page, 'ns-page-heading');
  el(title, 'h1', 'ns-heading', '我的作品');
  span(title, 'ns-number', v.projects.length);
  div(title, 'ns-space');
  button(title, '添加作品', 'plus', () => manageBooks(v), 'ns-primary ns-add-book');
  if (!v.projects.length) {
    const panel = empty(page, 'library', '从第一部作品开始', '添加存放小说的文件夹，或创建一部新作品。');
    button(panel, '管理目录', 'folder-open', () => v.goDirectories());
    return;
  }

  const p = v.featured(), doc = v.resume(p);
  const hero = div(page, 'ns-feature');
  cover(hero, p, v.settings, true);
  const copy = div(hero, 'ns-feature-content');
  const eyebrow = div(copy, 'ns-feature-label');
  icon(eyebrow, v.settings.recent[p.id] ? 'history' : 'bookmark');
  span(eyebrow, '', v.settings.recent[p.id] ? '上次写到' : '打开作品');
  el(copy, 'h2', 'ns-feature-title', p.name);
  div(copy, 'ns-feature-chapter', doc ? chapterName(doc) : presetFor(p.name).mode + ' · 尚无正文');
  const actions = div(copy, 'ns-row');
  button(actions, doc ? (v.settings.recent[p.id] ? '继续写作' : '开始写作') : '写第一章', 'pen-line', () => v.openWorkbench(p.id, true), 'ns-feature-action');
  button(actions, '章节目录', 'list', () => v.openWorkbench(p.id), 'ns-feature-secondary');
  const tools = div(page, 'ns-library-tools');
  el(tools, 'h2', 'ns-section', '全部作品');
  div(tools, 'ns-space');
  const search = searchBox(tools, '搜索书名或题材', v.filters.library || '', q => {
    v.filters.library = q; draw();
  });
  const style = v.settings.libraryStyle;
  tool(tools, style === 'list' ? 'layout-grid' : 'list', style === 'list' ? '切换为书架' : '切换为列表', () => {
    v.settings.libraryStyle = style === 'list' ? 'shelf' : 'list'; v.render(); return v.plugin.saveSettings();
  });
  const grid = div(page, 'ns-books' + (style === 'list' ? ' is-list' : ''));
  function draw() {
    grid.replaceChildren();
    const q = search.value.trim().toLowerCase();
    const filtered = v.projects.filter(p => (p.name + presetFor(p.name).mode).toLowerCase().includes(q));
    if (!filtered.length) empty(grid, 'search', '没有匹配的作品', '换一个书名或题材试试。');
    for (const book of filtered) {
      const preset = presetFor(book.name);
      const stats = v.index.get(book.id)?.stats;
      const card = el(grid, 'article', 'ns-book');
      const link = button(card, '', '', () => v.openWorkbench(book.id), 'ns-book-open');
      link.setAttribute('aria-label', '打开《' + book.name + '》');
      cover(link, book, v.settings);
      const info = div(link, 'ns-book-info');
      const line = div(info, 'ns-book-name');
      span(line, 'ns-book-title', book.name);
      span(line, 'ns-book-genre', preset.mode);
      div(info, 'ns-book-stats', stats ? (stats.chapters ? count(stats.chapters) + ' 章　·　' + count(stats.chapter_chars) + ' 字' :
        '尚无正文　·　' + stats.documents + ' 份资料') : '未读取索引');
      const more = tool(card, 'more-horizontal', '管理《' + book.name + '》', () => bookOptions(v, book), 'ns-more');
      more.setAttribute('aria-haspopup', 'dialog');
      if (!q) reorder(v, card, link, book);
    }
  }
  draw();
}

function reorder(v, card, link, book) {
  link.draggable = true;
  link.addEventListener('dragstart', e => {
    e.dataTransfer.setData('application/x-ns-book', book.id); e.dataTransfer.effectAllowed = 'move';
    card.classList.add('is-dragging');
  });
  link.addEventListener('dragend', () => card.classList.remove('is-dragging'));
  card.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes('application/x-ns-book')) return;
    e.preventDefault(); card.classList.add('is-drop');
  });
  card.addEventListener('dragleave', () => card.classList.remove('is-drop'));
  card.addEventListener('drop', e => {
    e.preventDefault(); card.classList.remove('is-drop');
    const from = e.dataTransfer.getData('application/x-ns-book');
    const order = v.projects.map(p => p.id);
    if (!order.includes(from) || from === book.id) return;
    const index = order.indexOf(book.id);
    order.splice(order.indexOf(from), 1); order.splice(index, 0, from);
    saveOrder(v, order).catch(notify);
  });
}
function saveOrder(v, order) {
  v.settings.bookOrder = order;
  v.projects = sortedProjects(v.projects, order);
  v.render();
  return v.plugin.saveSettings();
}

function bookOptions(v, p) {
  return dialog(v.app, '《' + p.name + '》', (body, close) => {
    const option = (text, glyph, fn) => button(body, text, glyph, () => { close(); return fn(); }, 'ns-option');
    option(v.resume(p) ? '沉浸写作' : '写第一章', 'pen-line', () => v.openWorkbench(p.id, true));
    option('打开工作台', 'panels-top-left', async () => { await v.openWorkbench(p.id); v.go('desk'); });
    option('上传与裁剪封面', 'image-plus', () => pickCover(v, p));
    if (v.settings.covers[p.id]) option('恢复默认封面', 'image-off', async () => {
      delete v.settings.covers[p.id]; await v.plugin.saveSettings(); v.render();
    });
    if (v.projects[0] !== p) option('移到书架最前', 'arrow-up-to-line', () =>
      saveOrder(v, [p.id, ...v.projects.filter(b => b !== p).map(b => b.id)]));
    option('更新索引', 'refresh-cw', async () => {
      const r = await v.plugin.index(p.id); notify('更新完成 · ' + r.scanned + ' 个文件');
    });
    div(body, 'ns-detail', v.projectDir(p));
  });
}

function pickCover(v, book) {
  const input = v.doc.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 20 * 1024 * 1024) throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP');
      const image = await createImageBitmap(file);
      try {
        const data = await dialog(v.app, '裁剪封面', (body, close) => {
          const canvas = el(body, 'canvas', 'ns-crop');
          canvas.width = 780; canvas.height = 906;
          const zoom = el(body, 'input', 'ns-range');
          zoom.type = 'range'; zoom.min = '1'; zoom.max = '3'; zoom.step = '0.01'; zoom.value = '1';
          zoom.setAttribute('aria-label', '封面缩放');
          const ctx = canvas.getContext('2d');
          let x = 0, y = 0;
          const draw = () => {
            const z = Math.max(canvas.width / image.width, canvas.height / image.height) * Number(zoom.value);
            const w = image.width * z, h = image.height * z;
            x = clamp(x, (canvas.width - w) / 2, (w - canvas.width) / 2);
            y = clamp(y, (canvas.height - h) / 2, (h - canvas.height) / 2);
            ctx.fillStyle = '#172026'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, (canvas.width - w) / 2 + x, (canvas.height - h) / 2 + y, w, h);
          };
          drag(canvas, () => ({ x, y }), (s, dx, dy) => {
            x = s.x + dx * canvas.width / canvas.clientWidth;
            y = s.y + dy * canvas.height / canvas.clientHeight; draw();
          }, () => {});
          zoom.oninput = draw; draw();
          div(body, 'ns-detail', '拖动调整位置，用滑块缩放。原图保持不变。');
          actions(body, close, '应用封面', () => close(canvas.toDataURL('image/jpeg', 0.88)));
        });
        if (data) { v.settings.covers[book.id] = data; await v.plugin.saveSettings(); v.render(); }
      } finally { image.close(); }
    } catch (e) { notify(e); }
  };
  input.click();
}
module.exports = { renderShell, renderLibrary, renderDirectories };
