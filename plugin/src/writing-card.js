'use strict';
const { tr, isEnglish } = require('./i18n');
const { div, span, button, tool, drag, act, dialog } = require('./ui');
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
    option(tr('恢复默认尺寸'),'rotate-ccw',()=>{ delete item.height;delete item.frame;space.changed(); });
    if (description.widget?.global) option(tr('调整本书资料范围'),'sliders-horizontal',()=>editWidget(space.v,description.widget));
    else if (description.widget && !description.widget.builtin) option(tr('编辑组件'),'pencil',()=>editWidget(space.v,description.widget));
    option(tr('从写作空间移除'),'x',()=>space.remove(item));
  },'ns-panel-menu');
}

function bindDrag(space,rec,grip) {
  let marker;
  function clearMarker() {
    marker?.classList.remove('ns-flow-before','ns-flow-append');marker=null;
  }
  drag(grip,e=>{
    const r=rec.box.getBoundingClientRect(), bounds=space.floats.getBoundingClientRect();
    return {x:e.clientX,y:e.clientY,r,bounds};
  },(s,dx,dy)=>{
    const x=s.x+dx,y=s.y+dy;
    clearMarker();
    rec.box.classList.add('is-moving');
    s.lane='float';s.before=null;
    for (const lane of ['left','right']) {
      const rail=space.rails[lane];
      const r=rail.box.getBoundingClientRect();
      if (rail.box.hidden || x<r.left || x>r.right || y<r.top || y>r.bottom) continue;
      s.lane=lane;
      const next=[...rail.list.children].find(box=>{
        const rect=box.getBoundingClientRect();
        return box!==rec.box && y<rect.top+rect.height/2;
      });
      s.before=next?.dataset.panelId || null;
      marker=next || rail.list;
      marker.classList.add(next?'ns-flow-before':'ns-flow-append');
      break;
    }
    if (s.lane==='float') {
      s.frame={x:s.r.left+dx-s.bounds.left,y:s.r.top+dy-s.bounds.top,
        width:s.r.width,height:rec.item.collapsed?rec.item.frame?.height || 320:s.r.height};
      marker=space.floats;
    }
    const preview=s.preview ||= div(space.root,'ns-flow-drag-preview',space.describe(rec.item).title);
    preview.textContent=tr(lanes[s.lane])+' · '+space.describe(rec.item).title;
    preview.style.transform='translate('+Math.round(x+10)+'px,'+Math.round(y+10)+'px)';
  },s=>{
    s.preview?.remove();clearMarker();rec.box.classList.remove('is-moving');
    space.move(rec.item,s.lane,s.before,s.lane==='float'?s.frame:null);
  });
  grip.onkeydown=act(e=>{
    const step={ArrowUp:-1,ArrowDown:1}[e.key];
    const lane={ArrowLeft:'left',ArrowRight:'right',Home:'float'}[e.key];
    if (!step && !lane) return;
    e.preventDefault();e.stopPropagation();
    if (lane) space.move(rec.item,lane);
    else space.reorder(rec.item,step);
    grip.focus();
  });
}

function bindSize(space,rec,handle) {
  const start=()=>({width:rec.box.offsetWidth,height:rec.box.offsetHeight,x:rec.box.offsetLeft,y:rec.box.offsetTop});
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
  drag(handle,start,resize,()=>space.save());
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
    rec.item.collapsed=!rec.item.collapsed;
    space.changed();
  };
  rec.toggle=button(head,'','',toggle,'ns-flow-title');
  rec.label=span(rec.toggle,'ns-label');
  rec.ask=tool(head,'sparkles',tr('指定给助手'),()=>rec.point?.(),'ns-point-button');
  rec.ask.onmousedown=e=>e.preventDefault();
  rec.expand=tool(head,'maximize-2',tr('铺开写'),()=>space.expand(rec),'ns-flow-expand');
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

function renderCard(space,rec,reason) {
  const {item,body,box}=rec, v=space.v, writer=space.writer;
  const {title,widget}=space.describe(item);
  rec.label.textContent=title;
  rec.toggle.title=(item.collapsed?tr('展开'):tr('折叠'))+' · '+title;
  rec.toggle.setAttribute('aria-label',rec.toggle.title);
  rec.close.title=tr('关闭 · ')+title;
  rec.close.setAttribute('aria-label',rec.close.title);
  rec.ask.hidden=!widget || item.kind==='data';
  const expandable = item.kind === 'globalMemory' || (item.kind === 'note'
    ? item.key !== writer.imm.file?.path : ['notes','library'].includes(widget?.type));
  rec.expand.hidden = !!item.collapsed || !expandable;
  rec.expand.title=(item.kind === 'globalMemory' ? tr('展开阅读') : tr('铺开写'))+' · '+title;
  rec.expand.setAttribute('aria-label',rec.expand.title);
  box.setAttribute('aria-label',title);
  box.dataset.widgetType=widget?.type || '';
  box.classList.toggle('is-related',!!widget?.global);
  sizeCard(rec);
  const sameFile=item.kind==='note' && item.key===writer.imm.file?.path;
  if (item.kind==='note') {
    if (!rec.note || rec.sameFile!==sameFile || (reason==='language' && !rec.note.saving && !rec.note.field)) {
      rec.note?.dispose();
      rec.sameFile=sameFile;
      rec.note=new WritingNote(space,item,body);
    }
    return;
  }
  const chapterScoped = item.kind !== 'globalMemory' && !['library','notes'].includes(widget?.type);
  const signature = JSON.stringify([isEnglish(), item.kind, widget, chapterScoped ? writer.doc?.rel_path : null, chapterScoped ? v.at : null]);
  const note=body.querySelector('.ns-note');
  const stale=note && note.value!==(v.layout().notes?.[item.key] || '');
  const keyword=body.querySelector('.ns-motif-results') && (v.layout().queries?.[item.key] || '');
  if (rec.signature===signature && !stale && rec.keyword===keyword &&
      (reason!=='index' || widget?.type==='notes' || body.contains(v.doc.activeElement))) return;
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
      memory:key=>memoryPanel(v,key),
    });
  } else if (item.kind === 'globalMemory') {
    body.classList.add('ns-global-memory');
    globalMemory(writer, body);
  } else writingPanel(writer,item.kind,body);
  rec.keyword=body.querySelector('.ns-motif-results') && (v.layout().queries?.[item.key] || '');
}

function destroyCard(rec) {
  rec.note?.dispose();
  rec.box.remove();
}
module.exports = { createCard,renderCard,destroyCard };
