'use strict';
const { tr } = require('./i18n');
const { plain } = require('./core');

// Non-chapter documents are the settings library: world rules, outlines, notes and review reports.
const { DOC_LABELS, LIBRARY_TYPES } = require('../../bridge/catalog');
const compare = new Intl.Collator('zh-CN', { numeric: true }).compare;

function isLibraryDoc(doc) {
  return !!doc && LIBRARY_TYPES.includes(doc.doc_type) && typeof doc.rel_path === 'string' &&
    /\.md$/i.test(doc.rel_path) && !/[\\:\x00]/.test(doc.rel_path) &&
    doc.rel_path.split('/').every(part => part && part !== '.' && part !== '..');
}
function libraryDocs(documents = [], { doc_type, folder, query } = {}) {
  const needle = query?.trim().toLowerCase();
  return documents.filter(isLibraryDoc)
    .filter(d => !doc_type || d.doc_type === doc_type)
    .filter(d => folder == null || (folder === '' || folder === '.' ? !folderOf(d.rel_path) : d.rel_path.startsWith(folder + '/')))
    .filter(d => !needle || (d.rel_path + '\n' + (d.title || '')).toLowerCase().includes(needle))
    .sort((a, b) => compare(a.rel_path, b.rel_path));
}
function folderOf(rel) {
  const cut = String(rel || '').lastIndexOf('/');
  return cut < 0 ? '' : String(rel).slice(0, cut);
}
// Preserve the full parent path, including nested folders with identical file names.
function libraryGroups(documents, filter) {
  const groups = new Map();
  for (const doc of libraryDocs(documents, filter)) {
    const key = folderOf(doc.rel_path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc);
  }
  return [...groups.entries()].sort((a, b) => {
    return Number(!a[0]) - Number(!b[0]) || compare(a[0], b[0]);
  }).map(([folder, docs]) => ({
    folder,
    label: folder || tr('（根目录）'),
    docs,
    total: docs.reduce((sum, d) => sum + (d.char_len || 0), 0),
    types: [...new Set(docs.map(d => d.doc_type))].sort(),
  }));
}
function libraryTitle(doc) {
  const base = plain(doc.title);
  return base && base !== tr('未命名') ? base : String(doc.rel_path).split('/').pop().replace(/\.md$/i, '');
}
function libraryIndex(documents, filter) {
  const groups = libraryGroups(documents, filter).map(g => ({
    folder: g.folder, label: g.label, count: g.docs.length, total_chars: g.total, types: g.types,
    docs: g.docs.map(d => ({ rel_path: d.rel_path, title: libraryTitle(d), doc_type: d.doc_type, chars: d.char_len })),
  }));
  return { count: groups.reduce((n, g) => n + g.count, 0), groups };
}
function sourceFolders(documents) {
  const folders = new Set();
  for (const doc of libraryDocs(documents)) {
    const parts = doc.rel_path.split('/').slice(0,-1);
    for (let i=1; i<=parts.length; ++i) folders.add(parts.slice(0,i).join('/'));
  }
  return ['.', ...[...folders].sort(compare)];
}
function sourceLabel(source) {
  if (!source) return tr('全部资料');
  const { folder, doc_type, query } = source;
  return [folder === '.' ? tr('仅根目录') : folder && tr('目录「') + folder + '」',
    doc_type && tr('类型「') + tr(DOC_LABELS[doc_type]) + '」', query && tr('含「') + query + '」']
    .filter(Boolean).join(' · ') || tr('全部资料');
}
function widgetDocuments(documents, widget) {
  return widget.sourceError ? [] : libraryDocs(documents, widget.source);
}
function librarySummary(documents, filter) {
  const folders = libraryGroups(documents, filter).map(g => ({ folder: g.folder, count: g.docs.length }));
  return { count: folders.reduce((n, g) => n + g.count, 0), folders };
}
module.exports = { DOC_LABELS, LIBRARY_TYPES, isLibraryDoc, libraryDocs, libraryGroups, folderOf, libraryTitle,
  libraryIndex, librarySummary, sourceFolders, sourceLabel, widgetDocuments };
