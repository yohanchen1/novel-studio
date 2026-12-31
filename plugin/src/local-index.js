'use strict';
const { tr } = require('./i18n');
const path = require('node:path');
const { bodyText, digest, within } = require('./core');
const { isNotePath } = require('./writing-layout');
const { readFacts, snapshot } = require('./local-memory');

function documentInfo(file, rel, raw, frontmatter = {}) {
  const stem = rel.split('/').pop().slice(0,-3);
  const parts = rel.toLowerCase().split('/');
  const chapter = parts.includes('正文') || parts.includes('chapters') || /^(?:第\s*\d+\s*章|\d+[-_ ]|chapter\s+\d+)/i.test(stem);
  const doc_type = chapter ? 'chapter' : /设定/.test(rel) || parts.includes('worldbuilding') ? 'setting'
    : /大纲/.test(rel) || parts.includes('outlines') ? 'outline' : /审查|报告/.test(rel) ? 'review' : 'note';
  const number = Number(frontmatter.chapter ?? stem.match(/^(?:第\s*|chapter\s+)?(\d+)/i)?.[1]);
  const chapter_no = chapter && Number.isSafeInteger(number) && number >= 0 ? number : null;
  const body = bodyText(raw);
  // A title edit may reach the index before Obsidian refreshes its metadata cache.
  const header = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  const titleLine = header?.[1].match(/^title\s*:\s*("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/m);
  let title = frontmatter.title;
  if (titleLine) {
    try { title = JSON.parse(titleLine[1]); }
    catch { /* Retain the cached YAML value for non-JSON quoted scalars. */ }
  }
  title = String(title || body.match(/^#\s+(.+)$/m)?.[1] || stem);
  return {rel_path:rel, doc_type, chapter_no, title, char_len:Array.from(body).length,
    facts:readFacts(frontmatter,chapter_no,rel), mtime:file.stat.mtime, size:file.stat.size};
}

// Store only selected folder paths, never an extra copy of the manuscript.
class LocalIndex {
  constructor(plugin) {
    this.plugin = plugin;
    this.catalogs = new Map();
  }
  get vault() { return this.plugin.app.vault; }
  get base() { return this.vault.adapter.getBasePath(); }
  books() {
    const result = [];
    for (const folder of this.plugin.settings.localBooks) {
      if (typeof folder !== 'string' || folder.split('/').some(p=>!p || p.startsWith('.'))) continue;
      const root_path = path.resolve(this.base, folder);
      if (!within(this.base, root_path) || !this.vault.getAbstractFileByPath(folder)?.children) continue;
      const id=this.plugin.settings.localBookIds?.[folder] || 'local_'+digest(folder).slice(0,16);
      result.push({id,name:folder.split('/').pop(),root_path,folder});
    }
    return result;
  }
  catalog(id) {
    const documents = [...this.catalogs.get(id).values()].map(({facts, ...metadata}) => metadata);
    const chapter_chars = documents.reduce((n, d) => n + (d.doc_type === 'chapter' ? d.char_len : 0), 0);
    return { documents, stats: { chapter_chars } };
  }
  async run(op, args) {
    if (op === 'project_list') return this.books();
    if (op === 'project_relocate') {
      const settings=this.plugin.settings;
      const old=path.relative(this.base,args.previous).split(path.sep).join('/');
      const next=path.relative(this.base,args.root).split(path.sep).join('/');
      const index=settings.localBooks.indexOf(old);
      const id=settings.localBookIds?.[old] || 'local_'+digest(old).slice(0,16);
      if (index<0 || id!==args.project || !within(this.base,args.root) || settings.localBooks.includes(next) ||
          path.dirname(args.previous)!==path.dirname(args.root) || !this.vault.getAbstractFileByPath(next)?.children) {
        throw Error(tr('作品已切换'));
      }
      settings.localBooks[index]=next;
      delete settings.localBookIds[old];
      settings.localBookIds[next]=id;
      return this.books().find(book=>book.id===id);
    }
    if (op === 'project_add') {
      const folder = path.relative(this.base, args.root).split(path.sep).join('/');
      if (!within(this.base, args.root) || !this.vault.getAbstractFileByPath(folder)?.children) throw Error(tr('请先选择库内的作品目录'));
      const list = this.plugin.settings.localBooks;
      if (!list.includes(folder)) {
        list.push(folder);
        await this.plugin.saveSettings();
      }
      return this.books().find(book=>book.folder===folder);
    }
    const book = this.books().find(item=>item.id===args.project);
    if (!book) throw Error(tr('找不到作品目录'));
    if (op === 'project_show' || op === 'index_project') {
      const previous = this.catalogs.get(book.id) || new Map();
      const current = new Map();
      let updated = 0;
      for (const file of this.vault.getMarkdownFiles()) {
        if (!file.path.startsWith(book.folder+'/')) continue;
        const rel = file.path.slice(book.folder.length+1);
        if (!isNotePath(rel) || file.stat.size > 8388608) continue;
        let doc = previous.get(rel);
        if (!doc || doc.mtime !== file.stat.mtime || doc.size !== file.stat.size) {
          const raw = await this.vault.cachedRead(file);
          const fm = this.plugin.app.metadataCache?.getFileCache(file)?.frontmatter;
          doc = documentInfo(file, rel, raw, fm);
          updated++;
        }
        current.set(rel, doc);
      }
      this.catalogs.set(book.id, current);
      if (op === 'index_project') return {scanned:current.size, updated};
      return this.catalog(book.id);
    }
    if (op === 'memory_snapshot' || op === 'events_list') {
      const facts = [...(this.catalogs.get(book.id)?.values() || [])].flatMap(doc=>doc.facts);
      const memory = snapshot(facts,args.at);
      if (op === 'memory_snapshot') return memory;
      return memory.events.filter(row=>row.chapter_no >= (args.chapter_min ?? 0)).slice(0,args.limit || 50);
    }
    if (op === 'search' || op === 'grep') {
      const needle = (args.needle || args.query || '').trim();
      const hits = [];
      if (!needle) return hits;
      for (const doc of this.catalogs.get(book.id)?.values() || []) {
        if (args.doc_types && doc.doc_type !== args.doc_types) continue;
        if (args.chapter_max != null && (doc.chapter_no == null || doc.chapter_no > args.chapter_max)) continue;
        const file = this.vault.getAbstractFileByPath(book.folder+'/'+doc.rel_path);
        if (!file) continue;
        const lines = (await this.vault.cachedRead(file)).split(/\r?\n/);
        for (const [i,text] of lines.entries()) {
          if (op === 'grep' ? text.includes(needle) : text.toLowerCase().includes(needle.toLowerCase())) {
            hits.push({...doc, text, line_start:i+1});
            if (hits.length >= (args.limit || 50)) return hits;
          }
        }
      }
      return hits;
    }
    throw Error(tr('此操作需要配置记忆引擎'));
  }
}
module.exports = { LocalIndex, documentInfo };
