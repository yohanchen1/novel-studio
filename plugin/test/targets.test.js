'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { targetAt, quoteTarget, chapterTarget, rangeEdit, widgetTarget, widgetEdit, checkScope, targetInfo, textPosition } = require('../src/targets');
const { transcript } = require('../src/sessions');
const { changeLayout, componentProposal } = require('../src/layout');
const { validate } = require('../../bridge/tools');
const { promptBlocks } = require('../src/prompt');
const doc={rel_path:'正文/1.md',chapter_no:1,doc_type:'chapter'};
const project={id:'book',name:'book'};
const text='标题\n🐈去去去\n尾声';
const point=(line,ch)=>({line,ch});
const editTarget=()=>targetAt('book',doc,text,point(1,3),point(1,4));
test('an exact selection disambiguates identical words on the same line, Unicode and CRLF',()=>{
  const target=editTarget();
  const patch=rangeEdit(text.replaceAll('\n','\r\n'),target,'来\n$&');
  assert.equal(patch.after,'标题\r\n🐈去来\r\n$&去\r\n尾声');
  assert.equal(patch.line,2); assert.equal(patch.removed,'去');
  assert.throws(()=>rangeEdit(text+'变',target,'来'),/变/);
  assert.throws(()=>rangeEdit(text,{...target,text:'wrong'},'来'),/不匹配/);
  assert.throws(()=>targetAt('book',doc,text,point(1,1),point(1,3)),/位置/);
  assert.throws(()=>targetAt('book',doc,text,point(8,0),point(8,1)),/位置/);
});
test('inserting at the cursor and replacing a multi-line range never guess at the end of the chapter',()=>{
  const target=targetAt('book',doc,text,point(1,2));
  assert.equal(target.mode,'insert');
  assert.equal(rangeEdit(text,target,'…').after,'标题\n🐈…去去去\n尾声');
  const wide=targetAt('book',doc,text,point(0,2),point(1,3));
  assert.equal(rangeEdit(text,wide,'').after,'标题去去\n尾声');
  assert.deepEqual(textPosition(text,5),point(1,2));
});
test('a note selection changes exactly one widget and preserves layout, other notes and user edits',()=>{
  const layout={custom:[{name:'线索',type:'notes'}],notes:{线索:'甲甲甲',草稿:'隐私'},positions:{线索:{x:1,y:2}}};
  const w=widgetTarget(project,layout,'线索',1,2);
  const {edit,preview}=widgetEdit(project,layout,w,'乙');
  assert.equal(preview.after,'甲乙甲');
  assert.deepEqual(JSON.parse(edit.after),{...layout,notes:{...layout.notes,线索:'甲乙甲'}});
  assert.equal(layout.notes.线索,'甲甲甲');
  assert.ok(!JSON.stringify(targetInfo(w)).includes('隐私'));
  assert.throws(()=>widgetEdit(project,{...layout,notes:{线索:'新'}},w,'乙'),/变/);
  assert.throws(()=>widgetEdit({...project,id:'other'},layout,w,'乙'),/作品/);
  assert.throws(()=>widgetEdit(project,layout,widgetTarget(project,layout,'人物关系'),'x'),/笔记|只读/);
});
test('the Bridge constrains each targeted request to its current object and expires it on stop',()=>{
  const target=editTarget();
  const v={activeProjectId:'book',assistant:{turn:{target,projectId:'book'}}};
  const args={project_id:'book',target_id:target.id,replace:'新'};
  checkScope(v,'studio_target_patch',args);
  assert.throws(()=>checkScope(v,'studio_target_patch',{...args,target_id:'old'}),/目标/);
  assert.throws(()=>checkScope(v,'studio_chapter_patch',{find:'去',replace:'新'}),/目标/);
  assert.throws(()=>checkScope(v,'studio_component_remove',{name:'叙事'}),/目标/);
  v.assistant.turn=null;
  assert.throws(()=>checkScope(v,'studio_target_patch',args),/目标/);
  v.assistant.turn={projectId:'book',readOnly:true};
  assert.throws(()=>checkScope(v,'studio_component_add',{name:'test'}),/只读/);
  assert.doesNotThrow(()=>checkScope(v,'studio_chapter_read',{}));
});
test('schemas and prompts support narrow edits, explicit references and CLI without broad exposure',()=>{
  const target=editTarget();
  validate('studio_target_patch',{project_id:'book',target_id:target.id,replace:''});
  assert.throws(()=>validate('studio_target_patch',{target_id:target.id,replace:'x'}));
  assert.throws(()=>validate('studio_target_patch',{project_id:'book',target_id:target.id,replace:0}));
  const blocks=promptBlocks({target,project,chapter:doc,at:1,refs:[{label:'证据',text:'线索'}]},'改这里',[]);
  const raw=blocks[0].text;
  for(const term of [target.id,'studio_target_patch','novel-studio','改这里','线索','正文/1.md','at=1']) assert.ok(raw.includes(term),term);
  assert.ok(!raw.includes('undefined'));
});
test('unique evidence can be edited after reopening, ambiguous or stale evidence never guesses',()=>{
  const q=quoteTarget('book',doc,text,'🐈去');
  const anchor=transcript([{role:'assistant',text:'reply',target:q}])[0].target;
  assert.equal(rangeEdit(text,anchor,'来').after,'标题\n来去去\n尾声');
  assert.throws(()=>rangeEdit(text+'new',anchor,'来'),/变化/);
  assert.throws(()=>quoteTarget('book',doc,text,'去'),/多次/);
  assert.throws(()=>quoteTarget('book',doc,text,'消失'),/变化/);
  const c=chapterTarget('book',doc,'---\ntitle: private\n---\n'+text);
  assert.equal(c.text,text);
  assert.equal(transcript([{role:'user',text:'question',target:c}])[0].target.text,undefined);
});
test('a local component proposal is declarative and limited to the same validated widget types',()=>{
  const data={name:'回声',type:'motif',text:'雨声'};
  assert.deepEqual(componentProposal(JSON.stringify(data)),data);
  assert.equal(changeLayout(project,{},'add',data).queries.回声,'雨声');
  assert.equal(changeLayout(project,{},'add',{...data,type:'notes'}).notes.回声,'雨声');
  for(const invalid of [{...data,type:'states'},{...data,type:'code'},{...data,name:'constructor'},{...data,expression:'foo'}]){
    assert.equal(componentProposal(JSON.stringify(invalid)),null);
  }
  assert.throws(()=>changeLayout(project,{},'add',{...data,text:'a\nb'}));
});

test('a single component in a JSON fence is a proposal, not code or an ambiguous multi-card edit',()=>{
  const json={name:'资料',type:'library'};
  const fence=['\x60\x60\x60json',JSON.stringify(json),'\x60\x60\x60'].join('\r\n');
  assert.deepEqual(componentProposal('建议使用资料库。\n'+fence+'\n待审阅。'),json);
  assert.equal(componentProposal(fence+'\n'+fence),null);
  assert.equal(componentProposal(fence.replace('json','js')),null);
  for (const bad of [{type:['notes']},{type:'motif',text:'a\nb'},{type:'notes',text:'\0'},{type:'library',script:'x'}]) {
    assert.equal(componentProposal(JSON.stringify({...json,...bad})),null);
  }
});
