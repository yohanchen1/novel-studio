'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function (id) {
  if (id === 'obsidian') return { Notice: class {} };
  return originalLoad.apply(this, arguments);
};
let Writer;
try { ({ Writer } = require('../src/writer')); }
finally { Module._load = originalLoad; }

function fixture() {
  const file = { path:'book/chapter.md' }, doc = { rel_path:'chapter.md' };
  let text = '旧文', disk = text, count;
  const editor = { cm:{ state:{ doc:{} } }, getValue:()=>text };
  const word = { textContent:'' }, lines = { textContent:'' }, status = { textContent:'' };
  const root = {
    querySelectorAll:()=>[word],
    querySelector:selector=>selector === '.ns-para' ? lines : status,
  };
  const view = { file, editor, save:async()=>{ disk = text; } };
  const writer = new Writer({
    app:{ vault:{ read:async()=>disk } },
    updateCount:(_, __, value)=>{ count = value; },
  });
  writer.imm = { file, doc, root, baseline:disk, leaf:{ view }, dirty:false };
  return {
    writer, file, word, lines, status, editor,
    get count() { return count; },
    edit(value, onDisk = false) {
      text = value;
      editor.cm.state.doc = {};
      writer.imm.dirty = true;
      if (onDisk) disk = text;
    },
  };
}

test('save refreshes statistics when the document changes without an editor-change event', async () => {
  const f = fixture();
  f.writer.updateStats();
  f.edit('😀\r\n中', true);
  await f.writer.saved(f.file);
  assert.equal(f.count, 3);
  assert.match(f.lines.textContent, /^2 /);
  assert.match(f.word.textContent, /^3 /);
});

test('flush refreshes statistics when switching skipped an editor-change event', async () => {
  const f = fixture();
  f.writer.updateStats();
  f.edit('---\r\ntitle: 新章\r\n---\r\n😀\r\n　\r\n中');
  await f.writer.flush();
  assert.equal(f.count, 5);
  assert.match(f.lines.textContent, /^2 /);
  assert.match(f.word.textContent, /^5 /);
});
