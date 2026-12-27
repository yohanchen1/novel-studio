'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spliceEdit, difference, digest, resolveChapter, validateFile, checkedContent, Journal } = require('../src/edits');

test('duplicated chapter numbers require a unique path', () => {
  const docs = [{rel_path:'正文/1.md',chapter_no:1}, {rel_path:'正文/序幕.md',chapter_no:1}];
  assert.throws(()=>resolveChapter(docs,null,{chapter_no:1}), /同号/);
  assert.equal(resolveChapter(docs,null,{chapter_no:1,rel_path:docs[1].rel_path}),docs[1]);
  assert.throws(()=>resolveChapter(docs,null,{}));
  assert.throws(()=>resolveChapter(docs,docs[1],{rel_path:'../other.md'}));
  assert.throws(()=>resolveChapter(docs,null,{chapter_no:2,rel_path:docs[1].rel_path}));
});
test('literal replacements, CRLF, version tokens and line disambiguation', () => {
  const raw = '甲\r\n乙\r\n甲';
  const args = {find:'甲', replace:'$&$1\n新行', line:3,version:digest(raw)};
  assert.equal(spliceEdit(raw,args).after,'甲\r\n乙\r\n$&$1\r\n新行');
  assert.equal(spliceEdit(raw,{append:'\n三'}).after,raw+'\r\n三');
  assert.equal(spliceEdit(raw,{find:'乙',replace:''}).after,'甲\r\n\r\n甲');
  assert.throws(()=>spliceEdit('新'+raw,args),/版本/);
  for(const a of [{find:'甲',replace:'乙'}, {find:'乙'}, {find:'',replace:'1'}, {append:''},
    {append:'1',find:'乙'}, {find:'找不到',replace:'1'}, {find:'乙',replace:'1',line:3}]) {
    assert.throws(()=>spliceEdit(raw,a));
  }
  assert.throws(()=>spliceEdit('aaa',{find:'aa',replace:'bb'}),/不唯一/);
});
test('the undo preview never splits surrogate pairs', () => {
  const result = difference('猫🐈在','猫🐕在');
  assert.equal(result.removed,'🐈'); assert.equal(result.inserted,'🐕');
});
test('atomic callback cancels on conflict, stale project or unsaved editor text', () => {
  const file = {path:'小说/正文/a.md'};
  let editorText = '初稿';
  const app = {workspace:{getLeavesOfType:()=>[{view:{file,editor:{getValue:()=>editorText}}}]}};
  const edit = spliceEdit('初稿',{append:'。'});
  const check = () => {};
  assert.equal(checkedContent(app,file,edit,'初稿',check),'初稿。');
  assert.throws(()=>checkedContent(app,file,edit,'新稿',check),/原稿已变化/);
  editorText = '正在写';
  assert.throws(()=>checkedContent(app,file,edit,'初稿',check),/编辑器/);
  assert.throws(()=>checkedContent(app,file,edit,'初稿',()=>{throw Error('switched');}),/switched/);
});
test('journal preparation, commit and rollback checks use real isolated files', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ns-journal-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const project = {root_path:path.join(root,'book')};
  fs.mkdirSync(project.root_path);
  const file = {path:'book/正文.md'}, d = {rel_path:'正文.md'};
  fs.writeFileSync(path.join(root,file.path),'猫');
  validateFile(root,project,d,file);
  assert.throws(()=>validateFile(root,project,{rel_path:'别稿.md'},file));
  const settings = {dbPath:path.join(root,'store.db')};
  const journal = new Journal(settings,'alpha'), other = new Journal(settings,'beta');
  const edit = spliceEdit('猫',{append:'来了'});
  const one = await journal.prepare('text',d.rel_path,edit,'test');
  assert.equal((await journal.list())[0].pending,true);
  await one.discard(); assert.deepEqual(await journal.list(),[]);
  const saved = await journal.prepare('text',d.rel_path,edit,'test');
  await saved.commit();
  const [entry] = await journal.list();
  assert.equal(entry.before,'猫'); assert.equal(entry.afterHash,digest('猫来了'));
  assert.deepEqual(await other.list(),[]);
  const target = path.join(journal.dir,saved.id+'.json');
  fs.writeFileSync(target,JSON.stringify({...entry,before:'corrupt'}));
  await assert.rejects(journal.list(),/校验/);
});
