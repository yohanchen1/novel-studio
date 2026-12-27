'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadSettings } = require('../src/core');
const { Channel } = require('../src/acp');
const { transcript, loadTranscript, writeTranscript, carryText, optionItems } = require('../src/sessions');

function client(delay) {
  const calls = [];
  const info = { configOptions: [
    { id:'model', category:'model', type:'select', currentValue:'a', options:[
      { group:'x', options:[{value:'a', name:'A'}, {value:'b', name:'B'}] },
    ] },
    { id:'reasoning_effort', type:'select', currentValue:'low', options:[{value:'low'},{value:'high'}] },
  ] };
  return {
    info, calls,
    initialize: async () => { calls.push('init'); if (delay) await delay; return {agentCapabilities:{loadSession:true,sessionCapabilities:{list:{}, fork:{}}}}; },
    newSession: async cwd => { calls.push(['new',cwd]); return {sessionId:'new',...info}; },
    loadSession: async (id,cwd) => { calls.push(['load',id,cwd]); return {sessionId:id,...info}; },
    forkSession: async (id,cwd) => { calls.push(['fork',id,cwd]); return {sessionId:'branch',...info}; },
    onSessionUpdate(handler) { this.emit = handler; return () => { this.unsubscribed = true; }; },
    async setSessionConfigOption(sid,id,value) {
      calls.push(['set',sid,id,value]);
      info.configOptions = info.configOptions.map(o=>o.id===id?{...o,currentValue:value}:o);
      return info.configOptions;
    },
    async cancel(id) { calls.push(['cancel',id]); },
  };
}
function environment(t, delay) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'studio-agent-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const instances = [], released = [];
  const host = {
    settings: {presetAgents:{fox:{},cat:{}},defaultAgentId:'fox',savedSessions:[]},
    getAvailableAgents:()=>[{id:'fox'},{id:'cat'}],
    getOrCreateAcpClient(id) { const c = client(delay); c.id = id; instances.push(c); return c; },
    async removeAcpClient(id) { released.push(id); },
  };
  const v = {activeProjectId:'one', settings:loadSettings({dbPath:path.join(root,'db')}),
    activeProject:()=>({id:v.activeProjectId,name:'book',root_path:path.join(root,v.activeProjectId)}),
    vaultBase:()=>root, plugin:{saveSettings:async()=>{}}, app:{plugins:{plugins:{'agent-client':host}}}};
  const seen = [];
  const owner = {v,handle:u=>seen.push(u),messages:[]};
  const c = new Channel(owner);
  return {root,v,c,owner,host,instances,released,seen};
}
test('history is read-only and never implicitly selects an unrelated book, agent or vault import', t=>{
  const {v,c,host} = environment(t);
  v.settings.legacySessionId = 'old';
  v.settings.sessions[c.key]=[{sessionId:'elsewhere',migrated:true},{sessionId:'local',cwd:c.cwd}];
  host.settings.savedSessions.push({agentId:'fox',sessionId:'import',cwd:v.vaultBase()},
    {agentId:'cat',sessionId:'other',cwd:c.cwd},{agentId:'fox',sessionId:'otherbook',cwd:path.join(v.vaultBase(),'two')});
  const before = JSON.stringify(v.settings);
  assert.deepEqual(c.history().map(s=>s.sessionId),['local']);
  assert.equal(c.pick(),'local');
  assert.equal(c.external().some(s=>s.sessionId==='import'),true);
  assert.equal(c.external().some(s=>['other','otherbook'].includes(s.sessionId)),false);
  assert.equal(JSON.stringify(v.settings),before);
  v.activeProjectId = 'two'; assert.equal(c.pick(),null);
  v.settings.acpAgentId='cat'; assert.equal(c.external().some(s=>s.sessionId==='old'),false);
});
test('opening and sending share one connection and do not create empty history records', async t=>{
  let release;
  const {v,c,instances,host} = environment(t,new Promise(resolve=>{release=resolve;}));
  const a=c.connect(), b=c.connect(); release();
  assert.equal(await a,await b);
  assert.equal(instances.length,1);
  assert.deepEqual(instances[0].calls,['init',['new',c.cwd]]);
  assert.deepEqual(c.history(),[]);
  assert.deepEqual(host.settings.savedSessions,[]);
  await c.remember('test title');
  assert.equal(c.history()[0].cwd,v.activeProject().root_path);
  assert.equal(c.pick(),'new');
  assert.equal(host.settings.savedSessions.length,1);
});
test('stale init, replay, permission and stream events never cross channels', async t=>{
  let release;
  const {v,c,instances,released,owner,seen}=environment(t,new Promise(resolve=>{release=resolve;}));
  const old=c.connect(); await new Promise(r=>setImmediate(r));
  c.disconnect(); v.settings.acpAgentId='cat'; release();
  await assert.rejects(old,/切换|中止|取消/);
  await c.connect();
  owner.busy=true;
  instances[0].emit({type:'tool_call',sessionId:'new'});
  instances[1].emit({type:'tool_call',sessionId:'other'});
  instances[1].emit({type:'agent_message_chunk',sessionId:'new',text:'ok'});
  assert.equal(seen.filter(u=>u.type==='agent_message_chunk').length,1);
  assert.equal(seen.some(u=>u.type==='tool_call'),false);
  assert.ok(released.includes(instances[0].id));
  assert.ok(instances[0].unsubscribed);
});
test('protocol load repairs cwd once, replays original messages and honors returned model', async t=>{
  const {v,c,host}=environment(t);
  v.settings.sessions[c.key]=[{sessionId:'s',cwd:v.vaultBase()}];
  const fake=client();
  host.getOrCreateAcpClient=()=>fake;
  fake.loadSession=async(id,cwd)=>{
    if(cwd===v.vaultBase()) throw Error('session cwd does not match');
    fake.emit({type:'user_message_chunk',sessionId:id,text:'original'});
    fake.emit({type:'agent_message_chunk',sessionId:id,text:'reply'});
    return {sessionId:id,...fake.info};
  };
  await c.connect();
  assert.equal(c.session,'s'); assert.equal(c.sessionCwd,c.cwd);
  assert.deepEqual(c.replayed.map(m=>m.text),['original','reply']);
  assert.equal(c.fallback,null);
  await c.setOption('model','b');
  assert.equal(optionItems(c.sessionInfo).find(o=>o.id==='model').value,'b');
  await c.remember('first');
  assert.equal(c.history()[0].cwd,c.cwd);
});
test('a failed restore never silently starts or seeds a different session', async t=>{
  const {v,c,host}=environment(t);
  v.settings.sessions[c.key]=[{sessionId:'s',cwd:c.cwd}];
  const fake=client(); host.getOrCreateAcpClient=()=>fake;
  fake.loadSession=async()=>{throw Error('no longer available');};
  await assert.rejects(c.connect(),/恢复/);
  assert.equal(c.session,null); assert.equal(c.fallback.sessionId,'s');
  assert.equal(c.pick(),'s');
  assert.equal(fake.calls.some(a=>a[0]==='new'),false);
  assert.equal(carryText([{role:'user',text:'asked'},{role:'tool',text:'secret'},{role:'thought',text:'secret'},{role:'assistant',text:'result'}]).includes('secret'),false);
});
test('model preferences are checked against available values and scoped by project and agent',async t=>{
  const {v,c,instances}=environment(t);
  await c.connect(); await c.setOption('model','b'); await c.setOption('reasoning_effort','high');
  c.disconnect(); c.selected=null;
  await c.connect();
  assert.equal(optionItems(c.sessionInfo)[0].value,'b');
  assert.deepEqual(instances[1].calls.slice(-2),[['set','new','model','b'],['set','new','reasoning_effort','high']]);
  c.disconnect(); v.activeProjectId='two'; await c.connect();
  assert.equal(optionItems(c.sessionInfo)[0].value,'a');
  await assert.rejects(c.setOption('model','bad'),/不可用/);
});
test('local transcripts keep order, redact transient data, preserve complete text, and cannot escape scope', async t=>{
  const {v,c}=environment(t);
  const rows=[{role:'user',text:'A',files:['private']},{role:'thought',text:'private'},
    {role:'tool',title:'read',status:'completed',detail:'private',permission:{}},{role:'assistant',text:'B',node:{}}];
  const saved=transcript(rows);
  assert.ok(!JSON.stringify(saved).includes('private'));
  await writeTranscript(v.settings,c.key,'../../id',rows);
  const result=await loadTranscript(v.settings,c.key,'../../id');
  assert.deepEqual(result.map(m=>m.role),['user','tool','assistant']);
  assert.equal(result[2].text,'B');
  assert.deepEqual(await loadTranscript(v.settings,'other','../../id'),[]);
  const large=Array.from({length:850},(_,i)=>({role:i%2?'user':'assistant',text:String(i)}));
  await writeTranscript(v.settings,c.key,'s',large);
  assert.equal((await loadTranscript(v.settings,c.key,'s')).length,850);
});
test('the stored model for a resumed chat takes precedence over new-chat and host preferences',async t=>{
  const {v,c,host,instances}=environment(t);
  host.settings.lastUsedModels={fox:'a'};
  v.settings.agentPreferences[c.key]={model:'a'};
  v.settings.sessions[c.key]=[{sessionId:'saved',cwd:c.cwd,preferences:{model:'b'}}];
  await c.connect();
  assert.equal(c.session,'saved');
  assert.deepEqual(instances[0].calls.at(-1),['set','saved','model','b']);
  await c.setOption('reasoning_effort','high');
  c.disconnect();await c.connect();
  assert.deepEqual(instances[1].calls.slice(-2),[['set','saved','model','b'],['set','saved','reasoning_effort','high']]);
});
test('a removed model needs a visible choice, while a disconnected process clears stale connection state',async t=>{
  const {v,c}=environment(t);
  v.settings.agentPreferences[c.key]={model:'gone'};
  await c.connect();
  assert.match(c.missingModel,/不可用/);
  await c.acceptCurrentModel();
  assert.equal(c.missingModel,null);assert.equal(v.settings.agentPreferences[c.key].model,'a');
  c.client.emit({type:'process_error',sessionId:c.session,error:{title:'Stopped unexpectedly'}});
  assert.equal(c.session,null);
  assert.match(c.error,/unexpectedly/);
});
