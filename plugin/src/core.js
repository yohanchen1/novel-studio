'use strict';
const { tr } = require('./i18n');
const path = require('path');
const crypto = require('crypto');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

const VIEW = 'novel-studio-view';
const palettes = {
  dark:  { bg: '#121619', bg2: '#181e21', panel: '#1d2428', border: '#30393e', text: '#f2f1e9', dim: '#b0b9bd', faint: '#89969c', accent: '#a1d7c7' },
  light: { bg: '#fafbfa', bg2: '#f1f4f3', panel: '#ffffff', border: '#d9dfdd', text: '#202a29', dim: '#4f6261', faint: '#647572', accent: '#186b5a' },
  paper: { bg: '#f5efdf', bg2: '#ede6d5', panel: '#fffaf0', border: '#dcd1ba', text: '#342b21', dim: '#675949', faint: '#786955', accent: '#96522c' },
};
const WRITING = { width: 768, size: 19, leading: 1.95, font: 'serif', focus: false, fade: false, typewriter: false, toolbar: false, fullscreen: true };
const defaults = {
  language: 'zh',
  enginePath: '', dbPath: '', bridgeFile: '', bridgeEnabled: false,
  defaultProject: '', scanRoots: [],
  localBooks: [],
  immersivePanels: { chapters: true, info: true, memory: true, ai: false },
  writingSpaces: {}, writingDrafts: {},
  immersiveWidths: { left: 258, right: 270 },
  themePreset: 'dark', theme: palettes.dark, writing: WRITING,
  covers: {}, layouts: {}, recent: {}, sessions: {}, sessionInfoCache: {}, acpAgentId: '', fabPos: null, writingFabPos: null,
  agentByProject: {}, selectedSessions: {}, agentPreferences: {}, assistantPanel: { dock: true, width: 414 },
  bookOrder: [], bookTitles: {}, localBookIds: {}, linkedNotes: {}, noteTitles: {}, libraryStyle: 'shelf', chapterStyle: 'list', autoIndex: true,
};

const fallback = { mode: '小说', focus: '人物、情节与叙事', widgets: [
  ['人物关系', 'relations'], ['时间线', 'events'], ['伏笔追踪', 'motif'], ['创作笔记', 'notes'],
] };
const presetFor = () => fallback;
const count = n => Number(n || 0).toLocaleString('zh-CN');
const clamp = (n, min, max) => Math.max(min, Math.min(Number.isFinite(n) ? n : min, max));
const plain = s => String(s || '').replace(/<[^>]*>/g, '').replace(/^#+\s*/, '').trim();
const romanTitle = d => plain(d.title || d.rel_path.split('/').at(-1).replace(/\.md$/i, ''));
const nameOf = d => romanTitle(d).replace(/^Chapter\s+\d+\s*[:—·_-]?\s*/i, '').replace(/^第\s*[零〇一二两三四五六七八九十百千\d]+\s*[章节回]\s*[:：—·_-]?\s*/, '') || tr('未命名');
const chapterName = d => d.chapter_no == null ? nameOf(d) : tr('第 ') + d.chapter_no + tr(' 章') + (nameOf(d) === tr('未命名') ? '' : ' · ' + nameOf(d));
const isChapter = d => d.doc_type === 'chapter' && /\.md$/i.test(d.rel_path);
function chapters(docs) {
  return docs.filter(isChapter).sort((a, b) =>
    (a.chapter_no ?? Infinity) - (b.chapter_no ?? Infinity) ||
    Number(/^序[幕章]/.test(nameOf(b))) - Number(/^序[幕章]/.test(nameOf(a))) ||
    a.rel_path.localeCompare(b.rel_path, 'zh-CN', { numeric: true }));
}
function sortedProjects(projects, order) {
  const ids = [...new Set(order)];
  const rank = p => ids.includes(p.id) ? ids.indexOf(p.id) : ids.length;
  return [...projects].sort((a, b) => rank(a) - rank(b));
}
function loadSettings(data = {}) {
  const saved = data || {};
  const settings = { ...JSON.parse(JSON.stringify(defaults)), ...saved };
  settings.language = settings.language === 'en' ? 'en' : 'zh';
  for (const k of ['scanRoots', 'bookOrder', 'localBooks']) if (!Array.isArray(settings[k])) settings[k] = [...defaults[k]];
  for (const k of ['layouts', 'covers', 'bookTitles', 'localBookIds', 'linkedNotes', 'noteTitles', 'sessions', 'recent', 'writing', 'immersivePanels', 'immersiveWidths', 'sessionInfoCache',
    'writingSpaces', 'writingDrafts', 'agentByProject', 'selectedSessions', 'agentPreferences', 'assistantPanel']) {
    const value = saved[k];
    settings[k] = { ...defaults[k], ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) };
  }
  // Existing custom palettes are authoritative. Adopt the new built-in palettes for preset users.
  settings.theme = Object.hasOwn(palettes, settings.themePreset) ? { ...palettes[settings.themePreset] } : { ...palettes.dark, ...saved.theme };
  return settings;
}
function within(root, file) {
  const rel = path.relative(root, file);
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}
function vaultPath(base, project, rel) {
  if (!project || !base || typeof rel !== 'string' || !rel || /[\\:\x00]/.test(rel) ||
      rel.split('/').some(s => !s || s === '.' || s === '..')) return null;
  const root = project.root_path, file = path.resolve(root, rel);
  if (!within(base, root) || !within(root, file)) return null;
  return path.relative(base, file).split(path.sep).join('/');
}
const frontmatter = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
function bodyText(markdown) {
  return markdown.replace(frontmatter, '').replace(/\r\n/g, '\n');
}

// Match bodyText's newline normalization and Unicode code point counts without
// allocating an array for every character or a second copy of the document.
function textStats(markdown) {
  const header = frontmatter.exec(markdown);
  let characters = 0, nonemptyLines = 0, hasText = false;
  for (let i = header ? header[0].length : 0; i < markdown.length; i++) {
    const code = markdown.charCodeAt(i);
    if (code === 13 && markdown.charCodeAt(i + 1) === 10) continue;
    characters++;
    if (code === 10) {
      hasText = false;
      continue;
    }
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = markdown.charCodeAt(i + 1);
      if (next >= 0xDC00 && next <= 0xDFFF) i++;
    }
    if (hasText) continue;
    const whitespace = (code >= 9 && code <= 13) || code === 0x20 || code === 0xA0 ||
      code === 0x1680 || (code >= 0x2000 && code <= 0x200A) || code === 0x2028 ||
      code === 0x2029 || code === 0x202F || code === 0x205F || code === 0x3000 || code === 0xFEFF;
    if (!whitespace) {
      hasText = true;
      nonemptyLines++;
    }
  }
  return { characters, nonemptyLines };
}
function chapterFileName(number, title, englishFolder = false) {
  if (!Number.isSafeInteger(number) || number < 1 || number > 999999) throw Error(tr('请填写 1 到 999999 之间的章号'));
  title = title.trim();
  if (title.length > 80 || /[\\/:*?"<>|\x00-\x1f]/.test(title) || /[.]$/.test(title)) throw Error(tr('章名过长或包含文件名不支持的字符'));
  if (englishFolder) return 'Chapters/Chapter ' + String(number).padStart(4, '0') + (title ? ' - ' + title : '') + '.md';
  return '正文/第' + String(number).padStart(4, '0') + '章' + (title ? '-' + title : '') + '.md';
}
module.exports = { digest, VIEW, palettes, WRITING, defaults, presetFor, count, clamp, plain, nameOf,
  chapterName, isChapter, chapters, sortedProjects, loadSettings, within, vaultPath, bodyText, textStats, chapterFileName };
