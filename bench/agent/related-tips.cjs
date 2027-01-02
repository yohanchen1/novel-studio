'use strict';
const assert = require('node:assert/strict');

module.exports = async page => {
  const library = page.locator('.ns-native-imm .ns-flow-card.is-related');
  const ideas = library.locator('.ns-related-tips');
  const input = ideas.locator('textarea.ns-tip-input');
  const modal = page.locator('.ns-dialog');
  const english = process.argv.includes('--english');
  const count = () => page.evaluate(()=>window.testStudio.settings.relatedTips?.p?.length || 0);
  const data = () => page.evaluate(()=>window.testStudio.settings.relatedTips.p.map(x=>({...x})));
  const add = async text => {
    await input.fill(text);
    await ideas.locator('.ns-tip-add').click();
    await page.waitForFunction(()=>!document.querySelector('.ns-tip-input')?.value);
  };

  await library.locator('.ns-library-notes').click();
  await input.waitFor();
  assert.equal((await library.locator('.ns-related-tip-tab').innerText()).trim(),english?'Ideas':'灵感');
  assert.equal((await library.locator('.ns-related-long-tab').innerText()).trim(),english?'Long notes':'长笔记');
  assert.equal(await count(),0);

  // A composition Enter must leave the draft untouched until the IME commits.
  await input.fill('中文灵感');
  await input.dispatchEvent('compositionstart',{data:''});
  await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{
    key:'Enter',code:'Enter',isComposing:true,bubbles:true,cancelable:true
  })));
  assert.equal(await count(),0);
  assert.equal(await input.inputValue(),'中文灵感');
  await input.dispatchEvent('compositionend',{data:'中文灵感'});
  await input.press('Shift+Enter');
  await input.type('第二行');
  assert.equal(await input.inputValue(),'中文灵感\n第二行');
  await input.press('Enter');
  await page.waitForFunction(()=>window.testStudio.settings.relatedTips?.p?.length===1);
  assert.equal(await input.inputValue(),'');
  await add('站台上的信');
  await add('凌晨的钟声');
  let entries = await data();
  assert.equal(entries.length,3);
  assert.equal(new Set(entries.map(x=>x.id)).size,3);
  const first = entries.find(x=>x.text.includes('中文灵感'));
  const second = entries.find(x=>x.text==='站台上的信');
  assert.ok(first && second);

  // A failed save keeps the draft and rolls back the new idea.
  await page.evaluate(()=>{
    const p=window.testStudio.plugin;
    window.restoreSave=p.saveSettings;
    let calls=0;
    p.saveSettings=async()=>{if (++calls===1) throw Error('synthetic save failure');};
  });
  await input.fill('保存失败的草稿');
  await ideas.locator('.ns-tip-add').click();
  await page.waitForFunction(()=>window.notices.length>0);
  assert.equal(await count(),3);
  assert.equal(await input.inputValue(),'保存失败的草稿');
  await page.evaluate(()=>{window.testStudio.plugin.saveSettings=window.restoreSave;});

  const row = id => ideas.locator('.ns-tip-item[data-tip-id="'+id+'"]');
  await page.evaluate(()=>{
    const a=window.testStudio.assistant;
    window.originalAsk=a.ask;
    a.ask=target=>{window.askedTip=target;};
  });
  await row(first.id).locator('.ns-tip-ask').click();
  assert.equal(await page.evaluate(()=>window.askedTip.text),first.text);
  await page.evaluate(()=>{window.testStudio.assistant.ask=window.originalAsk;});
  await row(second.id).locator('.ns-tip-pin').click();
  await page.waitForFunction(id=>window.testStudio.settings.relatedTips.p.find(x=>x.id===id).pinned,second.id);
  assert.equal(await ideas.locator('.ns-tip-item').first().getAttribute('data-tip-id'),second.id);
  await row(first.id).locator('.ns-tip-edit').click();
  const editor = row(first.id).locator('textarea.ns-tip-editor');
  await editor.fill('修改后的中文灵感');
  await row(first.id).locator('.ns-tip-save').click();
  await page.waitForFunction(id=>window.testStudio.settings.relatedTips.p.find(x=>x.id===id)?.text==='修改后的中文灵感',first.id);
  assert.equal((await data()).find(x=>x.id===first.id).text,'修改后的中文灵感');

  await row(first.id).locator('.ns-tip-delete').click();
  await modal.waitFor();
  await modal.getByRole('button',{name:english?'Cancel':'取消',exact:true}).click();
  assert.equal(await count(),3);
  await row(first.id).locator('.ns-tip-delete').click();
  await modal.getByRole('button',{name:english?'Delete idea':'删除灵感',exact:true}).click();
  await modal.waitFor({state:'detached'});
  assert.equal(await count(),2);
  await row(second.id).locator('.ns-tip-pin').click();
  assert.equal((await data()).find(x=>x.id===second.id).pinned,false);
  await input.fill('尚未提交的灵感');

  // Long notes use the pre-existing Markdown editor, image upload and save controls.
  await library.locator('.ns-related-long-tab').click();
  const longNote=library.locator('.ns-note');
  await longNote.waitFor();
  assert.equal(await longNote.evaluate(el=>el.value),'这条笔记要保留。');
  await page.evaluate(()=>{
    const v=window.testStudio,files=window.demoNotes;
    v.app.vault.createBinary=async path=>{
      const file={path,basename:'image',extension:'png'};
      files.set(path,file);return file;
    };
    v.app.vault.getResourcePath=()=> 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    v.app.fileManager={getAvailablePathForAttachment:async name=>'images/'+name};
  });
  await library.locator('input[type=file]').setInputFiles({name:'idea.png',mimeType:'image/png',buffer:Buffer.from('image')});
  await library.locator('.ns-inline-image').waitFor();
  assert.ok((await longNote.evaluate(el=>el.value)).includes('![[images/'));
  await library.locator('.ns-related-tip-tab').click();
  assert.equal(await ideas.locator('.ns-tip-item').count(),2);
  assert.equal(await input.inputValue(),'尚未提交的灵感');
  await page.evaluate(()=>window.testStudio.writer.space.refresh('materials'));
  assert.equal(await ideas.locator('.ns-tip-item').count(),2);
  await library.locator('.ns-related-long-tab').click();
  assert.ok((await library.locator('.ns-note').evaluate(el=>el.value)).includes('这条笔记要保留。'));
  assert.ok((await library.locator('.ns-note').evaluate(el=>el.value)).includes('![[images/'));

  // Locating an ACP target must reveal and select the long note, even from Ideas.
  await library.locator('.ns-related-tip-tab').click();
  await page.evaluate(()=>window.testStudio.writer.space.openWidget({
    name:'作品相关',widget:{type:'library'},mode:'text',
    from:{line:0,ch:0},to:{line:0,ch:2}
  }));
  assert.equal(await library.locator('.ns-related-long-tab').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await library.locator('.ns-note').evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,2]);

  await library.locator('.ns-related-tip-tab').click();
  for (const width of [1400,520,360]) {
    await page.setViewportSize({width,height:880});
    await page.evaluate(()=>{const w=window.testStudio.writer;w.space.state.right.width=228;w.fit();});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const bounds=await ideas.evaluate(root=>{
      const box=root.getBoundingClientRect();
      const buttons=[...root.querySelectorAll('button')].filter(e=>e.getClientRects().length);
      return {overflow:root.scrollWidth-root.clientWidth,
        clipped:buttons.filter(e=>{const r=e.getBoundingClientRect();return r.left<box.left-1 || r.right>box.right+1;}).length};
    });
    assert.ok(bounds.overflow<=1 && bounds.clipped===0,'Ideas controls overflow at '+width+' '+JSON.stringify(bounds));
  }
  await page.setViewportSize({width:1400,height:880});
  await page.evaluate(async()=>{
    const v=window.testStudio;
    await v.writer.exit();
    v.projects.push({id:'p2',name:'第二本',root_path:'/fake/book'});
    v.index.set('p2',{documents:[...v.documents]});
    await v.openWorkbench('p2',true);
  });
  const library2=page.locator('.ns-native-imm .ns-flow-card.is-related');
  await library2.locator('.ns-library-notes').click();
  await library2.locator('textarea.ns-tip-input').waitFor();
  assert.equal(await library2.locator('.ns-tip-item').count(),0);
  await library2.locator('textarea.ns-tip-input').fill('第二本的灵感');
  await library2.locator('.ns-tip-add').click();
  await page.waitForFunction(()=>window.testStudio.settings.relatedTips?.p2?.length===1);
  assert.equal((await data()).length,2);
  await page.evaluate(async()=>{const v=window.testStudio;await v.writer.exit();await v.openWorkbench('p',true);});
  await library.locator('.ns-library-notes').click();
  await input.waitFor();
  assert.equal(await ideas.locator('.ns-tip-item').count(),2);
  assert.equal((await data()).find(x=>x.id===second.id).pinned,false);

  // Large idea collections load in batches without losing entries.
  await page.evaluate(()=>{
    const v=window.testStudio;
    v.settings.relatedTips.p.push(...Array.from({length:65},(_,i)=>({
      id:'synthetic-'+i,text:'测试灵感 '+i,createdAt:Date.now()+i,pinned:false
    })));
    v.writer.space.refresh('materials');
  });
  assert.equal(await ideas.locator('.ns-tip-item').count(),60);
  await ideas.locator('.ns-tip-more').click();
  assert.equal(await ideas.locator('.ns-tip-item').count(),67);
  assert.equal(await ideas.locator('.ns-tip-more').count(),0);
  console.log('Ideas: IME, add, edit, pin, confirmed deletion, long-note images, render, layout and book isolation passed ('+(english?'en':'zh')+').');
};

