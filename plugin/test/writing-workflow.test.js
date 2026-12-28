'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {validate}=require('../../bridge/tools');
const {loadSpace,layoutSnapshot,saveGroup,panelId}=require('../src/writing-layout');
const {renameWritingFiles}=require('../src/writing-files');
const {checkScope}=require('../src/targets');
const original=Module._load;
Module._load=function(name) {
  if (name==='obsidian') return {};
  return original.apply(this,arguments);
};
const {availablePanels,arrange}=require('../src/writing-arrange');
const {dragFrame,dropLane}=require('../src/writing-drag');
const {pointReading,wantsComponent,wantsArrangement,quickActions}=require('../src/assistant-context');
const {reviewContext,losesEvidence}=require('../src/review');
Module._load=original;

test('existing panels and new components have different scopes in immersive writing',()=>{
  const ctx={project:{id:'book'},screen:'immersive',chapter:{},readOnly:false};
  for (const text of ['Add the Story memory panel on the left','把全局记忆组件移到右边',
    '把章节目录放在左边，作品相关放在右栏','Dock the Chapters panel']) {
    assert.equal(wantsArrangement(ctx,text),true,text);
    assert.equal(wantsComponent(ctx,text),false,text);
    for (const guard of [{screen:'desk'},{readOnly:true},{target:{id:1}}]) {
      assert.equal(wantsArrangement({...ctx,...guard},text),false);
    }
  }
  for (const text of ['设计一个新组件','Create a new chapter panel','设计一张左侧资料卡']) {
    assert.equal(wantsArrangement(ctx,text),false);
    assert.equal(wantsComponent(ctx,text),true);
  }
  const action=quickActions({context:()=>ctx}).find(([name])=>name==='排列面板');
  assert.equal(wantsArrangement(ctx,action[1]),true);
  const v={activeProjectId:'book',assistant:{turn:{projectId:'book',arranging:true}}};
  checkScope(v,'studio_get_state',{});
  checkScope(v,'studio_space_arrange',{});
  for (const name of ['studio_component_add','studio_chapter_patch','studio_open_chapter','studio_library_read']) {
    assert.throws(()=>checkScope(v,name,{}));
  }
  v.assistant.turn.applied=true;
  assert.throws(()=>checkScope(v,'studio_space_arrange',{}));
});

test('English selections use line numbers, not chapter labels', t=>{
  const {setLanguage,lineLabel}=require('../src/i18n');
  setLanguage('en');t.after(()=>setLanguage('zh'));
  assert.equal(lineLabel(25),'Line 25');
  assert.equal(lineLabel(4,7),'Lines 4–7');
});

test('review starts on the edited line and reports lost evidence without matching frontmatter',()=>{
  const header='---\r\nnovel_memory:\r\n  - quote: old\r\n---\r\n';
  const edit={before:header+'start old end\r\nlast',after:header+'start new end\r\nlast',
    offset:header.length+6,removed:'old',inserted:'new'};
  assert.deepEqual(reviewContext(edit),{left:'start ',right:' end'});
  assert.equal(losesEvidence(edit,[{quote:'old'}]),true);
  assert.equal(losesEvidence(edit,[{quote:'unrelated'}]),false);
  assert.equal(losesEvidence({...edit,after:edit.after+' old'},[{quote:'old'}]),false);
  assert.equal(losesEvidence(edit,null),false);
});

test('blank layouts retain the previous panel positions and follow folder renames after reload',()=>{
  const old=loadSpace({items:[{kind:'note',key:'Draft/File.md',lane:'float',frame:{x:78,y:51,width:315,height:222}}]});
  const fresh=loadSpace({items:[],previous:{...old,previous:old,groups:['ignored']}});
  assert.deepEqual(fresh.previous,layoutSnapshot(old));
  assert.deepEqual(fresh.items,[]);
  renameWritingFiles({writingSpaces:{book:fresh}},'Draft','Draft/Old');
  assert.equal(fresh.previous.items[0].key,'Draft/Old/File.md');
  assert.equal(fresh.previous.items[0].frame.y,51);
  assert.ok(!JSON.stringify(fresh).includes('ignored'));
});

test('dragging can recover a hidden rail, and a folded preview remembers the expanded height',()=>{
  const bounds={left:0,right:1100,top:95,bottom:795,width:1100,height:700};
  const rail=(hidden,left,right)=>({box:{hidden,getBoundingClientRect:()=>({left,right})}});
  const rails={left:rail(true,0,0),right:rail(false,900,1100)};
  assert.equal(dropLane(bounds,rails,11,140),'left');
  assert.equal(dropLane(bounds,rails,70,140),'float');
  assert.equal(dropLane(bounds,rails,900,140),'right');
  assert.equal(dropLane(bounds,rails,26,62),'float');
  const fit=dragFrame({collapsed:true,lane:'left',frame:{width:301,height:369}},{width:234,height:40},bounds,1050,780);
  assert.deepEqual(fit.display,{width:301,height:40,x:793,y:654});
  assert.equal(fit.saved.height,369);
});

test('AI layout proposals have a narrow, validated set of panels and preserve untouched data',()=>{
  const state=loadSpace({items:[{kind:'note',key:'Unrelated/Private.md',lane:'right'},
    {kind:'globalMemory',lane:'right',collapsed:true},{kind:'chapters',lane:'left'}]});
  saveGroup(state,'My notes');
  const catalog=availablePanels({quickRows:[{kind:'chapters'},{kind:'globalMemory'},
    {kind:'widget',key:'My:Cast'},{kind:'note',key:'Unrelated/Private.md'},{kind:'template',key:'notes'}]});
  assert.deepEqual(catalog.map(p=>p.id),['chapters','globalMemory','widget:My:Cast']);
  const args={project_id:'book',left:['globalMemory','chapters'],float:['widget:My:Cast']};
  validate('studio_space_arrange',args);
  const next=arrange(state,catalog,args);
  assert.deepEqual(next.items.map(panelId),['globalMemory:','chapters:','widget:My:Cast','note:Unrelated/Private.md']);
  assert.equal(next.items[0].lane,'left');
  assert.ok(!next.items[0].collapsed);
  assert.equal(next.items[2].lane,'float');
  assert.deepEqual(next.items.at(-1),state.items[0]);
  assert.deepEqual(state.groups[0].layout,layoutSnapshot(state));
  assert.throws(()=>arrange(state,catalog,{right:['note:Unrelated/Private.md']}));
  assert.throws(()=>arrange(state,catalog,{left:['widget:Nonexistent']}));
  for (const bad of [{},{left:[]},{left:['x','x']},{left:['x'],right:['x']},{left:'chapters'},{left:[true]},
    {right:[{}]},{float:['a'.repeat(81)]},{left:Array.from({length:25},(_,i)=>String(i))},{top:['a']}]) {
    assert.throws(()=>validate('studio_space_arrange',{project_id:'book',...bad}));
  }
  for (const scope of [{readOnly:true},{design:true},{target:{kind:'widget',name:'My:Cast'}},{applied:true}]) {
    const v={activeProjectId:'book',assistant:{turn:{projectId:'book',...scope}}};
    assert.throws(()=>checkScope(v,'studio_space_arrange',args));
  }
});

test('a repeated word in reading mode keeps the selected occurrence',()=>{
  let pinned;
  const a={points:new WeakMap(),v:{activeProjectId:'book'},pin:t=>{pinned=t;}};
  const node={textContent:'wind, wind',contains:()=>true,dataset:{}};
  pointReading(a,node,{doc_type:'chapter',chapter_no:1,rel_path:'one.md'},'## wind, wind',0);
  const range={toString:()=>'wind',cloneRange:()=>({selectNodeContents(){},setEnd(){},toString:()=>'wind, '})};
  a.points.get(node)({edit:true,range});
  assert.equal(pinned.text,'wind');
  assert.deepEqual(pinned.from,{line:0,ch:9});
  assert.deepEqual(pinned.to,{line:0,ch:13});
});
