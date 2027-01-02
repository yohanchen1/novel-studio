'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

// Opt in for a real DOM and layout test without building the plugin or using a vault.
test('catalog windows in Chromium preserve scroll extent, focus and responsive layout', {
  skip: process.env.NOVEL_STUDIO_CATALOG_BROWSER_TEST !== '1',
}, async () => {
  const executablePath = [process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome'].find(file => file && fs.existsSync(file));
  if (!executablePath) throw Error('Set CHROME_PATH to a local Chromium executable');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--disable-background-networking'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, offline: true });
    await page.setContent('<section class="ns-root ns-surface"><main class="ns-page"></main></section>' +
      '<section class="ns-native-imm ns-surface"><div class="test-rail"><div class="ns-ni-list"></div></div></section>');
    for (const sheet of ['surface', 'library', 'project', 'writing', 'writing-space', 'catalog']) {
      await page.addStyleTag({ path: path.join(__dirname, '../src/styles', sheet + '.css') });
    }
    await page.addStyleTag({ content: '.ns-root { height:700px; } .ns-root .ns-page { height:600px; overflow:auto; }' +
      '.ns-native-imm .test-rail { position:absolute; right:0; top:0; height:360px; width:240px; display:flex; flex-direction:column; }' +
      '.ns-native-imm .test-rail .ns-ni-list { height:360px; flex:0 0 360px; overflow:auto; }' });
    const source = fs.readFileSync(path.join(__dirname, '../src/chapter-window.js'), 'utf8');
    await page.addScriptTag({ content: '(() => { const module = { exports: {} };\n' + source +
      '\nglobalThis.catalogWindow = module.exports.catalogWindow; })();' });
    const initial = await page.evaluate(() => {
      const doc = globalThis.document, page = doc.querySelector('.ns-page'), rail = doc.querySelector('.ns-ni-list');
      const wrap = doc.createElement('div'); wrap.className = 'ns-catalog is-grid'; page.append(wrap);
      const items = Array.from({ length: 3000 }, (_, i) => ({ rel_path: 'chapter-' + (i + 1) }));
      const create = (host, rowClass, buttonClass) => item => {
        const row = doc.createElement('div'), button = doc.createElement('button');
        row.className = rowClass; button.className = buttonClass; button.textContent = item.rel_path;
        row.append(button); host.append(row); return row;
      };
      const grid = globalThis.catalogWindow({ host: wrap, scroller: page, rowHeight: 120, gap: 14,
        grid: true, horizontal: true, focusTarget: '.ns-doc-link', renderItem: create(wrap, 'ns-doc', 'ns-doc-link') });
      const list = globalThis.catalogWindow({ host: rail, scroller: rail, rowHeight: 36,
        focusTarget: '.ns-ni-chapter', renderItem: create(rail, 'ns-chapter-row', 'ns-ni-chapter') });
      grid.setItems(items); list.setItems(items); grid.center(2750, true); list.center(2750);
      globalThis.fixture = { page, rail, wrap, grid, list, items };
      return { gridNodes: wrap.children.length, railNodes: rail.children.length, railTop: rail.scrollTop,
        active: doc.activeElement.textContent, gridTop: page.scrollTop, railHeight: rail.scrollHeight };
    });
    assert.ok(initial.gridNodes < 100 && initial.railNodes < 60);
    assert.equal(initial.active, 'chapter-2751');
    assert.ok(initial.railTop > 90000 && initial.railHeight >= 108000 && initial.gridTop > 0, JSON.stringify(initial));
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => globalThis.document.activeElement.textContent), 'chapter-3000');
    await page.keyboard.press('Home');
    assert.equal(await page.evaluate(() => globalThis.document.activeElement.textContent), 'chapter-1');
    await page.evaluate(() => { const f = globalThis.fixture; f.grid.setItems([...f.items].reverse()); f.grid.center(0, true); });
    assert.equal(await page.evaluate(() => globalThis.document.activeElement.textContent), 'chapter-3000');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => globalThis.document.activeElement.textContent), 'chapter-1');
    await page.evaluate(() => { const f = globalThis.fixture; f.grid.setItems([f.items.at(-1)], { reset: true }); });
    assert.equal(await page.locator('.ns-catalog .ns-doc').count(), 1);
    await page.evaluate(() => { const f = globalThis.fixture; f.grid.setItems(f.items, { reset: true }); f.grid.center(1800); });
    const oldColumns = await page.evaluate(() => globalThis.fixture.wrap.style.gridTemplateColumns);
    await page.setViewportSize({ width: 560, height: 800 });
    await page.waitForFunction(previous => globalThis.fixture.wrap.style.gridTemplateColumns !== previous, oldColumns);
    assert.ok(await page.locator('.ns-catalog .ns-doc').count() < 100);
    await page.evaluate(() => { globalThis.fixture.grid.dispose(); globalThis.fixture.list.dispose(); });
  } finally { await browser.close(); }
});
