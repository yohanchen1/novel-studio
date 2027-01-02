'use strict';
const { tr } = require('./i18n');
const { el, div, span, button, searchBox, select, tool } = require('./ui');
const { rowsOf, evidence } = require('./memory');

const categories = [
  ['all', '全部'], ['people', '人物'], ['events', '事件'],
  ['relations', '关系'], ['beliefs', '认知'],
];

function entriesOf(snapshot) {
  const rows = rowsOf(snapshot);
  const people = snapshot.entities.map(person => ({
    title: person.name,
    text: person.summary || (person.aliases || []).join('、') || tr('已登记人物'),
    source: {},
    aliases: person.aliases,
  }));
  const groups = {
    people: [...people, ...rows.states],
    events: rows.events,
    relations: rows.relations,
    beliefs: rows.beliefs,
  };
  const entries = [];
  for (const [key, label] of categories.slice(1)) {
    for (const row of groups[key]) {
      const search = [row.title, row.text, row.aliases, row.truth, row.chapter,
        row.source.evidence_quote, row.source.rel_path, row.source.story_time];
      entries.push({ key, label:tr(label), row, search: search.join(' ').toLowerCase() });
    }
  }
  return entries.sort((a,b) => (b.row.chapter ?? -1) - (a.row.chapter ?? -1));
}

function sameEntries(before, after) {
  return !!before && before.length === after.length && before.every((entry, index) => {
    const next = after[index], a = entry.row, b = next.row;
    return entry.key === next.key && entry.label === next.label && entry.search === next.search &&
      a.title === b.title && a.text === b.text && a.chapter === b.chapter && a.truth === b.truth &&
      a.source?.rel_path === b.source?.rel_path && a.source?.evidence_quote === b.source?.evidence_quote &&
      a.source?.author_confirmed === b.source?.author_confirmed;
  });
}

function globalMemory(writer, body) {
  const v = writer.v;
  const project = v.activeProjectId;
  const epoch = v.epoch;
  const state = v.filters.globalMemory ||= { category:'all', query:'', at:'' };
  const bar = div(body, 'ns-global-controls');
  if (state.at !== '' && !v.chapters().some(d => d.chapter_no === Number(state.at))) state.at = '';
  const latest = ['', tr('全书 · 最新')];
  const initialDates = state.at === '' ? [latest] : [latest, [state.at, tr('截至第 ') + state.at + tr(' 章')]];
  const date = select(bar, tr('全局记忆时间点'), initialDates, state.at, value => {
    state.at = value === '' || v.chapters().some(d => d.chapter_no === Number(value)) ? value : '';
    date.value = state.at;
    load();
  });
  // Native selects remain keyboard-accessible. Build the full list only when
  // someone uses it, which avoids thousands of options in the usual view.
  let datesReady = false;
  function populateDates() {
    if (datesReady) return;
    datesReady = true;
    const numbers = new Set(v.chapters().map(d => d.chapter_no).filter(Number.isSafeInteger));
    date.replaceChildren();
    el(date, 'option', '', latest[1]).value = '';
    for (const n of numbers) el(date, 'option', '', tr('截至第 ') + n + tr(' 章')).value = n;
    date.value = String(state.at);
  }
  date.addEventListener('focus', populateDates);
  date.addEventListener('pointerdown', populateDates);
  date.addEventListener('keydown', populateDates);
  if (v.chapters().length <= 150) populateDates();
  select(bar, tr('全局记忆类型'), categories.map(([key,label])=>[key,tr(label)]), state.category, value => {
    state.category = value;
    draw();
  });
  tool(bar, 'refresh-cw', tr('刷新全局记忆'), () => load(true));
  const input = searchBox(body, tr('搜索人物、事件或引文'), state.query, value => {
    state.query = value;
    draw();
  });
  input.setAttribute('aria-label', tr('搜索全局记忆'));
  const results = div(body, 'ns-global-results');
  const list = div(results, 'ns-global-list');
  let request = 0;
  let entries = null;
  let limited = false;
  let loadedAt;

  function draw() {
    if (!entries) return;
    list.replaceChildren();
    results.scrollTop = 0;
    const query = state.query.trim().toLowerCase();
    const filtered = entries.filter(item =>
      (state.category === 'all' || state.category === item.key) && item.search.includes(query));
    if (!filtered.length) {
      const message = v.plugin.localIndex && !entries.length ? tr('在作品的 Markdown 属性中添加 novel_memory 记录。')
        : entries.length ? tr('没有匹配的记忆') : tr('这个时间点还没有记忆记录');
      div(list, 'ns-detail', message);
    }
    if (limited && ['events','all'].includes(state.category)) {
      div(list, 'ns-detail', tr('事件范围为前 1,000 条'));
    }
    let offset = 0;
    function append() {
      list.querySelector('.ns-global-more')?.remove();
      for (const {row, label} of filtered.slice(offset, offset + 40)) {
        const card = div(list, 'ns-side-event');
        const title = div(card, 'ns-global-title');
        span(title, 'ns-label', row.title);
        const chapter = row.chapter == null ? '' : tr('第 ') + row.chapter + tr(' 章');
        const detail = [row.title === label ? '' : label, chapter].filter(Boolean).join(' · ');
        if (detail) span(title, 'ns-detail', detail);
        div(card, 'ns-global-text', row.text);
        evidence(v, card, row);
      }
      offset += 40;
      if (offset < filtered.length) {
        button(list, tr('继续显示 · 余 ') + (filtered.length - offset) + tr(' 条'), 'chevron-down', append, 'ns-quiet ns-global-more');
      }
    }
    append();
  }

  async function load(force = false) {
    const id = ++request;
    const at = state.at === '' ? null : Number(state.at);
    const revision = v.memoryRevision;
    const current = () => id === request && list.isConnected && !v.closed && v.epoch === epoch &&
      v.activeProjectId === project && v.memoryRevision === revision &&
      (state.at === '' ? null : Number(state.at)) === at;
    if (!entries || loadedAt !== at) {
      entries = null;
      list.replaceChildren();
      div(list, 'ns-detail', tr('正在读取全局记忆…'));
    }
    try {
      const snapshot = await v.memory(at, force);
      if (!current()) return;
      const next = entriesOf(snapshot);
      if (loadedAt === at && sameEntries(entries, next)) return;
      loadedAt = at;
      entries = next;
      limited = !v.plugin.localIndex && snapshot.events.length >= 1000;
      draw();
    } catch (error) {
      if (!current()) return;
      list.replaceChildren();
      div(list, 'ns-detail', tr('读取失败 · ') + error.message);
      button(list, tr('重试'), 'refresh-cw', load, 'ns-quiet');
    }
  }
  load();
  return {
    invalidate() { request++; },
    refresh() {
      // Do not replace an open native menu while it has focus.
      datesReady = false;
      if (state.at !== '' && !v.chapters().some(d => d.chapter_no === Number(state.at))) state.at = '';
      if (date.ownerDocument.activeElement !== date) {
        date.replaceChildren();
        el(date, 'option', '', latest[1]).value = '';
        if (state.at !== '') el(date, 'option', '', tr('截至第 ') + state.at + tr(' 章')).value = state.at;
        if (v.chapters().length <= 150) populateDates();
      }
      date.value = String(state.at);
      return load();
    },
  };
}

module.exports = { globalMemory, entriesOf, sameEntries };
