'use strict';
const { renameBook } = require('./book-title');
const { tr, isEnglish } = require('./i18n');
const { div, span, button, tool, drag, act, dialog } = require('./ui');
const { trashNote,clearCardNote }=require('./note-removal');
const { saveCard } = require('./placement');
const { bindDrag } = require('./writing-drag');
const { clamp } = require('./core');
const { lanes, panelId } = require('./writing-layout');
const { widgetContent } = require('./widget-content');
const { editWidget } = require('./component-dialog');
const { pointWidget } = require('./assistant-context');
const { writingPanel, memoryPanel } = require('./writing-panels');
const { globalMemory } = require('./global-memory');
const { WritingNote } = require('./writing-note');

function panelMenu(space,rec) {
  const {item}=rec, description=space.describe(item);
  return dialog(space.v.app,description.title,(body,close)=>{
    const option=(label,glyph,handler,disabled=false)=>{
      const b=button(body,label,glyph,()=>{
        close(true);
        if (space.active && rec.box.isConnected) return handler();
      },'ns-option');
      b.disabled=disabled;
    };
    if (description.widget?.type==='notes') option(tr('保存到作品相关'),'file-plus',()=>saveCard(space,item));
    div(body,'ns-kicker',tr('放置位置'));
    for (const [lane,label] of Object.entries(lanes)) {
      option(tr(label), lane===item.lane?'check':lane==='float'?'panels-top-left':'panel-'+lane,
        ()=>space.move(item,lane),lane===item.lane);
    }
    if (item.lane!=='float') {
      const siblings=space.state.items.filter(i=>i.lane===item.lane);
      option(tr('上移'),'arrow-up',()=>space.reorder(item,-1),siblings[0]===item);
      option(tr('下移'),'arrow-down',()=>space.reorder(item,1),siblings.at(-1)===item);
    }
    if (item.kind==='note' && rec.note?.doc?.file && !space.v.chapters().some(c=>space.v.vaultRelOf(c.rel_path)===item.key)) {
      option(tr('删除笔记文件'),'trash-2',()=>trashNote(space.v,rec.note.doc.file));
    }
    if (description.widget?.type==='notes' && !description.widget.builtin) {
      option(tr('清理工作台卡片'),'trash-2',()=>space.v.review.layout('remove',{name:item.key},null,false,tr('本地操作')));
    }
    if (item.kind==='note' && item.preview) option(tr('保留当前笔记'),'pin-off',()=>space.stopFollow(item));
    option(tr('恢复默认尺寸'),'rotate-ccw',()=>{ delete item.height;delete item.frame;space.changed(); });
    if (description.widget?.global) option(tr('调整本书资料范围'),'sliders-horizontal',()=>editWidget(space.v,description.widget));
    else if (description.widget && !description.widget.builtin) option(tr('编辑组件'),'pencil',()=>editWidget(space.v,description.widget));
    option(tr('仅关闭写作面板'),'x',()=>space.remove(item));
  },'ns-panel-menu');
}

function bindSize(space,rec,handle) {
  const start=()=>({width:rec.box.offsetWidth,height:rec.box.offsetHeight,x:rec.box.offsetLeft,y:rec.box.offsetTop,
    original:{...rec.item}});
  const resize=(s,dx,dy)=>{
    const item=rec.item;
    if (item.lane==='float') {
      item.frame={x:s.x,y:s.y,width:clamp(s.width+dx,220,2400),height:clamp(s.height+dy,130,2000)};
      space.writer.fit();
    } else {
      item.height=clamp(Math.round(s.height+dy),120,2000);
      sizeCard(rec);
    }
  };
  drag(handle,start,resize,()=>space.save(),s=>{
    delete rec.item.height;delete rec.item.frame;
    Object.assign(rec.item,s.original);
    sizeCard(rec);
    space.writer.fit();
  });
  handle.onkeydown=act(e=>{
    const delta={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[e.key];
    if (!delta) return;
    e.preventDefault();e.stopPropagation();resize(start(),...delta);
    return space.save();
  });
}

function createCard(space,item) {
  const box=div(space.floats,'ns-flow-card');
  box.dataset.panelId=panelId(item);
  box.dataset.kind=item.kind;
  const head=div(box,'ns-flow-head');
  const rec={item,box,head};
  const grip=tool(head,'grip-vertical',tr('拖动面板 · 方向键移动，Home 浮动'),null,'ns-flow-grip');
  const toggle=()=>{
    if (rec.item.collapsed) delete rec.item.collapsed;
    else rec.item.collapsed=true;
    space.changed();
  };
  rec.toggle=button(head,'','',toggle,'ns-flow-title');
  rec.label=span(rec.toggle,'ns-label');
  if (item.kind==='chapters') tool(head,'pencil',tr('修改书名'),()=>renameBook(space.v,space.v.activeProject()));
  if (item.kind==='note') rec.pin=tool(head,'pin',tr('在此面板切换笔记'),
    ()=>space.toggleFollow(rec.item),'ns-pin-note');
  rec.ask=tool(head,'sparkles',tr('指定给助手'),()=>rec.point?.(),'ns-point-button');
  rec.ask.onmousedown=e=>e.preventDefault();
  rec.expand=tool(head,'maximize-2',tr('铺开写'),()=>space.expand(rec),'ns-flow-expand');
  if (item.kind==='widget') rec.trash=tool(head,'trash-2',tr('删除笔记'),()=>{
    const widget=space.describe(rec.item).widget;
    if (widget?.type==='notes') return clearCardNote(space.v,widget);
  },'ns-card-trash');
  tool(head,'ellipsis',tr('面板选项'),()=>panelMenu(space,rec));
  rec.close=tool(head,'x',tr('关闭面板'),()=>space.remove(rec.item));
  rec.body=div(box,'ns-flow-body');
  rec.handle=div(box,'ns-flow-size');
  rec.handle.tabIndex=0;rec.handle.setAttribute('role','separator');
  rec.handle.title=tr('拖动调整面板尺寸');
  rec.handle.setAttribute('aria-label',rec.handle.title);
  box.addEventListener('pointerdown',()=>{
    if (rec.item.lane==='float') box.style.zIndex=String(++space.depth);
  },true);
  bindDrag(space,rec,grip);bindSize(space,rec,rec.handle);
  return rec;
}

function sizeCard(rec) {
  const {item,box}=rec;
  const floating=item.lane==='float';
  box.classList.toggle('is-float',floating);
  box.classList.toggle('is-folded',!!item.collapsed);
  rec.body.hidden=rec.handle.hidden=!!item.collapsed;
  rec.toggle.setAttribute('aria-expanded',String(!item.collapsed));
  if (floating) return;
  for (const key of ['width','height','left','top','z-index']) box.style.removeProperty(key);
  if (Number.isFinite(item.height)) box.style.setProperty('--ns-panel-height',item.height+'px');
  else box.style.removeProperty('--ns-panel-height');
  box.classList.toggle('is-sized',Number.isFinite(item.height));
}

function renderCard(space,rec,reason,bodyAllowed=true) {
  const {item,box}=rec, writer=space.writer;
  const {title,widget}=space.describe(item);
  rec.title=title;rec.widget=widget;
  rec.label.textContent=title;
  if (rec.pin) {
    const label = item.follow ? tr('取消跟随并保留这篇笔记') : tr('在此面板切换笔记');
    rec.pin.setAttribute('aria-pressed',String(!!item.follow));
    rec.pin.title=label;
    rec.pin.setAttribute('aria-label',label);
  }
  rec.toggle.title=(item.collapsed?tr('展开'):tr('折叠'))+' · '+title+' · '+tr('点击折叠或展开，拖动可换栏或浮动');
  if (item.kind==='chapters') rec.toggle.title=tr('章节目录')+' · '+rec.toggle.title;
  rec.toggle.setAttribute('aria-label',rec.toggle.title);
  rec.close.title=tr('关闭 · ')+title;
  rec.close.setAttribute('aria-label',rec.close.title);
  rec.ask.hidden=!widget || item.kind==='data';
  if (rec.trash) {
    rec.trash.hidden=widget?.type!=='notes';
    rec.trash.title=tr('删除笔记')+' · '+title;
    rec.trash.setAttribute('aria-label',rec.trash.title);
  }
  const expandable = item.kind === 'globalMemory' || (item.kind === 'note'
    ? item.key !== writer.imm.file?.path : ['notes','library'].includes(widget?.type));
  rec.expand.hidden = !!item.collapsed || !expandable;
  rec.expand.title=(item.kind === 'globalMemory' ? tr('展开阅读') : tr('铺开写'))+' · '+title;
  rec.expand.setAttribute('aria-label',rec.expand.title);
  box.setAttribute('aria-label',title);
  box.dataset.widgetType=widget?.type || '';
  box.classList.toggle('is-related',!!widget?.global);
  sizeCard(rec);
  return bodyAllowed ? renderCardBody(space,rec,reason,widget) : true;
}

function renderCardBody(space,rec,reason,widget=rec.widget) {
  const {item,body,box}=rec, v=space.v, writer=space.writer;
  const title=rec.title;
  const sameFile=item.kind==='note' && item.key===writer.imm.file?.path;
  if (item.kind==='note') {
    if (!rec.note || rec.notePath!==item.key || rec.sameFile!==sameFile || (reason==='language' && !rec.note.saving && !rec.note.field)) {
      rec.notePath=item.key;
      rec.note?.dispose();
      rec.sameFile=sameFile;
      rec.note=new WritingNote(space,item,body);
    }
    return true;
  }
  if (item.kind === 'chapters' && rec.catalog && rec.language === isEnglish()) {
    if (reason === 'index' || reason === 'chapter') rec.catalog(reason);
    return true;
  }
  if (item.kind === 'globalMemory' && rec.global && rec.language === isEnglish()) {
    if (reason === 'index') rec.global.refresh();
    return true;
  }
  if (widget?.type==='library' && reason==='open' && body.querySelector('.ns-materials')) {
    body.querySelector('.ns-materials').refreshOpen?.();
    return true;
  }
  const scope = item.kind==='info' ? [writer.doc?.rel_path,writer.doc?.title,writer.doc?.chapter_no]
    : item.kind==='memory' ? [writer.doc?.rel_path,v.at]
    : widget && !['library','notes'].includes(widget.type) ? [v.at,widget.type==='rhythm' ? v.lastDoc?.rel_path : null]
    : [];
  const signature = JSON.stringify([isEnglish(), item.kind, widget, scope]);
  const note=body.querySelector('.ns-note');
  const stale=note && note.value!==(v.layout().notes?.[item.key] || '');
  const keyword=body.querySelector('.ns-motif-results') && (v.layout().queries?.[item.key] || '');
  const refreshMaterials=['materials','index'].includes(reason) && widget?.type==='library';
  const refreshIndex=reason==='index' && (item.kind==='memory' ||
    (widget && !['notes','library'].includes(widget.type)));
  if (rec.signature===signature && !stale && rec.keyword===keyword && !refreshMaterials && !refreshIndex) return true;
  // A note or a search field may contain an active selection or composition.
  // Retry the update after focus leaves the card instead of replacing it here.
  const active=v.doc.activeElement;
  if (body.contains(active) && active?.matches?.('input,textarea,select,[contenteditable="true"],.cm-content')) return false;
  const oldMotif=widget?.type==='motif' && body.querySelector('.ns-row .ns-field');
  const motifDraft=oldMotif && oldMotif.value.trim() !== (rec.keyword || '')
    ? {value:oldMotif.value, start:oldMotif.selectionStart, end:oldMotif.selectionEnd} : null;
  rec.catalog?.dispose?.(); rec.catalog=null;
  rec.global?.invalidate(); rec.global=null;
  rec.signature=signature;
  body.replaceChildren();
  body.className='ns-flow-body'+(widget?' ns-widget-content':'');
  box.classList.toggle('ns-flow-widget',!!widget);
  rec.point=null;
  if (item.kind==='widget' || item.kind==='data') {
    if (!widget) { div(body,'ns-detail',tr('组件已移除，可在组件列表中重新选择。'));return; }
    if (item.kind==='widget') rec.point=pointWidget(v.assistant,box,widget,body);
    rec.ask.title=tr('指定「')+title+tr('」给助手');
    widgetContent(v,widget,body,{
      open:path=>space.openFile(v.fileFor({rel_path:path})),
      preview:(file,edit)=>space.openFile(file,{preview:true,edit}),
      detach:file=>space.openFile(file,{lane:'float',pin:true}),
      memory:key=>memoryPanel(v,key),
    });
    if (motifDraft) {
      const input=body.querySelector('.ns-row .ns-field');
      if (input) {
        input.value=motifDraft.value;
        input.setSelectionRange?.(motifDraft.start,motifDraft.end);
      }
    }
  } else if (item.kind === 'globalMemory') {
    rec.language = isEnglish();
    body.classList.add('ns-global-memory');
    rec.global=globalMemory(writer, body);
  } else if (item.kind === 'chapters') {
    rec.language = isEnglish();
    rec.catalog = writingPanel(writer, item.kind, body);
  } else {
    writingPanel(writer,item.kind,body);
    if (item.kind==='info') writer.updateStats();
  }
  rec.keyword=body.querySelector('.ns-motif-results') && (v.layout().queries?.[item.key] || '');
  return true;
}

function destroyCard(rec) {
  rec.cancelDrag?.();
  rec.note?.dispose();
  rec.catalog?.dispose?.();
  rec.global?.invalidate();
  rec.box.remove();
}
module.exports = { createCard,renderCard,renderCardBody,destroyCard };
