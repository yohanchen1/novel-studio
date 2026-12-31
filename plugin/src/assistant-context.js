'use strict';
const { tr, componentLabel } = require('./i18n');
const { div, button, span, act } = require('./ui');
const { chapterName, nameOf } = require('./core');
const { validateFile, editorMatches } = require('./edits');
const { targetAt, editorTarget, chapterTarget, quoteTarget, widgetTarget, targetSource } = require('./targets');
const { definitions } = require('./layout');
const { librarySummary, widgetDocuments, libraryTitle, isLibraryDoc } = require('./materials');
const { rowsOf } = require('./memory');

const LIMIT = 60000;
function currentContext(a, t=a.target) {
  const v=a.v, w=v.writer;
  const doc=t?.path ? v.chapters().find(d=>d.rel_path===t.path) : w.doc || v.lastDoc;
  const at=t?.material ? v.at : t?.path || w.active || v.screen==='chapters' ? doc?.chapter_no : v.at;
  return {project:v.activeProject(),screen:w.active?'immersive':v.screen,chapter:doc,at:at??null,
    library:t?.widget?.type==='library' ? librarySummary(widgetDocuments(v.documents, t.widget)) : undefined,
    target:t,line:t?.from?.line!=null ? t.from.line+1 : null,selection:t?.text || '',
    refs:a.refs.slice(),readOnly:a.readOnly,carry:a.carry};
}
function wantsArrangement(ctx, request) {
  if (ctx.screen!=='immersive' || !ctx.project || ctx.target || ctx.readOnly || !request || request.trimStart().startsWith('/')) return false;
  // Existing panels can be added to a lane without creating a new workbench component.
  const text=request.replace(/\s+/g,' ').trim();
  if (/\b(?:do not|don't|never|avoid|create|design|build|new)\b|(?:不要|不用|无需|别|禁止|新建|新增|设计|创建)/i.test(text)) return false;
  const panel=/\b(?:panels?|chapters|chapter memory|story memory|references|writing assistant)\b/i;
  const place=/\b(?:left|right|floating|sidebar|above|below)\b/i;
  if (panel.test(text) && (/\b(?:arrange|rearrange|dock|float|stack)\b/i.test(text) ||
    (place.test(text) && /\b(?:move|put|place|open|show|add)\b/i.test(text)))) return true;
  const zh=text.replace(/\s+/g,'');
  return /(?:章节目录|章节信息|章节记忆|全局记忆|作品相关|写作助手|面板|组件)/.test(zh) &&
    (/(?:排列面板|组合面板|面板布局|停靠|悬浮)/.test(zh) ||
      (/(?:[左右](?:侧|边|栏)|浮窗|上方|下方)/.test(zh) && /(?:放|摆|排|移|打开|显示|添加|挪|叠)/.test(zh)));
}
function wantsComponent(ctx, request) {
  if (wantsArrangement(ctx,request)) return false;
  if (!ctx.project || ctx.target || ctx.readOnly || !request || request.trimStart().startsWith('/')) return false;
  if (/\b(?:do not|don't|never|avoid)\b/i.test(request)) return false;
  if (/\b(?:add|create|design|build)\b.{0,60}\b(?:component|card|widget|panel)\b/i.test(request)) {
    return ['desk','components','immersive'].includes(ctx.screen) || /workbench/i.test(request);
  }
  const text = request.replace(/\s+/g,'');
  if (!['desk','components','immersive'].includes(ctx.screen) && !/(工作台|组件中心)/.test(text)) return false;
  if (/(?:不要|不用|无需|别|禁止|取消|停止|不必|不想)(?:再|去)?(?:设计|增加|新增|添加|创建|新建|生成|做|加|建)/.test(text)) return false;
  return /(?:设计|增加|新增|添加|创建|新建|生成|做[一两]?个|加[一两]?个|建[一两]?个)[^。！？；]{0,32}(?:组件|卡片|资料卡|笔记卡|工作台卡)/.test(text);
}
function quickActions(a) {
  const {target:t,chapter,screen,readOnly,refs}=a.context();
  if (readOnly && (refs?.length || t)) return [
    [tr('解读'),tr('结合引用的内容，解释它在此处的含义。'),true],
    [tr('找依据'),tr('找出能支持或反驳这段话的原文，注明出处。'),true],
    [tr('查矛盾'),tr('对照前文，区分已知事实、角色认知与尚未证实的推测。'),true],
  ];
  if (t?.material) return [
    [t.mode==='insert'?tr('补充资料'):tr('整理设定'),tr('只在指定位置整理资料，保留专名、数字和未决事项，提交修改。')],
    [tr('对照正文'),tr('核对这份资料与正文的出入，给出原文出处。'),true],
    [tr('找关联'),tr('检索相关设定和大纲，列出相对路径及关联理由。'),true],
  ];
  if (t?.kind==='widget') {
    if (t.widget?.type==='library' && t.mode==='layout') return [
      [tr('调整范围'),tr('只修改这张资料卡的显示范围，保留卡片笔记。希望显示：')],
      [tr('梳理设定'),tr('从资料库列出设定、大纲与关联笔记，按目录总结，附资料路径。'),true],
      [tr('核对矛盾'),tr('对照本书资料与当前章节查找矛盾，标出双方的原文出处。'),true],
    ];
    if (t.mode!=='layout') return [
      [tr('整理'),tr('保留原意，把指定内容整理得更清楚，提交修改。')],
      [tr('补全'),tr('根据已知正文和记忆补全指定内容，提交修改。')],
      [tr('核对'),tr('逐条核对指定内容，标出缺乏原文证据的表述。'),true],
    ];
    return [[tr('解读数据'),tr('结合本书分析这个组件，指出值得留意的变化。'),true],
      [tr('调整布局'),tr('请调整指定组件的位置和尺寸，让它更便于阅读。')]];
  }
  if (t?.kind==='text' && t.mode==='replace') return [
    [tr('润色'),tr('保留原意和叙事语气，润色选段，提交修改。')],
    [tr('扩写'),tr('沿用人物视角，给选段补充必要的动作或感官细节，提交修改。')],
    [tr('精简'),tr('删去冗余，保留语气与节奏，提交精简后的选段。')],
    [tr('解读'),tr('解释选段的节奏、含义和在本章中的作用。'),true],
  ];
  if (!t && (screen==='desk' || screen==='components')) return [
    [tr('设计组件'),tr('结合本书的写作需要，提议新增一个有用的工作台组件。')],
    [tr('梳理线索'),tr('查阅前文和已有组件，整理尚未回收的线索并给出依据。'),true],
  ];
  if (chapter) return [
    [t?.mode==='insert'?tr('在此续写'):tr('续写'),tr('沿用叙事视角和人物语气，')+(t?.mode==='insert'?tr('在光标处插入一段后文。'):tr('在本章末尾续写一段，提交提案。'))],
    [tr('查矛盾'),tr('按本章时间点核对人物状态、关系与认知，逐条列出原文依据。'),true],
    [tr('梳理本章'),tr('概括本章事件、地点和人物动机，附原文证据。'),true],
    ...(!t && screen==='immersive' ? [
      [tr('排列面板'),tr('把章节目录和全局记忆依次放在左栏，作品相关放在右栏，保留我打开的笔记。')],
      [tr('设计组件'),tr('为当前写作空间设计一个有用的组件。')]] : []),
  ];
  return [[tr('构思故事'),tr('帮我构思一个有张力的故事开场。'),true],[tr('人物设计'),tr('帮我设计人物的欲望、弱点和关系。'),true]];
}
function reference(a,ref) {
  if (a.refs.some(r=>r.key===ref.key)) return;
  if (a.refs.length>=8 || a.refs.reduce((sum,r)=>sum+r.text.length,0)+ref.text.length>LIMIT) {
    throw Error(tr('一次最多引用 8 份、合计 6 万字。长章节可改用选区。'));
  }
  a.refs.push(ref); a.refreshContext();
}
async function addDoc(a,d) {
  const v=a.v, generation=a.generation, p=v.activeProject();
  const file=v.fileFor(d) || await v.resolveMaterial(d);
  if (!p || !file || !v.documents.some(x=>x.rel_path===d.rel_path) || !/\.md$/i.test(d.rel_path)) throw Error(tr('请选择本书的 Markdown 资料'));
  validateFile(v.vaultBase(),p,d,file);
  if (v.writer.imm?.file===file && v.writer.imm.dirty) await v.writer.flush();
  const text=await v.app.vault.read(file);
  if (generation!==a.generation || v.activeProjectId!==p.id || v.fileFor(d)!==file) throw Error(tr('作品或会话已切换'));
  editorMatches(v.app,file,text);
  reference(a,{key:'doc:'+d.rel_path,label:d.doc_type==='chapter'?chapterName(d):libraryTitle(d),text,path:d.rel_path,chapter:d.chapter_no});
}
function memoryRef(row) {
  const quote=row.source?.evidence_quote, path=row.source?.rel_path;
  return {key:JSON.stringify([row.title,row.chapter,row.text]),label:row.title,
    text:[row.title,row.chapter!=null?tr('第 ')+row.chapter+tr(' 章'):'',row.truth,row.text,quote?tr('原文「')+quote+'」':'',path].filter(Boolean).join('\n'),
    chapter:row.chapter};
}
function referenceItems(a) {
  const v=a.v, p=v.activeProject(),items=[];
  if (!p) return items;
  if (v.writer.editor && !v.writer.imm.reading && (!v.writer.imm.note || v.writer.editorDoc)) {
    for (const [title,id] of [[tr('指定选区或光标'),'selection'],[tr('指定当前段落'),'paragraph'],[tr('指定插入点'),'cursor']]) {
      items.push({title,glyph:'text-select',group:tr('正文位置'),run:()=>a.pin(editorTarget(v,id))});
    }
  }
  for (const d of v.documents.filter(d=>/\.md$/i.test(d.rel_path))) {
    const chapter=d.doc_type==='chapter';
    items.push({title:chapter?chapterName(d):isLibraryDoc(d)?libraryTitle(d):nameOf(d),detail:d.rel_path,group:chapter?tr('引用章节'):tr('引用资料'),
      glyph:chapter?'book-open':'file-text', run:()=>addDoc(a,d)});
  }
  for (const w of definitions(p,v.layout())) {
    items.push({title:componentLabel(w),glyph:'blocks',group:tr('指定组件'),run:()=>a.pin(widgetTarget(p,v.layout(),w.name))});
  }
  return items;
}
async function memoryItems(a) {
  const v=a.v, ctx=a.context();
  if (!ctx.project) return [];
  const snapshot=await v.memory(ctx.at), rows=rowsOf(snapshot);
  return Object.entries(rows).flatMap(([key,list])=>list.map(row=>({title:row.title,
    group:({states:tr('人物状态'),beliefs:tr('角色认知'),events:tr('事件'),relations:tr('关系')})[key],glyph:'brain',
    detail:(row.chapter==null?'':tr('第 ')+row.chapter+tr(' 章 · '))+row.text,
    run:()=>reference(a,memoryRef(row))})));
}

function tagPoint(a,node,label,fn) {
  node.dataset.nsPoint=label;
  a.points.set(node,fn);
}
function usePoint(a,target,options) {
  if (options?.ask) {
    if (a.busy || a.changing || a.pendingReply) throw Error(tr('请先停止或等待本轮结束'));
    a.recall();
    a.readOnly=true;
    a.refs=a.refs.filter(item=>!item.transient);
  }
  return a.pin(target,!!options?.edit);
}
function pointWidget(a,box,w,content=box) {
  const point=options=>{
    const field=content.querySelector('.ns-note:not([hidden])');
    return usePoint(a,widgetTarget(a.v.activeProject(),a.v.layout(),w.name,field?.selectionStart,field?.selectionEnd),options);
  };
  tagPoint(a,box,'组件 · '+w.name,point);
  box.dataset.nsWidget=w.name;
  return point;
}
function pointDoc(a,node,d) {
  const point=async options=>{
    if (d.doc_type==='chapter') {
      const {before}=await targetSource(a.v,{kind:'chapter',path:d.rel_path,projectId:a.v.activeProjectId});
      return usePoint(a,chapterTarget(a.v.activeProjectId,d,before),options);
    }
    else {
      a.pendingReply = null;
      if (a.busy || a.changing) throw Error(tr('请等本轮结束，再引用资料'));
      a.recall();
      await addDoc(a,d);
      if (options?.ask || options?.edit) return a.ask();
      a.open(false);
    }
  };
  point.chapter=d.chapter_no;
  tagPoint(a,node,d.doc_type==='chapter'?tr('指定章节'):tr('引用资料'),point);
  if (d.doc_type==='chapter') node.dataset.nsPath=d.rel_path;
  return point;
}
function pointReading(a,node,d,value,line) {
  const select=options=>{
    const raw=value.split(/\r?\n/)[line];
    let start=0,end=raw.length;
    if (options?.range) {
      const {range}=options;
      const offset=raw.indexOf(node.textContent);
      if (offset<0 || !node.contains(range.commonAncestorContainer)) throw Error(tr('位置已失效，请重新选择'));
      const prefix=range.cloneRange();
      prefix.selectNodeContents(node);
      prefix.setEnd(range.startContainer,range.startOffset);
      start=offset+prefix.toString().length;
      end=start+range.toString().length;
      if (raw.slice(start,end)!==range.toString()) throw Error(tr('位置已失效，请重新选择'));
    }
    return usePoint(a,targetAt(a.v.activeProjectId,d,value,{line,ch:start},{line,ch:end}),options);
  };
  select.chapter=d.chapter_no;
  tagPoint(a,node,tr('指定这段原文'),select);
}
function pointMemory(a,node,row) {
  const point=options=>{
    if (options?.ask || options?.edit) return a.ask({...memoryRef(row),transient:true});
    a.pendingReply=null;
    if (a.busy || a.changing) throw Error(tr('请先停止或等待本轮结束'));
    a.recall();
    reference(a,memoryRef(row));a.open(false);
  };
  point.chapter=row.chapter;
  tagPoint(a,node,tr('引用这条记忆'),point);
  return point;
}
async function pointQuote(a,row) {
  const p=a.v.activeProjectId;
  const {doc,before}=await targetSource(a.v,{kind:'chapter',projectId:p,path:row.source.rel_path});
  return a.pin(quoteTarget(p,doc,before,row.source.evidence_quote));
}
function beginPoint(a) {
  if (a.cancelPoint) { a.cancelPoint();return; }
  const v=a.v, doc=v.doc, w=v.writer, ctrl=new AbortController(), opts={capture:true,signal:ctrl.signal};
  const bar=div(doc.body,'ns-surface ns-point-guide');
  const hint=span(bar,'',tr('点击段落、章节、组件或记忆'));
  button(bar,tr('取消 · Esc'),'',()=>a.cancelPoint?.(),'ns-quiet');
  let current;
  const locate=e=>{
    const node=e.target.closest?.('[data-ns-point], .cm-line');
    if (node && (a.points.has(node) || (w.active && w.imm.surface.contains(node)))) return node;
    return null;
  };
  doc.body.classList.add('ns-pointing');
  a.panel?.classList.add('is-pointing');
  a.cancelPoint=(picked=false)=>{
    ctrl.abort(); current?.classList.remove('ns-point-active'); bar.remove();
    doc.body.classList.remove('ns-pointing');a.panel?.classList.remove('is-pointing');a.cancelPoint=null;
    if (!picked) a.pendingReply=null;
  };
  doc.addEventListener('pointermove',e=>{
    const node=locate(e);
    if (current===node) return;
    current?.classList.remove('ns-point-active');current=node;
    node?.classList.add('ns-point-active');
    hint.textContent=node ? node.dataset.nsPoint || tr('指定这一段') : tr('点击段落、章节、组件或记忆');
  },opts);
  const block=e=>{e.preventDefault();e.stopImmediatePropagation();};
  doc.addEventListener('pointerdown',e=>{ if (!bar.contains(e.target)) block(e); },opts);
  doc.addEventListener('click',act(e=>{
    if (bar.contains(e.target)) return;
    block(e);
    const node=locate(e), handler=node && a.points.get(node);
    if (!node) { a.cancelPoint();return; }
    if (a.pendingReply && handler && !node.dataset.nsWidget && !node.dataset.nsPath && !node.closest('.ns-reading-section')) {
      a.cancelPoint(); throw Error(tr('请选择可编辑的段落、章节、笔记或关键词'));
    }
    a.cancelPoint(true);
    if (handler) return handler();
    const cm=w.editor?.cm, pos=cm?.posAtCoords({x:e.clientX,y:e.clientY});
    if (pos==null) throw Error(tr('无法定位，请选中文字后按 Alt + K'));
    const line=cm.state.doc.lineAt(pos);
    const from={line:line.number-1,ch:0}, to={...from,ch:line.length};
    const target=w.imm.note?w.editorDoc:w.doc;
    if (!target) return a.ask({key:'excerpt:'+line.text,label:tr('笔记摘录'),text:line.text,transient:true});
    a.pin(targetAt(v.activeProjectId,target,w.editor.getValue(),from,to));
  }),opts);
}
async function locateTarget(a,t) {
  const v=a.v;
  if (t.projectId!==v.activeProjectId) throw Error(tr('作品已切换'));
  if (t.kind==='widget') {
    if (v.writer.space) return v.writer.space.openWidget(t);
    if (t.widget.type === 'library') {
      const filters = v.filters.materials ||= new Map();
      const state = filters.get(t.name) || { query:'', type:'', closed:new Set() };
      state.note = t.mode !== 'layout';
      filters.set(t.name, state);
    }
    v.go(t.widget.enabled?'desk':'components');
    const el=[...v.root.querySelectorAll('[data-ns-point]')].find(x=>x.dataset.nsPoint==='组件 · '+t.name);
    el?.scrollIntoView({block:'center'});el?.classList.add('ns-point-active');
    setTimeout(()=>el?.classList.remove('ns-point-active'),1200); return;
  }
  const {doc,file}=await targetSource(v,t);
  if (v.writer.space && file!==v.writer.imm.file && (t.material || v.writer.space.cards.has('note:'+file.path))) {
    return v.writer.space.openFile(file,{from:t.from,to:t.to});
  }
  if (t.material) {
    return v.openRelPath(doc.rel_path, t.from.line + 1, null, {from:t.from, to:t.to});
  }
  await v.writer.open(doc,t.from);
  if (t.from && v.writer.doc?.rel_path===t.path) {
    v.writer.editor.setSelection(t.from,t.to);
    v.writer.editor.scrollIntoView({from:t.from,to:t.to},true);
  }
}
module.exports = { wantsArrangement, wantsComponent, currentContext, quickActions, reference, addDoc, memoryRef, referenceItems, memoryItems,
  pointWidget, pointDoc, pointMemory, pointQuote, pointReading, beginPoint, locateTarget };
