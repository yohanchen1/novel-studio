'use strict';
const { tr } = require('./i18n');
const { div, el, span, tool, button, searchBox, select, icon } = require('./ui');
const { count } = require('./core');
const { libraryGroups, libraryTitle, DOC_LABELS, widgetDocuments, sourceLabel } = require('./materials');
const { pointDoc } = require('./assistant-context');

function materialCard(v, w, body, makeNote, edit, open) {
  const filters = open ? (v.filters.writingMaterials ||= new Map()) : (v.filters.materials ||= new Map());
  const signature = JSON.stringify([v.activeProjectId, w.source, w.sourceError]);
  const prior = filters.get(w.name);
  if (prior?.signature !== signature) {
    filters.set(w.name, { signature, note:!!prior?.note, query:'', type:'', closed:new Set() });
  }
  const state = filters.get(w.name);
  const docs = widgetDocuments(v.documents, w);
  const groups = libraryGroups(docs);
  const total = groups.reduce((n, g) => n + g.docs.length, 0);
  body.classList.add('ns-materials-body');
  const card = div(body, 'ns-materials');
  const head = div(card, 'ns-library-head');
  const library = button(head, tr('资料 ') + count(total), '', () => show(false), 'ns-library-tab');
  const notes = button(head, tr('笔记'), '', () => show(true), 'ns-library-tab ns-library-notes');
  const configure = tool(head, 'sliders-horizontal', tr('设置资料范围'), () => edit(state), 'ns-source-control');
  const refresh = tool(head, 'refresh-cw', tr('重新扫描本书资料'), async () => {
    if (refresh.disabled) return;
    const project = v.activeProjectId;
    refresh.disabled = true;
    try { await v.plugin.index(project); }
    finally { refresh.disabled = false; }
  });
  const catalog = div(card, 'ns-material-catalog');
  const note = makeNote(card);
  const syncIndicator = () => {
    notes.classList.toggle('has-content', !!note.value.trim());
    notes.title = note.value.trim() ? tr('查看和编辑卡片笔记') : tr('写一条卡片笔记');
  };
  note.addEventListener('input', syncIndicator);
  syncIndicator();
  function show(value) {
    state.note = value;
    library.setAttribute('aria-pressed', String(!value));
    notes.setAttribute('aria-pressed', String(value));
    note.hidden = !value;
    catalog.hidden = value;
    configure.hidden = refresh.hidden = value;
  }
  show(state.note);
  if (w.source || w.sourceError) {
    card.classList.add('has-source');
    const label = w.sourceError ? tr('请修复资料范围') : sourceLabel(w.source);
    const scope = button(catalog, label, 'filter', () => edit(state), 'ns-source-label');
    scope.title = label + tr(' · 点击编辑');
  }
  if (!total) {
    div(catalog, 'ns-detail', w.sourceError || (w.source ? tr('暂无匹配资料。可调整范围或刷新目录。') : tr('暂无资料。把设定、大纲或笔记放入本书目录，点击刷新即可发现 Markdown 文件。')));
    return;
  }
  const controls = div(catalog, 'ns-material-controls');
  const search = searchBox(controls, tr('文件或目录'), state.query, q => { state.query = q; draw(); });
  search.setAttribute('aria-label', tr('按资料标题或目录搜索'));
  const filter = select(controls, tr('筛选资料类型'), [['', tr('全部')], ...Object.entries(DOC_LABELS).map(([key,label])=>[key,tr(label)])], state.type,
    value => { state.type = value; draw(); });
  filter.hidden = !!w.source?.doc_type;
  const list = div(catalog, 'ns-library-list');
  function draw() {
    list.replaceChildren();
    const shown = state.query || filter.value ? libraryGroups(docs, { doc_type:filter.value, query:state.query }) : groups;
    for (const g of shown) {
      const group = el(list, 'details', 'ns-library-group');
      const title = el(group, 'summary', 'ns-library-folder');
      title.title = g.label + ' · ' + count(g.total) + tr(' 字');
      icon(title, 'chevron-right');
      span(title, 'ns-label', g.label);
      span(title, 'ns-detail', count(g.docs.length));
      group.open = !!state.query || !state.closed.has(g.folder);
      group.ontoggle = () => {
        if (!group.isConnected || state.query) return;
        if (group.open) state.closed.delete(g.folder);
        else state.closed.add(g.folder);
      };
      for (const doc of g.docs) {
        const row = div(group, 'ns-material-row');
        const link = button(row, '', '', () => open ? open(doc.rel_path) : v.openRelPath(doc.rel_path), 'ns-library-item');
        const name = libraryTitle(doc);
        link.title = doc.rel_path + ' · ' + count(doc.char_len) + tr(' 字');
        span(link, 'ns-library-type', tr(DOC_LABELS[doc.doc_type]));
        span(link, 'ns-label', name);
        tool(row, 'at-sign', tr('引用到助手 · ') + name, pointDoc(v.assistant, row, doc), 'ns-point-button');
      }
    }
    if (!shown.length) div(list, 'ns-detail', tr('未找到匹配的资料。'));
  }
  draw();
}

module.exports = { materialCard };
