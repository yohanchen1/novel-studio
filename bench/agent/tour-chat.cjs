'use strict';
const assert=require('node:assert/strict');

// This fixture sends no network requests. The labels in the UI and the film disclose the scripted replies.
function attachAgent({en,answer,replacement,arrangement=false}) {
  const v=window.testStudio;
  const label=en?'Demo AI':'演示助手';
  const model=en?'Simulated reply':'模拟回复';
  window.requests=[];
  const host={
    settings:{presetAgents:{local:{}},defaultAgentId:'local',savedSessions:[]},
    getAvailableAgents:()=>[{id:'local',displayName:label}],
    removeAcpClient:async()=>{},
    getOrCreateAcpClient(){return {
      onSessionUpdate(cb){this.emit=cb;return ()=>{};},
      async initialize(){return {agentCapabilities:{}};},
      async newSession(){return {sessionId:'demo',configOptions:[{id:'model',type:'select',name:en?'Model':'模型',
        currentValue:'local',options:[{value:'local',name:model}]}]};},
      async sendPrompt(sessionId,blocks){
        const a=v.assistant;
        window.requests.push({readOnly:a.turn.readOnly,target:a.turn.target?.text,request:blocks[0].text});
        if (arrangement) {
          if (!a.turn.arranging || a.turn.target || a.turn.readOnly || a.turn.design) throw Error('Expected a layout-only request');
          const state=await v.bridgeTool('studio_get_state',{});
          if (state.chapters || state.library || state.components || /rel_path=|studio_chapter_patch/.test(blocks[0].text)) {
            throw Error('Unexpected manuscript context');
          }
          const available=state.writingSpace.available.map(row=>row.id);
          const left=['chapters','globalMemory'],right=['widget:作品相关'];
          if (![...left,...right].every(id=>available.includes(id))) throw Error('Missing layout panel');
          const result=await v.bridgeTool('studio_space_arrange',{project_id:state.projectId,left,right});
          window.layoutStatus=result.status;
          this.emit({sessionId,type:'agent_message_chunk',text:result.status});
          return;
        }
        this.emit({sessionId,type:'agent_message_chunk',text:a.turn.readOnly?answer:replacement});
      },
    };}
  };
  v.app.plugins={plugins:{'agent-client':host}};
  v.assistant.channel.selected=null;
  v.settings.assistantPanel={dock:true,width:420};
  const processFile=v.app.vault.process;
  v.app.vault.process=async(file,change)=>{
    const out=await processFile(file,change);
    if (file===v.writer.imm.file) await v.writer.imm.leaf.openFile(file);
    return out;
  };
}

async function captureChat({page,app,note,t,en,capture,click}) {
  const rule=t('潮水升到白线时，木槌连续敲三下。风浪只会让它响一次。','When the water reaches the white mark, the mallet strikes three times. A wave can only make it strike once.');
  const question=t('三声敲击能排除什么？','What do three knocks rule out?');
  const answer=t('风浪。浪只能敲响一次。三声连响，说明水已经涨到了白线。','A passing wave. It could only strike once. Three knocks mean the tide reached the white mark.');
  const target=t('那道白线已经沉到水下。','The white mark was underwater.');
  const request=t('只改这一句。让白线动起来，水位不变。','Give the line movement. Keep the water level.');
  const replacement=t('水面下，那道白线微微发颤。','Just below the surface, the white mark trembled.');
  await page.evaluate(attachAgent,{en,answer,replacement});
  await page.evaluate(require('./range.cjs'));
  const panel=page.locator('.ns-acp-panel'), input=panel.locator('textarea.ns-acp-input'), send=panel.locator('.ns-send');
  const ruleText=note.getByText(rule,{exact:true});
  await capture('rule',{rule:ruleText,note});
  await ruleText.evaluate(el=>{
    const range=document.createRange();
    range.selectNodeContents(el);
    window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  });
  const ask=page.locator('.ns-ask-selection');
  await ask.waitFor();
  await click('ask',ask,{rule:ruleText,note});
  await input.waitFor();
  await page.waitForFunction(()=>!!window.testStudio.assistant.channel.session);
  assert.deepEqual(await page.evaluate(()=>{
    const a=window.testStudio.assistant;
    return [a.readOnly,a.target,a.refs.map(r=>r.text),window.requests.length];
  }),[true,null,[rule],0]);
  await input.fill(question);
  await click('question',send,{panel,input});
  const reply=panel.locator('.ns-message.is-assistant .ns-message-text').last();
  await reply.waitFor();
  await page.waitForFunction(()=>!window.testStudio.assistant.busy);
  assert.equal(await reply.innerText(),answer);
  await capture('answer',{panel,reply});
  await page.keyboard.press('Escape');
  await app.locator('.ns-layout-trigger').click();
  await page.locator('.ns-layout-load').first().click();
  const line=page.locator('.cm-line').filter({hasText:target});
  await capture('draft',{line});
  const select=async chars=>{
    const r=await page.evaluate(({target,chars})=>window.selectLine(target,chars),{target,chars});
    return [r.left,r.top,r.width,r.height];
  };
  for (let i=1;i<=10;i++) await capture('selection-'+i,{selection:await select(Math.ceil(target.length*i/10))},true);
  const selection=await select(target.length);
  const edit=page.locator('.ns-edit-selection');
  await edit.waitFor();
  await click('edit',edit,{selection});
  await input.waitFor();
  await input.fill(request);
  await click('request',send,{panel,input,bound:panel.locator('.ns-target-row')});
  const inspect=panel.locator('.ns-apply-reply').last();
  await inspect.waitFor();
  assert.equal(await reply.innerText(),replacement);
  const sent=await page.evaluate(()=>window.requests);
  assert.ok(sent[0].readOnly && sent[0].request.includes(rule) && !sent[0].target);
  assert.equal(sent[1].target,target);
  assert.ok(!sent[1].readOnly);
  await click('proposal',inspect,{panel,reply});
  const modal=page.locator('.ns-review');
  await modal.waitFor();
  const content=()=>page.evaluate(()=>window.testStudio.writer.editor.getValue());
  const before=await content();
  assert.ok(before.includes(target));
  assert.equal(await modal.locator('.ns-review-warning').count(),1);
  assert.equal(await modal.locator('.ns-diff.remove .ns-diff-change').textContent(),target);
  assert.ok(!(await modal.locator('.ns-diff').first().innerText()).includes('kind:'));
  await click('review',modal.locator('.ns-primary'),{modal,diff:modal.locator('.ns-review-content')});
  const revised=page.locator('.cm-line').filter({hasText:replacement});
  await revised.waitFor();
  await panel.getByRole('button',{name:t('审阅撤销','Review undo')}).waitFor();
  // The YAML evidence repeats the sentence. Only the selected occurrence in the body changes.
  const offset=before.lastIndexOf(target);
  assert.ok(offset>before.indexOf(target));
  assert.equal(await content(),before.slice(0,offset)+replacement+before.slice(offset+target.length));
  await capture('accepted',{panel,line:revised});
  await page.keyboard.press('Escape');
  await page.keyboard.press('F8');
  await page.mouse.move(55,740);
  await page.waitForFunction(()=>window.testStudio.writer.options.focus);
  const marks=await revised.evaluate((row,text)=>{
    const start=row.textContent.indexOf(text);
    const range=new Range();
    range.setStart(row.firstChild,start);range.setEnd(row.firstChild,start+text.length);
    return [...range.getClientRects()].map(r=>[r.x,r.y,r.width,r.height]);
  },replacement);
  assert.ok(marks.length && marks.every(([x,y,w,h])=>x>=0 && y>=0 && w>0 && h>0 && x+w<=1340));
  await capture('finish',{line:revised,marks});
  await page.keyboard.press('F8');
  await app.locator('.ns-fab').click();
  await panel.getByRole('button',{name:t('审阅撤销','Review undo')}).click();
  await modal.getByRole('button',{name:t('确认还原','Confirm restore')}).click();
  await line.waitFor();
  assert.equal(await content(),before);
  assert.equal(await page.evaluate(()=>window.requests.length),2);
}
async function captureArrangement(page,dir,en) {
  const path=require('node:path');
  const t=(zh,english)=>en?english:zh;
  await page.addStyleTag({content:'.modal-container{z-index:1540}'});
  const memory=page.locator('[data-panel-id="globalMemory:"]');
  await memory.getByText(t('东堤','East breakwater'),{exact:true}).waitFor();
  await page.evaluate(attachAgent,{en,arrangement:true});
  const panels=()=>page.evaluate(()=>window.testStudio.writer.space.state.items.map(i=>[i.kind,i.lane]));
  const original=await panels();
  await page.evaluate(()=>window.testStudio.assistant.open(false));
  const panel=page.locator('.ns-acp-panel');
  await panel.locator('.ns-quick').getByText(t('排列面板','Arrange panels'),{exact:true}).click();
  await page.waitForFunction(()=>!!window.testStudio.assistant.channel.session);
  assert.equal(await page.evaluate(()=>window.requests.length),0);
  assert.match(await panel.locator('textarea.ns-acp-input').inputValue(),/章节目录|Chapters/);
  await panel.locator('.ns-send').click();
  const modal=page.locator('.ns-review-arrangement');
  await modal.waitFor({timeout:5000});
  assert.deepEqual(await panels(),original);
  assert.equal(await modal.locator('.ns-arrangement-item').count(),3);
  assert.equal(await modal.locator('.is-new').count(),1);
  await page.evaluate(()=>document.fonts.ready);
  await modal.screenshot({path:path.join(dir,'arrangement.png'),animations:'disabled',caret:'hide'});
  await modal.locator('.ns-primary').click();
  await page.waitForFunction(()=>window.layoutStatus==='applied' && !window.testStudio.assistant.busy);
  assert.equal(await memory.evaluate(el=>!!el.closest('.ns-ni-left')),true);
  await page.keyboard.press('Escape');
  await page.locator('.ns-layout-trigger').click();
  await page.locator('.ns-layout-restore').click();
  assert.deepEqual(await panels(),original);
  assert.equal(await page.evaluate(()=>window.requests.length),1);
  console.log('Scripted layout request, preview, approval and restore verified.');
}
module.exports={captureChat,captureArrangement};
