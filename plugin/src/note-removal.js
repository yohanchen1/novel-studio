'use strict';
const { tr } = require('./i18n');
const { dialog, div, actions, notify } = require('./ui');
const { validateNote, editorMatches } = require('./edits');
const { draftEntries } = require('./writing-files');
const { isChapter } = require('./core');
const { definitions } = require('./layout');

function forgetFile(settings,path) {
  const remove=layout=>{
    if (layout?.items) layout.items=layout.items.filter(i=>i.kind!=='note' || i.key!==path);
  };
  for (const space of Object.values(settings.writingSpaces || {})) {
    remove(space);
    remove(space?.previous);
    for (const group of space?.groups || []) remove(group.layout);
  }
  for (const [id,paths] of Object.entries(settings.linkedNotes || {})) {
    if (Array.isArray(paths)) settings.linkedNotes[id]=paths.filter(key=>key!==path);
  }
  for (const key of Object.keys(settings.noteTitles || {})) {
    try {
      if (JSON.parse(key)?.[1]===path) delete settings.noteTitles[key];
    } catch { /* Preserve unrelated legacy settings. */ }
  }
}

async function trashNote(v,file) {
  const project=v.activeProjectId, epoch=v.epoch, path=file?.path;
  const vault=v.app.vault;
  const check=()=>{
    if (v.closed || v.activeProjectId!==project || v.epoch!==epoch) throw Error(tr('作品已切换'));
    if (v.review.busy || v.writer.switching || v.writer.space?.cards.get('note:'+path)?.note?.saving) {
      throw Error(tr('请先完成当前操作'));
    }
    validateNote(v,path,file);
    if (isChapter(v.editorDocument(file))) throw Error(tr('正文请在章节目录中管理'));
    if (v.writer.imm?.file===file) throw Error(tr('请先返回正文，再删除笔记'));
    if (draftEntries(v.settings.writingDrafts).some(d=>d.path===path)) throw Error(tr('请先保存或处理这份笔记的草稿'));
  };
  check();
  const before=await vault.read(file);
  check();
  editorMatches(v.app,file,before);
  const approved=await dialog(v.app,tr('删除笔记文件'),(body,close)=>{
    div(body,'ns-cleanup-name',file.basename || path.split('/').pop());
    div(body,'ns-detail',path);
    div(body,'ns-cleanup-scope',tr('将文件移到知识库的 .trash 回收站，关闭相关面板并移除资料列表中的关联。'));
    div(body,'ns-detail',tr('引用这份笔记的链接可能失效。'));
    const ok=actions(body,close,tr('移到回收站'),()=>close(true),tr('保留笔记'));
    ok.classList.add('ns-delete-card');
  },'ns-review');
  if (!approved) return;
  check();
  if (await vault.read(file)!==before) throw Error(tr('原文已变化'));
  check();
  editorMatches(v.app,file,before);
  await vault.trash(file,false);
  forgetFile(v.settings,path);
  if (v.writer.space) v.writer.space.refresh('materials');
  else v.render();
  await v.plugin.saveSettings();
  if (!v.closed && v.activeProjectId===project) await v.plugin.index(project).catch(notify);
  notify(tr('已移到回收站')+' · '+path);
}

async function clearCardNote(v,w) {
  const before=v.layout(), text=before.notes?.[w.name];
  const card=definitions(v.activeProject(),before).find(c=>c.name===w.name);
  if (!card) throw Error(tr('组件已移除'));
  if (!text?.trim() && card.builtin) return;
  if (!text?.trim()) return v.review.layout('remove',{name:w.name},null,false,tr('本地操作'));
  const next={...before,notes:{...before.notes}};
  delete next.notes[w.name];
  return v.review.propose({kind:'layout',target:tr('清空卡片笔记')+' · '+w.name,
    edit:{before:JSON.stringify(before),after:JSON.stringify(next)},origin:tr('本地操作'),
    clearNote:w.name});
}

module.exports={trashNote,forgetFile,clearCardNote};
