'use strict';
// Offline visual regression check. No real Obsidian process, vault, user profile or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../../plugin/node_modules/playwright-core');

async function main() {
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find(p => p && fs.existsSync(p));
  const browser = await chromium.launch({ executablePath, headless:true, args:['--disable-background-networking'] });
  try {
    const demo = process.argv.includes('--demo');
    const page = await browser.newPage({ deviceScaleFactor:demo ? 2 : 1, viewport:{ width:1400, height:880 }, offline:true });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent('<style>html,body{width:100%;height:100%;padding:0;margin:0} mark{background:red!important}.modal-container{position:fixed;inset:0;background:#0007}.modal{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:1600}</style><section class="ns-root ns-surface"></section>');
    const base = path.resolve(__dirname, '../../plugin');
    await page.addStyleTag({path:path.join(base, 'styles.css')});
    await page.addScriptTag({path:path.join(base,'node_modules/lucide/dist/umd/lucide.min.js')});
    if (process.argv.includes('--live') || process.argv.includes('--tips')) {
      const {buildSync}=require('../../plugin/node_modules/esbuild');
      const cm=buildSync({stdin:{contents:"window.testCM={...require('@codemirror/view'),...require('@codemirror/state'),...require('@codemirror/commands')}",resolveDir:base},
        write:false,bundle:true,platform:'browser'});
      await page.addScriptTag({content:cm.outputFiles[0].text});
    }
    await page.evaluate(() => {
      window.notices=[];
      const api = {
        Plugin:class {}, PluginSettingTab:class {}, ItemView:class {},
        Component:class {load(){} unload(){}},
        MarkdownRenderer:{async render(app,text,root) {
          if (!root.classList.contains('ns-space-markdown')) {
            for (const part of text.split(/(\x60[^\x60]+\x60)/)) {
              if (!part.startsWith('\x60')) {root.append(part);continue;}
              const code=document.createElement('code');
              code.textContent=part.slice(1,-1);
              root.append(code);
            }
            return;
          }
          for (const block of text.split(/\n{2,}/)) {
            const row=document.createElement(block.startsWith('# ')?'h1':'p');
            for (const part of block.replace(/^# /,'').split(/(\[\[.+?\]\])/)) {
              if (!part.startsWith('[[')) {row.append(part);continue;}
              const link=document.createElement('a');
              link.className='internal-link';
              link.textContent=link.dataset.href=part.slice(2,-2);
              row.append(link);
            }
            root.append(row);
          }
        }},
        Modal:class {
          constructor() {
            this.containerEl=document.createElement('div');
            this.containerEl.className='modal-container';
            this.modalEl = document.createElement('section');
            this.modalEl.className='modal';
            this.titleEl = document.createElement('div');
            this.titleEl.className='modal-title';
            this.contentEl = document.createElement('div');
            this.contentEl.className='modal-content';
            this.modalEl.append(this.titleEl, this.contentEl);
            this.containerEl.appendChild(this.modalEl);
          }
          setTitle(text) { this.titleEl.textContent=text; }
          open() { document.body.append(this.containerEl); this.onOpen(); }
          close() { this.containerEl.remove(); this.onClose(); }
        },
        setIcon(el,name) {
          el.dataset.icon=name;
          const id=name.split('-').map(s=>s[0].toUpperCase()+s.slice(1)).join('');
          const icon=window.lucide.icons[id];
          const attrs={viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round'};
          if (icon) el.replaceChildren(window.lucide.createElement(['svg',attrs,icon]));
          else el.textContent='·';
        },
        Notice:class { constructor(msg) { window.notices.push(msg); } },
      };
      const storage = new Map(), hashes = new Map();
      const promises = {
        async mkdir() {},
        async readdir(folder) { return [...storage.keys()].filter(k=>k.startsWith(folder+'/')).map(k=>k.slice(folder.length+1)); },
        async readFile(file) {
          if (!storage.has(file)) throw Object.assign(new Error('missing'),{code:'ENOENT'});
          return storage.get(file);
        },
        async writeFile(file, data) { storage.set(file, data); },
        async rename(file, next) { storage.set(next,storage.get(file)); storage.delete(file); },
        async unlink(file) { storage.delete(file); },
      };
      let serial=0;
      window.module={exports:{}};
      window.require = id => {
        id = id.replace(/^node:/,'');
        if (id==='obsidian') return api;
        if (id==='http') return { createServer:() => ({ on() {}, listen() {} }) };
        if (id.startsWith('@codemirror/')) return window.testCM;
        if (id==='fs') return { promises,existsSync:()=>false,realpathSync:p=>p,statSync:()=>({isFile:()=>true}) };
        if (id==='path') return { dirname:()=>'/fake', sep:'/', join:(...p)=>p.join('/'),resolve:(...p)=>p.join('/'),
          relative:(a,b)=>a===b?'':b.startsWith(a+'/')?b.slice(a.length+1):'../out',isAbsolute:p=>p.startsWith('/') };
        if (id==='crypto') return {
          randomBytes:() => 'test', randomUUID:()=>String(++serial),
          createHash:()=>({update:value=>({digest:()=>{
            if (!hashes.has(value)) hashes.set(value, String(hashes.size+1).padStart(64,'0'));
            return hashes.get(value);
          }})}),
        };
        return {};
      };
    });
    const bundle = fs.readFileSync(path.join(base, 'main.js'), 'utf8');
    await page.addScriptTag({content:'(function (module, require) {\n' + bundle + '\n})(window.module, window.require);'});
    assert.deepEqual(errors, []);
    await page.evaluate(async language => {
      const p = new window.module.exports();
      let create;
      Object.assign(p, {
        app:{ workspace:{ onLayoutReady(){} } },
        loadData:async () => ({language}), registerView(id, factory) { create=factory; },
        addRibbonIcon(){}, addCommand(){}, addSettingTab(){}, saveData:async () => {},
        callEngine:async () => ({ entities:[], events:[] }),
      });
      await p.onload();
      const v=window.testStudio=create({});
      v.root=document.querySelector('.ns-root');
      const host=document.createElement('div');
      host.className='ns-host view-content';
      Object.assign(host.style,{width:'100%',height:'100%'});
      v.root.before(host);
      host.append(v.root);
      v.contentEl=host;v.doc=document;
      v.projects=[{ id:'p', name:'雨季来信' }];
      const docs=[{ doc_type:'chapter',rel_path:'正文/归途.md',chapter_no:1,char_len:840 }];
      for (const [folder,name,type] of [['设定/旧城/来信','流转规则','setting'],['设定/其他城镇','站台位置','setting'],
        ['大纲/第二卷','月台','outline'],['灵感','雨夜','note'],['稿件/第三版','来信','note'],['','时间线说明','note']]) {
        docs.push({ rel_path:(folder ? folder+'/' : '')+name+'.md', title:name, doc_type:type, char_len:250 });
      }
      v.index.set('p',{documents:docs});
      v.settings.layouts.p={custom:[{name:'作品相关',type:'library'},{name:'其他笔记',type:'notes'}],
        notes:{作品相关:'这条笔记要保留。'},positions:{作品相关:{x:0,y:0}}};
      v.render();
      if (!v.root.querySelector('.ns-book')) throw Error('Missing shelf');
      v.activeProjectId='p';v.go('desk');
    },process.argv.includes('--english')?'en':'zh');
    if (process.argv.includes('--english') && !demo && !process.argv.includes('--tips')) {
      await require('./language.cjs')(page);
      assert.deepEqual(errors,[]);
      return;
    }
    if (demo) {
      await require('./demo.cjs')(page,base,process.argv.includes('--english'));
      assert.deepEqual(errors,[]);
      return;
    }
    const card=page.locator('.ns-widget[data-ns-widget="作品相关"]');
    if (process.argv.includes('--tips')) {
      await page.evaluate(require('./writing-fixture.cjs'));
      await require('./related-tips.cjs')(page);
      assert.deepEqual(errors,[]);
      return;
    }
    if (process.argv.includes('--live')) {
      await page.evaluate(require('./writing-fixture.cjs'));
      await require('./live-notes.cjs')(page);
      assert.deepEqual(errors,[]);
      return;
    }
    if (process.argv.includes('--notes')) {
      await page.evaluate(require('./writing-fixture.cjs'));
      await require('./note-actions.cjs')(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--chapters')) {
      await page.evaluate(require('./writing-fixture.cjs'));
      await require('./chapter-actions.cjs')(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes('--writing')) {
      await require('./writing.cjs')(page,base,process.argv.includes('--preview'));
      assert.deepEqual(errors,[]);
      return;
    }
    const input=card.locator('input[type=search]');
    const files=card.locator('.ns-library-item');
    const note=card.locator('.ns-note');
    await card.waitFor({timeout:5000});
    assert.equal(await files.count(),6);
    assert.equal(await note.isVisible(),false);
    await card.locator('.ns-library-notes').click();
    await card.locator('.ns-related-long-tab').click();
    assert.equal(await note.inputValue(),'这条笔记要保留。');
    await note.fill('保留并续写');
    await card.locator('.ns-library-tab').first().click();
    await input.fill('来信');
    assert.equal(await files.count(),2);
    await card.locator('select').selectOption('setting');
    assert.equal(await files.count(),1);
    assert.match(await files.first().innerText(),/流转规则/);
    await input.fill('');
    await card.locator('select').selectOption('');
    await page.evaluate(() => window.testStudio.render());
    assert.equal(await note.inputValue(),'保留并续写');
    const widths=[1440, 1090, 810, 490, 320, 260];
    for (const width of widths) {
      await page.setViewportSize({width,height:850});
      await page.evaluate(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await card.scrollIntoViewIfNeeded();
      const bounds = await card.evaluate(box => {
        const list=box.querySelector('.ns-library-list');
        const controls=box.querySelector('.ns-material-controls');
        const rect=box.getBoundingClientRect();
        const others=[...box.parentNode.querySelectorAll('.ns-widget')].filter(n=>n!==box);
        const intersects=others.map(x=>x.getBoundingClientRect()).some(b=>b.left<rect.right && b.right>rect.left && b.top<rect.bottom && b.bottom>rect.top);
        return { cardWidth:box.clientWidth, listHeight:list.clientHeight, intersects,
          controlsOverflow:controls.scrollWidth-controls.clientWidth, listOverflow:list.scrollWidth-list.clientWidth };
      });
      console.log(width,JSON.stringify(bounds));
      assert.ok(bounds.listHeight>100 && bounds.controlsOverflow<=1 && bounds.listOverflow<=1 && !bounds.intersects);
      if (process.argv.includes('--preview') && [1440,320].includes(width)) {
        const temp=path.resolve(__dirname,'../../temp');
        fs.mkdirSync(temp,{recursive:true});
        await card.screenshot({path:path.join(temp,'synthetic-materials-'+width+'.png')});
      }
    }
    const dialog=page.locator('.ns-widget-dialog');
    const save=async () => {
      await dialog.getByRole('button',{name:'保存修改'}).click();
      await dialog.waitFor({state:'hidden'});
    };
    await input.fill('来信');
    await card.locator('select').selectOption('setting');
    await card.locator('.ns-source-control').click();
    await dialog.getByText('填入当前筛选').click();
    assert.match(await dialog.locator('.ns-source-result').innerText(),/匹配 1 份.*流转规则/);
    await dialog.getByLabel('资料目录（包含子目录）').selectOption('设定');
    const geometry = await dialog.evaluate(e => {
      const box=e.getBoundingClientRect(), content=e.querySelector('.modal-content');
      return {left:box.left,right:box.right,overflow:content.scrollWidth-content.clientWidth};
    });
    assert.ok(geometry.left>=0 && geometry.right<=260 && geometry.overflow<=1,JSON.stringify(geometry));
    if (process.argv.includes('--preview')) {
      await page.screenshot({path:path.join(base,'../temp/synthetic-component-260.png')});
    }
    await save();
    await page.evaluate(() => {
      window.testStudio.filters={};
      window.testStudio.render();
    });
    assert.equal(await files.count(),1);
    assert.equal(await input.inputValue(),'');
    assert.match(await card.locator('.ns-source-label').innerText(), /设定.*来信/);
    assert.equal(await note.inputValue(),'保留并续写');
    await input.fill('雨夜');
    assert.equal(await files.count(),0);
    await input.fill('');
    await card.locator('.ns-source-label').click();
    assert.equal(await dialog.getByLabel('资料类型').inputValue(),'setting');
    await dialog.getByText('重置',{exact:true}).click();
    assert.match(await dialog.locator('.ns-source-result').innerText(),/匹配 6 份/);
    await save();
    assert.equal(await files.count(),6);
    assert.equal(await note.inputValue(),'保留并续写');
    assert.deepEqual(await page.evaluate(()=>window.notices),[]);
    try { await require('./synthetic-chat.cjs')(page,card,base,process.argv.includes('--preview')); }
    catch (e) {
      console.error('Offline test diagnostics',errors,await page.evaluate(()=>({notices:window.notices,
        state:document.querySelector('.ns-acp-panel')?.innerText.slice(0,500)})));
      throw e;
    }
    assert.deepEqual(errors,[]);
    console.log('Shelf, scoped material cards, preview, annotations, reset, re-render and six viewport widths OK.');
    await require('./writing.cjs')(page,base,process.argv.includes('--preview'));
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
