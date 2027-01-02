'use strict';
const assert=require('node:assert/strict');

// A native select reserves some of its width for the arrow. Its scrollWidth does not expose clipping.
async function checkSelects(page, selector) {
  const clipped=await page.locator(selector).evaluateAll(list=>{
    const c=document.createElement('canvas').getContext('2d');
    return list.flatMap(el=>{
      if (!el.offsetWidth) return [];
      const css=getComputedStyle(el);
      c.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
      const text=el.selectedOptions[0]?.text || '';
      const room=el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-17;
      return c.measureText(text).width>room+1 ? [text] : [];
    });
  });
  assert.deepEqual(clipped, [], 'Clipped select labels');
}

module.exports=async function checkLanguage(page) {
  const v=page.locator('.ns-native-imm');
  const title=v.locator('.ns-ni-title');
  const globalMemory=v.locator('[data-panel-id="globalMemory:"]');
  const ref=v.locator('[data-panel-id="widget:作品相关"]');
  await page.evaluate(require('./writing-fixture.cjs'));
  await globalMemory.getByText('站台散场').waitFor();
  const type=globalMemory.getByLabel('Story memory type');
  await type.selectOption('relations');
  for(const width of [228,270,310,366,480]) {
    await page.evaluate(width=>{
      const writer=window.testStudio.writer;
      writer.space.state.right.width=width;
      writer.fit();
    },width);
    await checkSelects(page,'.ns-ni-right .ns-rail-quick, .ns-ni-right .ns-global-controls select');
    assert.ok(await globalMemory.evaluate(el=>{
      const bar=el.querySelector('.ns-global-controls');
      return bar.scrollWidth<=bar.clientWidth+1;
    }),'Story memory controls overflow at '+width);
  }
  await type.selectOption('all');
  await page.evaluate(()=>{
    const writer=window.testStudio.writer;
    writer.space.state.right.width=270;
    writer.fit();
  });
  assert.equal(await title.innerText(),'Chapter 1 · 归途');
  assert.equal(await ref.locator('.ns-flow-title').innerText(),'References');
  assert.equal(await globalMemory.locator('.ns-flow-title').innerText(),'Story memory');
  assert.equal(await globalMemory.getByLabel('Story memory cutoff').inputValue(),'');
  await globalMemory.getByLabel('Story memory cutoff').selectOption('1');
  await globalMemory.getByText('北岸站').waitFor();
  assert.equal(await globalMemory.getByText('站台散场').count(),0);
  const oldText=await page.locator('.workspace-leaf .cm-content').innerText();
  await ref.getByRole('button',{name:'Notes',exact:true}).click();
  await ref.getByRole('button',{name:'Long notes',exact:true}).click();
  assert.equal(await ref.locator('.ns-note').inputValue(),'这条笔记要保留。');
  await ref.locator('.ns-note').fill('笔记');
  await v.getByLabel('Panels & notes',{exact:true}).click();
  const picker=page.locator('.ns-space-picker');
  await picker.getByRole('checkbox',{name:'Story memory'}).waitFor();
  for(const width of [1400,520,360]) {
    await page.setViewportSize({width,height:880});
    await checkSelects(page,'.ns-space-target:not(.ns-space-saved) select, .ns-space-choice select');
    assert.ok(await picker.evaluate(box=>{
      const area=box.querySelector('.modal-content');
      return area.scrollWidth<=area.clientWidth+1 && box.getBoundingClientRect().right<=innerWidth+1;
    }),'Panel picker overflow at '+width);
  }
  await page.setViewportSize({width:1400,height:880});
  assert.equal(await picker.getByRole('checkbox',{name:'References'}).isChecked(),true);
  assert.equal(await picker.getByRole('checkbox',{name:'其他笔记'}).count(),1);
  await picker.getByRole('button',{name:'Done',exact:true}).click();
  await page.evaluate(()=>{
    const v=window.testStudio;
    v.layout().custom.push({type:'notes',name:'笔记'});
    v.writer.space.open({kind:'widget',key:'笔记'});
  });
  assert.equal(await v.locator('[data-panel-id="widget:笔记"] .ns-flow-title').innerText(),'笔记');
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no===2);
  assert.equal(await globalMemory.getByLabel('Story memory cutoff').inputValue(),'1');
  assert.equal(await title.innerText(),'Chapter 2 · 下一站');
  await page.keyboard.press('Alt+ArrowLeft');
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no===1);
  assert.equal(await page.locator('.workspace-leaf .cm-content').innerText(),oldText);
  assert.equal(await page.evaluate(()=>window.testStudio.layout().notes.作品相关),'笔记');
  await page.evaluate(()=>window.testStudio.assistant.open());
  await page.locator('.ns-acp-panel').getByLabel('Writing assistant input').waitFor();
  await page.evaluate(()=>window.testStudio.assistant.close());
  await v.getByLabel('Exit writing · Esc').click();
  await v.waitFor({state:'detached'});
  await page.evaluate(()=>window.testStudio.goLibrary());
  await page.getByRole('button',{name:'Add book',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.notices),[]);
  console.log('English workspace, memory, references, assistant and original content verified.');
};
