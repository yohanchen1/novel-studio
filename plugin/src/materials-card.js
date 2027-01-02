'use strict';
const { tr } = require('./i18n');
const { div, el, span, tool, button, searchBox, select, icon } = require('./ui');
const { count } = require('./core');
const { libraryGroups, libraryTitle, DOC_LABELS, widgetDocuments, sourceLabel } = require('./materials');
const { linkedPaths, noteTitle, renameNote, linkNote, addMaterial } = require('./material-actions');
const { trashNote,clearCardNote }=require('./note-removal');
const { pointDoc } = require('./assistant-context');
const { relatedTips } = require('./related-tips');

function materialCard(v, w, body, makeNote, edit, open, detach) {
  const filters = open ? (v.filters.writingMaterials ||= new Map()) : (v.filters.materials ||= new Map());
  const signature = JSON.stringify([v.activeProjectId, w.source, w.sourceError]);
  const prior = filters.get(w.name);
  if (prior?.signature !== signature) {
    filters.set(w.name, { signature, project:v.activeProjectId, note:!!prior?.note,
      longNotes:prior?.project===v.activeProjectId && !!prior?.longNotes, query:'', type:'', closed:new Set() });
  }
  const state = filters.get(w.name);
  const docs = widgetDocuments(v.documents, w).map(d=>{
    const title=noteTitle(v,v.app?.vault?.adapter ? v.vaultRelOf(d.rel_path) : null,d.title);
    return title===d.title ? d : {...d,title};
  });
  const paths = w.global ? linkedPaths(v) : [];
  const indexed = new Set(paths.length ? v.documents.map(doc=>v.vaultRelOf(doc.rel_path)) : []);
  const linked = paths.filter(path=>!indexed.has(path)).map(path=>v.app.vault.getAbstractFileByPath(path))
    .filter(file=>file?.extension==='md');
  const groups = libraryGroups(docs);
  const total = groups.reduce((n, g) => n + g.docs.length, linked.length);
  body.classList.add('ns-materials-body');
  const card = div(body, 'ns-materials');
  if (w.global) card.dataset.related='true';
  const head = div(card, 'ns-library-head');
  const library = button(head, tr('资料 ') + count(total), '', () => show(false), 'ns-library-tab');
  const notes = button(head, tr('笔记'), '', () => show(true), 'ns-library-tab ns-library-notes');
  const refreshCard = () => {
    if (v.writer.space) v.writer.space.refresh('materials');
    else v.render();
  };
  const openNote = async (file, editAfterRead=false) => {
    if (!file) throw Error(tr('当前作品没有这个文件'));
    if (open) return open(file,editAfterRead);
    const doc=v.editorDocument(file);
    if (doc) return v.openRelPath(doc.rel_path,1,null,{preview:true,edit:editAfterRead});
    return v.app.workspace.getLeaf('tab').openFile(file);
  };
  const add = tool(head,'plus',tr('添加笔记'),()=>addMaterial(v,openNote,refreshCard),'ns-add-note');
  add.hidden=!w.global;
  const clear=tool(head,'trash-2',tr('清空卡片笔记'),()=>clearCardNote(v,w),'ns-clear-note');
  const configure = tool(head, 'sliders-horizontal', tr('设置资料范围'), () => edit(state), 'ns-source-control');
  const refresh = tool(head, 'refresh-cw', tr('重新扫描本书资料'), async () => {
    if (refresh.disabled) return;
    const project = v.activeProjectId;
    refresh.disabled = true;
    try {
      await v.plugin.index(project);
      if (project!==v.activeProjectId || v.closed) return;
      for (const doc of v.documents) {
        if (project!==v.activeProjectId || v.closed) return;
        if (doc.doc_type!=='chapter' && !v.fileFor(doc)) await v.resolveMaterial(doc);
      }
      if (project===v.activeProjectId && card.isConnected) refreshCard();
    }
    finally { refresh.disabled = false; }
  });
  const catalog = div(card, 'ns-material-catalog');
  let tipPane, noteTabs, tipTab, longTab;
  if (w.global) {
    noteTabs=div(card,'ns-related-note-tabs');
    tipTab=button(noteTabs,tr('灵感'),'',()=>{state.longNotes=false;show(true);},'ns-related-tip-tab');
    longTab=button(noteTabs,tr('长笔记'),'',()=>{state.longNotes=true;show(true);},'ns-related-long-tab');
    tipPane=relatedTips(v,card);
  }
  const note = makeNote(card);
  let hasContent;
  const syncIndicator = () => {
    const content=/\S/.test(note.value);
    const tips=w.global ? v.settings.relatedTips?.[v.activeProjectId] : null;
    const hasTips=Array.isArray(tips) && tips.some(item=>typeof item?.text==='string' && /\S/.test(item.text));
    notes.classList.toggle('has-content',content || hasTips);
    if (content===hasContent) return;
    hasContent=content;
    clear.hidden=!state.note || (w.global && !state.longNotes) || !content;
    notes.title=w.global ? tr('查看灵感和长笔记') : content ? tr('查看和编辑卡片笔记') : tr('写一条卡片笔记');
  };
  tipPane?.addEventListener('ns-related-tips-change',syncIndicator);
  note.addEventListener('input', syncIndicator);
  syncIndicator();
  function show(value) {
    state.note = value;
    library.setAttribute('aria-pressed', String(!value));
    notes.setAttribute('aria-pressed', String(value));
    const long=value && (!w.global || state.longNotes);
    if (noteTabs) {
      noteTabs.hidden=!value;
      tipPane.hidden=!value || state.longNotes;
      tipTab.setAttribute('aria-pressed',String(!state.longNotes));
      longTab.setAttribute('aria-pressed',String(!!state.longNotes));
    }
    note.hidden = !long;
    card.querySelector('.ns-note-tools').hidden = !long;
    const rendered=card.querySelector('.ns-quick-preview');
    if (rendered) { rendered.hidden=!long; note.hidden=true; }
    catalog.hidden = value;
    configure.hidden = value;
    clear.hidden=!long || !hasContent;
    add.hidden = !w.global;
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
  let searchTimer;
  const search = searchBox(controls, tr('文件或目录'), state.query, q => {
    state.query=q;
    if (docs.length+linked.length<150) return draw();
    clearTimeout(searchTimer);
    list.inert=true;
    list.setAttribute('aria-busy','true');
    searchTimer=setTimeout(()=>{if (list.isConnected) draw();},120);
  });
  search.setAttribute('aria-label', tr('按资料标题或目录搜索'));
  const filter = select(controls, tr('筛选资料类型'), [['', tr('全部')], ...Object.entries(DOC_LABELS).map(([key,label])=>[key,tr(label)])], state.type,
    value => { state.type = value; draw(); });
  filter.hidden = !!w.source?.doc_type;
  const list = div(catalog, 'ns-library-list');
  function markOpen() {
    const space=v.writer.space;
    const panels=new Map((space?.state.items || []).filter(i=>i.kind==='note').map(i=>[i.key,i]));
    for (const link of list.querySelectorAll('.ns-library-item')) {
      const item=panels.get(link.dataset.notePath);
      const active=link.dataset.notePath && v.writer.imm?.file?.path===link.dataset.notePath;
      const dest=active ? tr('主编辑区') : item ? tr(({left:'左栏',right:'右栏',float:'浮窗'})[item.lane]) : '';
      link.setAttribute('aria-current',String(!!dest));
      link.title=link.dataset.noteLabel+(dest?' · '+dest:'');
      link.dataset.destination=dest;
    }
  }
  card.refreshOpen=markOpen;
  card.revealFile=path=>{
    show(false);
    if (state.query || state.type) {
      search.value=state.query='';
      filter.value=state.type='';
      draw();
    }
    const row=[...list.querySelectorAll('.ns-library-item')].find(el=>el.dataset.notePath===path);
    if (!row) return;
    const group=row.closest('details');
    if (group) group.open=true;
    row.scrollIntoView({block:'nearest',inline:'nearest'});
    row.classList.add('ns-point-active');
    setTimeout(()=>row.classList.remove('ns-point-active'),1500);
  };
  function enableDrag(link,getFile) {
    if (!detach) return;
    link.draggable=true;
    link.addEventListener('dragstart',event=>{
      if (!getFile()) return event.preventDefault();
      event.dataTransfer.setData('application/x-novel-studio-note','1');
      event.dataTransfer.effectAllowed='copy';
    });
    link.addEventListener('dragend',event=>{
      if (!link.isConnected || !event.clientX && !event.clientY) return;
      const target=link.ownerDocument.elementFromPoint(event.clientX,event.clientY);
      if (!target || card.contains(target) || !target.closest('.ns-native-imm,.ns-writing-leaf')) return;
      const file=getFile();
      if (file) detach(file);
    });
  }
  function draw() {
    clearTimeout(searchTimer);
    list.inert=false;
    list.removeAttribute('aria-busy');
    list.replaceChildren();
    const query=state.query.trim().toLowerCase();
    const matches=linked.filter(file=>(!filter.value || filter.value==='note') &&
      (file.path+' '+noteTitle(v,file.path,file.basename)).toLowerCase().includes(query));
    if (matches.length) {
      const group=div(list,'ns-library-group');
      div(group,'ns-library-folder',tr('手动添加')+' · '+matches.length);
      for (const file of matches) {
        const row=div(group,'ns-material-row');
        const name=noteTitle(v,file.path,file.basename);
        const link=button(row,name,'file-text',()=>openNote(file),'ns-library-item');
        link.dataset.noteLabel=link.title=file.path;
        link.dataset.notePath=file.path;
        enableDrag(link,()=>file);
        tool(row,'pencil',tr('重命名笔记'),()=>renameNote(v,file,name,refreshCard),'ns-rename-note');
        tool(row,'unlink',tr('移出作品相关'),()=>linkNote(v,file,false,refreshCard),'ns-unlink-note');
        tool(row,'trash-2',tr('删除笔记文件')+' · '+name,()=>trashNote(v,file),'ns-trash-note');
      }
    }
    const shown = state.query || filter.value ? libraryGroups(docs, { doc_type:filter.value, query:state.query }) : groups;
    for (const g of shown) {
      const group = el(list, 'details', 'ns-library-group');
      group.dataset.folder=g.folder;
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
        const getFile = () => v.fileFor(doc);
        const link = button(row, '', '', async () => {
          const file=getFile() || await v.resolveMaterial(doc);
          if (link.isConnected) return openNote(file);
        }, 'ns-library-item');
        enableDrag(link,getFile);
        const name = libraryTitle(doc);
        link.dataset.noteLabel=link.title = doc.rel_path + ' · ' + count(doc.char_len) + tr(' 字');
        if (open) link.dataset.notePath = v.vaultRelOf(doc.rel_path);
        span(link, 'ns-library-type', tr(DOC_LABELS[doc.doc_type]));
        span(link, 'ns-label', name);
        tool(row,'pencil',tr('重命名笔记')+' · '+name,async()=>{
          const file=getFile() || await v.resolveMaterial(doc);
          if (!file) throw Error(tr('当前作品没有这个文件'));
          return renameNote(v,file,name,async()=>{
            await v.plugin.index(v.activeProjectId);
            refreshCard();
          });
        },'ns-rename-note');
        tool(row,'trash-2',tr('删除笔记文件')+' · '+name,async()=>{
          const file=getFile() || await v.resolveMaterial(doc);
          if (!file) throw Error(tr('当前作品没有这个文件'));
          return trashNote(v,file);
        },'ns-trash-note');
        tool(row, 'at-sign', tr('引用到助手 · ') + name, pointDoc(v.assistant, row, doc), 'ns-point-button');
      }
    }
    if (open) markOpen();
    if (!shown.length && !matches.length) div(list, 'ns-detail', tr('未找到匹配的资料。'));
  }
  draw();
}

module.exports = { materialCard };
