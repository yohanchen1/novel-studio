'use strict';
/* global document, window, getSelection, getComputedStyle, requestAnimationFrame */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

test('writing shell keeps its palette through host focus changes without altering the editor', {
  skip: process.env.NOVEL_STUDIO_FOCUS_BROWSER_TEST !== '1',
}, async () => {
  const executablePath = [process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome'].find(file => file && fs.existsSync(file));
  if (!executablePath) throw Error('Set CHROME_PATH to a local Chromium executable');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    await page.setContent('<html class="ns-writing-window" style="--ns-user-bg:#f5efdf"><body class="ns-immersive-mode is-focused">' +
      '<div class="app-container"><div class="horizontal-main-container"><div class="workspace"><div class="mod-root">' +
      '<div class="workspace-tabs ns-writing-path"><div class="workspace-tab-container"><div class="workspace-leaf ns-writing-leaf">' +
      '<div class="workspace-leaf-content"><div class="view-content"><div class="markdown-source-view mod-cm6">' +
      '<div class="cm-content" contenteditable="true">Selected manuscript</div></div></div></div></div></div></div></div></div></div></div></body></html>');
    await page.addStyleTag({ path: path.join(__dirname, '../src/styles/writing.css') });
    await page.addStyleTag({ content: 'html,body:not(.is-focused),body:not(.is-focused) :is(.workspace,.mod-root,.workspace-leaf,.workspace-leaf-content,.view-content) {' +
      'background-color:white !important; transition:background-color .4s !important;} .cm-content {background-color:rgb(12,34,56);}' });
    const result = await page.evaluate(async () => {
      const editor = document.querySelector('.cm-content');
      const range = document.createRange(); range.selectNodeContents(editor);
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const shells = [...document.querySelectorAll('html,body,.workspace,.mod-root,.workspace-leaf,.workspace-leaf-content,.view-content')];
      const samples = [];
      for (const focused of [false, true, false, true]) {
        document.body.classList.toggle('is-focused', focused);
        window.dispatchEvent(new Event(focused ? 'focus' : 'blur'));
        document.dispatchEvent(new Event('visibilitychange'));
        const read = () => ({ colors: shells.map(el => getComputedStyle(el).backgroundColor),
          transitions: shells.map(el => getComputedStyle(el).transitionProperty),
          editor: getComputedStyle(editor).backgroundColor, selection: selection.toString() });
        samples.push(read());
        await new Promise(resolve => requestAnimationFrame(resolve));
        samples.push(read());
      }
      return samples;
    });
    for (const sample of result) {
      assert.deepEqual(sample.colors, Array(7).fill('rgb(245, 239, 223)'));
      assert.deepEqual(sample.transitions, Array(7).fill('none'));
      assert.equal(sample.editor, 'rgb(12, 34, 56)');
      assert.equal(sample.selection, 'Selected manuscript');
    }
  } finally { await browser.close(); }
});
