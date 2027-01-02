'use strict';
const { noteTitle } = require('./material-actions');
const { tr, componentLabel } = require('./i18n');
const { div, el, span, tool, select, button, drag, notify } = require('./ui');
const { RELATED, definitions, widgetType } = require('./layout');
const { clamp } = require('./core');
const { loadSpace, layoutSnapshot, systemPanels, lanes, panelId, placePanel, railGeometry, fitFrame, isNotePath } = require('./writing-layout');
const { openPanels, widgetRows } = require('./writing-picker');
const { createCard, renderCard, renderCardBody, destroyCard } = require('./writing-card');

const refreshPriority = { change:0, layout:0, open:1, chapter:2, language:3, materials:4, index:5 };

class WritingSpace {
  constructor(writer) {
    this.writer=writer;
    writer.v.filters.writingMaterials = new Map();
    const {settings,activeProjectId}=writer.v;
    this.state=loadSpace(settings.writingSpaces[activeProjectId],settings.immersivePanels,settings.immersiveWidths);
    if (settings.writingSpaces[activeProjectId]) settings.writingSpaces[activeProjectId]=this.state;
    this.cards=new Map();
    this.dependencies={ chapter:new Set(), index:new Set(), materials:new Set(), floats:new Set(), notes:new Map() };
    this.deferred=new Map();
    this.lastNoteFile=null;
    this.rails={};
    this.priority='right';
    this.depth=1;
  }
  get root() { return this.writer.imm?.root; }
  get v() { return this.writer.v; }
  get active() { return this.writer.space===this && !this.v.closed; }
  get previous() { return this.state.previous; }
  save() {
    if (!this.active) return;
    this.v.settings.writingSpaces[this.v.activeProjectId]=this.state;
    return this.v.plugin.saveSettings();
  }
  changed() {
    this.refresh();
    this.save()?.catch(notify);
  }
  switchLayout(layout,persist=true) {
    if (!this.active) return;
    if ([...this.cards.values()].some(rec=>rec.note?.saving)) throw Error(tr('正在保存笔记，请稍后切换'));
    this.restore();
    const previous=layoutSnapshot(this.state);
    Object.assign(this.state,layoutSnapshot(layout));
    this.state.previous=previous;
    this.drawer=this.state.items.find(i=>i.lane!=='float' && !this.state[i.lane].hidden)?.lane || null;
    if (this.drawer) this.priority=this.drawer;
    if (this.writer.options.focus) {
      this.writer.options.focus=false;
      this.writer.render();
    }
    if (persist) this.changed();
    else this.refresh();
  }
  picker(lane='right',section='widgets') {
    this.restore();
    this.writer.closeMenu();
    return openPanels(this,lane,section);
  }
  expand(rec) {
    if (!this.active || this.wide || !rec.box.isConnected) return;
    if (rec.note?.doc?.file && !rec.note.doc.draft) return this.writer.openNote(rec.note);
    const layer=div(this.root,'ns-flow-stage'+(rec.item.kind==='widget'?' ns-flow-widget':''));
    const top=div(layer,'ns-flow-stage-top');
    const back=button(top,tr('返回布局'),'arrow-left',()=>this.restore(),'ns-quiet');
    back.title=tr('返回布局 · Esc');
    const title=this.describe(rec.item).title;
    span(top,'ns-flow-stage-name',title);
    span(top,'ns-detail','Esc');
    layer.setAttribute('role','region');
    layer.setAttribute('aria-label',(rec.item.kind === 'globalMemory' ? tr('展开阅读') : tr('铺开写'))+' · '+title);
    const {surface}=this.writer.imm;
    this.wide={rec,layer,surface,wasInert:surface.inert,scroll:rec.body.scrollTop};
    surface.inert=true;
    for (const node of this.root.children) if (node!==layer) node.inert=true;
    layer.appendChild(rec.body);
    const input=rec.body.querySelector('textarea:not([hidden]),.ns-live-note:not([hidden])');
    (input || back).focus({preventScroll:true});
  }
  restore() {
    const info=this.wide;
    if (!info) return;
    const {rec,layer,surface,wasInert,scroll}=info;
    this.wide=null;
    rec.box.insertBefore(rec.body,rec.handle);
    layer.remove();
    surface.inert=wasInert;
    for (const node of this.root.children) node.inert=false;
    rec.body.scrollTop=scroll;
    if (rec.box.isConnected) rec.expand.focus({preventScroll:true});
  }
  describe(item) {
    const {kind,key}=item;
    if (kind==='data') {
      const [title,glyph]=widgetType(key);
      return {...item,title,glyph,detail:tr('本书数据'),widget:{name:title,type:key,builtin:true}};
    }
    if (kind==='widget') {
      const w=definitions(this.v.activeProject(),this.v.layout()).find(x=>x.name===key);
      const [detail,glyph]=widgetType(w?.type);
      return {...item,title:componentLabel(w) || key,glyph,detail,widget:w};
    }
    if (kind==='note') return {...item,title:noteTitle(this.v,key,key.split('/').pop().slice(0,-3)),glyph:'file-text',detail:key};
    const [title,glyph,detail]=systemPanels[kind];
    return {...item,title:kind==='chapters' ? this.v.activeProject()?.name || tr(title) : tr(title),glyph,detail:tr(detail)};
  }
  mount() {
    this.restore();
    const root=this.root;
    for (const lane of ['left','right']) {
      if (!this.rails[lane]) this.rails[lane]=this.rail(lane);
      root.appendChild(this.rails[lane].box);
    }
    if (!this.floats) this.floats=div(root,'ns-flow-floats');
    else root.appendChild(this.floats);
    this.refresh('layout');
  }
  rail(lane) {
    const left=lane==='left', label=left?tr('左栏'):tr('右栏');
    const box=div(this.root,'ns-ni-'+lane+' ns-flow-rail');
    const head=div(box,'ns-flow-rail-head');
    const name=span(head,'ns-flow-rail-title',left?tr('写作导航'):tr('写作空间'));
    if (!left) {
      this.quick=select(head,tr('在写作页打开组件'),[['',tr('打开组件')]],'',id=>{
        this.quick.value='';
        const row=this.quickRows?.find(r=>panelId(r)===id);
        if (row) this.open({kind:row.kind,key:row.key},'right');
      });
      this.quick.classList.add('ns-rail-quick');
    }
    tool(head,'plus',tr('在')+label+tr('添加组件或笔记'),()=>this.picker(lane));
    tool(head,'panel-'+lane+'-close',tr('收起')+label,()=>this.toggle(lane),'ns-rail-close');
    const list=div(box,'ns-flow-stack');
    const splitter=div(box,'ns-splitter');
    splitter.setAttribute('role','separator');
    splitter.setAttribute('aria-orientation','vertical');
    splitter.setAttribute('aria-label',tr('调整')+label+tr('宽度'));
    splitter.tabIndex=0;
    const resize=(width,dx)=>{
      this.state[lane].width=clamp(Math.round(width+(left?dx:-dx)),228,840);
      this.priority=lane;
      this.writer.fit();
    };
    drag(splitter,()=>({width:box.offsetWidth, prior:this.state[lane].width, priority:this.priority}),
      (start,dx)=>resize(start.width,dx),()=>this.save(),start=>{
        this.state[lane].width=start.prior;
        this.priority=start.priority;
        this.writer.fit();
      });
    splitter.onkeydown=e=>{
      if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();e.stopPropagation();
      resize(box.offsetWidth,e.key==='ArrowLeft'?-16:16);
      this.save()?.catch(notify);
    };
    return {box,name,list};
  }
  refresh(reason='change', changes={}) {
    if (['chapter','index','materials'].includes(reason)) return this.refreshData(reason,changes);
    if (reason === 'language') {
      this.restore();
      for (const side of ['left','right']) {
        const old = this.rails[side];
        if (!old) continue;
        const next = this.rail(side);
        next.list.append(...old.list.children);
        old.box.replaceWith(next.box);
        this.rails[side] = next;
      }
      this.quickSignature = null;
    }
    if (!this.active || !this.floats) return;
    const ids=new Set(this.state.items.map(panelId));
    for (const [id,rec] of this.cards) {
      if (ids.has(id)) continue;
      if (this.wide?.rec===rec) this.restore();
      this.deferred.delete(rec);
      destroyCard(rec);this.cards.delete(id);
    }
    const counts={left:0,right:0,float:0};
    for (const item of this.state.items) {
      const id=panelId(item);
      let rec=this.cards.get(id);
      if (!rec) {
        rec=createCard(this,item);this.cards.set(id,rec);
        rec.body.addEventListener('focusout',e=>{
          if (!rec.body.contains(e.relatedTarget)) queueMicrotask(()=>this.flushCard(rec));
        });
      }
      rec.item=item;
      const target=item.lane==='float'?this.floats:this.rails[item.lane].list;
      const next=target.children[counts[item.lane]++];
      if (next!==rec.box) target.insertBefore(rec.box,next || null);
      try { renderCard(this,rec,reason,false); }
      catch (e) { rec.body.textContent=tr('无法显示面板。')+e.message; }
    }
    this.indexDependencies();
    // Geometry determines whether a rail is visible. Calculate it before
    // mounting panel bodies so closed rails never start background queries.
    this.refreshingLayout=true;
    try { this.writer.fit(); }
    finally { this.refreshingLayout=false; }
    const noteFile=this.currentNoteFile();
    const noteChanged=noteFile!==this.lastNoteFile;
    this.lastNoteFile=noteFile;
    for (const rec of this.cards.values()) {
      if (this.visible(rec)) this.updateCard(rec,reason);
      else this.deferCard(rec,reason);
      if (noteChanged && rec.widget?.type==='library') {
        if (this.visible(rec)) this.updateCard(rec,'open');
        else this.deferCard(rec,'open');
      }
    }
    for (const side of ['left','right']) {
      const {name,list}=this.rails[side];
      name.textContent=tr(lanes[side]);
      name.title=name.textContent+' · '+counts[side];
      list.classList.toggle('has-other-panels', this.state.items.some(item => item.lane === side && item.kind !== 'chapters'));
      list.style.setProperty('--ns-chapter-count',String(this.v.chapters().length));
    }
    for (const rec of this.cards.values()) rec.body.querySelector('.ns-materials')?.refreshOpen?.();
    this.quickRows=widgetRows(this.v).filter(r=>r.kind!=='template');
    const options=this.quickRows.map(r=>[panelId(r),(ids.has(panelId(r))?'✓ ':'')+r.title]);
    const signature=JSON.stringify(options);
    if (this.quickSignature!==signature) {
      this.quickSignature=signature;
      this.quick.replaceChildren();
      el(this.quick,'option','',tr('打开组件')).value='';
      for (const [id,title] of options) el(this.quick,'option','',title).value=id;
      this.quick.value='';
    }
    this.writer.updateStats();
  }
  currentNoteFile() { return this.writer.imm?.file?.path || null; }
  indexDependencies() {
    const deps=this.dependencies={ chapter:new Set(), index:new Set(), materials:new Set(), floats:new Set(), notes:new Map() };
    for (const rec of this.cards.values()) {
      const {kind,key}=rec.item, type=rec.widget?.type;
      if (rec.item.lane==='float') deps.floats.add(rec);
      if (kind==='note') { deps.notes.set(key,rec);continue; }
      if (type==='library') { deps.materials.add(rec);continue; }
      if (kind==='chapters' || kind==='info' || kind==='memory' ||
          (type && type!=='notes')) deps.chapter.add(rec);
      if (deps.chapter.has(rec) || kind==='globalMemory') deps.index.add(rec);
    }
  }
  visible(rec) {
    if (rec.item.collapsed) return false;
    if (this.wide?.rec===rec) return true;
    return rec.item.lane==='float' ? !this.floats?.hidden : !!this.geometry?.[rec.item.lane];
  }
  deferCard(rec,reason) {
    const prior=this.deferred.get(rec);
    if (!prior || (refreshPriority[reason] ?? 0) > (refreshPriority[prior] ?? 0)) this.deferred.set(rec,reason);
    if (reason==='index') rec.global?.invalidate();
    // Removing read-only result containers also prevents pending requests
    // from painting old results while the panel is hidden.
    if ((reason==='chapter' || reason==='index') && !this.visible(rec)) {
      const results=rec.body.querySelectorAll('.ns-memory-snapshot,.ns-memory-items,.ns-motif-results');
      if (results.length) {
        for (const node of results) node.remove();
        rec.signature=null;
      }
    }
  }
  updateCard(rec,reason) {
    const pending=this.deferred.get(rec);
    if (pending && (refreshPriority[pending] ?? 0) > (refreshPriority[reason] ?? 0)) reason=pending;
    try {
      if (!renderCardBody(this,rec,reason)) { this.deferCard(rec,reason);return; }
      this.deferred.delete(rec);
    } catch (e) {
      this.deferred.delete(rec);
      rec.body.textContent=tr('无法显示面板。')+e.message;
    }
  }
  flushCard(rec) {
    if (!this.active || !this.deferred.has(rec) || !this.visible(rec) || !rec.box.isConnected) return;
    this.updateCard(rec,this.deferred.get(rec));
  }
  refreshData(reason,changes={}) {
    if (!this.active || !this.floats) return;
    const deps=this.dependencies;
    const targets=new Set(deps[reason] || []);
    if (reason==='index' && changes.materials) for (const rec of deps.materials) targets.add(rec);
    for (const rec of targets) {
      if (this.visible(rec)) this.updateCard(rec,reason);
      else this.deferCard(rec,reason);
    }
    if (reason==='chapter') {
      const file=this.currentNoteFile();
      if (file!==this.lastNoteFile) {
        for (const path of [this.lastNoteFile,file]) {
          const rec=deps.notes.get(path);
          if (rec) {
            renderCard(this,rec,'chapter',false);
            if (this.visible(rec)) this.updateCard(rec,'chapter');
            else this.deferCard(rec,'chapter');
          }
        }
        for (const rec of deps.materials) {
          if (this.visible(rec)) this.updateCard(rec,'open');
          else this.deferCard(rec,'open');
        }
        this.lastNoteFile=file;
      }
    }
  }
  fit(width, height, dock, focus) {
    const g=this.geometry=railGeometry(this.state,width,dock,this.priority,this.drawer,focus);
    if (!g.overlay && !focus) this.drawer=null;
    const root=this.root;
    root.style.setProperty('--ns-flow-dock',dock+'px');
    root.classList.toggle('has-drawer',!!g.overlay);
    for (const lane of ['left','right']) {
      const rail=this.rails[lane];
      if (!rail) continue;
      rail.box.hidden=!g[lane];
      rail.box.style.width=g[lane]+'px';
      rail.box.classList.toggle('is-overlay',g.overlay===lane);
      const toggle=root.querySelector('.ns-rail-toggle-'+lane);
      toggle?.setAttribute('aria-pressed',String(!!g[lane]));
    }
    if (this.floats) {
      this.floats.hidden=focus;
      let index=0;
      for (const rec of this.dependencies.floats) {
        const frame=fitFrame(rec.item,width-dock,height,index++);
        Object.assign(rec.box.style,{left:frame.x+'px',top:frame.y+'px',width:frame.width+'px',height:frame.height+'px'});
      }
    }
    if (!this.refreshingLayout) {
      for (const rec of [...this.deferred.keys()]) this.flushCard(rec);
    }
    return {left:g.overlay==='left'?0:g.left,right:dock+(g.overlay==='right'?0:g.right)};
  }
  hideDrawer() {
    if (!this.drawer) return;
    this.drawer=null; this.writer.fit();
  }
  show(lane) {
    if (this.writer.options.focus) {
      this.writer.options.focus=false;
      this.writer.render();
    }
    if (lane!=='float') {
      this.state[lane].hidden=false;
      this.priority=this.drawer=lane;
    } else this.drawer=null;
  }
  toggle(lane) {
    if (!this.state.items.some(i=>i.lane===lane)) return this.picker(lane);
    if (this.geometry?.[lane]) {
      this.state[lane].hidden=true;
      this.drawer=null;
    } else this.show(lane);
    this.writer.fit();
    return this.save();
  }

  openRelated() {
    const rec=this.open({kind:'widget',key:RELATED},'right');
    rec?.body.querySelector('.ns-library-tab')?.click();
    return rec;
  }
  open(value,lane='right') {
    if (!this.active) return;
    this.restore();
    let item=this.state.items.find(i=>panelId(i)===panelId(value));
    if (!item) {
      const siblings=this.state.items.filter(i=>i.lane===lane);
      const top=siblings.findIndex(i=>i.kind==='widget' && i.key===RELATED);
      const before=lane==='right' && value.kind==='widget' && value.key===RELATED ? siblings[0]
        : lane==='right' && top>=0 ? siblings[top+1] : null;
      item=placePanel(this.state,value,lane,before && panelId(before));
    }
    delete item.collapsed;
    this.show(item.lane);
    this.changed();
    const rec=this.cards.get(panelId(item));
    if (item.lane==='float') rec.box.style.zIndex=String(++this.depth);
    else rec.box.scrollIntoView({block:'nearest',inline:'nearest'});
    return rec;
  }
  stopFollow(item) {
    delete item.preview;
    delete item.follow;
    this.changed();
  }
  toggleFollow(item) {
    if (item.follow) return this.stopFollow(item);
    for (const current of this.state.items) {
      delete current.preview;
      delete current.follow;
    }
    item.preview=true;
    item.follow=true;
    this.changed();
  }
  openFile(file,location={}) {
    if (!this.active || !isNotePath(file?.path)) throw Error(tr('请选择知识库里的 Markdown 文件'));
    if (file.path===this.writer.imm.file.path) {
      this.restore();
      const editor=this.writer.editor;
      if (location.from && location.to) {
        editor.setSelection(location.from,location.to);
        editor.scrollIntoView({from:location.from,to:location.to},true);
        editor.focus();
        return;
      }
      const found=location.quote ? editor.getValue().indexOf(location.quote) : -1;
      this.writer.position(found<0 ? {line:Math.max(0,(location.line || 1)-1),ch:0} : editor.offsetToPos(found));
      editor.focus();
      return;
    }
    const value={kind:'note',key:file.path};
    if (location.preview && !this.state.items.some(i=>panelId(i)===panelId(value))) {
      const previous=this.state.items.find(i=>i.preview);
      if (previous) {
        if (this.cards.get(panelId(previous))?.note?.saving) throw Error(tr('正在保存笔记，请稍后切换'));
        this.restore();
        const id=panelId(previous);
        const rec=this.cards.get(id);
        previous.key=file.path;
        if (rec) {
          this.cards.delete(id);
          rec.box.dataset.panelId=panelId(previous);
          this.cards.set(panelId(previous),rec);
        }
      } else value.preview=true;
    }
    const rec=this.open(value,location.lane || 'right');
    if (location.pin && (rec.item.preview || rec.item.lane!=='float')) this.move(rec.item,'float');
    rec.note?.reveal(location);
    this.highlight(rec);
    return rec;
  }
  openWidget(target) {
    if (!this.describe({kind:'widget',key:target.name}).widget) throw Error(tr('组件已移除'));
    const rec=this.open({kind:'widget',key:target.name});
    if (target.widget?.type==='library') {
      rec.body.querySelector(target.mode==='layout'?'.ns-library-tab':'.ns-library-notes')?.click();
      if (target.mode!=='layout') rec.body.querySelector('.ns-related-long-tab')?.click();
    }
    const input=rec.body.querySelector('.ns-note:not([hidden])');
    if (input && target.from && target.to) {
      const offset=pos=>input.value.split('\n').slice(0,pos.line).reduce((sum,line)=>sum+line.length+1,0)+pos.ch;
      input.focus();input.setSelectionRange(offset(target.from),offset(target.to));
    }
    this.highlight(rec);
  }
  highlight(rec) {
    rec.box.classList.add('ns-point-active');
    clearTimeout(rec.highlightTimer);
    rec.highlightTimer=setTimeout(()=>rec.box.classList.remove('ns-point-active'),1300);
  }
  remove(item) {
    if (!this.active || !item) return;
    if (this.cards.get(panelId(item))?.note?.saving) throw Error(tr('正在保存笔记，请稍后关闭'));
    this.state.items=this.state.items.filter(row=>panelId(row)!==panelId(item));
    this.refresh();
    return this.save();
  }
  move(item,lane,before=null,frame=null) {
    if (!this.active) return;
    if (frame) item={...item,frame};
    if (item.preview && !item.follow) item={...item,preview:false};
    const placed=placePanel(this.state,item,lane,before);
    this.show(lane);this.changed();
    const rec=this.cards.get(panelId(placed));
    if (lane==='float') rec.box.style.zIndex=String(++this.depth);
    else rec.box.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  reorder(item,offset) {
    const siblings=this.state.items.filter(i=>i.lane===item.lane);
    const index=siblings.findIndex(i=>panelId(i)===panelId(item));
    if (!siblings[index+offset]) return;
    const next=siblings[index+(offset>0?2:-1)];
    this.move(item,item.lane,next?panelId(next):null);
  }
  fileChanged(file) {
    this.cards.get('note:'+file.path)?.note?.changed();
  }
  recordFor(node) {
    if (this.wide?.layer.contains(node)) return this.wide.rec;
    const box=node.closest?.('.ns-flow-card');
    return box && this.cards.get(box.dataset.panelId);
  }
  dispose() {
    this.restore();
    for (const rec of this.cards.values()) destroyCard(rec);
    this.cards.clear();
    this.deferred.clear();
  }
}
module.exports = { WritingSpace };
