'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SettingsWriter } = require('../src/settings-writer');
const settings = () => ({layouts:{p:{notes:{草稿:'原文'}}}});
const edit = {before:JSON.stringify(settings().layouts.p),after:JSON.stringify({notes:{草稿:'提案'}})};
const noop = () => {};

test('a burst during one in-flight write only enqueues one newer snapshot',async()=>{
  const data=settings(), written=[];
  const first=Promise.withResolvers();
  const store=new SettingsWriter(data,async copy=>{
    written.push(copy);
    if(written.length===1) await first.promise;
  });
  const pending=store.save();
  await Promise.resolve();
  const other=[];
  for(let i=0;i<100;i++) {
    data.layouts.p.notes.草稿=String(i);
    other.push(store.save());
  }
  first.resolve();
  await Promise.all([pending,...other]);
  assert.equal(written.length,2);
  assert.equal(written[0].layouts.p.notes.草稿,'原文');
  assert.equal(written[1].layouts.p.notes.草稿,'99');
});

test('a pending proposal never leaks into live state and concurrent author edits win',async()=>{
  const data=settings(), written=[];
  const first=Promise.withResolvers();
  const store=new SettingsWriter(data,async copy=>{
    written.push(copy.layouts.p.notes.草稿);
    if(written.length===1) await first.promise;
  });
  const pending=store.commitLayout('p',edit,noop);
  await Promise.resolve();
  assert.equal(data.layouts.p.notes.草稿,'原文');
  data.layouts.p.notes.草稿='新手写';
  const later=store.save();
  first.resolve();
  await assert.rejects(pending,/已变化/);
  await later;
  assert.equal(written.at(-1),'新手写');
  assert.equal(data.layouts.p.notes.草稿,'新手写');
});

test('failed writes recover the previous state and do not poison the next reviewed operation',async()=>{
  const data=settings(), written=[];
  const store=new SettingsWriter(data,async copy=>{
    written.push(copy.layouts.p.notes.草稿);
    if (written.length===1) throw Error('full');
  });
  await assert.rejects(store.commitLayout('p',edit,noop),/full/);
  assert.deepEqual(written,['提案','原文']);
  assert.equal(data.layouts.p.notes.草稿,'原文');
  await store.commitLayout('p',edit,noop);
  assert.equal(data.layouts.p.notes.草稿,'提案');
  assert.equal(written.at(-1),'提案');
});

test('double failure preserves a pending verification record',async()=>{
  const data=settings();
  const store=new SettingsWriter(data,async()=>{throw Error('unavailable');});
  await assert.rejects(store.commitLayout('p',edit,noop),e=>e.keepPending && /待核验/.test(e.message));
  assert.equal(data.layouts.p.notes.草稿,'原文');
});
