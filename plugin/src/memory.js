'use strict';
const { tr } = require('./i18n');
const { el, div, span, button, tool, icon, searchBox, select, empty } = require('./ui');
const { nameOf, count } = require('./core');

function timelineSelect(v, parent) {
  const numbers = [...new Set(v.chapters().map(d => d.chapter_no).filter(Number.isSafeInteger))];
  return select(parent, tr('记忆时间点'), [['', tr('全书 · 最新')], ...numbers.map(n => [n, tr('截至第 ') + n + tr(' 章')])],
    v.at ?? '', value => { v.at = value === '' ? null : Number(value); v.render(); });
}

function rowsOf(mem) {
  const rows = { states: [], beliefs: [], relations: [], events: [] };
  const seen = new Set();
  for (const entity of mem.entities) {
    const details = mem.per[entity.id] || {};
    for (const s of details.states || []) rows.states.push({
      chapter: s.since_chapter, title: entity.name + ' · ' + s.field, text: s.value, source: s, person: entity.name,
    });
    for (const b of details.beliefs || []) rows.beliefs.push({
      chapter: b.learned_chapter, title: entity.name + ' · ' + b.subject, text: b.belief, source: b, person: entity.name,
      truth: b.is_true === false ? tr('角色误解') : b.is_true === true ? tr('与事实一致') : tr('真伪未定'),
    });
    for (const r of details.relations || []) {
      const key = JSON.stringify([r.from_name, r.to_name, r.rel_type, r.chapter_no]);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.relations.push({ chapter: r.chapter_no, title: r.from_name + ' → ' + r.to_name, text: r.rel_type, source: r });
    }
  }
  for (const e of mem.events) rows.events.push({
    chapter: e.chapter_no, title: (e.participants || []).join('、') || e.story_time || tr('事件'), text: e.summary, source: e,
  });
  return rows;
}

function evidence(v, parent, row) {
  const s = row.source, quote = s.evidence_quote;
  const foot = div(parent, 'ns-evidence');
  const ask = require('./assistant-context').pointMemory(v.assistant,parent,row);
  tool(foot,'sparkles',tr('引用这条记忆与原文证据'),ask,'ns-point-button');
  if (row.truth) span(foot, 'ns-truth', row.truth);
  if (s.author_confirmed != null) span(foot, 'ns-detail', s.author_confirmed ? tr('作者已确认') : tr('待确认'));
  if (quote) {
    const details = el(parent, 'details', 'ns-quote');
    el(details, 'summary', '', tr('查看引文'));
    div(details, '', quote);
  }
  if (s.rel_path) {
    const doc = v.documents.find(d => d.rel_path === s.rel_path);
    const open = button(foot, doc ? nameOf(doc) : tr('查看原文'), 'book-open',
      () => v.openRelPath(s.rel_path, 1, quote), 'ns-quiet');
    open.title = s.rel_path;
    if (quote && doc?.doc_type==='chapter') button(foot,tr('改引文'),'text-select',
      ()=>require('./assistant-context').pointQuote(v.assistant,row),'ns-quiet');
  } else span(foot, 'ns-detail', quote ? tr('原文已变化 · 请核对') : tr('暂无原文证据'));
}

function renderMemory(v, page) {
  const head = div(page, 'ns-page-heading');
  el(head, 'h1', 'ns-heading', tr('记忆中心'));
  div(head, 'ns-space');
  timelineSelect(v, head);
  const text = v.at == null ? tr('全书视角，包含无时间标记的资料。') : tr('只显示截至第 ') + v.at + tr(' 章的记录。未标时间的简介与事件已隐藏。');
  div(page, 'ns-detail', text);
  const content = div(page, 'ns-memory');
  const id = v.serial;
  div(content, 'ns-explanation', tr('正在回放记忆…'));
  v.memory().then(mem => {
    if (v.closed || id !== v.serial) return;
    content.replaceChildren();
    const rows = rowsOf(mem);
    const tabs = div(content, 'ns-filters');
    const modes = [['people', tr('人物'), mem.entities.length], ['events', tr('事件'), rows.events.length],
      ['relations', tr('关系'), rows.relations.length], ['beliefs', tr('认知'), rows.beliefs.length]];
    const filters = v.filters;
    filters.memory ||= 'people';
    for (const [key, label, n] of modes) {
      const b = button(tabs, label + '  ' + count(n), '', () => {
        filters.memory = key; filters.memoryText = ''; v.render();
      }, 'ns-filter');
      b.setAttribute('aria-pressed', String(filters.memory === key));
    }
    div(tabs, 'ns-space');
    searchBox(tabs, tr('筛选人物或事件'), filters.memoryText || '', value => { filters.memoryText = value; draw(); });
    const list = div(content, 'ns-memory-list');
    function draw() {
      list.replaceChildren();
      const term = (filters.memoryText || '').trim().toLowerCase();
      const match = r => [r.title, r.text, r.source.evidence_quote, r.chapter].join(' ').toLowerCase().includes(term);
      if (filters.memory === 'people') {
        for (const entity of mem.entities) {
          const facts = [...rows.states, ...rows.beliefs].filter(r => r.person === entity.name);
          if (![entity.name, entity.summary, ...entity.aliases].join(' ').toLowerCase().includes(term) && !facts.some(match)) continue;
          const details = el(list, 'details', 'ns-person');
          details.open = !!term || mem.entities.length <= 4 || list.children.length === 1;
          const title = el(details, 'summary', 'ns-person-head');
          span(title, 'ns-avatar', Array.from(entity.name)[0]);
          span(title, 'ns-person-name', entity.name);
          span(title, 'ns-detail', entity.kind === 'character' ? tr('人物') : entity.kind);
          div(title, 'ns-space');
          span(title, 'ns-detail', facts.length + tr(' 条记录'));
          icon(title, 'chevron-down');
          if (entity.summary) div(details, 'ns-person-summary', entity.summary);
          for (const row of facts) {
            const box = div(details, 'ns-fact');
            const line = div(box, 'ns-row ns-wrap');
            span(line, 'ns-fact-title', row.source.field || tr('认知 · ') + row.source.subject);
            span(line, 'ns-detail', tr('第 ') + row.chapter + tr(' 章'));
            div(box, 'ns-fact-text', row.text);
            evidence(v, box, row);
          }
        }
      } else {
        for (const row of rows[filters.memory].filter(match)) {
          const box = div(list, 'ns-timeline-row');
          div(box, 'ns-timeline-no', row.chapter == null ? tr('时间未定') : tr('第 ') + row.chapter + tr(' 章'));
          const card = div(box, 'ns-grow');
          div(card, 'ns-fact-title', row.title);
          div(card, 'ns-fact-text', row.text);
          evidence(v, card, row);
        }
      }
      if (!list.children.length) {
        const box = empty(list, 'brain', term ? tr('没有匹配的记忆') : tr('这个时间点还没有记录'),
          term ? tr('可更换关键词或清空筛选。') : tr('可让助手从指定章节整理人物、事件与证据。'));
        button(box, tr('打开写作助手'), 'bot', () => v.assistant.open());
      }
      if (filters.memory === 'events' && mem.events.length === 1000) div(list, 'ns-detail', tr('当前显示前 1,000 条事件。'));
    }
    draw();
  }).catch(error => {
    if (id !== v.serial) return;
    content.replaceChildren();
    const box = empty(content, 'alert-circle', tr('记忆读取失败'), error.message);
    button(box, tr('重试'), 'refresh-cw', () => v.render());
  });
}
module.exports = { renderMemory, rowsOf, timelineSelect, evidence };
