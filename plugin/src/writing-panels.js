'use strict';
const { tr } = require('./i18n');
const { el, div, span, button, searchBox, dialog } = require('./ui');
const { nameOf, chapterName } = require('./core');
const { rowsOf } = require('./memory');

function catalog(writer, rail) {
  const imm = writer.imm, list = writer.v.chapters();
  const search = searchBox(rail, tr('跳转到章节'), '', q => {
    for (const b of body.children) b.hidden = !b.title.toLowerCase().includes(q.trim().toLowerCase());
  });
  const body = div(rail, 'ns-ni-list');
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) body.querySelector('button:not([hidden])')?.click();
  });
  for (const d of list) {
    const current = d.rel_path === imm.doc.rel_path;
    const b = button(body, '', '', async () => { await writer.open(d); writer.space?.hideDrawer(); }, 'ns-ni-chapter' + (current ? ' is-active' : ''));
    b.title = chapterName(d) + ' · ' + d.rel_path;
    span(b, 'ns-index', d.chapter_no == null ? '—' : String(d.chapter_no).padStart(2, '0'));
    span(b, 'ns-label', nameOf(d) === tr('未命名') ? chapterName(d) : nameOf(d));
    if (current) b.setAttribute('aria-current', 'page');
  }

  const current = body.querySelector('.is-active');
  if (current) body.scrollTop = current.offsetTop - body.clientHeight / 2;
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
