'use strict';
const { tr } = require('./i18n');
const { dialog, field, enter, actions, button, div, searchBox } = require('./ui');
const { isNotePath } = require('./writing-layout');
const { noteDraftId } = require('./writing-files');

function linkedPaths(v) {
  const paths = v.settings.linkedNotes?.[v.activeProjectId];
  return Array.isArray(paths) ? paths.filter(isNotePath) : [];
}

function noteTitle(v, path, fallback) {
  const name = v.settings.noteTitles?.[noteDraftId(v.activeProjectId, path)];
  return typeof name === 'string' && name.trim() ? name : fallback;
}

function titleDialog(v, heading, initial, save) {
  const id = v.activeProjectId;
  return dialog(v.app, heading, (body, close) => {
    const input = field(body,tr('笔记名称'),initial);
    input.maxLength = 100;
    const ok = actions(body,close,tr('保存'),async () => {
      const name = input.value.trim();
      if (!name || name==='.' || name==='..' || /[\\/:*?"<>|#^\[\]\u0000-\u001f]/.test(name)) {
        throw Error(tr('请输入有效的笔记名称'));
      }
      if (v.closed || v.activeProjectId!==id) throw Error(tr('作品已切换'));
      await save(name);
      close(true);
    });
    enter(input,()=>ok.click());
    input.select();
  });
}

function createNote(v, open) {
  const project = v.activeProjectId;
  return titleDialog(v, tr('新建笔记'), '', async name => {
    const vault = v.app.vault;
    const folder = v.projectDir(v.activeProject());
    const path = v.vaultRelOf(name.replace(/\.md$/i,'')+'.md');
    if (!folder || !isNotePath(path) || !path.startsWith(folder+'/') || path.split('/').pop().startsWith('.')) {
      throw Error(tr('请输入有效的笔记名称'));
    }
    if (vault.getAbstractFileByPath(path)) throw Error(tr('已有同名笔记，请换一个名称'));
    const file = await vault.create(path,'');
    await v.plugin.index(project);
    if (!v.closed && v.activeProjectId===project) await open(file, true);
  });
}

function renameNote(v, file, initial, refresh) {
  const old = file.path;
  return titleDialog(v, tr('重命名笔记'), initial, async name => {
    const vault = v.app.vault;
    if (old!==file.path || vault.getAbstractFileByPath(old)!==file) throw Error(tr('原文已变化'));
    const path = old.slice(0,old.lastIndexOf('/')+1)+name.replace(/\.md$/i,'')+'.md';
    if (path===old && name===initial) return;
    if (!isNotePath(path) || path.split('/').pop().startsWith('.')) throw Error(tr('请输入有效的笔记名称'));
    if (path!==old && vault.getAbstractFileByPath(path)) throw Error(tr('已有同名笔记，请换一个名称'));
    if (v.writer.space?.cards.get('note:'+old)?.note?.saving) throw Error(tr('正在保存笔记，请稍后切换'));
    if (path!==old && v.settings.writingDrafts[noteDraftId(v.activeProjectId,path)]) {
      throw Error(tr('目标位置已有草稿，请换一个名称'));
    }
    const id = v.activeProjectId;
    if (path!==old) await v.app.fileManager.renameFile(file,path);
    v.settings.noteTitles[noteDraftId(id,path)] = name.replace(/\.md$/i,'');
    await v.plugin.saveSettings();
    if (v.activeProjectId===id && !v.closed) await refresh();
  });
}

async function linkNote(v, file, add, refresh) {
  const id = v.activeProjectId;
  const paths = linkedPaths(v);
  const next = paths.filter(path=>path!==file.path);
  if (add) next.push(file.path);
  v.settings.linkedNotes[id]=next;
  try { await v.plugin.saveSettings(); }
  catch (e) {v.settings.linkedNotes[id]=paths;throw e;}
  if (!v.closed && v.activeProjectId===id) refresh();
}

function chooseNote(v, refresh) {
  const id = v.activeProjectId;
  return dialog(v.app, tr('添加已有笔记'), (body, close) => {
    const existing = new Set(linkedPaths(v));
    const indexed = new Set(v.documents.map(doc=>v.vaultRelOf(doc.rel_path)));
    const files = v.app.vault.getMarkdownFiles().filter(f=>isNotePath(f.path) && !existing.has(f.path) && !indexed.has(f.path));
    searchBox(body, tr('文件或目录'), '', query=>draw(query));
    const list = div(body,'ns-linked-list');
    function draw(query) {
      list.replaceChildren();
      const matches = files.filter(f=>f.path.toLowerCase().includes(query.trim().toLowerCase()));
      for (const file of matches.slice(0,80)) {
        const row = button(list,file.path,'file-text',async () => {
          if (v.closed || v.activeProjectId!==id) throw Error(tr('作品已切换'));
          if (v.app.vault.getAbstractFileByPath(file.path)!==file) throw Error(tr('原文已变化'));
          await linkNote(v,file,true,refresh);
          close(true);
        },'ns-option');
        row.title = file.path;
      }
      if (!matches.length) div(list,'ns-detail',tr('未找到匹配的资料。'));
      if (matches.length>80) div(list,'ns-detail',tr('请继续输入以缩小范围'));
    }
    draw('');
  });
}

function addMaterial(v, open, refresh) {
  return dialog(v.app, tr('添加笔记'), (body, close) => {
    button(body,tr('新建笔记'),'file-plus',()=>{close(); return createNote(v,open);},'ns-option');
    button(body,tr('添加已有笔记'),'file-text',()=>{close(); return chooseNote(v,refresh);},'ns-option');
  });
}

module.exports = {linkedPaths, noteTitle, renameNote, linkNote, addMaterial};
