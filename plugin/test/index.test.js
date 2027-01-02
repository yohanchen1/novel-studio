'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const load = Module._load;
let Plugin;
try {
  Module._load = function (name) {
    if (name === 'obsidian') return {
      Plugin: class {}, PluginSettingTab: class {}, ItemView: class {},
      Notice: class {}, setIcon() {},
    };
    return load.apply(this, arguments);
  };
  Plugin = require('../src/main');
} finally {
  Module._load = load;
}

test('index reuses the external catalog without returning it in the report', async () => {
  const catalog = {documents: [{rel_path:'one.md'}], stats:{}};
  const calls = [];
  const plugin = {
    timers:new Map(), jobs:new Map(), localIndex:null,
    async callEngine(op, args) {
      calls.push([op,args]);
      return {updated:1,catalog};
    },
    getStudioView:()=>({async refreshProject(...args) { calls.push(['refresh',args]); }}),
  };
  const report = await Plugin.prototype.index.call(plugin,'p');
  assert.deepEqual(report,{updated:1});
  assert.deepEqual(calls,[
    ['index_project',{project:'p',include_catalog:true}],
    ['refresh',['p',true,catalog]],
  ]);
});

test('index keeps local mode and older external engines compatible', async () => {
  for (const local of [true,false]) {
    const calls = [];
    const catalog = {documents:[]};
    const plugin = {
      timers:new Map(), jobs:new Map(),
      localIndex:local ? {catalog:()=>catalog} : null,
      async callEngine(op,args) { calls.push([op,args]); return {unchanged:1}; },
      getStudioView:()=>({async refreshProject(...args) { calls.push(['refresh',args]); }}),
    };
    assert.deepEqual(await Plugin.prototype.index.call(plugin,'p'),{unchanged:1});
    assert.deepEqual(calls,[
      ['index_project',local ? {project:'p'} : {project:'p',include_catalog:true}],
      ['refresh',['p',true,local ? catalog : undefined]],
    ]);
  }
});
