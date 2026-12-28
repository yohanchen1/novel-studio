'use strict';
const assert=require('node:assert/strict');

module.exports=async function interaction(page) {
  const card=id=>page.locator('[data-panel-id="'+id+'"]');
  const layouts=page.locator('.ns-layout-trigger');
  const memory=card('globalMemory:');
  const toc=card('chapters:');
  const chat=page.locator('.ns-acp-panel');
  const snapshot=()=>page.evaluate(()=>window.testStudio.writer.space.state.items);
  const drag=async(node,x,y,cancel=false)=>{
    const b=await node.boundingBox();
    await page.mouse.move(b.x+20,b.y+b.height/2);
    await page.mouse.down();
    await page.mouse.move(x,y,{steps:8});
    assert.ok(await page.locator('.ns-drop-guide').isVisible());
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await page.locator('.ns-drop-guide').count(),0);
  };
  await page.waitForSelector('.ns-writing-transition',{state:'detached'});
  const before=await snapshot();
  await page.evaluate(items=>{window.originalPanels=items;},before);
  await drag(toc.locator('.ns-flow-title'),618,235,true);
  assert.deepEqual(await snapshot(),before);
  await drag(toc.locator('.ns-flow-title'),618,235);
  assert.equal(await page.locator('.ns-ni-left').isVisible(),false);
  assert.ok(await toc.locator('.ns-flow-body').isVisible());
  const floating=await snapshot();
  assert.equal(floating.find(p=>p.kind==='chapters').lane,'float');
  await drag(toc.locator('.ns-flow-title'),7,245);
  assert.ok(await page.locator('.ns-ni-left').isVisible());
  await toc.locator('.ns-flow-title').click();
  assert.equal(await toc.locator('.ns-flow-body').isVisible(),false);
  await toc.locator('.ns-flow-title').click();

  await layouts.click();
  await page.locator('.ns-layout-save').click();
  await page.getByPlaceholder('组合名称').fill('推敲');
  await page.locator('.modal .ns-primary').click();
  const saved=await snapshot();
  await layouts.click();
  await page.locator('.ns-layout-clear').click();
  assert.deepEqual(await snapshot(),[]);
  await layouts.click();
  await page.locator('.ns-layout-restore').click();
  assert.deepEqual(await snapshot(),saved);
  const propose=()=>page.evaluate(()=>{
    const v=window.testStudio;
    window.decision=v.bridgeTool('studio_space_arrange',{project_id:v.activeProjectId,
      left:['chapters','globalMemory'],float:['widget:作品相关']}).catch(err=>({error:err.message}));
  });
  const result=()=>page.evaluate(()=>window.decision);
  await propose();
  await page.locator('.ns-review-arrangement').getByText('拒绝',{exact:true}).click();
  assert.equal((await result()).status,'rejected');
  assert.deepEqual(await snapshot(),saved);
  await propose();
  await page.evaluate(()=>window.testStudio.epoch++);
  await page.locator('.ns-review-arrangement .ns-primary').click();
  assert.match((await result()).error,/已变化/);
  await page.evaluate(()=>window.testStudio.epoch--);
  await propose();
  await page.locator('.ns-review-arrangement .ns-primary').click();
  assert.equal((await result()).status,'applied');
  assert.equal(await memory.evaluate(el=>!!el.closest('.ns-ni-left')),true);
  await layouts.click();
  await page.locator('.ns-layout-load').click();
  assert.deepEqual(await snapshot(),saved);

  const sentCount=()=>page.evaluate(()=>[window.sent?.length||0,window.testStudio.assistant.messages.filter(m=>m.role==='user').length]);
  const prior=await sentCount();
  await page.evaluate(require('./range.cjs'));
  await page.evaluate(()=>window.selectLine('那场雨已经下了整整七天'));
  await page.locator('.ns-ask-selection').click();
  await chat.waitFor();
  assert.deepEqual(await page.evaluate(()=>{
    const a=window.testStudio.assistant;
    return [a.readOnly,a.refs[0]?.text,a.target];
  }),[true,'那场雨已经下了整整七天',null]);
  assert.deepEqual(await sentCount(),prior);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.selectLine('一封寄给三十年前的信'));
  await page.locator('.ns-edit-selection').click();
  assert.deepEqual(await page.evaluate(()=>{
    const a=window.testStudio.assistant;
    return [a.readOnly,a.refs.length,a.target.text];
  }),[false,0,'一封寄给三十年前的信']);
  await page.keyboard.press('Escape');
  await memory.getByText('北岸站').click();
  await page.keyboard.press('Alt+k');
  await chat.waitFor();
  assert.deepEqual(await page.evaluate(()=>{
    const a=window.testStudio.assistant;
    return [a.readOnly,a.target,a.refs.some(r=>r.text.includes('北岸站'))];
  }),[true,null,true]);
  await page.evaluate(()=>{const a=window.testStudio.assistant;a.close();a.clearInput();});
  await page.evaluate(()=>window.selectLine('钟楼'));
  await page.keyboard.press('Alt+Shift+k');
  await chat.waitFor();
  assert.equal(await page.evaluate(()=>window.testStudio.assistant.refs.at(-1)?.text),'钟楼');
  await page.evaluate(()=>{
    const a=window.testStudio.assistant;a.close();a.clearInput();
    getSelection().removeAllRanges();
    const s=window.testStudio.writer.space;
    s.state.groups=[];delete s.state.previous;s.state.items=window.originalPanels;s.refresh();
  });
  assert.deepEqual(await sentCount(),prior);
  console.log('Docking, cancel, saved layouts, review, read-only questions and precise edits OK.');
};
