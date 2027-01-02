'use strict';
const { tr } = require('./i18n');
const { el, div, span, button, tool, searchBox, dialog } = require('./ui');
const { nameOf, chapterName } = require('./core');
const { createChapter, renameChapter } = require('./chapters');
const { catalogWindow, WINDOW_THRESHOLD } = require('./chapter-window');
const { rowsOf } = require('./memory');

function catalog(writer, rail) {
  const bar = div(rail, 'ns-chapter-tools');
  const body = div(rail, 'ns-ni-list');
  let previous, source, entries = [], positions = new Map(), matches = [];
  const filter = (query, reset = true) => {
    const term = query.trim().toLowerCase();
    matches = term ? entries.filter(entry => entry.search.includes(term)) : entries;
    if (entries.length <= WINDOW_THRESHOLD) window.filterItems(entries, matches, { reset });
    else window.setItems(matches, { reset });
  };
  const search = searchBox(bar, tr('跳转到章节'), '', query => filter(query));
  tool(bar, 'plus', tr('新建章节'), () => createChapter(writer.v), 'ns-add-chapter');
  search.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (matches.length) {
        window.center(0);
        window.element(matches[0].rel_path)?.querySelector('.ns-ni-chapter')?.click();
      }
    } else if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault(); window.center(0, true);
    }
  });

  const update = (row, entry) => {
    row.catalogEntry = entry;
    const selected = entry.rel_path === writer.doc?.rel_path;
    if (row.catalogSelected !== selected) {
      row.catalogSelected = selected;
      const open = row.querySelector('.ns-ni-chapter');
      open.classList.toggle('is-active', selected);
      if (selected) open.setAttribute('aria-current', 'page');
      else open.removeAttribute('aria-current');
      row.catalogSelected = selected;
    }
    const number = row.querySelector('.ns-index'), label = row.querySelector('.ns-label');
    if (number.textContent !== entry.number) number.textContent = entry.number;
    if (label.textContent !== entry.label) label.textContent = entry.label;
    row.querySelector('.ns-ni-chapter').title = entry.heading + ' · ' + entry.rel_path;
    row.querySelector('.ns-rename-chapter').setAttribute('aria-label', tr('修改章节标题') + ' · ' + entry.heading);
  };
  const render = entry => {
    const row = div(body, 'ns-chapter-row');
    const open = button(row, '', '', async () => {
      await writer.open(row.catalogEntry.doc);
      writer.space?.hideDrawer();
    }, 'ns-ni-chapter');
    span(open, 'ns-index'); span(open, 'ns-label');
    tool(row, 'pencil', tr('修改章节标题'), () => renameChapter(writer.v, row.catalogEntry.doc), 'ns-rename-chapter');
    update(row, entry);
    return row;
  };
  const window = catalogWindow({ host: body, scroller: body, rowHeight: 36,
    renderItem: render, updateItem: update, focusTarget: '.ns-ni-chapter' });

  function refresh(reason) {
    const current = writer.doc?.rel_path, list = writer.v.chapters();
    if (reason !== 'chapter' || list !== source) {
      const old = new Map(entries.map(entry => [entry.rel_path, entry]));
      let changed = list !== source || list.length !== entries.length;
      const next = list.map(doc => {
        let entry = old.get(doc.rel_path);
        if (!entry || entry.title !== doc.title || entry.numberValue !== doc.chapter_no) {
          const number = doc.chapter_no == null ? '—' : String(doc.chapter_no).padStart(2, '0');
          const name = nameOf(doc), heading = chapterName(doc);
          entry = { rel_path: doc.rel_path, title: doc.title, numberValue: doc.chapter_no, number,
            label: name === tr('未命名') ? heading : name, heading,
            search: (heading + ' · ' + doc.rel_path + ' ' + number + ' ' + doc.chapter_no).toLowerCase() };
          changed = true;
        }
        entry.doc = doc;
        return entry;
      });
      if (!changed) changed = next.some((entry, i) => entry !== entries[i]);
      entries = next; source = list;
      positions = new Map(entries.map((entry, i) => [entry.rel_path, i]));
      if (changed || reason === 'index' && !matches.length) filter(search.value, false);
    }
    if (previous !== current) {
      window.updateKey(previous); window.updateKey(current);
      if (!search.value) window.center(positions.get(current) ?? -1);
      previous = current;
    }
  }
  refresh('index');
  refresh.dispose = window.dispose;
  return refresh;
}

function writingPanel(writer, kind, main) {
  const imm = writer.imm, v = writer.v, d = imm.doc;
  if (kind === 'chapters') return catalog(writer,main);
  if (kind === 'info') {
    div(main, 'ns-current-title', chapterName(d));
    const stats = div(main, 'ns-side-stats');
    span(stats, 'ns-ni-wc'); span(stats, 'ns-para');
  }
  if (kind === 'memory') {
    const epoch = v.epoch, revision = v.memoryRevision, at = v.at;
    const current = () => !v.closed && v.epoch === epoch && v.memoryRevision === revision && v.at === at &&
      writer.imm === imm && imm.doc.rel_path === d.rel_path;
    const area = div(main, 'ns-chapter-memory');
    div(area, 'ns-kicker', tr('本章事件'));
    const notes = div(area, 'ns-memory-items');
    if (d.chapter_no == null) div(notes, 'ns-detail', tr('当前章节没有可识别的章号。'));
    else {
      div(notes, 'ns-detail', tr('正在读取…'));
      v.plugin.callEngine('events_list', { project: v.activeProjectId, chapter_min: d.chapter_no, at: d.chapter_no, limit: 100 })
        .then(events => {
          if (!notes.isConnected || !current()) return;
          notes.replaceChildren();
          const matching = events.filter(e => e.chapter_no === d.chapter_no && (!e.rel_path || e.rel_path === d.rel_path));
          if (!matching.length) div(notes, 'ns-detail', tr('本章暂无已记录的事件。'));
          for (const e of matching) {
            const block = div(notes, 'ns-side-event');
            div(block, '', e.summary);
            if (e.evidence_quote) button(block, tr('定位引文'), 'scan-text', async () => {
              const ed = writer.editor;
              const pos = ed.getValue().indexOf(e.evidence_quote);
              if (pos < 0) throw Error(tr('引文已变化，请重新核对原文'));
              await writer.setReading(false);
              writer.position(ed.offsetToPos(pos)); ed.focus();
            }, 'ns-quiet');
          }
        }).catch(e => { if (notes.isConnected && current()) notes.textContent = e.message; });
      div(area, 'ns-kicker', tr('截至第 ') + d.chapter_no + tr(' 章'));
      const states = div(area, 'ns-memory-items');
      v.memory(d.chapter_no).then(mem => {
        if (!states.isConnected || !current()) return;
        for (const person of mem.entities) {
          const s = mem.per[person.id]?.states || [];
          if (!s.length) continue;
          const block = el(states, 'details', 'ns-side-person');
          el(block, 'summary', '', person.name);
          for (const fact of s) div(block, 'ns-detail', fact.field + ' · ' + fact.value);
        }
        if (!states.childElementCount) div(states, 'ns-detail', tr('还没有人物状态。'));
      }).catch(e => { if (states.isConnected && current()) states.textContent = e.message; });
    }
  }
  if (kind === 'ai') button(main, tr('写作助手'), 'bot', () => v.assistant.toggle(), 'ns-ai-link');
}

async function memoryPanel(v, key) {
  const at = v.at, epoch = v.epoch, revision = v.memoryRevision;
  const current = () => !v.closed && v.epoch === epoch && v.memoryRevision === revision && v.at === at && v.writer.active;
  let snapshot;
  try { snapshot = await v.memory(at); }
  catch (error) { if (current()) throw error; return; }
  if (!current()) return;
  const rows = rowsOf(snapshot)[key === 'people' ? 'states' : key] || [];
  const label = {people:tr('人物状态'),events:tr('事件'),relations:tr('关系'),beliefs:tr('认知')}[key];
  return dialog(v.app,label + (at == null ? '' : tr(' · 截至第 ') + at + tr(' 章')),(body,close)=>{
    if (!rows.length) div(body,'ns-detail',tr('当前时间点还没有记录。'));
    for (const row of rows) {
      const article=div(body,'ns-side-event');
      div(article,'ns-line-title',row.title);
      div(article,'ns-detail',row.text);
      if (row.source?.rel_path) button(article,tr('查看原文'),'book-open',async()=>{
        close(true);
        if (v.writer.active) await v.openRelPath(row.source.rel_path,1,row.source.evidence_quote);
      },'ns-quiet');
    }
  });
}
module.exports = { writingPanel, memoryPanel };
