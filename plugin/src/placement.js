'use strict';
const { tr } = require('./i18n');
const { el, div, field, select, searchBox, dialog, actions, button, notify } = require('./ui');
const { isChapter, chapterName } = require('./core');
const { isLibraryDoc, libraryTitle, folderOf } = require('./materials');
const { targetAt, textPosition, reviewTarget } = require('./targets');
const { validateFile, editorMatches } = require('./edits');
const { isNotePath } = require('./writing-layout');
const { noteDraftId } = require('./writing-files');

function check(v,project,signal) {
  if (v.closed || v.activeProjectId!==project || signal?.aborted) throw Error(tr('作品或请求已切换'));
}

function placeDialog(v,title,signal,build) {
  return dialog(v.app,title,(body,close)=>{
    const cancel=()=>close(null);
    signal?.addEventListener('abort',cancel,{once:true});
    build(body,close);
  },'ns-placement');
}

function reviewText(v,text,signal) {
  return placeDialog(v,tr('审阅回复'),signal,(body,close)=>{
    div(body,'ns-detail',tr('可以修改文字，或选中一段单独放置。'));
    const input=el(body,'textarea','ns-acp-input ns-place-text');
    input.value=text;
    input.setAttribute('aria-label',tr('待放置内容'));
    const ok=actions(body,close,tr('选择位置'),()=>{
      const partial=input.selectionStart!==input.selectionEnd;
      const value=partial?input.value.slice(input.selectionStart,input.selectionEnd):input.value;
      if (!value.trim()) throw Error(tr('请输入要放置的文字'));
      close({text:value,partial});
    });
    const show=()=>ok.querySelector('.ns-label').textContent=input.selectionStart!==input.selectionEnd
      ?tr('放置选中内容'):tr('选择位置');
    input.addEventListener('select',show);
    input.addEventListener('input',show);
    input.addEventListener('keyup',show);
    input.addEventListener('pointerup',show);
  });
}

function chooseDestination(v,signal) {
  const docs=v.documents.filter(d=>isChapter(d) || isLibraryDoc(d));
  return placeDialog(v,tr('选择位置'),signal,(body,close)=>{
    const choices=div(body,'ns-row');
    button(choices,tr('新建笔记'),'file-plus',()=>close({create:true}),'ns-quiet');
    button(choices,tr('取消'),'x',()=>close(null),'ns-quiet');
    searchBox(body,tr('文件或目录'),'',draw);
    const list=div(body,'ns-place-list');
    function draw(query) {
      list.replaceChildren();
      const keyword=query.trim().toLowerCase();
      const found=docs.filter(d=>(d.rel_path+' '+d.title).toLowerCase().includes(keyword));
      for (const doc of found.slice(0,100)) {
        const row=button(list,'',isChapter(doc)?'book-open':'file-text',()=>close({doc}),'ns-option');
        const label=div(row,'ns-grow');
        div(label,'ns-line-title',isChapter(doc)?chapterName(doc):libraryTitle(doc));
        div(label,'ns-detail',doc.rel_path);
      }
      if (!found.length) div(list,'ns-detail',tr('未找到匹配的资料。'));
      if (found.length>100) div(list,'ns-detail',tr('请继续输入以缩小范围'));
    }
    draw('');
  });
}

async function existingTarget(v,doc,signal) {
  const project=v.activeProjectId;
  const file=v.fileFor(doc);
  if (!file) throw Error(tr('当前作品没有这个文件'));
  validateFile(v.vaultBase(),v.activeProject(),doc,file);
  if (v.settings.writingDrafts[noteDraftId(project,file.path)]) throw Error(tr('请先保存笔记，再指定选区'));
  if (v.writer.imm?.file===file && v.writer.imm.dirty) await v.writer.flush();
  const before=await v.app.vault.read(file);
  check(v,project,signal);
  editorMatches(v.app,file,before);
  const value=before.replace(/\r\n/g,'\n');
  return placeDialog(v,tr('指定插入或替换位置'),signal,(body,close)=>{
    div(body,'ns-detail',doc.rel_path);
    div(body,'ns-detail',tr('点击原文定位光标，或选中文字进行替换。'));
    const input=el(body,'textarea','ns-acp-input ns-place-source');
    input.value=value;
    input.readOnly=true;
    input.setAttribute('aria-label',tr('原文'));
    input.setSelectionRange(value.length,value.length);
    const ok=actions(body,close,tr('预览插入'),()=>{
      const from=textPosition(value,input.selectionStart),to=textPosition(value,input.selectionEnd);
      close({target:targetAt(project,doc,value,from,to)});
    });
    const show=()=>ok.querySelector('.ns-label').textContent=input.selectionStart===input.selectionEnd
      ?tr('预览插入'):tr('预览替换');
    input.addEventListener('select',show);
    input.addEventListener('pointerup',show);
    input.addEventListener('keyup',show);
    const append=button(body,tr('追加到末尾'),'arrow-down',()=>close({
      target:targetAt(project,doc,value,textPosition(value,value.length)),append:true
    }),'ns-quiet');
    append.title=tr('追加到末尾');
  });
}

async function createDestination(v,text,signal,card=null) {
  const project=v.activeProjectId, vault=v.app.vault;
  const folders=new Set(['']);
  for (const doc of v.documents.filter(isLibraryDoc)) folders.add(folderOf(doc.rel_path));
  const path=await placeDialog(v,card?tr('保存卡片到作品相关'):tr('新建笔记'),signal,(body,close)=>{
    const folder=select(body,tr('作品文件夹'),[...folders].map(key=>[key,key || tr('（根目录）')]),card?.folder || '');
    const name=field(body,tr('笔记名称'),card?.name || '');
    if (card) div(body,'ns-detail',tr('创建一份 Markdown 笔记。原卡片保留，两份内容分别编辑。'));
    name.maxLength=100;
    const target=div(body,'ns-detail');
    const preview=el(body,'textarea','ns-acp-input ns-place-text');
    preview.value=text;
    preview.readOnly=true;
    const build=()=>v.vaultRelOf((folder.value?folder.value+'/':'')+name.value.trim().replace(/\.md$/i,'')+'.md');
    const update=()=>target.textContent=build() || '';
    folder.onchange=update;
    name.oninput=update;
    actions(body,close,tr('创建并写入'),async()=>{
      check(v,project,signal);
      const stem=name.value.trim().replace(/\.md$/i,'');
      const path=build();
      if (!stem || stem.startsWith('.') || /[\\/:*?"<>|#^\[\]\u0000-\u001f]/.test(stem) || !isNotePath(path)) {
        throw Error(tr('请输入有效的笔记名称'));
      }
      if (vault.getAbstractFileByPath(path) || await vault.adapter.exists?.(path)) {
        throw Error(tr('已有同名笔记，请换一个名称'));
      }
      check(v,project,signal);
      if (card && v.layout().notes?.[card.name]!==text) throw Error(tr('布局或笔记已变化，请重新预览'));
      close(path);
    });
    if (card) update();
    name.focus();
  });
  if (!path) return null;
  check(v,project,signal);
  if (text.includes('\0') || Buffer.byteLength(text,'utf8')>8388608) throw Error(tr('内容过长'));
  if (card && v.layout().notes?.[card.name]!==text) throw Error(tr('布局或笔记已变化，请重新预览'));
  const file=await vault.create(path,text);
  if (v.activeProjectId===project && !v.closed) {
    try { await v.plugin.index(project); }
    catch (e) { notify(e); }
    v.writer.space?.refresh('materials');
  }
  return {status:'applied',target:file.path};
}

async function placeContent(v,text,{signal,origin=tr('助手回复'),reviewed=false}={}) {
  const project=v.activeProjectId;
  check(v,project,signal);
  if (!project || v.review.busy) throw Error(tr('请先完成当前操作'));
  const proposal=reviewed?{text,partial:false}:await reviewText(v,text,signal);
  if (!proposal) return null;
  check(v,project,signal);
  const choice=await chooseDestination(v,signal);
  if (!choice) return null;
  check(v,project,signal);
  if (choice.create) return createDestination(v,proposal.text,signal);
  const location=await existingTarget(v,choice.doc,signal);
  if (!location) return null;
  check(v,project,signal);
  const {target,append}=location;
  const prefix=append && target.before && !proposal.text.startsWith('\n')
    ? (target.before.endsWith('\n')?'\n':'\n\n') : '';
  const result=await reviewTarget(v,target,prefix+proposal.text,{signal,origin,editable:true,redirect:false});
  return {...result,partial:proposal.partial};
}

async function saveCard(space,item,folder='') {
  const v=space.v;
  if (!space.active || space.describe(item).widget?.type!=='notes') return;
  const text=v.layout().notes?.[item.key];
  if (!text?.trim()) throw Error(tr('请先写入卡片内容'));
  const result=await createDestination(v,text,null,{name:item.key,folder});
  if (!result || !space.active) return;
  const related=space.openRelated();
  const card=related?.body.querySelector('.ns-materials');
  card?.revealFile?.(result.target);
  notify(tr('已保存到作品相关')+' · '+result.target);
}

module.exports={placeContent,saveCard};
