'use strict';
const path = require('path');
const fs = require('fs');
const { tr } = require('./i18n');
const { dialog, field, actions, enter, div, notify } = require('./ui');
const { cleanDirectory } = require('./directories');
const { renameWritingFiles, draftEntries, noteDraftId } = require('./writing-files');

function displayBook(book, titles) {
  const title = titles?.[book.id];
  return typeof title === 'string' && title.trim() ? {...book, name:title.trim()} : book;
}

async function moveBook(v,book,name) {
  const folder=v.projectDir(book);
  if (!folder) throw Error(tr('请检查目录是否存在且位于当前库内'));
  const dest=folder.slice(0,folder.lastIndexOf('/')+1)+name;
  if (cleanDirectory(name)!==name || /[\\/]/.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw Error(tr('请填写有效书名'));
  if (v.closed || !v.projects.includes(book)) throw Error(tr('作品已切换'));
  const {plugin,app,writer,assistant,settings}=v;
  if (writer.switching || v.review.busy || assistant.busy || assistant.changing || plugin.renamingBook) {
    throw Error(tr('请先完成当前操作'));
  }
  const tree=app.vault.getAbstractFileByPath(folder);
  if (!tree?.children) throw Error(tr('请检查目录是否存在且位于当前库内'));
  const previous=book.root_path, root=path.resolve(v.vaultBase(),dest);
  if (folder!==dest && (app.vault.getAbstractFileByPath(dest) || fs.existsSync(root))) throw Error(tr('目录已存在或在另一部作品内'));
  const drafts=settings.writingDrafts;
  for (const entry of draftEntries(drafts)) {
    if (entry.path.startsWith(folder+'/') && drafts[noteDraftId(entry.project,dest+entry.path.slice(folder.length))] && dest!==folder) {
      throw Error(tr('目标位置已有草稿，请换一个名称'));
    }
  }
  const active=v.activeProjectId===book.id;
  const reconnect=active && !!assistant.channel.session;
  plugin.renamingBook=true;
  try {
    if (active && writer.active) await writer.flush();
    if (plugin.jobs?.get(book.id)) await plugin.jobs.get(book.id);
    if (folder!==dest) {
      if (reconnect) assistant.channel.disconnect();
      await app.fileManager.renameFile(tree,dest);
      try {
        await plugin.callEngine('project_relocate',{project:book.id,previous,root});
      } catch (e) {
        await app.fileManager.renameFile(tree,folder);
        throw e;
      }
      renameWritingFiles(settings,folder,dest,writer.space?.previous);
      book.root_path=root;
      if (book.folder) book.folder=dest;
      for (const rows of Object.values(settings.sessions || {})) {
        if (!Array.isArray(rows)) continue;
        for (const row of rows) if (row.cwd===previous) row.cwd=root;
      }
    }
    if (settings.defaultProject===book.name) settings.defaultProject=name;
    delete settings.bookTitles[book.id];
    book.name=name;
    await plugin.saveSettings();
    if (writer.active) writer.render();
    else v.render();
    if (folder!==dest) await plugin.index(book.id).catch(notify);
  } finally {
    plugin.renamingBook=false;
    if (reconnect && !v.closed) assistant.resumeConnection(true);
  }
}

function renameBook(v, book) {
  return dialog(v.app, tr('修改书名'), (body, close) => {
    const input=field(body,tr('书名'),book.name);
    input.maxLength=100;
    const folder=v.projectDir(book);
    const destination=div(body,'ns-detail');
    const update=()=>destination.textContent=folder.slice(0,folder.lastIndexOf('/')+1)+input.value.trim();
    input.oninput=update;
    update();
    div(body,'ns-detail',tr('书名和作品文件夹将一起改名，保留原有记忆和布局。'));
    const ok=actions(body,close,tr('保存'),async()=>{
      const name=input.value.trim();
      if (!name) throw Error(tr('请输入书名'));
      if (name!==book.name || folder.split('/').pop()!==name) await moveBook(v,book,name);
      close(true);
    });
    enter(input,()=>ok.click());
    input.select();
  });
}
module.exports={displayBook,renameBook,moveBook};
