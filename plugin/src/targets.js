'use strict';
const { tr, componentLabel,lineLabel } = require('./i18n');
const crypto = require('crypto');
const { chapterName, bodyText } = require('./core');
const { digest, editorMatches, validateFile, spliceEdit } = require('./edits');
const { definitions, widgetType } = require('./layout');
const { isLibraryDoc, libraryTitle } = require('./materials');

const normal = text => text.replace(/\r\n/g,'\n');
const widgetKey = (type, note) => type === 'notes' || (type === 'library' && note) ? 'notes' : type === 'motif' ? 'queries' : null;
function position(lines, pos) {
  const line = lines[pos?.line];
  if (!Number.isInteger(pos?.line) || !Number.isInteger(pos?.ch) || line == null ||
      pos.ch < 0 || pos.ch > line.length || /[\uDC00-\uDFFF]/.test(line[pos.ch] || '')) throw Error(tr('位置已失效，请重新选择'));
  return lines.slice(0,pos.line).reduce((n,line)=>n+line.length+1,0) + pos.ch;
}
function textPosition(text, offset) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) throw Error(tr('文字位置无效'));
  const parts = text.slice(0,offset).split('\n');
  return {line:parts.length-1,ch:parts.at(-1).length};
}
function targetAt(projectId, doc, value, from, to = from) {
  const text = normal(value), lines = text.split('\n');
  const start = position(lines,from), end = position(lines,to);
  if (start > end) throw Error(tr('选区位置无效'));
  const mode = start === end ? 'insert' : 'replace';
  const material = isLibraryDoc(doc) ? doc.doc_type : undefined;
  const range = lineLabel(from.line+1,to.line+1);
  return { id:crypto.randomUUID(), kind:'text', projectId, mode, path:doc.rel_path, material,
    label:(material ? libraryTitle(doc)+' · ' : '')+range + (mode === 'insert' ? tr(' · 光标') : tr(' · 选区')),
    title:material ? libraryTitle(doc) : chapterName(doc),
    version:digest(text), from:{...from}, to:{...to}, text:text.slice(start,end),
    before:text.slice(Math.max(0,start-120),start), after:text.slice(end,end+120) };
}
function editorTarget(v, mode = 'selection', editor = v.writer.editor, doc = v.writer.imm?.note ? v.writer.editorDoc : v.writer.doc) {
  if (!editor || !doc || (editor === v.writer.editor && (v.writer.imm.reading || v.writer.imm.leaf.view.file !== v.writer.imm.file))) {
    throw Error(tr('请先在正文编辑器中选择文字'));
  }
  const cursor = editor.getCursor();
  const line = cursor.line;
  if (mode === 'paragraph') {
    return targetAt(v.activeProjectId,doc,editor.getValue(),{line,ch:0},{line,ch:editor.getLine(line).length});
  }
  if (mode === 'cursor') return targetAt(v.activeProjectId,doc,editor.getValue(),cursor);
  if (editor.listSelections?.().length > 1) throw Error(tr('一次请指定一个连续选区'));
  return targetAt(v.activeProjectId,doc,editor.getValue(),editor.getCursor('from'),editor.getCursor('to'));
}
function chapterTarget(projectId, doc, before) {
  const text = bodyText(before);
  if (text.length>60000) throw Error(tr('该章超过 6 万字，请指定部分正文'));
  return {id:crypto.randomUUID(),kind:'chapter',projectId,path:doc.rel_path,version:digest(before),text,
    mode:'chapter',label:chapterName(doc)+tr(' · 全章')};
}
function quoteTarget(projectId,doc,before,quote) {
  const text=normal(before), needle=normal(quote);
  const offset=text.indexOf(needle);
  if (!needle.trim() || offset<0) throw Error(tr('引文已变化，请在正文中重新选择'));
  if (text.indexOf(needle,offset+1)>=0) throw Error(tr('引文在本章出现多次，请在正文中选择具体位置'));
  return targetAt(projectId,doc,text,textPosition(text,offset),textPosition(text,offset+needle.length));
}
function widgetTarget(project, layout, name, start, end) {
  const widget = definitions(project,layout).find(x=>x.name===name);
  if (!widget) throw Error(tr('组件不存在，请重新指定'));
  const key = widgetKey(widget.type, start != null);
  const value = key ? normal(layout[key]?.[name] || '') : '';
  const partial = start != null && end != null && end > start;
  const range = targetAt(project.id,{rel_path:name},value,textPosition(value,partial?start:0),textPosition(value,partial?end:value.length));
  const widgetVersion = digest(JSON.stringify([project.id,widget,layout.notes?.[name],layout.queries?.[name]]));
  return {...range,kind:'widget',name,widget,widgetVersion,partial,mode:key?'replace':'layout',
    label:componentLabel(widget) + (widget.type==='library' && key?tr(' · 笔记'):'') + (partial?tr(' · 选区'):''),title:widgetType(widget.type)[0],path:undefined};
}
function targetInfo(t) {
  if (!t) return null;
  return {target_id:t.id,project_id:t.projectId,kind:t.kind,mode:t.mode,rel_path:t.path,name:t.name,
    component:t.widget,doc_type:t.material,from:t.from,to:t.to,text:t.text,before:t.before,after:t.after,version:t.version};
}
function verifyRange(before, t) {
  const text = normal(before);
  if (digest(text) !== t.version) throw Error(tr('目标内容已变化，请重新指定'));
  const lines = text.split('\n');
  const offset = position(lines,t.from), end = position(lines,t.to);
  if (offset > end || (!t.stored && text.slice(offset,end) !== t.text)) throw Error(tr('指定范围与原文不匹配，请重新选择'));
  return {startLF:offset, endLF:end};
}
function rangeEdit(before, t, replacement) {
  if (typeof replacement !== 'string' || replacement.includes('\0')) throw Error(tr('请提供有效替换文字'));
  const range = verifyRange(before,t);
  const rawPositions = (idx) => {
    let n=0, p=-1;
    while ((p=before.indexOf('\r\n',p+1))>=0 && p-n < idx) n++;
    return idx+n;
  };
  const offset = rawPositions(range.startLF), end = rawPositions(range.endLF);
  const removed = before.slice(offset,end);
  const inserted = normal(replacement).replace(/\n/g,before.includes('\r\n')?'\r\n':'\n');
  if (removed===inserted) throw Error(tr('没有文字变化'));
  const after = before.slice(0,offset)+inserted+before.slice(end);
  if (Buffer.byteLength(after,'utf8') > 8*1024*1024) throw Error(tr('内容过长'));
  return {before,after,offset,removed,inserted,line:t.from.line+1};
}
function widgetEdit(project,layout,t,text) {
  if (project.id!==t.projectId) throw Error(tr('作品已切换'));
  const w = definitions(project,layout).find(x=>x.name===t.name);
  if (!w || w.type!==t.widget.type) throw Error(tr('组件已变化，请重新指定'));
  const key=widgetKey(w.type,t.mode!=='layout');
  if (!key) throw Error(tr('数据来自记忆或章节，只能直接修改笔记或关键词'));
  const preview = rangeEdit(layout[key]?.[w.name] || '',t,text);
  if (key==='queries' && (preview.after.length>160 || /[\r\n]/.test(preview.after))) throw Error(tr('关键词请使用 160 字以内的单行文本'));
  if (preview.after.length>120000) throw Error(tr('笔记请控制在 12 万字以内'));
  const next = {...layout,[key]:{...layout[key],[w.name]:preview.after}};
  return {edit:{before:JSON.stringify(layout),after:JSON.stringify(next)},preview};
}
async function targetSource(v,t) {
  const p=v.activeProject(),epoch=v.epoch;
  if (!p || v.closed || t.projectId!==p.id) throw Error(tr('目标作品已变化'));
  if (t.kind==='widget') {
    const layout=v.layout(), current=widgetTarget(p,layout,t.name,t.mode==='layout'?undefined:0);
    if ((t.widgetVersion && current.widgetVersion !== t.widgetVersion) ||
        current.widget.type!==t.widget.type || current.version!==t.version) throw Error(tr('组件已变化，请重新指定'));
    return {layout:JSON.parse(JSON.stringify(layout)),project:p};
  }
  const doc=t.material && t.kind==='text' ?
    v.documents.find(x=>x.rel_path===t.path && isLibraryDoc(x) && x.doc_type===t.material) :
    v.chapters().find(x=>x.rel_path===t.path);
  const file=doc && v.fileFor(doc);
  if (!file) throw Error(tr('目标文件已移动或分类已变化，请重新指定'));
  validateFile(v.vaultBase(),p,doc,file);
  if (v.writer.imm?.file===file && v.writer.imm.dirty) await v.writer.flush();
  const before=await v.app.vault.read(file);
  if (v.closed || v.epoch!==epoch || v.fileFor(doc)!==file) throw Error(tr('目标作品或文件已切换'));
  editorMatches(v.app,file,before);
  if (t.kind==='text') verifyRange(before,t);
  if (t.kind==='chapter' && t.version && digest(before)!==t.version) throw Error(tr('本章内容已变化，请重新指定'));
  return {doc,file,before};
}
async function reviewTarget(v,t,text,{signal,origin=tr('写作助手'),editable=false,redirect=true,automatic=false}={}) {
  if (!t) throw Error(tr('请先选择具体位置'));
  const source=await targetSource(v,t);
  if (signal?.aborted || t.projectId!==v.activeProjectId) throw Error(tr('本次操作已取消'));
  const widget=t.kind==='widget';
  const build = next => {
    if (widget) return widgetEdit(source.project,source.layout,t,next);
    if (t.kind==='chapter') return {edit:spliceEdit(source.before,{version:t.version,append:next})};
    return {edit:rangeEdit(source.before,t,next)};
  };
  if (t.kind==='chapter' && !text.startsWith('\n')) text=(source.before.endsWith('\n')?'\n':'\n\n')+text;
  const result=build(text);
  return v.review.propose({kind:widget?'layout':t.material?'material':'text',target:widget?t.name:t.path,
    ...result,origin,signal,doc:source.doc,file:source.file,
    automatic,redirect:redirect ? text : null,compose:editable ? {text,build} : null});
}
function checkScope(v,name,args) {
  const turn = v.assistant?.turn, t = turn?.target;
  const targeted = name==='studio_target_read' || name==='studio_target_patch';
  if (targeted && (!t || (t.kind==='chapter' && name==='studio_target_patch') || t.id!==args.target_id || t.projectId!==args.project_id || t.projectId!==v.activeProjectId)) {
    throw Error(tr('指定目标已失效或不属于当前作品，请让作者重新指定'));
  }
  if (!turn) return;
  if (turn.projectId!==v.activeProjectId || turn.controller?.signal.aborted) throw Error(tr('作品或请求已切换'));
  if (turn.arranging && name!=='studio_space_arrange' && name!=='studio_get_state') {
    throw Error(tr('本轮仅允许提议排列写作面板'));
  }
  if ((turn.readOnly || turn.design || t) && ['studio_open_chapter','studio_enter_immersive','studio_exit_immersive'].includes(name)) {
    throw Error(tr('本次已指定目标或只读，不能切换页面'));
  }
  const mutation = name==='studio_space_arrange' || name==='studio_target_patch' || name==='studio_chapter_patch' ||
    (name.startsWith('studio_component_') && name!=='studio_component_read');
  if (!mutation) return;
  if (turn.readOnly) throw Error(tr('本次为只读提问，请在对话中回答'));
  if (turn.applied) throw Error(tr('本次目标已修改，请重新指定'));
  if (turn.design && name!=='studio_component_add') throw Error(tr('本轮仅允许提议新增工作台组件'));
  if (t && !targeted) {
    if (t.widget?.type==='library' && t.mode==='layout' && name==='studio_component_set') throw Error(tr('请先切换到资料库的笔记页再指定笔记'));
    if (t.kind==='widget' && name.startsWith('studio_component_') && t.name===args.name && !t.partial) return;
    if (t.kind==='chapter' && name==='studio_chapter_patch' && args.rel_path===t.path) return;
    throw Error(tr('请只修改作者指定的目标，选区和光标请用 studio_target_patch'));
  }
}
module.exports = { targetAt, textPosition, editorTarget, chapterTarget, quoteTarget, widgetTarget, targetInfo,
  rangeEdit, widgetEdit, targetSource, reviewTarget, checkScope };
