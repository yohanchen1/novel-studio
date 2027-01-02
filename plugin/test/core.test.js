'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadSettings, chapters, chapterName, sortedProjects, vaultPath, chapterFileName, bodyText, textStats } = require('../src/core');
const { definitions, arrange, changeLayout } = require('../src/layout');
const { validate, tools } = require('../../bridge/tools');

test('theme and layout migration keeps custom work and independent defaults', () => {
  const one = loadSettings({ themePreset:'custom', theme:{ text:'#787878' }, fabPos:{x:2,y:4},
    layouts:{ abc:{ positions:{ foo:{x:3,y:4} } } }, immersivePanels:{ info:false }, covers:{abc:'test'} });
  const two = loadSettings();
  assert.equal(one.theme.text, '#787878');
  assert.equal(one.immersivePanels.info, false);
  assert.equal(one.immersivePanels.chapters, true);
  assert.equal(one.layouts.abc.positions.foo.y, 4);
  assert.equal(one.covers.abc, 'test');
  assert.equal(one.fabPos.x, 2);
  assert.deepEqual(two.layouts, {});
  assert.equal(two.immersivePanels.info, true);
});
test('chapters honor file identity and a prelude comes before another chapter 1', () => {
  const docs = ['<center>第一章：开头</center>', '第0001章-序幕', '第二章'].map((title,i) => ({
    rel_path:'正文/' + i + '.md', chapter_no: i < 2 ? 1 : 2, title, doc_type:'chapter',
  }));
  assert.deepEqual(chapters([...docs, {doc_type:'setting'}]).map(chapterName), ['第 1 章 · 序幕','第 1 章 · 开头','第 2 章']);
  assert.equal(bodyText('---\r\na: 1\r\n---\r\n正文\r\n'), '正文\n');
});
test('text statistics match normalized Markdown and Unicode code points', () => {
  const samples = [
    '', ' \t\n　\r\n\u00a0', '正文😀\r\n第二行\n', '\ud800x\udc00\ud800\udc00',
    '\ufeff---\r\ntitle: 测试\r\n---\r\n  正文😀\r\n\u2028\n尾',
    '---\na: 1\n---', '---\nunterminated\r\n',
    '\t\v\f\r\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\n\u0085',
  ];
  for (const markdown of samples) {
    const body = bodyText(markdown);
    assert.deepEqual(textStats(markdown), {
      characters: Array.from(body).length,
      nonemptyLines: body.split('\n').filter(line => line.trim()).length,
    });
  }
});
test('a saved shelf order is stable when a book is added', () => {
  const projects = ['海风','新书','新增','灯塔'].map((name,id) => ({ id, name }));
  assert.deepEqual(sortedProjects(projects, []).map(p=>p.id), [0,1,2,3]);
  assert.deepEqual(sortedProjects(projects,[3,1]).map(p=>p.id), [3,1,0,2]);
});
test('file names and paths must stay under the active project', () => {
  const root = path.resolve('vault');
  const project = { root_path: path.join(root,'book') };
  assert.equal(vaultPath(root,project,chapterFileName(4,'测试')), 'book/正文/第0004章-测试.md');
  for (const bad of ['../foo.md','C:/foo.md','./foo','a/../b.md','a//b.md','a\\b.md','/file.md','']) {
    assert.equal(vaultPath(root,project,bad), null);
  }
  assert.equal(vaultPath(root,{ root_path:path.resolve('elsewhere') },'章.md'), null);
  assert.throws(() => chapterFileName(1,'../test'));
  assert.throws(() => chapterFileName(-1,'标题'));
});
const p = { name:'新书' };
test('custom widgets use declared sources and preserve notes on rename', () => {
  const a = changeLayout(p, {}, 'add', {name:'笔记',type:'notes'});
  a.notes = {'笔记':'原样保留'};
  const b = changeLayout(p, a, 'update', {name:'笔记',new_name:'设定'});
  assert.equal(a.notes.笔记,'原样保留'); assert.equal(b.notes.设定,'原样保留');
  const c = changeLayout(p,b,'remove',{name:'设定'});
  assert.deepEqual(c.notes, {});
  for (const name of ['__proto__','constructor','人物关系','   ']) {
    assert.throws(()=>changeLayout(p,{},'add',{name,type:'notes'}));
  }
  assert.throws(()=>changeLayout(p,{},'add',{name:'测试',type:'code'}));
  assert.throws(()=>changeLayout(p,{},'move',{name:'人物关系',x:NaN,y:11}));
});
test('saved coordinates reflow into bounds at 5 widths with no overlaps', () => {
  const layout = { positions:{ '人物关系':{x:25,y:20}, '伏笔追踪':{x:298,y:18},
    '时间线':{x:320,y:182},'创作笔记':{x:33,y:187},'记忆中心':{x:12,y:366} } };
  const widgets = definitions(p,layout);
  const saved = JSON.stringify(widgets);
  for (const width of [154,258,520,918,1350]) {
    const boxes = arrange(widgets,width);
    for (const [i, box] of boxes.entries()) {
      assert(box.x>=0 && box.x+box.width<=width && box.y>=0);
      for (const other of boxes.slice(i+1)) assert(
        box.x+box.width<=other.x || other.x+other.width<=box.x ||
        box.y+box.height<=other.y || other.y+other.height<=box.y, 'overlap at ' + width);
    }
  }
  assert.equal(JSON.stringify(widgets),saved);
});
test('MCP declarations reject unknown properties, types and methods', () => {
  assert.equal(tools.length,new Set(tools.map(t=>t.name)).size);
  validate('studio_chapter_patch',{find:'甲',replace:''});
  assert.throws(()=>validate('studio_component_move',{name:'记忆中心',x:-10,y:'5'}));
  assert.throws(()=>validate('studio_component_add',{name:'JS',type:'code'}));
  assert.throws(()=>validate('studio_get_state',{force:true}));
  assert.throws(()=>validate('studio_unknown',{}));
});
