'use strict';
const { tr } = require('./i18n');
const { plain, nameOf } = require('./core');
const { difference } = require('./edits');

const prefix = /^(?:Chapter\s+\d+|第\s*[零〇一二两三四五六七八九十百千\d]+\s*[章节回])[\s:：—·_-]*/i;

function withTitle(old, title) {
  const number = old.match(prefix)?.[0] || '';
  return number && !/[\s:：—·_-]$/.test(number) ? number + ' ' + title : number + title;
}

// Preserve the manuscript, chapter number, line endings and links. Only the title
// field or the opening title line belongs to the chapter directory.
function titleEdit(raw, doc, value) {
  const title = value.trim();
  if (!title || title.length > 120 || /[\x00-\x1f<>]/.test(title)) throw Error(tr('请输入 1 到 120 个字符的章节标题'));
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lines = raw.slice(bom.length).split(/\r?\n/);
  const breaks = raw.match(/\r?\n/g) || [];
  const replaceLine = (index, next) => {
    let offset = bom.length;
    for (let n = 0; n < index; n++) offset += lines[n].length + breaks[n].length;
    return difference(raw, raw.slice(0, offset) + next + raw.slice(offset + lines[index].length));
  };
  let first = 0;
  if (lines[0].trim() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
    if (end < 0) throw Error(tr('请先检查文档属性'));
    first = end + 1;
    const fields = lines.slice(1, end).map((line, i) => /^title\s*:/.test(line) ? i + 1 : 0).filter(Boolean);
    if (fields.length > 1) throw Error(tr('请先检查文档属性'));
    if (fields.length) {
      const i = fields[0];
      const match = lines[i].match(/^(title\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^#]*?)(\s*(?:#.*)?)$/);
      if (!match || /^[|>&*!\[{]/.test(match[2]) || /^(?:\s+\S|\s*[-?]\s)/.test(lines[i + 1])) {
        throw Error(tr('请先检查文档属性'));
      }
      const old = match[2].trim().replace(/^["']|["']$/g, '');
      return replaceLine(i, match[1] + JSON.stringify(withTitle(old, title)) + match[3]);
    }
  }
  const i = lines.findIndex((line, index) => index >= first && line.trim());
  const line = i < 0 ? '' : lines[i];
  const heading = line.match(/^(\s*(?:#\s+)?(?:<center>\s*)?)(.*?)(\s*(?:<\/center>)?\s*)$/i);
  const text = heading[2];
  const matches = plain(text) === plain(doc.title || '') || nameOf({title: text, rel_path: doc.rel_path}) === nameOf(doc);
  if (matches && (/^\s*#\s+/.test(line) || prefix.test(text) || /<center>/i.test(line))) {
    const marker = /^\s*#\s+/.test(line) ? '' : '# ';
    return replaceLine(i, marker + heading[1] + withTitle(text, title) + heading[3]);
  }
  const headingText = '# ' + withTitle(plain(doc.title || ''), title);
  if (first === lines.length) return difference(raw, raw + eol + headingText + eol);
  return replaceLine(first, headingText + eol + eol + lines[first]);
}

module.exports = { titleEdit };
