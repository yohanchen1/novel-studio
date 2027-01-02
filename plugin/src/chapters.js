'use strict';
const { tr } = require('./i18n');
const { catalogWindow } = require('./chapter-window');
const { pointDoc } = require('./assistant-context');
const { el, div, span, button, tool, empty, dialog, field, select, searchBox, enter, actions, notify, act } = require('./ui');
const { chapterFileName, chapterName, plain, count, nameOf, isChapter } = require('./core');
const { titleEdit } = require('./chapter-title');
const { validateFile } = require('./edits');
const { cover } = require('./art');

function checkChapterAction(v, project) {
  if (v.closed || v.activeProject() !== project) throw Error(tr('作品已切换'));
  if (v.review.busy || v.writer.switching) throw Error(tr('请先完成当前操作'));
}

async function renameChapter(v, doc) {
  const project = v.activeProject();
  const file = v.fileFor(doc);
  const check = () => {
    checkChapterAction(v, project);
    if (!file || v.fileFor(doc) !== file || !v.chapters().some(d => d.rel_path === doc.rel_path)) {
      throw Error(tr('找不到章节，请更新索引'));
    }
    validateFile(v.vaultBase(), project, doc, file);
  };
  check();
  if (v.writer.imm?.file === file) await v.writer.flush();
  const before = await v.app.vault.read(file);
  check();
  return dialog(v.app, tr('修改章节标题'), (body, close) => {
    const form = div(body, 'ns-form');
    div(form, 'ns-detail', doc.rel_path);
    const input = field(form, tr('章节标题'), nameOf(doc) === tr('未命名') ? '' : nameOf(doc));
    input.maxLength = 120;
    div(form, 'ns-detail', tr('保存后更新文稿标题，保留文件名和链接。可在修改记录中撤销。'));
    const ok = actions(body, close, tr('保存'), async () => {
      check();
      const edit = titleEdit(before, doc, input.value);
      if (edit.before === edit.after) return close(false);
      await v.review.propose({ kind: 'text', target: doc.rel_path, edit, origin: tr('修改章节标题'),
        file, doc, trusted: true });
      close(true);
      try {
        await v.plugin.index(project.id);
        if (v.activeProjectId === project.id && v.writer.imm?.file === file) v.writer.editor?.focus();
      } catch (error) { notify(tr('标题已保存，请重新索引。') + error.message); }
    });
    enter(input, () => ok.click());
    input.focus();
    input.select();
  });
}

function createChapter(v) {
  const p = v.activeProject();
  checkChapterAction(v, p);
  const docs = v.chapters();
  const next = docs.reduce((n, d) => Math.max(n, d.chapter_no || 0), 0) + 1;
  return dialog(v.app, tr('新建章节 · ') + p.name, (body, close) => {
    const form = div(body, 'ns-form');
    div(form, 'ns-line-title', tr('章号'));
    const n = field(form, tr('章号'), next);
    n.type = 'number'; n.min = '1'; n.max = '999999';
    div(form, 'ns-line-title', tr('标题'));
    const name = field(form, tr('可留空，稍后在正文中补充'));
    const preview = div(form, 'ns-detail');
    const destination = () => {
      checkChapterAction(v, p);
      if (v.chapters().some(d => d.chapter_no === Number(n.value))) throw Error(tr('当前章号已存在，请换一个章号'));
      const folder = v.projectDir(p);
      const englishFolder = !!v.app.vault.getAbstractFileByPath(folder + '/Chapters') &&
        !v.app.vault.getAbstractFileByPath(folder + '/正文');
      const rel = chapterFileName(Number(n.value), name.value, englishFolder);
      const target = v.vaultRelOf(rel);
      if (v.activeProjectId !== p.id || !target || v.app.vault.getAbstractFileByPath(target)) throw Error(tr('无法创建该文件，请确认路径未被占用'));
      return { target, rel };
    };
    const ok = actions(body, close, tr('创建并写作'), async () => {
      if (v.writer.active) await v.writer.flush();
      const { target, rel } = destination();
      const dir = target.substring(0, target.lastIndexOf('/'));
      if (!v.app.vault.getAbstractFileByPath(dir)) await v.app.vault.createFolder(dir);
      checkChapterAction(v, p);
      const heading = rel.startsWith('Chapters/') ? 'Chapter ' + Number(n.value) : '第' + Number(n.value) + '章';
      const separator = rel.startsWith('Chapters/') ? ' · ' : '　';
      await v.app.vault.create(target, '# ' + heading + (name.value.trim() ? separator + name.value.trim() : '') + '\n\n');
      close(true);
      try {
        await v.plugin.index(p.id);
        if (v.activeProjectId !== p.id || v.closed) return;
        const d = v.chapters().find(d => d.rel_path === rel);
        if (!d) throw Error(tr('未识别新章'));
        await v.writer.open(d, { line: 2, ch: 0 });
        v.writer.space?.hideDrawer();
      } catch (e) { notify(tr('章节已创建：') + target + tr('。打开失败：') + e.message); }
    });
    const update = () => {
      try { preview.textContent = destination().rel; ok.disabled = false; }
      catch (e) { preview.textContent = e.message; ok.disabled = true; }
    };
    name.oninput = n.oninput = update; update();
    enter(name, () => ok.click());
    name.focus();
  });
}

function searchResults(v, box, hits) {
  box.replaceChildren();
  if (!hits.length) return empty(box, 'search', tr('没有找到原文'), tr('试试短一点的关键词，或更新作品索引。'));
  for (const hit of hits) {
    const b = button(box, '', '', () => v.openRelPath(hit.rel_path, hit.line_start), 'ns-hit');
    div(b, 'ns-hit-name', hit.rel_path + tr(' · 第 ') + hit.line_start + tr(' 行'));
    div(b, 'ns-hit-excerpt', hit.text.replace(/\s+/g, ' ').slice(0, 240));
  }
}
const docNames = { setting: '设定', outline: '大纲', note: '笔记', review: '审查', chapter: '正文' };
function renderChapters(v, page) {
  const p = v.activeProject(), list = v.chapters();
  const stats = v.index.get(p.id)?.stats;
  const head = div(page, 'ns-project-head');
  cover(head, p, v.settings, false, true);
  const names = div(head, 'ns-grow');
  el(names, 'h1', 'ns-heading', p.name);
  div(names, 'ns-detail', tr(v.preset().mode) + '　·　' + list.length + tr(' 章　·　') + count(stats?.chapter_chars) + tr(' 字'));
  const actions = div(head, 'ns-row');
  button(actions, tr('新建章节'), 'plus', () => createChapter(v));
  if (list.length) button(actions, v.settings.recent[p.id] || v.lastDoc !== list[0] ? tr('继续写作') : tr('沉浸写作'), 'pen-line', () => v.openImmersive(), 'ns-primary');
  const others = v.documents.filter(d => !isChapter(d));
  const tools = div(page, 'ns-row ns-wrap ns-catalog-tools');
  const type = v.filters.kind || 'chapters';
  select(tools, tr('内容范围'), [['chapters', tr('正文 · ') + list.length], ['other', tr('资料 · ') + others.length],
    ['search', tr('全文检索')], ['grep', tr('精确匹配')]], type, value => {
    v.filters.kind = value;
    v.filters.q = '';
    v.render(); v.root.querySelector('.ns-search input')?.focus();
  });
  const full = ['search', 'grep'].includes(type);
  const query = searchBox(tools, full ? tr('输入关键词，回车搜索') : tr('按标题或章号筛选'), v.filters.q || '', q => {
    v.filters.q = q; if (!full || !q.trim()) draw(true);
  });
  let generation = 0;
  const find = async () => {
    const q = query.value.trim();
    if (!q) return draw();
    const current = ++generation;
    content.replaceChildren(); div(content, 'ns-detail', tr('正在查找…'));
    const args = { project: p.id, limit: 50, ...(type === 'grep' ? { needle: q } : { query: q }) };
    try {
      const hits = await v.plugin.callEngine(type, args);
      if (current === generation && content.isConnected && query.value.trim() === q) searchResults(v, content, hits);
    } catch (e) { if (current === generation) empty(content, 'alert-circle', tr('检索失败'), e.message); }
  };
  if (full) {
    enter(query, find);
    button(tools, tr('检索'), 'search', find);
  } else {
    tool(tools, v.filters.descending ? 'arrow-up-wide-narrow' : 'arrow-down-wide-narrow', tr('切换排序'), () => {
      v.filters.descending = !v.filters.descending; v.render();
    });
    if (type === 'chapters') {
      button(tools, tr('新建章节'), 'plus', () => createChapter(v), 'ns-quiet');
      const grid = v.settings.chapterStyle === 'grid';
      tool(tools, grid ? 'list' : 'layout-grid', grid ? tr('切换为目录') : tr('切换为卡片'), () => {
        v.settings.chapterStyle = grid ? 'list' : 'grid'; v.render(); return v.plugin.saveSettings();
      });
    }
  }

  const content = div(page, 'ns-catalog-content');
  const chapters = type === 'chapters';
  const grid = chapters && v.settings.chapterStyle === 'grid';
  const entries = (chapters ? list : others).map(doc => ({ doc, rel_path: doc.rel_path,
    search: [doc.title, doc.rel_path, doc.chapter_no, docNames[doc.doc_type]].join(' ').toLowerCase() }));
  let catalog, wrap;
  v.cleanups?.push(() => catalog?.dispose());

  function render(entry) {
    const d = entry.doc, selected = chapters && v.lastDoc?.rel_path === d.rel_path;
    const row = div(wrap, 'ns-doc' + (selected ? ' is-current' : ''));
    const open = doc => chapters ? v.openImmersive(doc) : v.openRelPath(doc.rel_path);
    const b = button(row, '', '', () => open(d), 'ns-doc-link');
    b.title = d.rel_path;
    span(b, 'ns-index', chapters ? (d.chapter_no == null ? '—' : String(d.chapter_no).padStart(2, '0')) : tr(docNames[d.doc_type]) || tr('资料'));
    const title = div(b, 'ns-grow');
    div(title, 'ns-doc-name', chapters ? (nameOf(d) === tr('未命名') ? chapterName(d) : nameOf(d)) : plain(d.title) || d.rel_path.split('/').at(-1));
    if (!chapters) div(title, 'ns-detail', d.rel_path);
    if (selected && v.settings.recent[p.id]?.path === d.rel_path) span(b, 'ns-last', tr('上次写到'));
    span(b, 'ns-word-count', count(d.char_len));
    tool(row, 'sparkles', chapters ? tr('附上本章正文并指定给助手') : tr('引用资料到助手'), pointDoc(v.assistant, row, d), 'ns-point-button');
    tool(row, 'arrow-up-right', tr('在 Obsidian 中打开'), () => v.openInObsidian(d.rel_path), 'ns-list-end');
    return row;
  }

  function draw(reset = false) {
    generation++;
    const q = query.value.trim().toLowerCase();
    if (full) {
      catalog?.dispose(); catalog = null;
      content.replaceChildren();
      empty(content, 'text-search', type === 'grep' ? tr('逐字查找本书原文') : tr('检索本书正文与资料'), tr('点击结果可在写作页定位到原文。'));
      return;
    }
    const docs = q ? entries.filter(entry => entry.search.includes(q)) : entries.slice();
    if (v.filters.descending) docs.reverse();
    if (!docs.length) {
      catalog?.dispose(); catalog = null;
      content.replaceChildren();
      const box = empty(content, q ? 'search' : 'book-open', q ? tr('没有匹配的内容') : chapters ? tr('从第一句话开始') : tr('还没有参考资料'),
        q ? tr('换一个关键词试试。') : chapters ? tr('创建第一章，或先浏览设定与大纲。') : '');
      if (!q && chapters) {
        button(box, tr('写第一章'), 'pen-line', () => createChapter(v), 'ns-primary');
        if (others.length) button(box, tr('浏览资料'), 'folder-open', () => { v.filters.kind = 'other'; v.render(); }, 'ns-quiet');
      }
      return;
    }
    if (!catalog) {
      content.replaceChildren();
      if (!grid) {
        const top = div(content, 'ns-catalog-labels');
        span(top, 'ns-index', chapters ? tr('章号') : tr('类型'));
        span(top, 'ns-grow', chapters ? tr('章节标题') : tr('资料'));
        span(top, 'ns-word-count', tr('字数'));
        span(top, 'ns-point-button');
        span(top, 'ns-list-end');
      }
      wrap = div(content, 'ns-catalog' + (grid ? ' is-grid' : ''));
      catalog = catalogWindow({ host: wrap, scroller: page, rowHeight: grid ? 120 : 56, gap: grid ? 14 : 0,
        grid, horizontal: grid, renderItem: render, focusTarget: '.ns-doc-link' });
    }
    catalog.setItems(docs, { reset });
  }
  if (!full) query.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault(); catalog?.center(0, true);
    }
  });
  draw();
  if (full && query.value.trim()) act(find)();
}
module.exports = { createChapter, renameChapter, renderChapters, searchResults };
