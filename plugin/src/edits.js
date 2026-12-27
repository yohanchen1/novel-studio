'use strict';
const { tr } = require('./i18n');
const fs = require('fs');
const path = require('path');
const { within, digest } = require('./core');
const { isNotePath } = require('./writing-layout');
const { Journal } = require('./journal');

const normalize = s => s.replace(/\r\n/g, '\n');

function resolveChapter(chapters, current, args) {
  const hasPath = args.rel_path !== undefined;
  const hasNumber = args.chapter_no !== undefined;
  if (hasPath && (typeof args.rel_path !== 'string' || !args.rel_path)) throw Error(tr('章节路径不能为空'));
  if (hasNumber && !Number.isSafeInteger(args.chapter_no)) throw Error(tr('章号必须是整数'));
  const matches = chapters.filter(d => (!hasPath || d.rel_path === args.rel_path) &&
    (!hasNumber || d.chapter_no === args.chapter_no) &&
    (hasPath || hasNumber || d.rel_path === current?.rel_path));
  if (matches.length > 1) throw Error(tr('有多个同号章节，请明确指定 rel_path'));
  if (!matches.length) throw Error(tr('请选择当前作品中的正文文件，或提供完整 rel_path'));
  return matches[0];
}

// Exact literal splicing: never interpret $&, $1 or a replacement as a regexp.
function spliceEdit(before, args) {
  if (args.version !== undefined && args.version !== digest(before)) throw Error(tr('版本已变化，请重新读取章节'));
  const append = args.append !== undefined;
  if (append === (args.find !== undefined) || (append && (args.replace !== undefined || args.line !== undefined))) {
    throw Error(tr('请提供 find 与 replace，或只提供 append'));
  }
  const text = append ? args.append : args.replace;
  if (typeof text !== 'string' || text.includes('\0')) throw Error(tr('缺少有效替换文字，删除时明确传入空字符串'));
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  let inserted = normalize(text).replace(/\n/g, eol);
  let offset = before.length, removed = '';
  if (!append) {
    if (typeof args.find !== 'string' || !args.find) throw Error(tr('查找文字不能为空'));
    removed = normalize(args.find).replace(/\n/g, eol);
    let from = 0, to = before.length;
    if (args.line !== undefined) {
      const lines = before.split('\n');
      if (!Number.isSafeInteger(args.line) || args.line < 1 || args.line > lines.length) throw Error(tr('无效起始行'));
      from = lines.slice(0, args.line - 1).reduce((n, line) => n + line.length + 1, 0);
      to = from + lines[args.line - 1].length + 1;
    }
    offset = before.indexOf(removed, from);
    if (offset < 0 || offset >= to) throw Error(tr('原文不匹配，请重新读取章节'));
    const next = before.indexOf(removed, offset + 1);
    if (next >= 0 && next < to) throw Error(tr('原文不唯一，请补充上下文或指定起始行 line'));
  }
  if (inserted === removed) throw Error(tr('没有文字变化'));
  const after = before.slice(0, offset) + inserted + before.slice(offset + removed.length);
  if (Buffer.byteLength(after, 'utf8') > 8 * 1024 * 1024) throw Error(tr('修改后的文件超出索引大小限制'));
  return { before, after, offset, removed, inserted, line: before.slice(0, offset).split('\n').length };
}

function difference(before, after) {
  let offset = 0, end = 0;
  while (offset < before.length && before[offset] === after[offset]) offset++;
  while (end < Math.min(before.length, after.length) - offset && before.at(-end - 1) === after.at(-end - 1)) end++;
  if (offset && /[\uD800-\uDBFF]/.test(before[offset - 1])) offset--;
  if (end && /[\uDC00-\uDFFF]/.test(before[before.length - end])) end--;
  return { before, after, offset, removed: before.slice(offset, before.length - end),
    inserted: after.slice(offset, after.length - end), line: before.slice(0, offset).split('\n').length };
}

// Check both the vault path and the actual file. An indexed name alone is insufficient after a move.
function validateFile(base, project, doc, file) {
  const root = fs.realpathSync(project.root_path);
  const absolute = path.resolve(base, file.path);
  const target = fs.realpathSync(absolute);
  if (!within(fs.realpathSync(base), root) || !within(root, target) ||
      path.relative(target, path.resolve(root, doc.rel_path)) || !fs.statSync(target).isFile()) {
    throw Error(tr('文件实际位置已更改，请检查作品目录'));
  }
}

// Only a vault file explicitly opened in the writing space can use this path.
function validateNote(view, target, file) {
  if (!file || !isNotePath(target) || file.path !== target || view.app.vault.getAbstractFileByPath(target) !== file) {
    throw Error(tr('笔记已移动或不在当前知识库'));
  }
  const root = fs.realpathSync(view.vaultBase());
  const absolute = path.resolve(root,target);
  const actual = fs.realpathSync(absolute);
  if (!within(root,actual) || path.relative(actual,absolute) || !fs.statSync(actual).isFile()) {
    throw Error(tr('笔记实际位置已变化，请重新打开'));
  }
}

function editorMatches(app, file, expected) {
  for (const leaf of app.workspace.getLeavesOfType('markdown')) {
    const view = leaf.view;
    if (view?.file?.path !== file.path || !view.editor || view.getMode?.() === 'preview') continue;
    if (normalize(view.editor.getValue()) !== normalize(expected)) {
      throw Error(tr('编辑器中仍有不同的内容，请保存并重新预览'));
    }
  }
}

// This synchronous callback is the last check inside Vault.process's atomic read-modify-write.
function checkedContent(app, file, edit, current, verify) {
  verify();
  if (current !== edit.before) throw Error(tr('原稿已变化，已取消写入。请重新预览'));
  editorMatches(app, file, current);
  return edit.after;
}

module.exports = { digest, resolveChapter, spliceEdit, difference, validateFile, validateNote, editorMatches, checkedContent, Journal };
