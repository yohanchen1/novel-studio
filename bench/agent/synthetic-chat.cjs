'use strict';
// In-memory ACP fixture. Nothing here can call a live agent, vault or Obsidian instance.
const path = require('node:path');
const assert = require('node:assert/strict');
function attachFixture() {
  const view=window.testStudio;
  view.app=view.plugin.app;
  view.activeProject().root_path='/fake/book';
  window.sent=[];
  const host={
    settings:{presetAgents:{local:{}},defaultAgentId:'local',savedSessions:[]},
    getAvailableAgents:()=>[{id:'local',displayName:'写作助手'}],
    removeAcpClient:async()=>{},
    getOrCreateAcpClient() {
      return {
        onSessionUpdate(cb) { this.emit=cb; return ()=>{}; },
        async initialize() { return {agentCapabilities:{}}; },
        async newSession() {
          return {sessionId:'s1',configOptions:[{id:'model',type:'select',name:'模型',currentValue:'local',
            options:[{value:'local',name:'离线演示模型'}]}]};
        },
        async sendPrompt(sessionId,blocks) {
          window.sent.push(blocks[0].text);
          this.emit({sessionId,type:'agent_message_chunk',text:JSON.stringify({
            name:'作品相关',action:'update',source:{folder:'设定',doc_type:'setting'},
          })});
        },
      };
    },
  };
  view.app.plugins={plugins:{'agent-client':host}};
  view.app.vault={adapter:{getBasePath:()=>'/fake'}};
  view.assistant.channel.selected=null;
}
module.exports = async (page, card, base, preview) => {
  await page.setViewportSize({width:1160,height:850});
  await page.evaluate(attachFixture);
  await card.locator('.ns-widget-head .ns-point-button').click();
  const panel=page.locator('.ns-acp-panel');
  await panel.waitFor();
  const editor=panel.getByLabel('写作助手输入框');
  const send=panel.locator('.ns-send');
  assert.match(await panel.locator('.ns-target-row').innerText(),/作品相关.*\s*全部资料.*6 份/);
  await panel.getByLabel('查看本轮上下文').click();
  const context=page.locator('.ns-context-dialog');
  assert.match(await context.innerText(),/作品相关/);
  assert.match(await context.innerText(),/6 份资料/);
  assert.doesNotMatch(await context.innerText(),/保留并续写/);
  await context.getByRole('button',{name:'返回对话'}).click();
  await editor.fill('这张卡只显示设定目录里的设定，保留原笔记。');
  await send.click();
  const inspect=panel.getByRole('button',{name:'审阅提案'});
  await inspect.waitFor();
  const prompt=await page.evaluate(()=>window.sent[0]);
  assert.match(prompt,/studio_component_update/);
  assert.doesNotMatch(prompt,/保留并续写/);
  assert.match(await panel.locator('.ns-proposal').innerText(),/设定.*2 份/);
  for (const [width,height] of [[1160,850],[490,660],[320,600],[260,510]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const geometry=await panel.evaluate(box=>{
      const rect=box.getBoundingClientRect();
      const controls=box.querySelector('.ns-composer-controls');
      const send=box.querySelector('.ns-send').getBoundingClientRect();
      const messages=box.querySelector('.ns-acp-msgs');
      return {left:rect.left,right:rect.right,bottom:rect.bottom,sendRight:send.right,
        controls:controls.scrollWidth-controls.clientWidth, log:messages.scrollWidth-messages.clientWidth, logHeight:messages.clientHeight};
    });
    console.log('ACP',width,JSON.stringify(geometry));
    assert.ok(geometry.left>=0 && geometry.right<=width && geometry.bottom<=height && geometry.sendRight<=width &&
      geometry.controls<=1 && geometry.log<=1 && geometry.logHeight>70);
    if (preview && [1160,260].includes(width)) await panel.screenshot({path:path.join(base,'../temp/synthetic-chat-'+width+'.png')});
  }
  await page.setViewportSize({width:1160,height:850});
  await inspect.click();
  const modal=page.locator('.ns-review');
  await modal.waitFor();
  assert.equal(await modal.locator('.ns-layout-entry').count(),2);
  assert.doesNotMatch(await modal.innerText(),/其他笔记|保留并续写/);
  assert.match(await modal.innerText(),/2 份/);
  if (preview) await modal.screenshot({path:path.join(base,'../temp/synthetic-review.png')});
  await modal.getByRole('button',{name:'拒绝'}).click();
  assert.equal(await card.locator('.ns-library-item').count(),6);
  await inspect.click();
  await modal.getByRole('button',{name:'接受修改'}).click();
  await panel.getByText('已接受',{exact:true}).waitFor();
  assert.equal(await card.locator('.ns-library-item').count(),2);
  assert.equal(await card.locator('textarea').inputValue(),'保留并续写');
  await panel.getByRole('button',{name:'审阅撤销'}).click();
  await modal.getByRole('button',{name:'确认还原'}).click();
  await panel.getByText(/已撤销/).waitFor();
  assert.equal(await card.locator('.ns-library-item').count(),6);
  assert.deepEqual(await page.evaluate(()=>window.notices),['已接受修改，已保存快照','已还原，可在修改记录中查看']);
  console.log('Offline ACP selection, context, proposed edit, reject, accept and undo OK.');
};
