'use strict';
const assert = require('node:assert/strict');

module.exports = async function checkChapters(page) {
  await page.evaluate(() => {
    const v = window.testStudio, files = window.demoNotes, vault = v.app.vault;
    vault.createFolder = async path => files.set(path, {path, children: []});
    vault.create = async (path, text) => {
      if (files.has(path)) throw Error('Duplicate path');
      const file = {path, text, extension: 'md', stat: {mtime: 2}};
      files.set(path, file);
      v.documents.push({rel_path: path.slice(5), title: text.split('\n')[0].slice(2),
        doc_type: 'chapter', chapter_no: Number(path.match(/\d+/)[0]), char_len: text.length});
      return file;
    };
    v.plugin.index = async () => {
      const docs = v.documents.map(d => {
        const file = files.get('book/' + d.rel_path);
        return d.doc_type === 'chapter' ? {...d, title: file.text.split('\n')[0].replace(/^# /,'')} : d;
      });
      v.index.set(v.activeProjectId, {documents: docs});
      v.writer.refreshCatalog();
    };
    window.firstLeaf = v.writer.imm.leaf;
  });
  const catalog = page.locator('[data-kind="chapters"]');
  const query = catalog.getByRole('searchbox');
  const modal = page.locator('.ns-dialog');
  await query.fill('下一站');
  await page.evaluate(() => window.testStudio.writer.refreshCatalog());
  assert.equal(await query.inputValue(), '下一站');
  assert.equal(await catalog.locator('.ns-chapter-row:visible').count(), 1);
  await catalog.locator('.ns-rename-chapter:visible').click();
  await modal.getByLabel('章节标题').fill('终点');
  await modal.getByRole('button',{name:'保存', exact:true}).click();
  await modal.waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => window.testStudio.writer.doc.chapter_no), 1);
  assert.equal(await page.evaluate(() => window.demoNotes.get('book/正文/下一站.md').text),
    '# 第二章　终点\n\n站台上的人散去了。');
  await query.fill('终点');
  await query.press('Enter');
  await page.waitForFunction(() => window.testStudio.writer.doc.chapter_no === 2);
  await page.locator('.ns-ni-title').click();
  await modal.getByLabel('章节标题').fill('终点站');
  await modal.getByLabel('章节标题').press('Enter');
  await page.getByText('第 2 章 · 终点站',{exact:true}).first().waitFor();
  await query.fill('');
  await page.evaluate(() => {
    const writer = window.testStudio.writer;
    const view = writer.imm.leaf.view;
    const original = view.editor.getValue;
    const edited = original() + '\n\nA final sentence.';
    view.editor.getValue = () => view.file === writer.imm.file && view.file.text !== edited ? edited : original();
    view.save = async () => {
      view.file.text = edited;
      view.editor.getValue = original;
    };
    writer.imm.dirty = true;
    writer.imm.baseline = original();
  });
  await catalog.locator('.ns-add-chapter').click();
  await modal.getByLabel('章号').fill('2');
  assert.equal(await modal.getByRole('button',{name:'创建并写作'}).isDisabled(), true);
  await modal.getByLabel('章号').fill('3');
  await modal.getByLabel('可留空，稍后在正文中补充').fill('灯塔');
  await modal.getByRole('button',{name:'创建并写作'}).click();
  await page.waitForFunction(() => window.testStudio.writer.doc.chapter_no === 3);
  assert.equal(await page.evaluate(() => window.testStudio.writer.imm.leaf === window.firstLeaf), true);
  assert.equal(await page.evaluate(() => window.demoNotes.get('book/正文/第0003章-灯塔.md').text), '# 第3章　灯塔\n\n');
  assert.ok(await page.evaluate(() => window.demoNotes.get('book/正文/下一站.md').text.endsWith('A final sentence.')));
  assert.equal(await catalog.locator('.ns-ni-chapter.is-active').count(),1);
  await page.setViewportSize({width: 320, height: 700});
  await page.locator('.ns-writing-more').click();
  await page.locator('.ns-writing-actions').getByRole('button', {name: '新建章节'}).click();
  await modal.getByLabel('章号').waitFor();
  await modal.getByRole('button', {name: '取消'}).click();
  assert.equal(await page.evaluate(() => window.testStudio.writer.doc.chapter_no), 3);
  assert.equal(await page.locator('.ns-next-chapter').isDisabled(),true);
  assert.deepEqual(await page.evaluate(() => window.notices), []);
  console.log('Chapter creation, renaming, search and editor reuse passed.');
};
