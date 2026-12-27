'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadSpace, saveGroup, layoutSnapshot, placePanel, panelId, railGeometry, fitFrame, reconcilePins} = require('../src/writing-layout');
const legacy = {chapters:true,info:true,memory:true,ai:true};

test('the old switches and widths seed independent, removable and movable panels', ()=>{
  const state = loadSpace(undefined,legacy,{left:310,right:270});
  assert.deepEqual(state.items.map(panelId),['chapters:','widget:作品相关','globalMemory:','info:','memory:','ai:']);
  assert.equal(state.items[1].lane,'right');
  assert.equal(state.left.width,310);
  const note = placePanel(state,{kind:'note',key:'设定/人物.md'},'right','info:');
  const widget = placePanel(state,{kind:'widget',key:'作品相关'},'right','note:设定/人物.md');
  assert.deepEqual(state.items.slice(2,4),[widget,note]);
  placePanel(state,note,'float');
  assert.equal(state.items.filter(i=>i.kind==='note').length,1);
  assert.deepEqual(loadSpace(JSON.parse(JSON.stringify(state)),legacy),state);
  assert.equal(loadSpace({items:[]},legacy).items.length,0);
});

test('an existing writing layout gains global memory once without overriding the saved groups',()=>{
  const saved={ version:1, items:[{kind:'widget',key:'作品相关'},{kind:'memory',lane:'left'}],
    right:{width:345}, groups:[{name:'旧组合',layout:{items:[{kind:'memory'}]}}] };
  const next=loadSpace(saved);
  assert.deepEqual(next.items.map(panelId),['widget:作品相关','globalMemory:','memory:']);
  assert.equal(next.items[2].lane,'left');
  assert.equal(next.right.width,345);
  assert.equal(next.groups[0].layout.items.length,1);
  next.items.splice(1,1);
  assert.deepEqual(loadSpace(next),next);
  assert.equal(loadSpace({version:1,items:[]}).items.length,0);
});

test('responsive rails never consume the manuscript or overwrite saved widths',()=>{
  const state=loadSpace(undefined,legacy,{left:310,right:460});
  const copy=structuredClone(state);
  for(const width of [260,360,630,760,880,1060,1270,1800]) {
    for(const dock of [0,Math.max(0,Math.min(430,width-450))]) {
      for (const side of ['left','right']) {
        const g=railGeometry(state,width,dock,side,side,false);
        const occupied=g.left+g.right-(g[g.overlay] || 0)+dock;
        assert.ok(width-occupied>=Math.min(width,432));
        assert.ok(g[side]>0);
        assert.ok(g[side]+dock<=width);
      }
      assert.deepEqual(railGeometry(state,width,dock,'left','right',true),{left:0,right:0,overlay:null});
    }
  }
  assert.deepEqual(state,copy);
});

test('stale or malformed configurations cannot duplicate notes or point outside the vault',()=>{
  const items = ['one.md','one.md','../out.md','/foo.md','a.txt','sub//note.md','.obsidian/private.md','A/B.md'].map(key=>({kind:'note',key,lane:'left'}));
  const space = loadSpace({items:[...items,{kind:'unknown'},{kind:'widget',key:'__proto__'},null]});
  assert.deepEqual(space.items.map(i=>i.key),['one.md','A/B.md']);
  const panel=placePanel(space,{kind:'widget',key:'一',frame:{x:2500,y:4200,width:800,height:600}},'float');
  const {x,y,width,height}=fitFrame(panel,320,400,0);
  assert.ok(x>=0 && y>=0 && x+width<=320 && y+height<=400);
  const next=reconcilePins(space,{custom:[{name:'一'}]},{custom:[{name:'二'}]});
  assert.equal(next.items.at(-1).key,'二');
  assert.equal(panel.key,'一');
});
test('named spaces persist panel coordinates only, follow renames and never share mutable layouts',()=>{
  const state=loadSpace(undefined,legacy);
  placePanel(state,{kind:'widget',key:'随手记',text:'不要复制原文'},'float');
  saveGroup(state,'草拟');
  assert.throws(()=>saveGroup(state,'草拟'),/同名/);
  assert.throws(()=>saveGroup(state,'  '),/组合名/);
  state.items=[];
  saveGroup(state,'专注');
  assert.equal(state.groups[0].layout.items.length,7);
  assert.equal(state.groups[1].layout.items.length,0);
  assert.equal(JSON.stringify(state.groups).includes('不要复制原文'),false);
  const renamed=reconcilePins(loadSpace(state),{custom:[{name:'随手记'}]},{custom:[{name:'线索'}]});
  assert.equal(renamed.groups[0].layout.items.at(-1).key,'线索');
  assert.equal(renamed.groups[0].layout.groups,undefined);
  const copy=layoutSnapshot(renamed.groups[0].layout);
  copy.items[0].collapsed=true;
  assert.equal(renamed.groups[0].layout.items[0].collapsed,undefined);
});
