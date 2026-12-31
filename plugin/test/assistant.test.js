'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const old=Module._load;
Module._load=function(id) {
  if (id==='obsidian') return {Notice:class {}};
  return old.apply(this,arguments);
};
const {Assistant}=require('../src/assistant');
const {wantsComponent}=require('../src/assistant-context');
const {loadSettings}=require('../src/core');
const {widgetTarget}=require('../src/targets');
const {loadTranscript}=require('../src/sessions');
const {displayMarkdown}=require('../src/chat-log');
Module._load=old;
function deferred() {
  let resolve;
  const promise=new Promise(r=>{resolve=r;});
  return {resolve,promise};
}
function environment(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'ns-assistant-'));
  const fixture={events:[],clients:[],count:0,prompts:[],arrived:deferred()};
  const host={settings:{presetAgents:{a:{},b:{}},defaultAgentId:'a',savedSessions:[]},
    getAvailableAgents:()=>[{id:'a'},{id:'b'}],removeAcpClient:async()=>{},
    getOrCreateAcpClient() {
      const c={
        onSessionUpdate(fn){this.emit=fn;return ()=>{};},
        async initialize(){if (fixture.init) await fixture.init.promise;return {agentCapabilities:{loadSession:true,sessionCapabilities:{fork:{}}}};},
        async newSession(){return {sessionId:'n'+(++fixture.count),configOptions:[]};},
        async loadSession(sessionId){if (fixture.fail) throw Error('not available');return {sessionId};},
        async forkSession(){return {sessionId:'f'+(++fixture.count)};},
        async cancel(){fixture.events.push('cancel');fixture.wait?.resolve();},
        async sendPrompt(sessionId,blocks){
          fixture.prompts.push(blocks);
          this.emit({sessionId,type:'plan',entries:[{status:'in_progress',content:'first'}]});
          this.emit({sessionId,type:'plan',entries:[{status:'completed',content:'first'}]});
          this.emit({sessionId,type:'tool_call',toolCallId:'a',title:'read',status:'in_progress'});
          this.emit({sessionId,type:'tool_call_update',toolCallId:'a',status:'completed'});
          this.emit({sessionId,type:'agent_message_chunk',text:'reply'});
          fixture.arrived.resolve();
          if (fixture.wait) await fixture.wait.promise;
          this.emit({sessionId,type:'agent_message_chunk',text:' done'});
        },
      };
      fixture.clients.push(c);return c;
    }};
  const project={id:'p',name:'book',root_path:base};
  const v={settings:loadSettings({dbPath:path.join(base,'test.db')}),activeProjectId:'p',activeProject:()=>project,
    vaultBase:()=>base,plugin:{saveSettings:async()=>{}},app:{plugins:{plugins:{'agent-client':host}}},writer:{active:false},
    screen:'desk',layout:()=>({notes:{创作笔记:'草稿'}}),chapters:()=>[]};
  const a=new Assistant(v);
  const c=a.channel;
  t.after(async()=>{
    const sid=c.pick();
    if (sid) await loadTranscript(v.settings,c.key,sid);
    a.dispose();
    fs.rmSync(base,{force:true,recursive:true});
  });
  return Object.assign(fixture,{v,a,c,host,project});
}
test('an idle process exit restores the same session without resending a prompt',async t=>{
  const f=environment(t);
  f.a.draft='one';
  await f.a.send();
  const sid=f.c.session;
  f.a.close();
  assert.equal(f.c.session,sid);
  f.c.client.emit({type:'process_error',sessionId:sid,error:{title:'offline'}});
  await f.a.preparing;
  assert.equal(f.c.session,sid);
  assert.equal(f.clients.length,2);
  assert.equal(f.prompts.length,1);
  assert.equal(f.a.messages.at(-1).text,'reply done');
  f.c.client.isInitialized=()=>false;
  await Promise.all([f.a.resumeConnection(),f.a.resumeConnection()]);
  assert.equal(f.clients.length,3);
  assert.equal(f.c.session,sid);
  assert.equal(f.prompts.length,1);
});
test('immediate send while preparing shares one session, preserves message order and records final tool status',async t=>{
  const f=environment(t);
  f.init=deferred();
  const ready=f.a.prepare(true);
  f.a.draft='one';
  const sending=f.a.send();
  f.init.resolve(); await Promise.all([ready,sending]);
  assert.equal(f.count,1);assert.equal(f.prompts.length,1);
  assert.deepEqual(f.a.messages.map(x=>x.role),['user','plan','tool','assistant']);
  const saved=await f.c.loadMessages(f.c.pick());
  assert.equal(saved[1].entries[0].status,'completed');
  assert.equal(saved[2].status,'completed');assert.equal(saved[3].text,'reply done');
});
test('session switching restores drafts and transcript. A failed resume keeps the original local copy',async t=>{
  const f=environment(t);
  f.a.draft='first';await f.a.send();
  const sid=f.c.pick();
  f.a.draft='unsent draft';
  await f.a.switchChat('b',null);await f.a.prepare(true);
  assert.equal(f.a.draft,'');assert.equal(f.a.messages.length,0);
  f.a.draft='second';await f.a.send();f.fail=true;
  await f.a.switchChat('a',sid);await f.a.prepare(true);
  assert.equal(f.a.draft,'unsent draft');
  assert.equal(f.c.session,null);assert.equal(f.c.fallback.sessionId,sid);
  assert.equal(f.a.messages[0].text,'first');assert.equal(f.prompts.length,2);
  f.fail=false;await f.a.reconnect();
  assert.equal(f.c.session,sid);assert.equal(f.a.messages.at(-1).text,'reply done');
});
test('stop keeps the partial reply and dismisses late events from the old client',async t=>{
  const f=environment(t);f.wait=deferred();
  f.a.draft='one';const running=f.a.send();await f.arrived.promise;
  const first=f.c.session;
  f.a.stop();await running;
  assert.equal(f.a.busy,false);assert.equal(f.c.client,null);
  const saved=await f.c.loadMessages(first);
  assert.equal(saved.at(-1).text,'reply');assert.equal(saved.at(-1).interrupted,true);
  assert.deepEqual(f.events,['cancel']);assert.equal(f.c.pick(),first);
  f.a.draft='two';await f.a.send();
  assert.equal(f.c.session,first);assert.equal(f.a.messages.at(-1).text,'reply done');
});
test('each turn on one note gets a unique ID. A historical reply retains only a versioned anchor',async t=>{
  const f=environment(t);
  f.a.target=widgetTarget(f.project,f.v.layout(),'创作笔记',1,2);
  for(const q of ['first','second']) {f.a.draft=q;await f.a.send();}
  const ids=f.prompts.map(blocks=>JSON.parse(blocks[0].text.split('【指定目标】\n')[1].split('\n')[0]).target_id);
  assert.notEqual(ids[0],ids[1]);
  const saved=await f.c.loadMessages(f.c.pick());
  const target=saved.at(-1).target;
  assert.equal(target.version,f.a.target.version);
  assert.equal(target.text,undefined);assert.equal(target.id,undefined);assert.equal(target.before,undefined);
  assert.equal(target.stored,true);
});
test('a fork keeps a distinct history record and native slash commands pass through without injected metadata',async t=>{
  const f=environment(t);
  f.a.draft='first';await f.a.send();
  const original=f.c.session;
  await f.a.fork();assert.notEqual(f.c.session,original);assert.equal(f.c.history().length,2);
  const fork=f.c.session;
  f.c.client.emit({sessionId:fork,type:'available_commands_update',commands:[{name:'usage'}]});
  f.a.draft='/usage';await f.a.send();
  assert.equal(f.prompts[1][0].text,'/usage');
  assert.equal((await f.c.loadMessages(original)).length,4);
  assert.equal((await f.c.loadMessages(fork)).length,8);
});
test('agent-rendered markdown cannot activate command fences or auto-load remote embeds',()=>{
  const raw=['![image](https://invalid.example/1)','![[another note]]','<img src="x">','\x60\x60\x60dataviewjs','sample','\x60\x60\x60'].join('\n');
  assert.doesNotMatch(displayMarkdown(raw),/!\[|<img|dataviewjs/);
});

test('card design asks for tool permission on its own client and restores the host preference', async t => {
  const f=environment(t);
  f.host.settings.autoAllowPermissions=true;
  await f.a.prepare(true);
  const toggles=[];
  f.c.client.updateAutoAllow=value=>toggles.push(value);
  await f.a.send('请添加一个自动发现其他文件夹的组件');
  assert.deepEqual(toggles,[false,true]);
  assert.equal(f.host.settings.autoAllowPermissions,true);
  const text=f.prompts[0][0].text;
  for (const item of ['library','studio_component_add','禁止编辑插件','studio_library_list']) assert.ok(text.includes(item));
  f.c.client.sendPrompt=async()=>{throw Error('offline');};
  const sid=f.c.session;
  await f.a.send('设计组件');
  await f.a.preparing;
  assert.equal(f.c.session,sid);
  assert.equal(f.prompts.length,1);
  assert.deepEqual(toggles,[false,true,false,true]);
});
test('unreadable history blocks replay and sending until a retry succeeds, without overwriting anything',async t=>{
  const f=environment(t);
  f.a.draft='kept';await f.a.send();
  const id=f.c.pick();
  const scope=path.join(f.project.root_path,'.studio-sessions');
  const folder=path.join(scope,fs.readdirSync(scope)[0]);
  const file=path.join(folder,fs.readdirSync(folder)[0]);
  const original=fs.readFileSync(file,'utf8');
  await f.a.switchChat('b',null);
  fs.writeFileSync(file,'{incomplete');
  await f.a.switchChat('a',id);await f.a.prepare(true);
  assert.match(f.a.historyError,/原记录已保留/);
  f.a.draft='unsent';await f.a.send();
  assert.equal(f.prompts.length,1);
  assert.equal(f.a.draft,'unsent');
  assert.equal(fs.readFileSync(file,'utf8'),'{incomplete');
  fs.writeFileSync(file,original);
  await f.a.reconnect();
  assert.equal(f.a.historyError,null);
  assert.equal(f.a.messages[0].text,'kept');
  await f.a.send();
  assert.equal(f.prompts.length,2);
  assert.equal(f.c.pick(),id);
});
test('without MCP an assistant may propose a scoped change to the exact pinned card through review only',async t=>{
  const f=environment(t);
  const layout={custom:[{name:'资料',type:'library'}],notes:{资料:'不变'}};
  f.v.layout=()=>layout;
  const target=widgetTarget(f.project,layout,'资料');
  const proposal={name:'资料',action:'update',source:{folder:'设定'}};
  const m={role:'assistant',text:JSON.stringify(proposal),target};
  f.a.messages=[m];
  let reviewed=0;
  f.v.review={layout:async (action,args,signal,trusted)=>{
    assert.equal(action,'update');
    assert.deepEqual(args,{name:'资料',source:{folder:'设定'}});
    assert.equal(trusted,false);
    reviewed++;
    return {status:'rejected'};
  }};
  await f.a.applyComponentReply(m);
  assert.equal(reviewed,1);
  assert.equal(m.applied,undefined);
  for(const data of [{readOnly:true},{interrupted:true},{applied:true},{streaming:true}]) {
    Object.assign(m,data);
    await assert.rejects(f.a.applyComponentReply(m));
    delete m[Object.keys(data)[0]];
  }
  for(const bad of [{name:'另一张'},{action:'remove'},{path:'a.md'},{source:{folder:'../x'}},{project_id:'other'}]) {
    m.text=JSON.stringify({...proposal,...bad});
    await assert.rejects(f.a.applyComponentReply(m));
  }
  m.text=JSON.stringify(proposal);
  layout.notes.资料='后来又写了内容';
  await assert.rejects(f.a.applyComponentReply(m),/变化/);
  assert.equal(reviewed,1);
});
test('common requests for new cards activate the component guard while quoted selections and read-only questions do not', async t=>{
  const f=environment(t);
  const ctx=f.a.context();
  for (const text of ['帮我增加组件','帮我设计一个追踪人物认知的工作台卡片','加个资料卡','给我做个笔记卡','创建一个组件']) {
    assert.equal(wantsComponent(ctx,text),true);
    assert.equal(wantsComponent({...ctx,screen:'immersive'},text),true);
    assert.equal(wantsComponent({...ctx,readOnly:true},text),false);
    assert.equal(wantsComponent({...ctx,target:{kind:'text'}},text),false);
  }
  for (const text of ['不用增加组件','不要再加个资料卡','检查当前组件','/help 增加组件','给这段多增加几句台词。组件以后再说']) {
    assert.equal(wantsComponent(ctx,text),false);
  }
  f.a.draft='我想增加一个组件，按目录汇总资料';
  await f.a.send();
  assert.match(f.prompts[0][0].text,/本轮仅设计一张/);
  assert.ok(f.a.messages.at(-1).design);
});
