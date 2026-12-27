'use strict';

// Shared by the plugin bundle, CLI and MCP. This module must not depend on Obsidian.
const RELATED = '作品相关';
const types = Object.freeze({
  notes: ['创作笔记', 'notebook-pen'], motif: ['关键词追踪', 'scan-search'],
  states: ['人物状态', 'users'], events: ['事件时间线', 'git-commit-horizontal'],
  relations: ['人物关系', 'network'], beliefs: ['角色认知', 'brain'],
  rhythm: ['章节字数', 'chart-no-axes-column'], overview: ['记忆概览', 'library-big'],
  library: ['资料库 · 自动发现', 'folder-tree'],
});
const knownType = type => typeof type === 'string' && Object.hasOwn(types, type);
const DOC_LABELS = Object.freeze({ setting: '设定', outline: '大纲', note: '笔记', review: '审查' });
const LIBRARY_TYPES = Object.freeze(Object.keys(DOC_LABELS));
const sourceFields = {
  folder: { type:'string', minLength:1, maxLength:512, description:'作品内的相对目录，含子目录。仅根目录用 .。' },
  doc_type: { type:'string', enum:LIBRARY_TYPES },
  query: { type:'string', minLength:1, maxLength:160, description:'标题或路径包含的文字' },
};
function librarySource(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('资料范围应为对象');
  const result = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!Object.hasOwn(sourceFields, key)) throw Error('未知资料筛选项 ' + key);
    if (typeof raw !== 'string' || !raw.trim() || raw.length > sourceFields[key].maxLength || /[\x00-\x1f\x7f]/.test(raw)) {
      throw Error('资料筛选值无效 ' + key);
    }
    if (key === 'folder' && raw !== '.' && (/[\\:]/.test(raw) ||
        raw.split('/').some(part => !part || part !== part.trim() || part === '.' || part === '..'))) {
      throw Error('请使用作品内的相对目录，以 / 分隔');
    }
    if (key === 'doc_type' && !LIBRARY_TYPES.includes(raw)) throw Error('不支持的资料类型');
    result[key] = raw.trim();
  }
  return result;
}
function widgetSource(type, value) {
  if (value === undefined) return {};
  if (type !== 'library') throw Error('仅资料库组件可指定资料范围');
  const source = librarySource(value);
  return Object.keys(source).length ? { source } : {};
}
function initialField(type, text) {
  if (text === undefined) return null;
  if (typeof text !== 'string' || text.includes('\0') || text.length > 120000) throw Error('组件内容无效或过长');
  if (type === 'notes') return 'notes';
  if (type === 'motif' && !/[\r\n]/.test(text) && text.length <= 160) return 'queries';
  throw Error('仅笔记或关键词组件可填初始内容，关键词限 160 字以内的单行文本');
}
function newWidget(name, type, source) {
  if (typeof name !== 'string' || name.trim() !== name || !name || name.length > 32 ||
    name in Object.prototype || /[\x00-\x1f]/.test(name)) throw Error('请输入有效组件名，最多 32 字');
  if (!knownType(type)) throw Error('不支持的组件类型');
  return { name, type, ...widgetSource(type, source) };
}
module.exports = { RELATED, types, knownType, DOC_LABELS, LIBRARY_TYPES, sourceFields, librarySource,
  widgetSource, initialField, newWidget };
