'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Journal, digest } = require('../src/edits');
const { changeLayout } = require('../src/layout');
const { restoreLayout } = require('../src/layout-history');
const project = {id:'p',name:'示例书'};
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'studio-history-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const journal = new Journal({dbPath:path.join(root,'demo.db')},project.id);
  async function record(before, after) {
    const edit = {before:JSON.stringify(before),after:JSON.stringify(after)};
    const item = await journal.prepare('layout','编辑 · 设定',edit,'test');
    await item.commit();
    return journal.read(item.id);
  }
  return {journal,record};
}
const initial = {
  custom:[{name:'前',type:'notes'},{name:'设定',type:'library',source:{folder:'资料'}},{name:'后',type:'motif'}],
  notes:{设定:'旧笔记',前:'不要覆盖'},queries:{后:'光'},priority:'设定',sizes:{设定:{width:300,height:255}},
};
const restore = (entry, value) => JSON.parse(restoreLayout(entry,JSON.stringify(value)));

test('undo merges independent edits, keeps new notes, and blocks a newer edit to the same field',async t=>{
  const {record} = setup(t);
  const after = {...initial,notes:{...initial.notes,设定:'已修改'}};
  const entry = await record(initial,after);
  const moved = changeLayout(project,after,'move',{name:'设定',x:42,y:125});
  moved.notes.前 = '更新的内容';
  assert.deepEqual(restore(entry,moved),{...moved,notes:{...moved.notes,设定:'旧笔记'}});
  moved.notes.设定 = '作者后来又写了一行';
  assert.throws(()=>restore(entry,moved),/设定|改动/);
  const legacy = {before:entry.before,afterHash:entry.afterHash};
  assert.deepEqual(restore(legacy,after),initial);
  assert.throws(()=>restore(legacy,moved),/改动/);
});

test('undo for create, remove and rename preserves siblings and detects name collisions',async t=>{
  const {record} = setup(t);
  const add = changeLayout(project,initial,'add',{name:'草图',type:'notes'});
  const created = await record(initial,add);
  const annotated = {...add,notes:{...add.notes,草图:'刚填写'}};
  assert.throws(()=>restore(created,annotated),/草图|改动/);
  const removed = changeLayout(project,initial,'remove',{name:'设定'});
  const deleted = await record(initial,removed);
  const extra = changeLayout(project,removed,'add',{name:'无关',type:'notes'});
  assert.deepEqual(restore(deleted,extra),changeLayout(project,initial,'add',{name:'无关',type:'notes'}));
  const conflict = changeLayout(project,removed,'add',{name:'设定',type:'notes'});
  assert.throws(()=>restore(deleted,conflict),/设定|改动/);
  const renamed = changeLayout(project,initial,'update',{name:'设定',new_name:'新版',source:{query:'城市'}});
  const entry = await record(initial,renamed);
  assert.equal(renamed.priority,'新版');
  const current = {...renamed,priority:'后',queries:{后:'光阴'}};
  assert.deepEqual(restore(entry,current),{...initial,priority:'后',queries:{后:'光阴'}});
  current.notes.新版 = '后来修改';
  assert.throws(()=>restore(entry,current),/改动/);
});

test('one corrupt snapshot does not hide older revisions, and direct reads validate identity and hashes',async t=>{
  const {journal} = setup(t);
  const ids = [];
  for (let i=0;i<64;i++) {
    const entry=await journal.prepare('text','one.md',{before:'A'+i, after:'B'+i},'test');
    await entry.commit();
    ids.push(entry.id);
  }
  const oldest = ids.sort()[0], broken=ids.at(-2), tampered=ids.at(-3);
  const file = id => path.join(journal.dir,id+'.json');
  fs.writeFileSync(file(broken),'{');
  const row=JSON.parse(fs.readFileSync(file(tampered),'utf8'));
  fs.writeFileSync(file(tampered),JSON.stringify({...row,afterHash:digest('other')}));
  await assert.rejects(journal.read(tampered),/校验/);
  await assert.rejects(journal.read('../'+oldest),/快照/);
  assert.equal((await journal.read(oldest)).id,oldest);
  const found=[],skipped=[];
  let before;
  do {
    const page=await journal.page({before,limit:9});
    assert.ok(page.entries.every(x=>!('before' in x)));
    found.push(...page.entries.map(x=>x.id));
    skipped.push(...page.skipped);
    before=page.next;
  } while(before);
  assert.deepEqual(found,ids.reverse().filter(id=>id!==broken && id!==tampered));
  assert.deepEqual(new Set(skipped),new Set([broken,tampered]));
});
