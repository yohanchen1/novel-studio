'use strict';
const { tr } = require('./i18n');
const { clamp } = require('./core');
const { div,button } = require('./ui');
const { digest } = require('./edits');
const { editorTarget } = require('./targets');

const AREA = '.ns-flow-body,.ns-space-markdown,.ns-reading-section,[data-ns-point],.ns-widget-content';

function excerpt(text,label,chapter) {
  return {key:'excerpt:'+digest(text),label:label || tr('选中文字'),text,chapter,transient:true};
}

function editorAction(a,editor,doc,ask) {
  const target=editorTarget(a.v,ask && !editor.somethingSelected?.()?'paragraph':'selection',editor,doc);
  if (!ask) return a.pin(target,true);
  return a.ask(target.text.trim()?excerpt(target.text,target.label,doc.chapter_no):null);
}

function nativeEditor(v,node) {
  const view=v.app.workspace.activeLeaf?.view, doc=v.editorDocument(view?.file);
  return doc && view.editor?.hasFocus() && view.getMode?.()!=='preview' && view.containerEl?.contains(node)
    ? {editor:view.editor,doc} : null;
}

function owns(v,node) {
  return v.writer.active ? v.writer.imm.root.contains(node) : v.root.contains(node);
}

// Never fall back to an old CodeMirror selection when focus is in a companion panel.
function selected(a) {
  const v=a.v,w=v.writer,focus=v.doc.activeElement;
  if (a.panel?.contains(focus)) return null;
  if (w.active && !w.imm.reading && w.editor?.hasFocus() && w.editor.somethingSelected?.()) {
    const cm=w.editor.cm;
    return {editor:w.editor,doc:w.imm.note?w.editorDoc:w.doc,rect:()=>cm?.coordsAtPos?.(cm.state.selection.main.head)};
  }
  const live=focus?.closest?.('.ns-live-note');
  if (live && owns(v,live)) {
    const view=live.liveView, range=view.state.selection.main;
    if (range.empty) return null;
    const text=view.state.doc.sliceString(range.from,range.to);
    return text.trim()?{node:live,text,rect:()=>view.coordsAtPos(view.state.selection.main.to)}:null;
  }
  if (focus?.matches?.('textarea.ns-note, textarea.ns-space-source') && owns(v,focus)) {
    if (focus.selectionStart===focus.selectionEnd) return null;
    const text=focus.value.slice(focus.selectionStart,focus.selectionEnd);
    return text.trim()?{node:focus,text,rect:()=>focus.getBoundingClientRect()}:null;
  }
  const selection=v.doc.getSelection?.();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range=selection.getRangeAt(0),container=range.commonAncestorContainer;
  const node=container.nodeType===1?container:container.parentElement;
  if (!node?.closest(AREA) || !owns(v,node) || node.closest('.ns-select-action,input,button,textarea')) return null;
  const text=selection.toString();
  return text.trim()?{node,text,range,rect:()=>range.getBoundingClientRect()}:null;
}

function actions(a,source) {
  const v=a.v,w=v.writer;
  if (source.editor && !source.doc) {
    const text=source.editor.getSelection?.() || '';
    return {ask:()=>a.ask(text.trim()?excerpt(text,tr('笔记摘录')):null),edit:null};
  }
  if (source.editor) return {
    ask:()=>editorAction(a,source.editor,source.doc,true),
    edit:()=>editorAction(a,source.editor,source.doc,false)
  };
  const {node,text,range}=source;
  const card=node && w.space?.recordFor(node);
  const point=node?.closest?.('[data-ns-point]');
  const handler=point && a.points.get(point);
  const note=card?.note;
  const doc=note?.doc?.file && v.editorDocument(note.doc.file);
  const label=note && !doc ? tr('笔记摘录') : card ? w.space.describe(card.item).title : tr('选中文字');
  const ask=()=>{
    if (text) return a.ask(excerpt(text,label,doc?.chapter_no ?? handler?.chapter));
    if (handler) return handler({ask:true});
    if (card?.point) return card.point({ask:true});
    return a.ask();
  };
  if (note && (note.field || text)) {
    return {ask,edit:doc && !note.doc.draft?()=>note.point(true):null};
  }
  if (handler && (!text || point.dataset.nsWidget || point.closest('.ns-reading-section'))) {
    return {ask,edit:()=>handler({edit:true,range})};
  }
  if (card?.point && (!text || node.matches('textarea.ns-note'))) return {ask,edit:()=>card.point({edit:true})};
  return {ask};
}

function invoke(a,node,ask=false) {
  const v=a.v,w=v.writer;
  if (a.busy || a.changing || a.panel?.contains(node)) return a.open(false);
  a.cancelPoint?.();
  let source=selected(a);
  if (!source && w.active && !w.imm.reading && w.editor?.hasFocus()) source={editor:w.editor,doc:w.imm.note?w.editorDoc:w.doc};
  if (!source) {
    if ((!node || node===v.doc.body || node===v.doc.documentElement) && a.lastPoint?.isConnected) node=a.lastPoint;
    if (node && owns(v,node)) source={node};
  }
  if (source?.node?.closest?.('.ns-search,input[type="search"]')) source=null;
  if (!source || (source.node && !source.text && !source.node.closest('[data-ns-point],.ns-flow-card,.ns-flow-stage'))) {
    return ask ? a.ask() : a.open(false);
  }
  const options=actions(a,source);
  return (ask || !options.edit ? options.ask : options.edit)();
}

function shortcut(a,e) {
  const v=a.v;
  if (!v.writer.active && !v.root.contains(e.target) && !a.panel?.contains(e.target)) {
    const native=nativeEditor(v,e.target);
    if (!native) return;
    e.preventDefault();e.stopPropagation();
    return editorAction(a,native.editor,native.doc,!!e.shiftKey);
  }
  e.preventDefault();e.stopPropagation();
  return invoke(a,e.target,!!e.shiftKey);
}

function selectionHint(a) {
  const v=a.v;
  a.hint?.remove();a.hint=null;
  if (v.closed || a.busy || a.changing || a.cancelPoint || v.doc.querySelector('.modal-container')) return;
  const source=selected(a);
  if (!source) return;
  const rect=source.rect(),win=v.doc.defaultView;
  if (!rect || rect.bottom<10 || rect.top>win.innerHeight-10) return;
  const options=actions(a,source);
  const bar=a.hint=div(v.doc.body,'ns-surface ns-select-action');
  const add=(text,glyph,action,shortcut,cls)=>{
    const b=button(bar,text,glyph,()=>{
      if (!bar.isConnected || v.closed) return;
      const live=selected(a);
      if (!live || live.node!==source.node || live.text!==source.text || live.editor!==source.editor) {
        bar.remove();return;
      }
      return action();
    },cls);
    b.onmousedown=e=>e.preventDefault();
    b.title=text+' · '+shortcut;
  };
  add(tr('问 AI'),'sparkles',options.ask,'Alt + Shift + K','ns-ask-selection');
  if (options.edit) add(tr('指定修改'),'pen-line',options.edit,'Alt + K','ns-edit-selection');
  const height=bar.offsetHeight;
  const top=rect.top<height+58?rect.bottom+6:rect.top-height-6;
  bar.style.top=clamp(top,6,win.innerHeight-height-6)+'px';
  bar.style.left=clamp(rect.left-12,6,win.innerWidth-bar.offsetWidth-6)+'px';
}

module.exports={ excerpt,editorAction,invoke,shortcut,selectionHint };
