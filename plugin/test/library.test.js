'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { libraryDocs, libraryGroups, isLibraryDoc, libraryTitle } = require('../src/materials');
const { changeLayout, definitions } = require('../src/layout');
const { validate, tools } = require('../../bridge/tools');
const { command } = require('../../bridge/ns');

const original = Module._load;
Module._load = function (id) {
  if (id === 'obsidian') return { Notice: class {} };
  return original.apply(this, arguments);
};
const ui = require('../src/ui');
ui.dialog = async () => false;
ui.actions = () => ({});
const { run, state } = require('../src/bridge');
const { Review } = require('../src/review');
const { pointDoc } = require('../src/assistant-context');
Module._load = original;

const DOCS = [
  { doc_type: 'chapter', rel_path: '正文/第0001章-序幕.md', chapter_no: 1, title: '序幕', char_len: 977 },
  { doc_type: 'setting', rel_path: '设定集/世界观.md', title: '世界观', char_len: 2562 },
  { doc_type: 'setting', rel_path: '设定集/主角卡.md', title: '主角卡', char_len: 1405 },
  { doc_type: 'outline', rel_path: '大纲/总纲.md', title: '总纲', char_len: 1726 },
  { doc_type: 'note', rel_path: '灵感.md', title: '灵感', char_len: 120 },
  { doc_type: 'review', rel_path: '审查报告/初审.md', title: '初审', char_len: 800 },
];

test('the library excludes chapters and groups the rest by folder', () => {
  assert.equal(isLibraryDoc(DOCS[0]), false);
  assert.equal(isLibraryDoc(DOCS[1]), true);
  assert.equal(libraryDocs(DOCS).length, 5);
  assert.equal(libraryDocs(DOCS, { doc_type: 'setting' }).length, 2);
  assert.equal(libraryDocs(DOCS, { folder: '大纲' }).length, 1);
  const groups = libraryGroups(DOCS);
  assert.deepEqual(groups.map(g => g.folder), ['大纲', '设定集', '审查报告', '']);
  assert.equal(groups.find(g => g.folder === '设定集').docs.length, 2);
  assert.equal(groups.at(-1).label, '（根目录）');
  assert.equal(libraryTitle({ rel_path: '设定集/世界观.md', title: '世界观' }), '世界观');
});

test('a new library uses indexed data and rejects generated body text on creation', () => {
  const p = { name: '新书' };
  const layout = changeLayout(p, {}, 'add', { name: '自选资料', type: 'library' });
  assert.equal(definitions(p, layout).some(w => w.name === '自选资料' && w.type === 'library'), true);
  assert.throws(()=>changeLayout(p,{},'add',{name:'作品相关',type:'library'}),/已内置/);
  assert.throws(() => changeLayout(p, {}, 'add', { name: '资料库', type: 'library', text: 'x' }));
  assert.throws(() => changeLayout(p, {}, 'add', { name: '坏类型', type: 'files' }));
});

test('the built-in library inherits old annotations and keeps each book’s scope independent', () => {
  const book = {name:'新书'};
  const old = {custom:[{name:'作品相关',type:'notes'}],notes:{作品相关:'原笔记'}};
  const related = (project,layout) => definitions(project,layout).filter(w=>w.name==='作品相关');
  assert.equal(related(book,old).length,1);
  assert.equal(related(book,old)[0].global,true);
  const next = changeLayout(book,old,'update',{name:'作品相关',source:{folder:'设定集'}});
  assert.equal(next.notes.作品相关,'原笔记');
  assert.equal(related(book,next)[0].source.folder,'设定集');
  assert.equal(related({name:'新书'})[0].source,undefined);
  assert.equal(related(book,old)[0].source,undefined);
  assert.throws(()=>changeLayout(book,next,'remove',{name:'作品相关'}));
  assert.throws(()=>changeLayout(book,next,'update',{name:'作品相关',new_name:'新名称'}));
});

test('nested folders and same-title files keep their full paths and can be filtered independently', () => {
  const docs = [...DOCS,
    { doc_type:'setting', rel_path:'设定集/过往/主角卡.md', title:'主角卡' },
    { doc_type:'setting', rel_path:'设定集/现在/主角卡.md', title:'主角卡' },
    { doc_type:'note', rel_path:'设定集归档/资料.md' },
    { doc_type:'note', rel_path:'../其他书/笔记.md' },
  ];
  assert.equal(libraryDocs(docs, { folder:'设定集' }).length, 4);
  assert.equal(libraryGroups(docs, { folder:'设定集' }).length, 3);
  assert.equal(libraryDocs(docs, { folder:'设定集/过往', query:'主角' }).length, 1);
  assert.equal(libraryDocs(docs, { folder:'.' }).length, 1);
  assert.equal(libraryDocs(docs, { query:'其他书' }).length, 0);
  assert.equal(libraryTitle({ rel_path:'资料/第一章分析.md' }), '第一章分析');
  assert.equal(command(['library-list','--query','主角']).args.query, '主角');
});

test('MCP declarations expose the library type and both library tools', () => {
  validate('studio_component_add', { name: '作品相关', type: 'library' });
  validate('studio_library_list', {});
  validate('studio_library_read', { rel_path: '设定集/世界观.md' });
  assert.throws(() => validate('studio_library_read', {}));
  assert.throws(() => validate('studio_library_list', { doc_type: 'chapter' }));
  assert.throws(() => validate('studio_component_add', { name: 'x', type: 'files' }));
  assert.equal(tools.length, new Set(tools.map(t => t.name)).size);
});

test('the CLI routes the library commands to their tools', () => {
  assert.equal(command(['library-list']).name, 'studio_library_list');
  assert.equal(command(['library-list', '--type', 'setting']).args.doc_type, 'setting');
  assert.equal(command(['library-read', '--rel', '设定集/世界观.md']).args.rel_path, '设定集/世界观.md');
  assert.throws(() => command(['library-list', '--type', 'chapter']));
});

function env(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-library-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = { id: 'p', name: 'book', root_path: path.join(root, 'work') };
  fs.mkdirSync(project.root_path);
  const settingPath = path.join(project.root_path, '设定集');
  fs.mkdirSync(settingPath);
  const text = '# 世界观\n\n两个世界之间存在相位差。\n';
  fs.writeFileSync(path.join(settingPath, '世界观.md'), text);
  const file = { path: 'work/设定集/世界观.md' };
  const doc = { doc_type: 'setting', rel_path: '设定集/世界观.md', title: '世界观', char_len: text.length };
  const chapter = { doc_type: 'chapter', rel_path: '正文/第0001章-序幕.md', chapter_no: 1 };
  const turn = { controller: new AbortController(), projectId: 'p', at: 1 };
  const v = {
    settings: { dbPath: path.join(root, 'test.db'), layouts: {} },
    app: { workspace: { getLeavesOfType: () => [] }, vault: { read: async () => text } },
    activeProjectId: 'p',
    activeProject: () => project,
    lastDoc: chapter,
    writer: { active: false },
    vaultBase: () => root,
    vaultRelOf: () => file.path,
    fileFor: () => file,
    documents: [chapter, doc],
    chapters: () => [chapter],
    plugin: { saveSettings: async () => {}, queueIndex: () => {}, callEngine: async () => ({}) },
    epoch: 1,
    layout: () => v.settings.layouts.p,
    render: () => {},
    updateCount: () => {},
    assistant: { turn, reportReview: () => {} },
  };
  v.review = new Review(v);
  return { v, turn, project, doc, text };
}

test('the bridge lists and reads non-chapter material and refuses chapters', async t => {
  const { v, turn, doc, text } = env(t);
  const list = await run(v, 'studio_library_list', { project_id: 'p' });
  assert.equal(state(v).library.count, 1);
  assert.equal((await run(v, 'studio_library_list', { query:'不存在' })).count, 0);
  assert.equal(list.count, 1);
  assert.equal(list.groups[0].folder, '设定集');
  assert.equal(list.groups[0].docs[0].rel_path, '设定集/世界观.md');
  const filtered = await run(v, 'studio_library_list', { project_id: 'p', doc_type: 'setting' });
  assert.equal(filtered.count, 1);
  assert.equal((await run(v, 'studio_library_list', { project_id: 'p', doc_type: 'outline' })).count, 0);
  const read = await run(v, 'studio_library_read', { project_id: 'p', rel_path: doc.rel_path });
  assert.equal(read.text, text);
  assert.equal(read.doc_type, 'setting');
  assert.ok(read.version);
  await assert.rejects(run(v, 'studio_library_read', { project_id: 'p', rel_path: '正文/第0001章-序幕.md' }), /资料/);
  await assert.rejects(run(v, 'studio_library_read', { project_id: 'p', rel_path: '不存在.md' }), /资料/);
  turn.readOnly = true;
  const still = await run(v, 'studio_library_read', { project_id: 'p', rel_path: doc.rel_path });
  assert.equal(still.text, text);
  await assert.rejects(run(v, 'studio_library_read', { project_id: 'another', rel_path: doc.rel_path }), /作品/);
  v.app.vault.read = async () => { v.fileFor = () => null; return text; };
  await assert.rejects(run(v, 'studio_library_read', { project_id:'p', rel_path:doc.rel_path }), /切换/);
});

test('clicking @ adds the exact material as a deduplicated reference without assigning a write target',async t => {
  const {v,doc,text}=env(t);
  const a={v,refs:[],target:null,points:new WeakMap(),refreshContext(){},recall(){},open(){}};
  const row={dataset:{}};
  const cite=pointDoc(a,row,doc);
  await cite();await cite();
  assert.equal(a.refs.length,1);
  assert.equal(a.refs[0].text,text);
  assert.equal(a.refs[0].path,doc.rel_path);
  assert.equal(a.target,null);
  assert.equal(row.dataset.nsPath,undefined);
});
