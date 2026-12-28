'use strict';
// Record actions against the compiled plugin, isolated from Obsidian, the network and all vaults.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {captureChat}=require('./tour-chat.cjs');

module.exports=async function captureTour(page,dir,en) {
  const t=(zh,english)=>en?english:zh;
  const root=path.join(dir,'tour');
  fs.mkdirSync(root,{recursive:true});
  const shots={};
  const measure=async loc=>{
    const b=await loc.boundingBox();
    if (!b) throw Error('Invisible: '+loc);
    return [b.x,b.y,b.width,b.height].map(n=>Math.round(n));
  };
  async function capture(name,targets={},fast=false) {
    if (fast && process.argv.includes('--quick')) return;
    if (!fast) await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const boxes=shots[name]={};
    for (const [key,loc] of Object.entries(targets)) boxes[key]=Array.isArray(loc)?loc:await measure(loc);
    await page.screenshot({path:path.join(root,name+'.png'),caret:'hide',animations:'disabled'});
    if (!fast) console.log(name);
  }
  const click=async (name,loc,targets)=>{
    await loc.scrollIntoViewIfNeeded();
    await capture(name,{hit:loc,...targets});
    const [x,y]=shots[name].hit;
    assert.ok(x>=0 && x<1340 && y>=0 && y<910,'Control outside the viewport: '+name);
    await loc.click();
  };
  const drag=async(name,loc,x,y,steps=22)=>{
    await loc.scrollIntoViewIfNeeded();
    const [left,top,width,height]=await measure(loc);
    const sx=left+Math.min(58,width/2),sy=top+height/2;
    await capture(name,{hit:[sx,sy,0,0]});
    await page.mouse.move(sx,sy);
    await page.mouse.down();
    for (let i=1;i<=steps;i++) {
      const k=i/steps;
      const f=.48*k+.52*k*k*(3-2*k);
      const px=Math.round(sx+(x-sx)*f),py=Math.round(sy+(y-sy)*f-(name==='resize'?7:39)*Math.sin(Math.PI*f));
      await page.mouse.move(px,py);
      await capture(name+'-'+i,{hit:[px,py,0,0]},true);
    }
    await page.mouse.up();
  };
  const app=page.locator('.ns-native-imm'), picker=page.locator('.ns-space-picker');
  const item=id=>app.locator('.ns-flow-card[data-panel-id="'+id+'"]');
  const menu=app.locator('.ns-layout-trigger');
  const chapter=item('chapters:'),lib=item('widget:作品相关'),memory=item('globalMemory:');
  const note=app.locator('.ns-flow-card[data-kind=note]');
  const arrange=async title=>{
    await menu.click();await page.locator('.ns-layout-save').click();
    await page.locator('.modal input').fill(title);await page.locator('.modal .ns-primary').click();
  };
  await page.addStyleTag({content:'.modal-container{z-index:1540}.fixture-leaf .cm-line::selection,.ns-space-markdown ::selection{color:inherit;background:#4981739e}'});
  try {
    await page.waitForSelector('.ns-writing-transition',{state:'detached'});
    await page.locator('.ns-next-chapter').click();
    await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no===2 && !window.testStudio.writer.switching);
    await page.waitForSelector('.ns-writing-transition',{state:'detached'});
    if (!en) await page.evaluate(()=>{const w=window.testStudio.writer;w.options.width=778;w.fit();});
    if (en) await page.evaluate(()=>{
      const s=window.testStudio.writer.space;
      s.state.left.width=294;
      s.changed();
    });
    await menu.click();await page.locator('.ns-layout-clear').click();
    assert.equal(await app.locator('.ns-flow-card').count(),0);
    await arrange(t('独写','Draft'));
    await click('blank',app.locator('.ns-space-trigger'),{menu});
    const choose=async(name,id)=>click(name,picker.locator('input[data-panel-id="'+id+'"]'),{picker});
    await choose('picker','chapters:');
    await choose('pick-memory','globalMemory:');
    await choose('pick-library','widget:作品相关');
    await click('picked',picker.locator('.ns-primary').last(),{picker});
    await memory.getByText(t('东堤','East breakwater'),{exact:true}).waitFor();
    await drag('chapters',chapter.locator('.ns-flow-title'),18,158,42);
    assert.ok(await chapter.evaluate(el=>!!el.closest('.ns-ni-left')));
    await capture('docked',{memory,chapter,lib});
    await drag('memory',memory.locator('.ns-flow-title'),127,644,42);
    assert.ok(await memory.evaluate(el=>!!el.closest('.ns-ni-left')));
    const clock=lib.getByText(t('潮汐钟','Tide Clock'),{exact:true});
    await click('balanced',clock,{chapter,lib,memory});
    await note.locator('.ns-space-markdown').waitFor();
    await drag('note',note.locator('.ns-flow-title'),579,427,38);
    assert.ok(await note.evaluate(el=>!!el.closest('.ns-flow-floats')));
    const [x,y,w,h]=await measure(note);
    const size=note.locator('.ns-flow-size');
    await drag('resize',size,Math.min(1220,x+w+114),Math.min(860,y+h-32),24);
    assert.ok((await measure(note))[2]>w+50);
    await click('arranged',menu,{note,memory,lib});
    await click('layout',page.locator('.ns-layout-save'),{menu:page.locator('.ns-layout-menu')});
    await page.locator('.modal input').fill(t('推敲','Revise'));
    await click('named',page.locator('.modal .ns-primary'),{dialog:page.locator('.modal')});
    await menu.click();
    await click('switch',page.locator('.ns-layout-load').first(),{menu:page.locator('.ns-layout-menu')});
    await click('alone',menu);
    assert.equal(await app.locator('.ns-flow-card').count(),0);
    await click('restore',page.locator('.ns-layout-load').last(),{menu:page.locator('.ns-layout-menu')});
    await note.locator('.ns-space-markdown').waitFor();
    await capture('together',{memory,note,lib});
    await captureChat({page,app,note,t,en,capture,click});
    if (!process.argv.includes('--quick')) fs.writeFileSync(path.join(root,'shots.json'),JSON.stringify(shots,null,2));
    console.log('Tour complete',Object.keys(shots).length);
  } catch (e) {
    await capture('failure');
    console.log('Tour diagnostic',await page.evaluate(()=>({
      notices:window.notices, panels:[...document.querySelectorAll('.ns-flow-card')].map(el=>el.dataset.panelId),
      modal:document.querySelector('.modal')?.innerText.slice(0,220),
      assistant:document.querySelector('.ns-acp-panel')?.innerText.slice(-350),
    })));
    throw e;
  }
};
