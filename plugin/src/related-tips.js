'use strict';
const { randomUUID } = require('crypto');
const { tr, isEnglish } = require('./i18n');
const { div, el, button, tool, confirmAction, notify } = require('./ui');
const { excerpt } = require('./assistant-invoke');

// Keep these entries separate from layout history and the original card note.
const sessions = new WeakMap();
const saves = new WeakMap();

function tipList(settings, project) {
  const list = settings.relatedTips?.[project];
  return Array.isArray(list) ? list : [];
}

function orderedTips(settings, project) {
  return tipList(settings, project)
    .filter(item => item && typeof item.id === 'string' && typeof item.text === 'string')
    .sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.createdAt || 0) - (a.createdAt || 0));
}

function saveTips(v, project, change) {
  const settings = v.settings;
  const previous = saves.get(settings) || Promise.resolve();
  const work = previous.then(async () => {
    const before = settings.relatedTips?.[project];
    const next = change(tipList(settings, project));
    settings.relatedTips = { ...settings.relatedTips, [project]:next };
    try {
      await v.plugin.saveSettings();
    } catch (error) {
      if (settings.relatedTips?.[project] === next) {
        const restored = { ...settings.relatedTips };
        if (before === undefined) delete restored[project];
        else restored[project] = before;
        settings.relatedTips = restored;
        try { await v.plugin.saveSettings(); }
        catch (recovery) { throw Error(tr('保存失败，请检查磁盘状态。') + ' ' + recovery.message); }
      }
      throw error;
    }
  });
  saves.set(settings, work.catch(() => {}));
  return work;
}

function submitsTip(event, composing) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing &&
    !composing && event.keyCode !== 229 && !event.ctrlKey && !event.altKey && !event.metaKey;
}

function relatedTips(v, parent) {
  const project = v.activeProjectId, settings = v.settings;
  let books = sessions.get(settings);
  if (!books) { books = new Map(); sessions.set(settings,books); }
  for (const session of books.values()) {
    for (const old of session.views) if (!old.pane.isConnected) session.views.delete(old);
  }
  let state = books.get(project);
  if (!state) {
    state = { draft:'', editing:null, busy:false, limit:60, views:new Set() };
    books.set(project,state);
  }
  const pane = div(parent,'ns-related-tips');
  const composer = div(pane,'ns-tip-compose');
  const input = el(composer,'textarea','ns-tip-input');
  input.rows = 2;
  input.placeholder = tr('记下一个灵感…');
  input.setAttribute('aria-label',tr('记下一个灵感…'));
  input.value = state.draft;
  const add = button(composer,tr('添加灵感'),'plus',addTip,'ns-tip-add');
  const list = div(pane,'ns-tip-list');
  let composing = false;
  const view = { pane, render };
  state.views.add(view);

  function refresh() {
    for (const current of state.views) {
      if (!current.pane.isConnected) state.views.delete(current);
      else {
        current.render();
        current.pane.dispatchEvent(new Event('ns-related-tips-change',{bubbles:true}));
      }
    }
  }
  async function change(transform, done) {
    if (state.busy || v.closed || v.activeProjectId !== project) return false;
    state.busy = true;
    refresh();
    try {
      await saveTips(v,project,transform);
      done?.();
      return true;
    } finally {
      state.busy = false;
      refresh();
    }
  }
  async function addTip() {
    const draft = state.draft, text = draft.trim();
    if (!text) return;
    const item = { id:randomUUID(), text, createdAt:Date.now(), pinned:false };
    await change(items => [item,...items], () => {
      if (state.draft === draft) {
        state.draft = '';
        for (const current of state.views) {
          const field = current.pane.querySelector('.ns-tip-input');
          if (field) field.value = '';
        }
      }
    });
  }
  input.addEventListener('compositionstart',()=>{ composing=true; });
  input.addEventListener('compositionend',()=>{ composing=false; state.draft=input.value; renderAdd(); });
  input.addEventListener('input',()=>{ state.draft=input.value; renderAdd(); });
  input.addEventListener('keydown',event=>{
    if (!submitsTip(event,composing)) return;
    event.preventDefault();
    event.stopPropagation();
    addTip().catch(notify);
  });
  function renderAdd() { add.disabled = state.busy || !state.draft.trim(); }
  function render() {
    renderAdd();
    list.replaceChildren();
    const items = orderedTips(settings,project);
    if (!items.length) { div(list,'ns-tip-empty',tr('还没有灵感记录')); return; }
    const dateFormat = new Intl.DateTimeFormat(isEnglish() ? 'en' : 'zh-CN',
      {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    for (const item of items.slice(0,state.limit)) {
      const row = div(list,'ns-tip-item');
      row.dataset.tipId = item.id;
      if (item.pinned) row.classList.add('is-pinned');
      if (state.editing?.id === item.id) {
        const editor = el(row,'textarea','ns-tip-editor');
        editor.rows = 3;
        editor.value = state.editing.text;
        editor.setAttribute('aria-label',tr('编辑灵感'));
        editor.addEventListener('input',()=>{ if (state.editing?.id === item.id) state.editing.text = editor.value; });
        const actions = div(row,'ns-tip-actions');
        const save = button(actions,tr('保存'),'check',async()=>{
          const editing = state.editing;
          if (!editing || editing.id !== item.id || !editing.text.trim()) return;
          await change(items => {
            if (!items.some(entry=>entry?.id === item.id)) throw Error(tr('灵感已变化，请重新编辑'));
            return items.map(entry => {
              if (entry?.id !== item.id) return entry;
              if (entry.text !== item.text) throw Error(tr('灵感已变化，请重新编辑'));
              return { ...entry, text:editing.text.trim(), updatedAt:Date.now() };
            });
          },()=>{ if (state.editing === editing) state.editing=null; });
        },'ns-tip-save');
        save.disabled = state.busy;
        button(actions,tr('取消'),'',()=>{ state.editing=null; refresh(); },'ns-tip-cancel').disabled = state.busy;
        continue;
      }
      div(row,'ns-tip-text',item.text);
      const footer = div(row,'ns-tip-footer');
      if (Number.isFinite(item.createdAt)) {
        const date = new Date(item.createdAt);
        if (!Number.isNaN(date.getTime())) {
          div(footer,'ns-tip-date',dateFormat.format(date));
        }
      }
      const actions = div(footer,'ns-tip-actions');
      tool(actions,'at-sign',tr('引用到助手'),()=>{
        if (v.activeProjectId !== project || v.closed) return;
        v.assistant.ask(excerpt(item.text,tr('灵感')));
      },'ns-tip-ask');
      tool(actions,'pencil',tr('编辑灵感'),()=>{
        if (state.editing && state.editing.id !== item.id) return;
        state.editing={id:item.id,text:item.text};
        refresh();
        pane.querySelector('.ns-tip-editor')?.focus();
      },'ns-tip-edit').disabled=state.busy || !!state.editing;
      tool(actions,'pin',tr(item.pinned ? '取消置顶' : '置顶灵感'),()=>change(items => items.map(entry =>
        entry?.id === item.id ? { ...entry, pinned:!entry.pinned } : entry
      )),'ns-tip-pin').disabled=state.busy;
      tool(actions,'trash-2',tr('删除灵感'),async()=>{
        const approved = await confirmAction(v.app,tr('删除灵感'),
          tr('确定删除这条灵感？') + '\n' + item.text, tr('删除灵感'));
        if (!approved) return;
        await change(items => {
          const current=items.find(entry=>entry?.id===item.id);
          if (!current || current.text!==item.text) throw Error(tr('灵感已变化，请重新编辑'));
          return items.filter(entry => entry?.id !== item.id);
        });
      },'ns-tip-delete').disabled=state.busy;
    }
    if (items.length > state.limit) {
      button(list,tr('加载更多'),'',()=>{ state.limit+=60; refresh(); },'ns-tip-more');
    }
  }
  render();
  return pane;
}

module.exports = { relatedTips, tipList, orderedTips, saveTips, submitsTip };
