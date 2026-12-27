'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {noteDraftId,draftEntries,renameWritingFiles}=require('../src/writing-files');
const {loadSpace,layoutSnapshot,saveGroup}=require('../src/writing-layout');

test('note and folder renames follow references across projects, closed groups and the previous layout',()=>{
  const note=key=>({kind:'note',key,lane:'left'});
  const source='素材/城市/广场.md', other='素材/城市二/广场.md', dest='旅行/广场.md';
  const a=loadSpace({items:[note(source),note(other),{kind:'widget',key:source}]});
  saveGroup(a,'校对');
  const previous=layoutSnapshot(a);
  a.items=[];
  const b=loadSpace({items:[note(source),note(dest)]});
  const drafts={ [noteDraftId('a',source)]:{version:'v',text:'一份'},[noteDraftId('b',source)]:{text:'另一份'},invalid:'保留'};
  const settings={writingSpaces:{a,b},writingDrafts:drafts};
  assert.equal(renameWritingFiles(settings,'素材/城市','旅行',previous),true);
  assert.equal(a.items.length,0);
  assert.deepEqual(a.groups[0].layout.items.map(i=>i.key),[dest,other,source]);
  assert.deepEqual(a.groups[0].layout,previous);
  assert.deepEqual(b.items,[note(dest)]);
  assert.equal(drafts[noteDraftId('a',dest)].text,'一份');
  assert.equal(drafts[noteDraftId('b',dest)].text,'另一份');
  assert.equal(draftEntries(drafts).length,2);
  assert.equal(drafts.invalid,'保留');
  assert.equal(renameWritingFiles(settings,dest,'旅行/站台.md'),true);
  assert.equal(b.items[0].key,'旅行/站台.md');
  assert.equal(renameWritingFiles(settings,'旅行','../不允许'),false);
  assert.equal(renameWritingFiles(settings,'旅行','.obsidian'),false);
  assert.equal(renameWritingFiles(settings,dest,'旅行/站台.md'),false);
});

test('a name collision does not clobber a draft or leave an inaccessible entry',()=>{
  const drafts={ [noteDraftId('p','旧.md')]:{text:'旧草稿'}, [noteDraftId('p','新.md')]:{text:'新草稿'} };
  const before=structuredClone(drafts);
  assert.equal(renameWritingFiles({writingDrafts:drafts},'旧.md','新.md'),false);
  assert.deepEqual(drafts,before);
  assert.equal(draftEntries(drafts).length,2);
});
