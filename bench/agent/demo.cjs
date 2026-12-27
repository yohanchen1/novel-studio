'use strict';
// Render the real plugin against an offline fixture. No captured desktop or personal vault.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

module.exports = async function demo(page, base) {
  const root = path.resolve(base,'..');
  const sample = path.join(root,'demo','潮汐温室');
  const files = [];
  for (const folder of fs.readdirSync(sample)) {
    for (const name of fs.readdirSync(path.join(sample,folder))) {
      const text = fs.readFileSync(path.join(sample,folder,name),'utf8');
      const records = [];
      const lines = text.split('\n');
      const header = text.startsWith('---\n') ? lines.slice(1,lines.indexOf('---',1)) : [];
      for (const line of header) {
        const match = line.match(/^  (- |  )(\w+): (.+)$/);
        if (!match) continue;
        if (match[1] === '- ') records.push({});
        records.at(-1)[match[2]] = match[3] === 'false' ? false : match[3];
      }
      files.push({path:'潮汐温室/'+folder+'/'+name,text,records});
    }
  }
  await page.setViewportSize({width:1200,height:800});
  await page.evaluate(require('./writing-fixture.cjs'));
  await page.evaluate(async files => {
    const v = window.testStudio;
    await v.writer.exit();
    const p = v.plugin;
    delete p.callEngine;
    delete v.reloadProjects;
    const app = p.app;
    const book = {children:[]};
    const map = new Map(files.map(f=>[f.path,{...f,extension:'md',basename:f.path.split('/').pop().slice(0,-3),stat:{mtime:1,size:f.text.length}}]));
    app.vault.getMarkdownFiles=()=>[...map.values()];
    app.vault.getAbstractFileByPath=key=>key==='潮汐温室'?book:map.get(key);
    app.vault.cachedRead=async file=>file.text;
    app.metadataCache.getFileCache=file=>({frontmatter:{novel_memory:file.records}});
    v.settings.immersiveWidths={left:220,right:320};
    v.settings.writing.size=17;
    v.settings.writing.leading=1.85;
    v.settings.writing.width=620;
    v.settings.writing.toolbar=true;
    v.settings.writing.fullscreen=false;
    v.settings.immersivePanels.ai=false;
    v.goLibrary();
    v.settings.localBooks=['潮汐温室'];
    await v.reloadProjects();
    await v.openWorkbench(v.projects[0].id,true);
    v.writer.space.openRelated();
  },files);
  await page.waitForSelector('.ns-global-list .ns-side-event');
  const dir=path.join(root,'temp','demo');
  fs.mkdirSync(dir,{recursive:true});
  let frame=0;
  const capture=async(label,seconds)=>{
    const filename='scene-'+String(++frame).padStart(2,'0')+'.png';
    await page.waitForTimeout(200);
    await page.screenshot({path:path.join(dir,filename)});
    if (label) fs.copyFileSync(path.join(dir,filename),path.join(root,'media',label+'.png'));
    return "file '"+filename+"'\nduration "+seconds+"\n";
  };
  let timeline=await capture('workspace',3);
  const memory=page.locator('[data-panel-id="globalMemory:"]');
  await memory.getByLabel('全局记忆时间点').selectOption('1');
  await memory.getByText('退潮前，浮标敲了三下。').waitFor();
  timeline+=await capture('',1.2);
  await memory.getByLabel('搜索全局记忆').fill('岑露');
  await memory.getByText('查看引文').click();
  await memory.getByLabel('展开阅读 · 全局记忆').click();
  timeline+=await capture('memory',2.8);
  await page.keyboard.press('Escape');
  await memory.getByLabel('搜索全局记忆').fill('');
  await memory.getByLabel('全局记忆时间点').selectOption('');
  await page.locator('.ns-native-imm').getByText('潮汐钟',{exact:true}).click();
  const note=page.locator('[data-panel-id="note:潮汐温室/设定集/潮汐钟.md"]');
  await note.locator('.ns-space-markdown').waitFor();
  timeline+=await capture('reference',3);
  await note.getByLabel('编辑笔记').click();
  await note.locator('textarea').focus();
  await note.locator('textarea').press('Control+End');
  await note.locator('textarea').press('Enter');
  await note.locator('textarea').press('Enter');
  for(const char of '核对第二章的潮位。') {
    await page.keyboard.insertText(char);
    timeline+=await capture('',0.12);
  }
  timeline+=await capture('',1.3);
  await page.getByLabel('组件与笔记',{exact:true}).click();
  timeline+=await capture('components',2.5);
  await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no===2);
  timeline+=await capture('chapter',3);
  assert.equal(await note.locator('textarea').isVisible(),true);
  assert.deepEqual(await page.evaluate(()=>window.notices),[]);
  fs.writeFileSync(path.join(dir,'frames.txt'),timeline+"file 'scene-"+String(frame).padStart(2,'0')+".png'\n");
  console.log('Demo ready',frame);
};
