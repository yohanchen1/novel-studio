'use strict';
const { tr, componentLabel } = require('./i18n');
const { div, span, button, tool, field, enter, notify } = require('./ui');
const { rowsOf } = require('./memory');
const { count, chapterName } = require('./core');
const { widgetType } = require('./layout');
const { noteField }=require('./live-note');
const { noteTools, previewMarkdown, showImages } = require('./note-tools');
const { MarkdownRenderer, Component } = require('obsidian');
const { materialCard } = require('./materials-card');
const { editWidget } = require('./component-dialog');

function saveLocal(v, section, w, value) {
  const layout = v.layout();
  (layout[section] ||= {})[w.name] = value;
  v.settings.layouts[v.activeProjectId] = layout;
  return v.plugin.saveSettings();
}

function motifWidget(v, w, body) {
  const row = div(body, 'ns-row');
  const input = field(row, tr('追踪一个词或意象'), v.layout().queries?.[w.name] || '');
  const output = div(body, 'ns-motif-results');
  let serial = 0;
  async function find() {
    const needle = input.value.trim(), id = ++serial;
    output.replaceChildren();
    if (!needle) return;
    const args = { project: v.activeProjectId, needle, doc_types: 'chapter', limit: 100 };
    if (v.at != null) args.chapter_max = v.at;
    div(output, 'ns-detail', tr('正在检索…'));
    const hits = await v.plugin.callEngine('grep', args);
    if (serial !== id || !output.isConnected) return;
    output.replaceChildren();
    const files = new Set(hits.map(hit => hit.rel_path));
    div(output, 'ns-detail', hits.length ? tr('出现于 ') + files.size + tr(' 章 · ') + hits.length + (hits.length === 100 ? '+' : '') + tr(' 段') : tr('没有找到这个词'));
    for (const h of hits) {
      const start = Math.max(0, h.text.indexOf(needle) - 12);
      button(output, tr('第 ') + (h.chapter_no ?? '—') + tr(' 章 · ') + h.text.slice(start, start + 46).replace(/\s+/g,' '),
        '', () => v.openRelPath(h.rel_path, h.line_start), 'ns-mini-link');
    }
  }
  const search = async () => { await saveLocal(v, 'queries', w, input.value.trim()); return find(); };
  tool(row, 'search', tr('追踪'), search);
  enter(input, search);
  if (input.value) find().catch(notify);
}

function rhythmWidget(v, body, open) {
  const docs = v.chapters().filter(d => v.at == null || (d.chapter_no != null && d.chapter_no <= v.at));
  if (!docs.length) { div(body, 'ns-detail', tr('完成首章后可查看字数分布。')); return; }
  const max = Math.max(1, ...docs.map(d => d.char_len));
  const n = docs.reduce((total, d) => total + d.char_len, 0);
  const chart = div(body, 'ns-bars');
  for (const d of docs) {
    const bar = button(chart, '', '', () => open ? open(d.rel_path) : v.openImmersive(d), d.rel_path === v.lastDoc?.rel_path ? 'is-active' : '');
    bar.style.setProperty('--level', Math.max(3, d.char_len / max * 100) + '%');
    bar.title = chapterName(d) + ' · ' + count(d.char_len) + tr(' 字');
    bar.setAttribute('aria-label', bar.title);
  }
  div(body, 'ns-detail', count(docs.length) + tr(' 章 · 平均 ') + count(Math.round(n / docs.length)) + tr(' 字'));
}
function noteWidget(v, w, body) {
  body.classList.add('ns-note-body');
  const source=()=>v.writer.imm?.file?.path || v.vaultRelOf('notes.md');
  const area=noteField(v,body,'ns-note',v.layout().notes?.[w.name] || '',source,
    tr('写下关于「') + componentLabel(w) + tr('」的想法…'));
  area.setAttribute('aria-label', componentLabel(w) + tr('笔记'));
  area.addEventListener('input', () => {
    if (body.isConnected) saveLocal(v, 'notes', w, area.value).catch(notify);
  });
  const bar=noteTools(v,body,area,source,async()=>{
    const scope = new Component();
    scope.load();
    const content=div(body,'ns-space-markdown markdown-rendered ns-quick-preview');
    const back=tool(bar,'pencil',tr('编辑笔记'),()=>{
      close();
      area.focus();
    });
    const close=()=>{
      scope.unload();
      observer.disconnect();
      back.remove();
      content.remove();
      area.hidden=false;
      bar.classList.remove('is-preview');
    };
    const observer=new MutationObserver(()=>{ if (!content.isConnected) close(); });
    observer.observe(v.doc.body,{subtree:true,childList:true});
    bar.classList.add('is-preview');
    area.hidden=true;
    try {
      const safe=previewMarkdown(v,source(),area.value);
      await MarkdownRenderer.render(v.app,safe.markdown,content,source(),scope);
      if (!content.isConnected) return;
      showImages(v,content,safe.images);
      for (const control of content.querySelectorAll('input,button')) control.disabled=true;
    } catch (e) { close(); throw e; }
  });
  body.insertBefore ? body.insertBefore(bar,area) : body.appendChild(area);
  return area;
}
function widgetContent(v, w, body, context = {}) {
  const memory = key => {
    if (context.memory) return context.memory(key);
    v.filters.memory = key;
    v.go('memory');
  };
  if (w.type === 'notes') return noteWidget(v, w, body);
  if (w.type === 'motif') return motifWidget(v, w, body);
  if (w.type === 'rhythm') return rhythmWidget(v, body, context.open);
  if (w.type === 'library') return materialCard(v, w, body, parent => noteWidget(v, w, parent), state => editWidget(v, w, state), context.preview, context.detach);
  const snapshot=div(body,'ns-memory-snapshot');
  div(snapshot, 'ns-detail', tr('正在回放…'));
  v.memory().then(mem => {
    if (!snapshot.isConnected) return;
    snapshot.replaceChildren();
    const all = rowsOf(mem);
    if (w.type === 'overview') {
      const overview = div(snapshot, 'ns-overview');
      for (const [key, title, n] of [['people', tr('人物'), mem.entities.length], ['events', tr('事件'), all.events.length],
        ['relations', tr('关系'), all.relations.length], ['beliefs', tr('认知'), all.beliefs.length]]) {
        const cell = button(overview, '', '', () => memory(key));
        span(cell, 'ns-big-count', count(n)); span(cell, 'ns-detail', title);
      }
    }
    const rows = w.type === 'overview' ? all.events.slice(-2) : all[w.type];
    if (!rows.length && w.type !== 'overview') div(snapshot, 'ns-detail', tr('当前时间点暂无') + widgetType(w.type)[0] + tr('记录。'));
    for (const row of rows) {
      const b = button(snapshot, '', '', () => {
        if (row.source.rel_path) return v.openRelPath(row.source.rel_path, 1, row.source.evidence_quote);
        return memory(w.type === 'states' ? 'people' : w.type === 'overview' ? 'events' : w.type);
      }, 'ns-widget-row');
      div(b, 'ns-detail', row.title + (row.chapter != null ? tr(' · 第 ') + row.chapter + tr(' 章') : ''));
      div(b, 'ns-widget-text', row.text);
    }
  }).catch(e => { if (snapshot.isConnected) snapshot.textContent=e.message; });
}


module.exports = { widgetContent };
