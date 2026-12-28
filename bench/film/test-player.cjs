'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('../../plugin/node_modules/playwright-core');
const { buildSite, files } = require('./site.cjs');
const site = buildSite();
const proof = path.join(site, '..', 'player-proof');
const types = { js: 'text/javascript', html: 'text/html', css: 'text/css', mp4: 'video/mp4', svg: 'image/svg+xml',
  vtt: 'text/vtt', webp: 'image/webp' };

function handle(req, res) {
  const key = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!files.includes(key)) return res.writeHead(404).end();
  const asset = path.join(site, key);
  const size = fs.statSync(asset).size;
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) return res.writeHead(416).end();
  if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  res.writeHead(range ? 206 : 200, {
    'Content-Length': end + 1 - start, 'Content-Type': types[key.split('.').at(-1)],
    'Accept-Ranges': 'bytes',
  });
  const stream = fs.createReadStream(asset, { start, end });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
async function test() {
  const server = http.createServer(handle);
  let browser;
  try {
    fs.mkdirSync(proof, { recursive: true });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const executablePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium',
      '/usr/bin/google-chrome'].find(file => file && fs.existsSync(file));
    browser = await chromium.launch({ headless: true, executablePath, args: ['--disable-background-networking'] });
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(6000);
    const errors = [];
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    page.on('pageerror', err => { errors.push(err.message); console.error(err.message); });
    page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + res.url()); });
    const shot = name => page.screenshot({ path: path.join(proof, name + '.png'), fullPage: true });
    const state = () => page.locator('video').evaluate(v => ({
      t: v.currentTime, paused: v.paused, muted: v.muted, file: v.currentSrc, ready: v.readyState,
      ended: v.ended, error: v.error?.message,
    }));
    const ready = () => page.waitForFunction(() => {
      const v = document.querySelector('video');
      return !v.seeking && v.readyState >= 2;
    });
    for (const film of ['studio','story']) for (const lang of ['zh', 'en']) {
      await page.goto(url + '?film=' + film + '&lang=' + lang);
      await page.waitForSelector('html.ready');
      for (const [width, height] of [[1440,900],[1366,768],[1024,768],[768,1024],[641,860],[390,844],[320,720]]) {
        await page.setViewportSize({width, height});
        await shot(film + '-' + lang + '-' + width);
        const layout = await page.evaluate(() => {
          const nodes = [...document.querySelectorAll('#scenes button,.controls,.utilities,.actions,.bar,.question,.reels,.reader-bar,.steppers,.clock,.cover')];
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            clipped: nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className || n.textContent),
          };
        });
        assert.deepEqual(layout, {overflow:0, clipped:[]}, lang + ' ' + width + ': ' + JSON.stringify(layout));
      }
    }
    console.log('Two films, two languages, seven viewports, no clipped controls');
    await page.setViewportSize({width:1280, height:800});
    await page.goto(url + '?film=story&lang=zh');
    assert.equal((await state()).paused,true);
    await page.locator('#premiere').click();
    await page.waitForFunction(() => document.querySelector('video').currentTime > .2);
    await page.locator('#mute').click();
    assert.equal((await state()).muted, true);
    await page.selectOption('#cc','en');
    await page.waitForSelector('#caption:not([hidden])');
    assert.match(await page.textContent('#caption'), /knocked/);
    await page.locator('#scenes button').nth(3).click();
    await ready();
    await page.waitForFunction(() => document.querySelector('#caption').textContent.includes('Through'));
    await page.click('#play');
    const chapter = await state();
    assert(chapter.paused && chapter.t >= 14.6 && chapter.t < 17);
    await shot('chapter');
    await page.click('[data-lang=en]');
    await ready();
    const switched = await state();
    assert(switched.paused && switched.muted && Math.abs(switched.t - chapter.t) < .08, JSON.stringify(switched));
    assert.match(switched.file,/demo\.en\.mp4$/);
    assert.equal(await page.inputValue('#cc'),'en');
    await page.click('#play');
    await page.click('[data-lang=zh]');
    await ready();
    await page.waitForFunction(t => document.querySelector('video').currentTime > t + .1, switched.t);
    assert(!(await state()).paused);
    await page.click('#play');
    await page.focus('#seek');
    const before = (await state()).t;
    await page.keyboard.press('ArrowRight');
    assert(Math.abs((await state()).t - before - 1) < .05);
    await page.click('#expand');
    await page.waitForFunction(() => !!document.fullscreenElement);
    await page.click('#expand');
    await page.waitForFunction(() => !document.fullscreenElement);
    console.log('Playback, independent captions, seek, mute, full screen, paused and running language switches passed');
    await page.goto(url + '?lang=en&t=21.1&cc=zh');
    await ready();
    const linked = await state();
    assert(linked.paused && Math.abs(linked.t - 21.1) < .05);
    await page.waitForFunction(() => document.getElementById('caption').textContent.includes('潮汐钟'));
    await page.setViewportSize({width:390,height:844});
    await shot('linked');
    await page.click('#share');
    const shared = new URL(await page.evaluate(() => window.copied));
    assert.equal(shared.searchParams.get('film'), 'story');
    assert.equal(shared.searchParams.get('cc'), 'zh');
    assert.equal(shared.searchParams.get('lang'), 'en');
    assert(Math.abs(Number(shared.searchParams.get('t')) - 21.1) < .05);
    assert.match(await page.getAttribute('#sample', 'href'), /sample-book-en\.zip$/);
    await page.evaluate(() => {
      for (const l of ['zh','en','zh']) document.querySelector('[data-lang=' + l + ']').click();
    });
    await ready();
    assert((await state()).paused && Math.abs((await state()).t - 21.1) < .05);
    assert.match((await state()).file, /demo\.mp4$/);
    assert.match(await page.getAttribute('#sample', 'href'), /sample-book\.zip$/);
    await page.selectOption('#cc', 'off');
    assert(await page.isHidden('#caption'));
    await page.locator('video').evaluate(v => { v.currentTime = 39.8; });
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('video').ended);
    await page.waitForSelector('#premiere');
    await page.click('#premiere');
    await page.waitForFunction(() => document.querySelector('video').currentTime < 1);
    assert(!(await state()).paused);
    console.log('Timestamp links, mobile playback, captions off, end card and replay passed');
    await page.goto(url);
    await page.waitForSelector('html.ready');
    assert.equal(await page.getAttribute('#seek','max'),'48');
    assert.equal(await page.textContent('.duration'),'00:48');
    assert.equal(await page.locator('#scenes button').count(),7);
    assert.equal((await state()).paused,true);
    await page.selectOption('#speed','0.5');
    await page.selectOption('#cc','en');
    await page.locator('#scenes button').nth(4).click();
    await ready();
    await page.waitForFunction(() => document.querySelector('#caption').textContent.includes('Ask AI'));
    await page.click('#play');
    assert.equal(await page.locator('video').evaluate(v => v.playbackRate),.5);
    await page.click('#inspect');
    await ready();
    assert(await page.isHidden('#caption'));
    assert.equal(await page.textContent('#page'),'7 / 12');
    assert.equal((await state()).paused,true);
    assert((await page.textContent('#instruction')).includes('只读'));
    await shot('ask-zh');
    await page.click('#next');
    await ready();
    await page.click('[data-lang=en]');
    await ready();
    assert.equal(await page.locator('video').evaluate(v=>v.playbackRate),.5);
    assert.equal(await page.textContent('#page'),'8 / 12');
    assert.match((await state()).file,/studio\.en\.mp4$/);
    assert.match(await page.textContent('#instruction'),/three knocks/);
    await page.click('#share');
    const stepLink = new URL(await page.evaluate(()=>window.copied));
    assert.equal(stepLink.searchParams.get('film'),'studio');
    assert.equal(stepLink.searchParams.get('step'),'8');
    assert.equal(stepLink.searchParams.get('lang'),'en');
    assert.equal(stepLink.searchParams.get('cc'),'en');
    await page.goto('about:blank');
    await page.goto(stepLink.href);
    await ready();
    assert.equal(await page.textContent('#page'),'8 / 12');
    assert(Math.abs((await state()).t - 30.24)<.1);
    await shot('answer-en');
    await page.locator('#scenes button').last().click();
    await ready();
    assert.equal(await page.textContent('#page'),'11 / 12');
    assert((await state()).paused);
    await page.keyboard.press('ArrowRight');
    await ready();
    assert.equal(await page.textContent('#page'),'12 / 12');
    assert(await page.isDisabled('#next'));
    await page.keyboard.press('Escape');
    assert(await page.isHidden('#instruction'));
    assert.equal(await page.locator('video').evaluate(v=>v.style.transform),'');
    assert.equal(await page.inputValue('#cc'),'en');
    await page.click('a[data-film=story]');
    await page.waitForSelector('html.ready');
    assert.equal(await page.inputValue('#cc'),'en');
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    assert.equal(await page.getAttribute('#seek','max'),'40');
    assert.equal(await page.getAttribute('#transcript','href').then(s=>s.endsWith('film.en.md#story')),true);
    assert.equal((await state()).t,0);
    console.log('Two-film navigation, slow motion, guided steps, restored deep links and speed across language changes passed');

    for (const film of ['studio','story']) for (const lang of ['zh','en']) {
      await page.goto(url + '?film=' + film + '&lang=' + lang + '&step=1');
      await ready();
      const count=film==='studio'?12:7;
      assert(await page.isDisabled('#previous'));
      for (let step=1;step<=count;step++) {
        if (step>1) await page.click('#next');
        await ready();
        assert.equal(await page.textContent('#page'),step + ' / ' + count);
        assert.equal((await state()).paused,true);
        const data=await page.evaluate(()=>{
          const stage=document.querySelector('.stage').getBoundingClientRect();
          const frame=document.querySelector('video').getBoundingClientRect();
          return [Math.round(innerWidth-document.documentElement.scrollWidth),frame.left<=stage.left+.1,
            frame.top<=stage.top+.1,frame.bottom>=stage.bottom-.1,frame.right>=stage.right-.1];
        });
        assert.deepEqual(data,[0,true,true,true,true]);
        await page.locator('.stage').screenshot({path:path.join(proof,film+'-'+lang+'-step-'+step+'.png')});
      }
      assert(await page.isDisabled('#next'));
      await page.click('#previous');
      await ready();
      await page.click('video');
      await page.waitForFunction(()=>!document.querySelector('video').paused);
      assert(await page.isHidden('#instruction'));
      assert(!new URL(page.url()).searchParams.has('step'));
      await page.click('#play');
    }
    console.log('All 38 guided frames cover the mobile viewport, stay paused and return to normal playback');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}
test().catch(err => { console.error(err); process.exitCode = 1; });
