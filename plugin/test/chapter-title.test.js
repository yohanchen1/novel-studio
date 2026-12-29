'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { titleEdit } = require('../src/chapter-title');

const doc = { rel_path: '正文/第0001章-归途.md', title: '第一章　归途' };

test('rename preserves the chapter number, markup and original line endings', () => {
  const before = '<center>第一章　归途</center>\r\n\r\n正文\r\n# 插叙\r\n';
  assert.equal(titleEdit(before, doc, '归来').after, '# ' + before.replace('归途', '归来'));
  const english = '# Chapter 1 · One\n\nThe first line.\n';
  assert.equal(titleEdit(english, { ...doc, title: 'Chapter 1 · One' }, 'Two').after, english.replace('One', 'Two'));
});

test('rename edits the title property without reformatting nearby memory records', () => {
  const before = '---\ntitle: "第一章　归途" # note\nnovel_memory:\n  - kind: event\n---\n\n正文\n';
  assert.equal(titleEdit(before, doc, '归来').after, before.replace('归途', '归来'));
  assert.throws(() => titleEdit('---\ntitle: |\n  a\n---\n', doc, '归来'));
  assert.throws(() => titleEdit('---\ntitle: A\ntitle: B\n---\n', doc, '归来'));
});

test('rename keeps a body without a title intact and refuses an empty title', () => {
  const before = '---\nchapter: 1\n---\n\n正文\n\n# 插叙\n';
  const after = titleEdit(before, doc, '归来').after;
  assert.equal(after, before.replace('---\n\n', '---\n# 第一章　归来\n\n\n'));
  const mixed = '# 第一章　归途\r\n\n正文\r\n';
  assert.equal(titleEdit(mixed, doc, '归来').after, mixed.replace('归途', '归来'));
  assert.throws(() => titleEdit(before, doc, '  '));
  assert.throws(() => titleEdit(before, doc, 'new\nline'));
});
