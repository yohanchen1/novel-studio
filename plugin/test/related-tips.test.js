'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// The UI helpers only need Obsidian when a control is actually rendered.
const originalLoad = Module._load;
Module._load = function(request, ...args) {
  if (request === 'obsidian') return {};
  return originalLoad.call(this, request, ...args);
};
const { orderedTips, tipList, saveTips, submitsTip } = require('../src/related-tips');
Module._load = originalLoad;

test('ideas are scoped to a book and sorted with pinned entries first', () => {
  const settings = { relatedTips: {
    a:[{id:'old',text:'旧',createdAt:1}, {id:'new',text:'新',createdAt:3},
      {id:'pin',text:'置顶',createdAt:2,pinned:true}, null],
    b:[{id:'other',text:'另一本',createdAt:4}]
  } };
  assert.deepEqual(orderedTips(settings,'a').map(t=>t.id), ['pin','new','old']);
  assert.deepEqual(orderedTips(settings,'b').map(t=>t.id), ['other']);
  assert.deepEqual(tipList(settings,'missing'), []);
  assert.equal(settings.relatedTips.a[0].id,'old');
});

test('only plain Enter submits outside composition', () => {
  const enter = {key:'Enter'};
  assert.equal(submitsTip(enter,false),true);
  for (const event of [{...enter,shiftKey:true},{...enter,isComposing:true},
    {...enter,keyCode:229},{...enter,ctrlKey:true},{...enter,altKey:true},{...enter,metaKey:true}]) {
    assert.equal(submitsTip(event,false),false);
  }
  assert.equal(submitsTip(enter,true),false);
  assert.equal(submitsTip({key:'a'},false),false);
});

test('concurrent writes retain other books and serialize saves', async () => {
  const settings = { relatedTips:{a:[],b:[]} };
  let active=0, maxActive=0;
  const snapshots=[];
  const plugin={saveSettings:async()=>{
    active++; maxActive=Math.max(active,maxActive);
    await new Promise(resolve=>setTimeout(resolve,5));
    snapshots.push(structuredClone(settings.relatedTips)); active--;
  }};
  const v={settings,plugin};
  await Promise.all([
    saveTips(v,'a',items=>[{id:'a1',text:'一'},...items]),
    saveTips(v,'b',items=>[{id:'b1',text:'二'},...items]),
    saveTips(v,'a',items=>[{id:'a2',text:'三'},...items])
  ]);
  assert.equal(maxActive,1);
  assert.deepEqual(settings.relatedTips.a.map(t=>t.id),['a2','a1']);
  assert.deepEqual(settings.relatedTips.b.map(t=>t.id),['b1']);
  assert.equal(snapshots.length,3);
});

test('a failed save restores the prior list and does not block later writes', async () => {
  const original=[{id:'old',text:'原文'}];
  const settings={relatedTips:{a:original,b:[{id:'b',text:'其他'}]}};
  let calls=0;
  const v={settings,plugin:{saveSettings:async()=>{ if (++calls===1) throw Error('disk'); }}};
  await assert.rejects(saveTips(v,'a',()=>[]),/disk/);
  assert.equal(settings.relatedTips.a,original);
  assert.equal(settings.relatedTips.b[0].id,'b');
  assert.equal(calls,2);
  await saveTips(v,'a',items=>[...items,{id:'new',text:'新文'}]);
  assert.deepEqual(settings.relatedTips.a.map(t=>t.id),['old','new']);
});
