'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { changeLayout, definitions, componentProposal, types } = require('../src/layout');
const { librarySummary, sourceFolders, widgetDocuments } = require('../src/materials');
const { tools, validate } = require('../../bridge/tools');
const { command } = require('../../bridge/ns');
const project = { name:'临时书', id:'p' };
const source = { folder:'设定集/人物', doc_type:'setting', query:'肖像' };
const card = { name:'人物设定', type:'library', source };
const docs = ['设定集/人物/肖像.md','设定集/人物/配角/肖像.md','设定集/人物志/肖像.md',
  '设定集/人物/履历.md','肖像.md','设定集/人物/附录/肖像.md','设定集/人物/肖像二.md']
  .map((rel_path, i) => ({ rel_path, doc_type:i===5?'chapter':i===6?'outline':'setting' }));

test('manual creation, MCP, CLI and agent proposals agree on the library source', () => {
  validate('studio_component_add', card);
  const proposal = componentProposal(JSON.stringify(card));
  const cli = command(['component-add','--type','library','--name',card.name,'--folder',source.folder,
    '--doc-type','setting','--query',source.query]);
  assert.deepEqual(cli.args,card);
  assert.deepEqual(proposal,card);
  const typeSchema = tools.find(t => t.name==='studio_component_add').inputSchema.properties.type;
  assert.deepEqual(typeSchema.enum, Object.keys(types));
  const saved = changeLayout(project, {}, 'add', proposal);
  const widget = definitions(project, saved).find(c => c.name===card.name);
  assert.deepEqual(widget.source,source);
  assert.deepEqual(librarySummary(docs, widget.source),{count:2,folders:[
    {folder:'设定集/人物',count:1},{folder:'设定集/人物/配角',count:1},
  ]});
  assert.equal(widgetDocuments(docs, widget).length, 2);
  assert.deepEqual(sourceFolders(docs), ['.', '设定集','设定集/人物','设定集/人物/配角','设定集/人物志']);
});

test('changing or resetting a library source preserves notes and unrelated settings', () => {
  const title = '人物肖像';
  const initial = { custom:[card], notes:{[card.name]:'手写'}, sizes:{[card.name]:{width:300,height:200}} };
  const renamed = changeLayout(project, initial, 'update',{ name:card.name, new_name:title });
  assert.deepEqual(renamed.custom[0],{ ...card, name:title });
  assert.equal(renamed.notes[title],'手写');
  const changed = changeLayout(project, renamed, 'update',{ name:title, source:{ folder:'.' } });
  assert.deepEqual(changed.custom[0].source,{folder:'.'});
  assert.equal(widgetDocuments(docs, changed.custom[0]).length, 1);
  const cli = command(['component-update','--name',title,'--clear-source']);
  assert.deepEqual(cli.args,{ name:title,source:{} });
  const reset = changeLayout(project, changed,'update',cli.args);
  assert.deepEqual(reset.custom,[{name:title,type:'library'}]);
  assert.deepEqual(reset.notes,renamed.notes);
  assert.deepEqual(reset.sizes,renamed.sizes);
  assert.deepEqual(initial.custom[0],card);
  const note = changeLayout(project, changed,'update',{name:title,type:'notes'});
  assert.deepEqual(note.custom,[{name:title,type:'notes'}]);
  assert.deepEqual(note.notes,renamed.notes);
});

test('invalid source settings are isolated, never interpreted as a request for all materials', () => {
  for (const bad of [null,[],{folder:'../资料'},{folder:'./资料'},{folder:'C:\\tmp'},{folder:'/根'},
    {folder:'a//b'},{doc_type:'chapter'},{field:'anything'},{query:' '},{query:'\n1'},{query:'a'.repeat(161)}]) {
    const invalid = { ...card,source:bad };
    assert.equal(componentProposal(JSON.stringify(invalid)),null);
    assert.throws(() => validate('studio_component_add',invalid));
    assert.throws(() => changeLayout(project, {}, 'add',invalid));
    const widget = definitions(project,{custom:[invalid]}).find(w=>w.name===card.name);
    assert.ok(widget.sourceError);
    assert.deepEqual(widgetDocuments(docs,widget),[]);
    const recovered = changeLayout(project, {custom:[invalid]}, 'update',{name:card.name,source:{}});
    assert.deepEqual(recovered.custom,[{name:card.name,type:'library'}]);
  }
  for (const type of ['notes','motif','beliefs']) {
    assert.throws(() => validate('studio_component_add',{...card,type}));
    assert.equal(componentProposal(JSON.stringify({...card,type})),null);
    assert.throws(() => changeLayout(project, { custom:[{name:card.name,type}] }, 'update',{ name:card.name,source }));
  }
  assert.throws(() => command(['component-update','--name','某某','--clear-source','--folder','设定集']));
  assert.throws(() => command(['component-add','--type','library','--name','某某','--floder','设定集']));
  assert.throws(() => command(['component-remove','--name','甲','乙']));
});
