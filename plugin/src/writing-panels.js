'use strict';
const { tr } = require('./i18n');
const { el, div, span, button, tool, searchBox, dialog } = require('./ui');
const { nameOf, chapterName } = require('./core');
const { createChapter, renameChapter } = require('./chapters');
const { rowsOf } = require('./memory');

function catalog(writer, rail) {
  const bar = div(rail, 'ns-chapter-tools');
  let previous;
  const body = div(rail, 'ns-ni-list');
  const rows = new Map();
  const filter = query => {
    const term = query.trim().toLowerCase();
    for (const row of rows.values()) row.el.hidden = !row.search.includes(term);
  };
  const search = searchBox(bar, tr('跳转到章节'), '', filter);
  tool(bar, 'plus', tr('新建章节'), () => createChapter(writer.v), 'ns-add-chapter');
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      body.querySelector('.ns-chapter-row:not([hidden]) .ns-ni-chapter')?.click();
    }
  });

  function add(doc) {
    const row = { doc, el: div(body, 'ns-chapter-row') };
    const open = row.open = button(row.el, '', '', async () => {
      await writer.open(row.doc);
      writer.space?.hideDrawer();
    }, 'ns-ni-chapter');
    row.number = span(open, 'ns-index');
    row.label = span(open, 'ns-label');
    row.rename = tool(row.el, 'pencil', tr('修改章节标题'), () => renameChapter(writer.v, row.doc), 'ns-rename-chapter');
    rows.set(doc.rel_path, row);
    return row;
  }

  function refresh() {
    const current = writer.doc.rel_path;
    const list = writer.v.chapters();
    const paths = new Set(list.map(doc => doc.rel_path));
    const scroll = body.scrollTop;
    for (const [path, row] of rows) {
      if (!paths.has(path)) {
        row.el.remove();
        rows.delete(path);
      }
    }
    let active;
    for (const [i, doc] of list.entries()) {
      const row = rows.get(doc.rel_path) || add(doc);
      const selected = doc.rel_path === current;
      const number = doc.chapter_no == null ? '—' : String(doc.chapter_no).padStart(2, '0');
      if (!row.search || row.title !== doc.title || row.number.textContent !== number) {
        row.title = doc.title;
        row.number.textContent = number;
        const name = nameOf(doc);
        row.label.textContent = name === tr('未命名') ? chapterName(doc) : name;
        row.open.title = chapterName(doc) + ' · ' + doc.rel_path;
        row.search = (row.open.title + ' ' + number + ' ' + doc.chapter_no).toLowerCase();
        row.rename.setAttribute('aria-label', tr('修改章节标题') + ' · ' + chapterName(doc));
      }
      row.doc = doc;
      if (row.selected !== selected) {
        row.selected = selected;
        row.open.classList.toggle('is-active', selected);
        if (selected) row.open.setAttribute('aria-current', 'page');
        else row.open.removeAttribute('aria-current');
      }
      if (selected) active = row.el;
      if (body.children[i] !== row.el) body.insertBefore(row.el, body.children[i] || null);
    }
    filter(search.value);
    if (active && !active.hidden && current !== previous && !search.value) {
      body.scrollTop = active.offsetTop - (body.clientHeight - active.offsetHeight) / 2;
    } else body.scrollTop = scroll;
    previous = current;
  }
  refresh();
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
    const area = div(main, 'ns-chapter-memory');
    div(area, 'ns-kicker', tr('本章事件'));
    const notes = div(area, 'ns-memory-items');
    if (d.chapter_no == null) div(notes, 'ns-detail', tr('当前章节没有可识别的章号。'));
    else {
      div(notes, 'ns-detail', tr('正在读取…'));
      v.plugin.callEngine('events_list', { project: v.activeProjectId, chapter_min: d.chapter_no, at: d.chapter_no, limit: 100 })
        .then(events => {
          if (!notes.isConnected || imm.doc.rel_path !== d.rel_path) return;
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
        }).catch(e => { notes.textContent = e.message; });
      div(area, 'ns-kicker', tr('截至第 ') + d.chapter_no + tr(' 章'));
      const states = div(area, 'ns-memory-items');
      v.memory(d.chapter_no).then(mem => {
        if (!states.isConnected) return;
        for (const person of mem.entities) {
          const s = mem.per[person.id]?.states || [];
          if (!s.length) continue;
          const block = el(states, 'details', 'ns-side-person');
          el(block, 'summary', '', person.name);
          for (const fact of s) div(block, 'ns-detail', fact.field + ' · ' + fact.value);
        }
        if (!states.childElementCount) div(states, 'ns-detail', tr('还没有人物状态。'));
      }).catch(e => { states.textContent = e.message; });
    }
  }
  if (kind === 'ai') button(main, tr('写作助手'), 'bot', () => v.assistant.toggle(), 'ns-ai-link');
}

async function memoryPanel(v, key) {
  const at = v.at, epoch = v.epoch;
  const snapshot = await v.memory(at);
  if (v.closed || v.epoch !== epoch || v.at!==at || !v.writer.active) return;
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
