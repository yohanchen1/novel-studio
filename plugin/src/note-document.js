'use strict';
const { tr } = require('./i18n');
const { digest, validateNote, editorMatches, difference } = require('./edits');

const { noteDraftId } = require('./writing-files');
const normalize = text => text.replace(/\r\n/g,'\n');

class NoteDocument {
  constructor(view, path) {
    this.v=view;
    this.project=view.activeProjectId;
    this.epoch=view.epoch;
    this.path=path;
    this.key=noteDraftId(this.project,path);
  }
  get draft() { return this.v.settings.writingDrafts[this.key]; }
  get conflict() { return !!this.draft && this.version !== this.draft.version; }
  assertCurrent() {
    const v=this.v;
    if (v.closed || v.epoch!==this.epoch || v.activeProjectId!==this.project) throw Error(tr('作品已切换'));
    validateNote(v,this.path,this.file);
  }
  async read() {
    this.file=this.v.app.vault.getAbstractFileByPath(this.path);
    this.assertCurrent();
    const original=await this.v.app.vault.read(this.file);
    this.assertCurrent();
    this.original=original;
    this.version=digest(original);
    this.text=normalize(original);
    return this.text;
  }
  update(value, rebase=false, defer=false) {
    if (!this.version || this.v.activeProjectId!==this.project) throw Error(tr('笔记尚未加载'));
    const drafts=this.v.settings.writingDrafts;
    if (value===this.text) delete drafts[this.key];
    else drafts[this.key]={version:rebase ? this.version : this.draft?.version || this.version,text:value};
    return defer ? this.v.plugin.store.defer() : this.v.plugin.saveSettings();
  }
  discard() {
    delete this.v.settings.writingDrafts[this.key];
    return this.v.plugin.saveSettings();
  }
  async save(value) {
    this.assertCurrent();
    if (this.conflict) throw Error(tr('文件已变化，草稿已保留。请对照最新笔记后再保存'));
    const before=this.original, v=this.v, savingDraft=this.draft;
    if (savingDraft && value!==savingDraft.text) throw Error(tr('草稿已更新，请核对最新内容'));
    const after=before.includes('\r\n') ? normalize(value).replace(/\n/g,'\r\n') : value;
    if (before===after) { await this.discard();return; }
    if (after.includes('\0') || Buffer.byteLength(after,'utf8')>8*1024*1024) throw Error(tr('请检查笔记格式及大小，最多 8 MB'));
    if (await v.app.vault.read(this.file)!==before) throw Error(tr('文件已变化，草稿已保留。请先检查最新内容'));
    this.assertCurrent();
    editorMatches(v.app,this.file,before);
    const result=await v.review.propose({kind:'note',target:this.path,origin:tr('写作空间'),trusted:true,
      doc:v.editorDocument(this.file),file:this.file,edit:difference(before,after)});
    if (result.status!=='applied') throw Error(tr('笔记保存已取消'));
    this.original=after;this.version=digest(after);this.text=normalize(after);
    // The panel may have been reopened while the previous save was waiting for disk.
    if (this.draft===savingDraft && savingDraft) {
      try { await this.discard(); }
      catch (error) { return {...result,draftCleanupError:error.message}; }
    }
    return result;
  }
}
module.exports = { NoteDocument, noteDraftId };
