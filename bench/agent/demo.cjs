'use strict';
// Capture only the release fixture. Never mount a vault, attach to the desktop or send a request.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function sampleFiles(root, title) {
  const sample = path.join(root, 'demo', title);
  const files = [];
  // Read the small, deliberately flat subset of YAML used by these two shipped examples.
  for (const folder of fs.readdirSync(sample)) {
    for (const name of fs.readdirSync(path.join(sample, folder))) {
      if (!name.endsWith('.md')) continue;
      const text = fs.readFileSync(path.join(sample, folder, name), 'utf8').replace(/\r\n/g, '\n');
      const records = [];
      const header = text.match(/^---\n([\s\S]*?)\n---\n/);
      if (header) for (const line of header[1].split('\n')) {
        const match = line.match(/^  (- |  )(\w+): (.+)$/);
        if (!match) continue;
        if (match[1] === '- ') records.push({});
        records.at(-1)[match[2]] = match[3] === 'false' ? false : match[3];
      }
      for (const row of records) if (row.quote) assert.ok(text.slice(header[0].length).includes(row.quote));
      files.push({path:title + '/' + folder + '/' + name, text, records});
    }
  }
  assert.equal(files.length, 6);
  assert.equal(files.flatMap(file => file.records).length, 6);
  return files;
}

async function loadBook({files, title}) {
  const v = window.testStudio;
  await v.writer.exit();
  const p = v.plugin;
  delete p.callEngine;
  delete v.reloadProjects;
  const app = p.app;
  const map = new Map(files.map(f => [f.path, {...f, extension:'md',
    basename:f.path.split('/').pop().slice(0,-3), stat:{mtime:1, size:f.text.length}}]));
  app.vault.getMarkdownFiles = () => [...map.values()];
  app.vault.getAbstractFileByPath = key => key === title ? {children:[]} : map.get(key);
  app.vault.cachedRead = async file => file.text;
  app.metadataCache.getFileCache = file => ({frontmatter:{novel_memory:file.records}});
  Object.assign(v.settings.writing, {size:19, leading:1.77, width:646, toolbar:false, fullscreen:false});
  v.settings.immersiveWidths = {left:238, right:366};
  v.settings.immersivePanels.ai = false;
  v.goLibrary();
  v.settings.localBooks = [title];
  await v.reloadProjects();
  await v.openWorkbench(v.projects[0].id, true);
  const space = v.writer.space;
  // Use the same layout operations as an author sizing and closing panels.
  const items = space.state.items.filter(i => ['globalMemory','chapters','widget'].includes(i.kind));
  for (const item of items) {
    if (item.kind === 'widget') item.height = 371;
    if (item.kind === 'globalMemory') item.height = 396;
  }
  space.switchLayout({...space.state, items});
  space.openRelated();
}

module.exports = async function demo(page, base, english = false) {
  const root = path.resolve(base, '..');
  const t = (zh, en) => english ? en : zh;
  const title = t('潮汐温室','Tideglass');
  const dir = path.join(root, 'temp', 'demo', t('zh','en'));
  fs.mkdirSync(dir, {recursive:true});
  await page.setViewportSize({width:1340,height:910});
  await page.evaluate(require('./writing-fixture.cjs'));
  await page.evaluate(loadBook, {files:sampleFiles(root, title), title});
  if (process.argv.includes('--arrangement')) return require('./tour-chat.cjs').captureArrangement(page,dir,english);
  if (process.argv.includes('--tour')) return require('./tour.cjs')(page,dir,english);
  const memory = page.locator('[data-panel-id="globalMemory:"]');
  const library = page.locator('[data-panel-id="widget:作品相关"]');
  const cutoff = memory.locator('select').first();
  const search = memory.locator('input');
  const clock = library.getByText(t('潮汐钟','Tide Clock'), {exact:true});
  const meta = {};
  const capture = async (label, targets = {}) => {
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const boxes = {};
    for (const [key, locator] of Object.entries(targets)) {
      const b = await locator.boundingBox();
      assert.ok(b, key + ' not visible');
      boxes[key] = [b.x, b.y, b.width, b.height].map(x=>Math.round(x));
    }
    meta[label] = boxes;
    const name = path.join(dir,label+'.png');
    await page.screenshot({path:name, animations:'disabled', caret:'hide'});
  };
  const next = page.locator('.ns-ni-chapter').last();
  const sentence = page.locator('.cm-line').filter({hasText:t('木槌在水面','The mallet struck')});
  const first = t('南岸温室','South greenhouse');
  const second = t('东堤','East breakwater');
  const query = t('木槌','mallet');
  const line = t('木槌在水面上敲了三下。','The mallet struck three times.');
  const note = page.locator('[data-kind="note"]');
  const truth = memory.locator('.ns-truth');
  await memory.getByText(second, {exact:true}).waitFor();
  await clock.scrollIntoViewIfNeeded();
  await capture('workspace',{next, sentence, memory, library, clock});
  await next.click();
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no === 2);
  await memory.getByText(second, {exact:true}).waitFor();
  await capture('chapter',{memory, search, cutoff});
  await search.fill(query);
  await truth.waitFor();
  assert.equal(await truth.innerText(),t('角色误解','Misunderstanding'));
  await capture('belief',{memory, search, cutoff, truth});
  await cutoff.selectOption('1');
  await memory.getByText(t('退潮前，浮标敲了三下。','The buoy sounded three times before the ebb.')).waitFor();
  assert.equal(await truth.count(),0);
  const summary = memory.locator('summary');
  await capture('past',{memory, search, cutoff, summary});
  await summary.click();
  const quote = memory.getByText(line,{exact:true});
  await capture('quote',{memory, search, cutoff, summary, quote});
  await search.fill(t('岑露','Cen Lu'));
  await memory.getByText(first, {exact:true}).waitFor();
  await memory.locator('summary').click();
  await memory.locator('.ns-flow-expand').click();
  await capture('memory');
  await page.keyboard.press('Escape');
  await search.fill('');
  await cutoff.selectOption('');
  await memory.getByText(second, {exact:true}).waitFor();
  await clock.scrollIntoViewIfNeeded();
  await capture('catalog',{clock,library});
  await clock.click();
  await note.locator('.ns-space-markdown').waitFor();
  await page.evaluate(() => {
    const space = window.testStudio.writer.space;
    space.state.items.find(i=>i.kind==='note').height = 390;
    space.changed();
  });
  const rule = note.locator('p').filter({hasText:t('潮水升到','When the water')});
  const pencil = note.getByLabel(t('编辑笔记','Edit note'),{exact:true});
  await capture('reference',{library,note,rule,pencil});
  await pencil.click();
  const field = note.locator('textarea');
  await field.focus();
  await field.press('Control+End');
  await field.press('Enter');
  await field.press('Enter');
  const draft = t('先关东窗，再去东堤。','Close the window before leaving.');
  await page.keyboard.insertText(draft);
  await capture('draft',{field});
  await page.keyboard.press('Alt+ArrowLeft');
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no === 1);
  assert.ok((await field.inputValue()).endsWith(draft));
  await page.locator('.ns-space-trigger').click();
  const picker=page.locator('.ns-space-picker');
  await picker.getByRole('checkbox',{name:t('全局记忆','Story memory')}).waitFor();
  await capture('components',{picker});
  await picker.getByRole('button',{name:t('完成','Done'),exact:true}).click();
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForFunction(()=>window.testStudio.writer.doc.chapter_no === 2);
  await page.keyboard.press('F8');
  await page.waitForFunction(()=>window.testStudio.writer.options.focus);
  const last = page.locator('.cm-line').filter({hasText:t('堤外一只','Beyond the breakwater')});
  await capture('focus',{last});
  // The editor fixture is read-only. Typeset an unsaved, alternate next line for the last shot.
  const ending = t('光圈沉入水底。第二根木桩上，一把木槌正缓缓抬起。','Below the surface, a second mallet was rising.');
  const offsets = await last.evaluate((row, text) => {
    const copy = row.cloneNode(false);
    copy.textContent = text;
    const blank = row.cloneNode(false);
    blank.textContent = '\u00a0';
    row.after(blank,copy);
    const points = [];
    for(let i=0;i<=text.length;i++){
      const r = new Range();
      r.setStart(copy.firstChild,i);
      r.collapse(true);
      const b = r.getBoundingClientRect();
      points.push([b.x,b.y,b.height]);
    }
    return points;
  },ending);
  assert.equal(new Set(offsets.map(o=>o[1])).size,1,'the final line must fit in one row');
  await capture('ending',{last});
  meta.ending.cursor=offsets;
  assert.deepEqual(await page.evaluate(()=>window.notices),[]);
  fs.writeFileSync(path.join(dir,'targets.json'),JSON.stringify(meta,null,2)+'\n');
  console.log(title, 'verified in the offline workspace.',Object.keys(meta).length,'scenes');
};
