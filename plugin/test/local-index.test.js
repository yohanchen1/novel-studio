'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { LocalIndex, documentInfo } = require('../src/local-index');
const { loadSettings } = require('../src/core');
const Module = require('node:module');
const load = Module._load;
Module._load = function(name) { return name === 'obsidian' ? {} : load.apply(this,arguments); };
const { entriesOf } = require('../src/global-memory');
Module._load = load;

test('English chapter folders and headings use the same local index', () => {
  const file={stat:{mtime:1,size:10}};
  const chapter=documentInfo(file,'Chapters/Chapter 0012 - Harbor.md','# Chapter 12 · Harbor');
  assert.equal(chapter.chapter_no,12);
  assert.equal(chapter.doc_type,'chapter');
  assert.equal(documentInfo(file,'Outlines/Part one.md','# Outline').doc_type,'outline');
  assert.equal(documentInfo(file,'Worldbuilding/Maps.md','# Maps').doc_type,'setting');
});

test('moving a local project keeps its stable id', async()=>{
  const root=path.resolve('vault');
  const settings=loadSettings({localBooks:['first']});
  let folder='first';
  const db=new LocalIndex({settings,app:{vault:{adapter:{getBasePath:()=>root},
    getAbstractFileByPath:key=>key===folder?{children:[]}:null}}});
  const original=db.books()[0];
  folder='second';
  await db.run('project_relocate',{project:original.id,previous:original.root_path,root:path.join(root,folder)});
  assert.equal(db.books()[0].id,original.id);
  assert.equal(db.books()[0].name,'second');
});
test('a fresh installation indexes only the selected book and filters memory independently of the chapter', async () => {
  const files = new Map();
  const root = path.resolve('vault');
  const settings = loadSettings();
  const add = (name, text, records) => files.set(name,{path:name,text,stat:{mtime:1,size:text.length},records});
  add('Story/正文/第1章.md','# First\nA bell rang.',[
    {kind:'event',person:'Ada',text:'The bell rings',quote:'A bell rang.'},
    {kind:'state',person:'Ada',subject:'Location',text:'Dock'},
  ]);
  add('Story/正文/第2章.md','# Second\nAda takes the train.',[
    {kind:'state',person:'Ada',subject:'Location',text:'Station'},
    {kind:'relation',person:'Ada',subject:'Jo',text:'Friends'},
    {kind:'belief',person:'Ada',subject:'Bell',text:'A signal',truth:false},
  ]);
  add('Story/大纲/结构.md','The bell returns.');
  add('Other/正文/第1章.md','Outside the selected folder.');
  const vault = {
    adapter:{getBasePath:()=>root}, getMarkdownFiles:()=>[...files.values()],
    getAbstractFileByPath:key=>key==='Story'?{children:[]}:files.get(key),
    cachedRead:async file=>file.text,
  };
  const app = {vault,metadataCache:{getFileCache:file=>({frontmatter:{novel_memory:file.records}})}};
  const index = new LocalIndex({app, settings, saveSettings:async()=>{}});
  const {id:project} = await index.run('project_add',{root:path.join(root,'Story')});
  const result = await index.run('project_show',{project});
  assert.equal(result.documents.length,3);
  assert.equal(result.documents.filter(d=>d.doc_type==='chapter').length,2);
  assert.equal((await index.run('grep',{project,needle:'bell',doc_types:'chapter'})).length,1);
  const first = await index.run('memory_snapshot',{project,at:1});
  const full = await index.run('memory_snapshot',{project,at:null});
  assert.equal(first.per.Ada.states[0].value,'Dock');
  assert.equal(full.per.Ada.states[0].value,'Station');
  assert.equal(full.per.Ada.beliefs[0].is_true,false);
  assert.equal(full.per.Ada.relations.length,1);
  assert.equal(entriesOf(first).find(r=>r.key==='events').row.source.evidence_quote,'A bell rang.');
  assert.equal((await index.run('events_list',{project,chapter_min:2})).length,0);
  assert.equal((await index.run('index_project',{project})).updated,0);
  files.delete('Story/正文/第2章.md');
  await index.run('index_project',{project});
  assert.equal((await index.run('memory_snapshot',{project})).per.Ada.states[0].value,'Dock');
});
