'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const load=Module._load;
Module._load=function(name) {
  return name==='obsidian' ? {} : load.apply(this,arguments);
};
const {headerEnd,updatedHeader}=require('../src/live-note');
Module._load=load;
const {EditorState}=require('@codemirror/state');

test('frontmatter updates when closing delimiters are added or removed',()=>{
  let state=EditorState.create({doc:'---\nname: Example'});
  let end=headerEnd(state.doc);
  assert.equal(end,0);
  function change(changes) {
    const transaction=state.update({changes});
    end=updatedHeader(end,transaction);
    state=transaction.state;
    assert.equal(end,headerEnd(state.doc));
  }
  change({from:state.doc.length,insert:'\n---'});
  assert.equal(end,state.doc.length);
  change({from:state.doc.length,insert:'\nBody'});
  change({from:end-3,to:end,insert:''});
  assert.equal(end,0);
  change({from:state.doc.line(3).from,insert:'...'});
  assert.ok(end>0);
  change({from:0,to:3,insert:'Text'});
  assert.equal(end,0);
});
