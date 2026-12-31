'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const Module=require('node:module');
const {command}=require('../../bridge/ns');
const {targetAt,editorTarget,chapterTarget,widgetTarget,reviewTarget}=require('../src/targets');
const {transcript}=require('../src/sessions');
const {Journal}=require('../src/edits');
const {NoteDocument}=require('../src/note-document');
const {SettingsWriter}=require('../src/settings-writer');
const {loadSettings}=require('../src/core');
const {tools}=require('../../bridge/tools');

const original=Module._load;
Module._load=function(id) {
  if (id==='obsidian') return {Notice:class {}};
  return original.apply(this,arguments);
};
let reviewChoice;
const ui=require('../src/ui');
const stub=()=>({appendChild(){},replaceChildren(){},classList:{add(){}},ownerDocument:{createElement:()=>stub()}});
ui.dialog=async (app,title,build)=>new Promise((resolve,reject)=>{
  try {
    const modal={close:()=>resolve(false)};
    build(stub(),resolve,modal);
    reviewChoice?.(resolve,title);
  } catch(e) { reject(e); }
});
ui.actions=()=>({});
const {Review}=require('../src/review');
const {run,state}=require('../src/bridge');
Module._load=original;
function env(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-bridge-test-'));
  t.after(()=>{reviewChoice=null;fs.rmSync(root,{recursive:true,force:true});});
  const project={id:'p',name:'book',root_path:path.join(root,'work')};
  fs.mkdirSync(project.root_path);
  const doc={doc_type:'chapter',rel_path:'one.md',chapter_no:1};
  const file={path:'work/one.md'},pathOnDisk=path.resolve(root,file.path);
  const text='开始\r\n雨雨雨\r\n末尾';
  fs.writeFileSync(pathOnDisk,text);
  const settings=loadSettings({dbPath:path.join(root,'test.db'),layouts:{p:{notes:{创作笔记:'甲乙'}}}});
  const disk=()=>fs.readFileSync(pathOnDisk,'utf8');
  const app={workspace:{getLeavesOfType:()=>[]},vault:{
    read:async()=>disk(),process:async(f,cb)=>fs.writeFileSync(pathOnDisk,cb(disk()))}};
  const turn={controller:new AbortController(),projectId:'p',at:1};
  const v={settings,app,activeProjectId:'p',activeProject:()=>project,lastDoc:doc,writer:{active:false},
    vaultBase:()=>root,fileFor:()=>file,vaultRelOf:()=>file.path,chapters:()=>[doc,{...doc,rel_path:'later.md',chapter_no:2}],
    plugin:{saveSettings:async()=>{},queueIndex:()=>{},callEngine:async(op,args)=>({op,args})},
    epoch:1,layout:()=>v.settings.layouts.p,render:()=>{},updateCount:()=>{},
    assistant:{turn,reportReview:result=>v.lastReview=result}};
  v.plugin.store=new SettingsWriter(settings,async()=>{});
  v.review=new Review(v);
  return {v,disk,turn,text,pathOnDisk,project,doc};
}
test('CLI routes every declared tool, preserves versions and refuses ambiguous deletes and malformed flags',()=>{
  const id=' --project p',samples=[
    'state','read --rel f','memory --at 2','search --needle a','target --target r','target-patch --target r --replace=',
    'library-list','library-read --rel g',
    'patch --find a --replace= --line 3 --version hash','component-read --name x',
    'component-add --name a --type notes','component-set --name a --version hash --text y','component-update --name a --new-name b',
    'component-toggle --name x --value true','component-collapse --name x --value false',
    'component-move --name x --x 0 --y 2','component-resize --name x --width 220 --height 180',
    'component-remove --name x','open --rel f','immersive enter','immersive exit','space-arrange --left chapters --right globalMemory,widget:作品相关',
  ];
  const calls=samples.map(line=>command((line+id).split(' ')));
  assert.deepEqual(new Set(calls.map(c=>c.name)),new Set(tools.map(x=>x.name)));
  assert.deepEqual(calls.at(-1).args.right,['globalMemory','widget:作品相关']);
  assert.deepEqual(command(['space-arrange','--project','p','--float','["widget:Cities, North"]']).args.float,['widget:Cities, North']);
  assert.equal(calls[8].args.replace,'');
  assert.equal(calls[8].args.version,'hash');
  assert.equal(calls[8].args.line,3);
  assert.equal(command(['json','studio_target_patch'],()=>JSON.stringify({project_id:'p',target_id:'r',replace:'one\ntwo'})).args.replace,'one\ntwo');
  for (const bad of ['patch --find a','component-toggle --name a --value maybe','target-patch --target r --replace=','immersive typo','open --chapter abc']) {
    assert.throws(()=>command(bad.split(' ')));
  }
});
test('approval modes honor targets, retain undo snapshots and require author confirmation for cleanup',async t=>{
  const {v,doc,text,disk,turn}=env(t);
  turn.approval='edits';
  turn.target=targetAt('p',doc,text,{line:1,ch:1},{line:1,ch:2});
  const args={project_id:'p',target_id:turn.target.id,replace:'雪'};
  reviewChoice=close=>close(false);
  const result=await run(v,'studio_target_patch',args);
  assert.equal(result.automatic,true);
  assert.equal(disk(),'开始\r\n雨雪雨\r\n末尾');
  assert.equal((await new Journal(v.settings,'p').list()).length,1);
  delete turn.target;
  delete turn.applied;
  const add={name:'线索',type:'notes',text:'旧信'};
  assert.equal((await run(v,'studio_component_add',add)).status,'rejected');
  turn.approval='full';
  assert.equal((await run(v,'studio_component_add',add)).automatic,true);
  assert.equal((await run(v,'studio_component_remove',{name:'线索'})).status,'rejected');
  assert.equal(v.layout().notes.线索,'旧信');
  turn.readOnly=true;
  await assert.rejects(run(v,'studio_component_add',{...add,name:'另一张'}),/只读/);
});
test('a real temporary file is untouched on rejection, changes only at the exact range and can be restored',async t=>{
  const {v,doc,text,disk,turn}=env(t);
  turn.target=targetAt('p',doc,text,{line:1,ch:1},{line:1,ch:2});
  const args={project_id:'p',target_id:turn.target.id};
  assert.equal(state(v).target.target_id,turn.target.id);
  assert.equal((await run(v,'studio_target_read',args)).text,'雨');
  const submit=()=>run(v,'studio_target_patch',{...args,replace:'雪'});
  reviewChoice=close=>close(false);
  assert.equal((await submit()).status,'rejected');assert.equal(disk(),text);
  assert.equal((await new Journal(v.settings,'p').list()).length,0);
  reviewChoice=close=>close(true);
  const result=await submit();
  assert.equal(result.status,'applied');
  assert.equal(disk(),'开始\r\n雨雪雨\r\n末尾');
  assert.equal(v.lastReview.revision,result.revision);
  await assert.rejects(submit(),/已修改/);
  assert.equal((await v.review.undo(result.revision)).status,'applied');assert.equal(disk(),text);
});
test('stopping during a review rejects the request, releases the lock and leaves no revision', async t=>{
  const {v,doc,text,disk,turn}=env(t);
  turn.target=targetAt('p',doc,text,{line:1,ch:1});
  reviewChoice=()=>turn.controller.abort();
  const result=await run(v,'studio_target_patch',{project_id:'p',target_id:turn.target.id,replace:'新'});
  assert.equal(result.status,'rejected');
  assert.equal(v.review.busy,false);assert.equal(disk(),text);
  assert.equal((await new Journal(v.settings,'p').list()).length,0);
});
test('concurrent manuscript changes invalidate review and rollback without corrupting unrelated work',async t=>{
  const {v,doc,text,disk,turn,pathOnDisk}=env(t);
  turn.target=targetAt('p',doc,text,{line:1,ch:1});
  const args={project_id:'p',target_id:turn.target.id,replace:'雪'};
  reviewChoice=close=>{fs.writeFileSync(pathOnDisk,text+'新');close(true);};
  await assert.rejects(run(v,'studio_target_patch',args),/变化/);
  assert.equal(disk(),text+'新');
  assert.equal((await new Journal(v.settings,'p').list()).length,0);
});
test('widget edits are versioned and reversible, and read-only or later chapters are rejected',async t=>{
  const {v,turn,project}=env(t);
  reviewChoice=close=>close(true);
  const args={project_id:'p',name:'创作笔记'};
  const read=await run(v,'studio_component_read',args);
  assert.equal(read.text,'甲乙');
  await assert.rejects(run(v,'studio_component_set',{...args,text:'new',version:'stale'}),/变化/);
  const r=await run(v,'studio_component_set',{...args,text:'new',version:read.version});
  assert.equal(v.layout().notes.创作笔记,'new');
  await v.review.undo(r.revision); assert.equal(v.layout().notes.创作笔记,'甲乙');
  turn.target=widgetTarget(project,v.layout(),args.name,1,2);
  await run(v,'studio_target_patch',{project_id:'p',target_id:turn.target.id,replace:'丙'});
  assert.equal(v.layout().notes.创作笔记,'甲丙');
  turn.readOnly=true;turn.target=null;
  await assert.rejects(run(v,'studio_component_collapse',{...args,value:true}),/只读/);
  await assert.rejects(run(v,'studio_chapter_read',{chapter_no:2}),/时间点/);
  await assert.rejects(run(v,'studio_search',{at:2,needle:'x'}),/当前章/);
  const out=await run(v,'studio_search',{needle:'x'});
  assert.equal(out.args.chapter_max,1);assert.equal(out.args.project,'p');
});
test('chapter replies can be reviewed at the end, preserving newlines and refusing a stale chapter',async t=>{
  const {v,turn,text,doc,disk}=env(t);
  turn.target=chapterTarget('p',doc,text);
  reviewChoice=close=>close(true);
  const result=await reviewTarget(v,turn.target,'尾声');
  assert.equal(result.status,'applied');assert.equal(disk(),text+'\r\n\r\n尾声');
  await assert.rejects(reviewTarget(v,turn.target,'后记'),/变化/);
  await assert.rejects(run(v,'studio_chapter_patch',{project_id:'p',rel_path:doc.rel_path,append:'a'}),/变化/);
});

test('turning a note into a library preserves all other layout data, supports targeted annotation edits and undo',async t=>{
  const {v,turn,project,text,disk}=env(t);
  const name='作品相关';
  const before={custom:[{name,type:'notes'}],notes:{[name]:'我的笔记'},positions:{[name]:{x:10,y:410}}};
  v.settings.layouts.p=structuredClone(before);
  v.documents=[{doc_type:'note',rel_path:'设定/甲/说明.md'}];
  reviewChoice=close=>close(true);
  const args={name,project_id:'p'};
  const upgrade=await run(v,'studio_component_update',{...args,type:'library'});
  assert.deepEqual(v.layout(),{...before,custom:[{name,type:'library'}]});
  const note=await run(v,'studio_component_read',args);
  assert.equal(note.text,'我的笔记');
  assert.equal(note.library.count,1);
  turn.target=widgetTarget(project,v.layout(),name);
  assert.equal(turn.target.mode,'layout');
  assert.equal(turn.target.text,'');
  await assert.rejects(run(v,'studio_component_set',{...args,version:note.version,text:'x'}),/笔记页/);
  turn.target=widgetTarget(project,v.layout(),name,0,2);
  const result=await run(v,'studio_target_patch',{project_id:'p',target_id:turn.target.id,replace:'作者'});
  assert.equal(v.layout().notes[name],'作者笔记');
  await v.review.undo(result.revision);
  assert.equal(v.layout().notes[name],'我的笔记');
  await v.review.undo(upgrade.revision);
  assert.deepEqual(v.layout(),before);
  assert.equal(disk(),text);
});

test('layout-only requests see panel ids without book paths, chapter titles or note bodies', async t=>{
  const {v,turn}=env(t);
  turn.arranging=true;
  v.writer.space={state:{items:[{kind:'note',key:'Folder/Private.md',lane:'left'}]},
    quickRows:[{kind:'note',key:'Folder/Private.md'},{kind:'chapters',title:'Chapters'}]};
  const result=await run(v,'studio_get_state',{});
  assert.deepEqual(Object.keys(result).sort(),['loading','pending','projectId','screen','writingSpace']);
  assert.deepEqual(result.writingSpace,{panels:[],noteCount:1,available:[{id:'chapters',title:'Chapters'}]});
  await assert.rejects(run(v,'studio_chapter_read',{chapter_no:1}),/仅允许/);
});

test('design requests may only add one reviewed widget, and cannot switch screens', async t=>{
  const {v,turn}=env(t);
  const opened=[];
  v.writer.space={state:{items:[{kind:'note',key:'外部/私密.md',lane:'left'},{kind:'info',lane:'right'}]},
    open:(item,lane)=>opened.push({...item,lane})};
  const snapshot=state(v);
  assert.equal(snapshot.writingSpace.noteCount,1);
  assert.equal(snapshot.panels.info,true);
  assert.equal(snapshot.panels.memory,false);
  assert.ok(!JSON.stringify(snapshot).includes('私密'));
  turn.design=true;
  reviewChoice=close=>close(true);
  await assert.rejects(run(v,'studio_open_chapter',{chapter_no:1}),/切换/);
  await assert.rejects(run(v,'studio_component_remove',{name:'创作笔记'}),/仅允许/);
  const proposal={name:'卡片',type:'library',project_id:'p'};
  assert.equal((await run(v,'studio_component_add',proposal)).status,'applied');
  assert.deepEqual(opened,[{kind:'widget',key:'卡片',lane:'right'}]);
  await assert.rejects(run(v,'studio_component_add',{...proposal,name:'另一张'}),/已修改/);
  assert.equal(v.layout().custom.length,1);
});

test('typing a side draft during review prevents the pending assistant edit from overwriting it',async t=>{
  const {v,turn,text,disk,doc}=env(t);
  const editor={getValue:()=>text,getCursor:side=>({line:1,ch:side==='to'?2:1})};
  const target=turn.target=editorTarget(v,'selection',editor,doc);
  const key=JSON.stringify(['p','work/one.md']);
  reviewChoice=close=>{
    v.settings.writingDrafts[key]={text:'未保存片段'};
    close(true);
  };
  await assert.rejects(run(v,'studio_target_patch',{project_id:'p',target_id:target.id,replace:'晴'}),/草稿/);
  assert.equal(disk(),text);
  assert.equal(v.settings.writingDrafts[key].text,'未保存片段');
});

test('only an explicit indexed material selection is editable and its original can be restored',async t=>{
  const {v,turn,text,disk}=env(t);
  const doc={rel_path:'one.md',doc_type:'setting',title:'车站设定'};
  v.documents=[doc];v.chapters=()=>[];
  const editor={getValue:()=>text,getCursor:side=>({line:1,ch:side==='to'?2:1})};
  const target=turn.target=editorTarget(v,'selection',editor,doc);
  assert.equal(target.material,'setting');
  assert.equal(state(v).chapter,null);
  const anchor=transcript([{role:'assistant',text:'试改',target}])[0].target;
  assert.equal(anchor.material,'setting');assert.equal(anchor.text,undefined);
  const args={project_id:'p',target_id:target.id};
  assert.equal((await run(v,'studio_target_read',args)).text,'雨');
  await assert.rejects(run(v,'studio_chapter_patch',{project_id:'p',rel_path:doc.rel_path,append:'改'}),/目标/);
  turn.readOnly=true;
  await assert.rejects(run(v,'studio_target_patch',{...args,replace:'雪'}),/只读/);
  turn.readOnly=false;
  let reviewTitle;
  reviewChoice=(close,title)=>{reviewTitle=title;close(false);};
  assert.equal((await run(v,'studio_target_patch',{...args,replace:'雪'})).status,'rejected');
  assert.equal(disk(),text);assert.equal(reviewTitle,'审阅资料修改');
  reviewChoice=close=>close(true);
  const result=await run(v,'studio_target_patch',{...args,replace:'雪'});
  assert.equal(disk(),'开始\r\n雨雪雨\r\n末尾');
  await assert.rejects(reviewTarget(v,anchor,'霜'),/变化/);
  await v.review.undo(result.revision);
  assert.equal(disk(),text);
  v.documents=[];
  await assert.rejects(reviewTarget(v,anchor,'霜'),/移动|分类/);
  assert.equal(disk(),text);
});
test('a pinned library exposes its own folders, supports narrower searches and rejects stale targets',async t=>{
  const {v,project,turn}=env(t);
  const name = '人物', args={name,project_id:'p'};
  v.documents = ['北/街道.md','北/主角/肖像.md','南/肖像.md'].map(rel_path=>({rel_path,doc_type:'setting'}));
  v.settings.layouts.p = {custom:[{name,type:'library',source:{folder:'北'}}],notes:{人物:'原笔记'}};
  turn.target = widgetTarget(project,v.layout(),name);
  const info = await run(v,'studio_target_read',{project_id:'p',target_id:turn.target.id});
  assert.equal(info.library.count,2);
  assert.deepEqual(info.component.source,{folder:'北'});
  const read = await run(v,'studio_component_read',args);
  assert.equal(read.library.count,2);
  const cli=command(['library-list','--component',name,'--query','肖像']);
  const list = await run(v,cli.name,cli.args);
  assert.equal(list.count,1);
  assert.equal(list.groups[0].folder,'北/主角');
  await assert.rejects(run(v,'studio_library_list',{component:'创作笔记'}),/资料库/);
  v.layout().custom[0].source={folder:'南'};
  await assert.rejects(run(v,'studio_component_update',{...args,source:{}}),/已变化/);
  turn.target=null;
  await assert.rejects(run(v,'studio_component_set',{...args,version:read.version,text:'覆盖'}),/已变化/);
  assert.equal(v.layout().notes.人物,'原笔记');
});

test('reviewing and undoing an agent change keeps newer independent notes and positions',async t=>{
  const {v}=env(t);
  reviewChoice=close=>close(true);
  const args={project_id:'p',name:'创作笔记'};
  const {version}=await run(v,'studio_component_read',args);
  const result=await run(v,'studio_component_set',{...args,version,text:'新版本'});
  v.layout().positions={创作笔记:{x:40,y:85}};
  v.layout().notes.其他='新内容';
  const undo=await v.review.undo(result.revision);
  assert.equal(undo.status,'applied');
  assert.deepEqual(v.layout().notes,{创作笔记:'甲乙',其他:'新内容'});
  assert.deepEqual(v.layout().positions,{创作笔记:{x:40,y:85}});
  await v.review.undo(undo.revision);
  assert.equal(v.layout().notes.创作笔记,'新版本');
  v.layout().notes.创作笔记='本地最新';
  await assert.rejects(v.review.undo(result.revision),/已有改动/);
  assert.equal(v.layout().notes.创作笔记,'本地最新');
});
function noteEnvironment(t) {
  const {v, project}=env(t);
  const root=path.dirname(project.root_path), file={path:'收集箱/随记.md'};
  const disk=path.join(root,file.path);
  fs.mkdirSync(path.dirname(disk));
  fs.writeFileSync(disk,'---\r\ntag: 笔记\r\n---\r\n\r\n原文');
  const read=()=>fs.readFileSync(disk,'utf8');
  v.editorDocument=()=>null;
  v.app.vault={getAbstractFileByPath:name=>name===file.path?file:null,read:async()=>read(),
    process:async(f,update)=>fs.writeFileSync(disk,update(read()))};
  const open=()=>new NoteDocument(v,file.path);
  return {v,file,disk,read,open};
}
test('a vault note opens independently of a book, keeps drafts across reopen, preserves CRLF and undo',async t=>{
  const {v,read,open}=noteEnvironment(t);
  const before=read();
  const note=open();
  const text=await note.read();
  await note.update(text+' 新段');
  assert.equal(read(),before);
  const again=open();
  await again.read();
  assert.equal(again.draft.text,text+' 新段');
  const done=await again.save(again.draft.text);
  assert.equal(read(),before+' 新段');
  assert.equal(again.draft,undefined);
  reviewChoice=close=>close(true);
  await v.review.undo(done.revision);
  assert.equal(read(),before);
});
test('a completed save never discards a new draft written after reopening the panel',async t=>{
  const {v,open,read}=noteEnvironment(t);
  const first=open();
  await first.read();
  await first.update('第一稿');
  await assert.rejects(first.save('另一份旧文'),/草稿已更新/);
  const write=v.app.vault.process;
  v.app.vault.process=async (...args)=>{
    const reopened=open();
    await reopened.read();
    await reopened.update('继续写的新内容');
    await write(...args);
  };
  await first.save('第一稿');
  assert.equal(read(),'第一稿');
  assert.equal(first.draft.text,'继续写的新内容');
  const latest=open();
  await latest.read();
  assert.equal(latest.conflict,true);
});
test('external note changes block saving and preserve the draft until explicit merge',async t=>{
  const {v,disk,read,open}=noteEnvironment(t);
  const note=open();await note.read();
  await note.update('本地草稿');
  fs.writeFileSync(disk,'其他编辑器');
  await assert.rejects(note.save(note.draft.text),/已变化/);
  const next=open();await next.read();
  assert.ok(next.conflict);
  await assert.rejects(next.save(next.draft.text),/已变化/);
  assert.equal(read(),'其他编辑器');
  await next.update('已合并',true);
  await next.save('已合并');
  assert.equal(read(),'已合并');
  v.activeProjectId='new';
  await assert.rejects(next.save('过期'),/切换/);
  assert.equal(read(),'已合并');
});
test('a writing panel cannot write the native chapter or a moved vault file',async t=>{
  const {v,read,file,open}=noteEnvironment(t);
  const note=open(),before=read();
  await note.read();
  v.writer.imm={file};
  await assert.rejects(note.save('冲突'),/正文编辑器/);
  v.writer.imm=null;
  file.path='别处.md';
  await assert.rejects(note.save('移动'),/移动/);
  assert.equal(read(),before);
});
