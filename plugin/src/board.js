'use strict';
const { tr, componentLabel } = require('./i18n');
const { clearCardNote }=require('./note-removal');
const { pointWidget } = require('./assistant-context');
const { div, el, span, icon, button, tool, drag, empty, notify, check } = require('./ui');
const { definitions, changeLayout, knownType, widgetType, arrange } = require('./layout');
const { timelineSelect } = require('./memory');
const { clamp, chapterName } = require('./core');
const { widgetContent } = require('./widget-content');
const { editWidget } = require('./component-dialog');
const { sourceLabel } = require('./materials');

function writeLayout(v, layout) {
  v.settings.layouts[v.activeProjectId] = layout;
  return v.plugin.saveSettings();
}
function update(v, action, args) {
  return writeLayout(v, changeLayout(v.activeProject(), v.layout(), action, args));
}
function renderComponents(v, page) {
  const header = div(page, 'ns-page-heading');
  el(header, 'h1', 'ns-heading', tr('组件中心'));
  div(header, 'ns-space');
  button(header, tr('添加组件'), 'plus', () => editWidget(v), 'ns-primary');
  const p = v.activeProject();
  const widgets = definitions(p, v.layout());
  const top = div(page, 'ns-row ns-wrap');
  div(top, 'ns-detail', '《' + p.name + tr('》 · 已启用 ') + widgets.filter(w => w.enabled).length + tr(' 个组件'));
  div(top, 'ns-space');
  button(top, tr('查看工作台'), 'arrow-up-right', () => v.go('desk'), 'ns-quiet');
  const list = div(page, 'ns-block');
  for (const w of widgets) {
    const row = div(list, 'ns-line');
    tool(row,'sparkles',tr('指定给助手'),pointWidget(v.assistant,row,w),'ns-point-button');
    const [type, glyph] = widgetType(w.type);
    icon(row, glyph);
    const label = div(row, 'ns-grow');
    div(label, 'ns-line-title', componentLabel(w));
    div(label, 'ns-detail', type + ' · ' + (w.global ? tr('全局作品组件') : w.builtin ? tr('预置') : tr('自定义')) +
      (w.type === 'library' ? ' · ' + (w.sourceError ? tr('请修复范围') : sourceLabel(w.source)) : ''));
    if (w.global) tool(row,'sliders-horizontal',tr('设置本书资料范围'),()=>editWidget(v,w));
    if (!w.builtin) {
      tool(row, 'pencil', tr('编辑组件'), () => editWidget(v, w));
      tool(row, 'trash-2', tr('清理工作台卡片')+' · '+componentLabel(w),
        ()=>v.review.layout('remove', {name:w.name},null,false,tr('本地操作')));
    }
    const cb = check(row, '', w.enabled, async value => { await update(v, 'toggle', { name: w.name, value }); v.render(); });
    cb.setAttribute('aria-label', tr('启用') + componentLabel(w));
    cb.title=tr('仅控制工作台显示，沉浸写作可独立调整');
  }
}

function renderDesk(v, page) {
  const head = div(page, 'ns-page-heading');
  el(head, 'h1', 'ns-heading', tr('创作工作台'));
  div(head, 'ns-space'); timelineSelect(v, head);
  button(head, tr('添加组件'), 'plus', () => editWidget(v), 'ns-primary');
  const row = div(page, 'ns-row ns-wrap ns-desk-row');
  button(row, v.lastDoc ? chapterName(v.lastDoc) : tr('写第一章'), 'pen-line', () => v.openImmersive(), 'ns-quiet ns-continue');
  div(row, 'ns-space');
  button(row, tr('自动排列'), 'layout-grid', async () => {
    if (!v.layout().positions && !v.layout().sizes && !v.layout().collapsed) return;
    await v.review.layout('reset', {}, null, true);
  }, 'ns-quiet');
  tool(row, 'settings-2', tr('管理组件'), () => v.go('components'));
  const widgets = definitions(v.activeProject(), v.layout()).filter(w => w.enabled);
  if (!widgets.length) {
    const e = empty(page, 'blocks', tr('工作台是空的'), tr('从组件中心选择要显示的内容。'));
    button(e, tr('选择组件'), 'plus', () => v.go('components')); return;
  }
  const boundary = div(page, 'ns-boundary');
  const canvas = div(boundary, 'ns-canvas');
  const nodes = new Map();
  let lastWidth = 0;
  function fit(priority) {
    const width = canvas.clientWidth;
    if (!width || (!priority && width === lastWidth)) return;
    lastWidth = width;
    const positions = arrange(widgets, width, priority || v.layout().priority);
    for (const r of positions) {
      const node = nodes.get(r.name);
      for (const [css, key] of [['left','x'], ['top','y'], ['width','width'], ['height','height']]) node.style[css] = r[key] + 'px';
    }
    canvas.style.height = Math.max(280, ...positions.map(r => r.y + r.height)) + 'px';
  }
  for (const w of widgets) {
    const box = div(canvas, 'ns-widget');
    nodes.set(w.name, box);
    const bar = div(box, 'ns-widget-head');
    const grip = tool(bar, 'grip-vertical', tr('拖动组件，或使用方向键移动'), null, 'ns-grip');
    icon(bar, widgetType(w.type)[1]);
    span(bar, 'ns-widget-title', componentLabel(w));
    tool(bar,'panel-right-open',tr('在写作页打开 · ')+componentLabel(w),async()=>{
      const project=v.activeProjectId;
      await v.openImmersive();
      const space=v.writer.space;
      if (space && v.activeProjectId===project) {
        if (w.global) space.openRelated();
        else space.open({kind:'widget',key:w.name},'right');
      }
    });
    const ask=tool(bar,'sparkles',tr('指定这张卡片或笔记选区'),pointWidget(v.assistant,box,w),'ns-point-button');
    ask.onmousedown=e=>e.preventDefault();
    if (w.type==='notes') tool(bar,'trash-2',tr('删除笔记')+' · '+componentLabel(w),()=>clearCardNote(v,w),'ns-card-trash');
    tool(bar, w.collapsed ? 'chevron-down' : 'chevron-up', w.collapsed ? tr('展开') : tr('收起'), async () => {
      await update(v, 'collapse', { name: w.name, value: !w.collapsed }); v.render();
    });
    const start = () => ({ x: box.offsetLeft, y: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight });
    const position = (s, dx, dy) => {
      box.classList.add('is-dragging');
      box.style.left = clamp(s.x + dx, 0, canvas.clientWidth - s.width) + 'px';
      box.style.top = clamp(s.y + dy, 0, canvas.clientHeight - s.height) + 'px';
    };
    const save = async action => {
      box.classList.remove('is-dragging');
      const rect = start();
      const next = changeLayout(v.activeProject(), v.layout(), action, { name: w.name, ...rect });
      next.priority = w.name;
      if (action === 'move') w.position = next.positions[w.name]; else w.size = next.sizes[w.name];
      fit(w.name);
      await writeLayout(v, next);
    };
    drag(grip, start, position, () => save('move'));
    grip.onkeydown = e => {
      const delta = { ArrowLeft: [-14,0], ArrowRight: [14,0], ArrowUp: [0,-14], ArrowDown: [0,14] }[e.key];
      if (delta) { e.preventDefault(); position(start(), ...delta); save('move').catch(notify); }
    };
    if (!w.collapsed) {
      const body = div(box, 'ns-widget-content');
      try {
        if (!knownType(w.type)) throw Error(tr('当前版本不支持此组件类型。'));
        widgetContent(v, w, body);
      } catch (error) {
        body.replaceChildren();
        div(body, 'ns-detail ns-widget-error', tr('此卡片暂时无法显示。') + error.message);
        button(body, tr('管理组件'), 'settings-2', () => v.go('components'), 'ns-quiet');
      }
      const handle = div(box, 'ns-size-grip'); handle.title = tr('拖动调整尺寸');
      drag(handle, start, (s, dx, dy) => {
        box.style.width = clamp(s.width + dx, Math.min(218, canvas.clientWidth), Math.min(900, canvas.clientWidth - s.x)) + 'px';
        box.style.height = clamp(s.height + dy, 150, Math.min(640, canvas.clientHeight - s.y)) + 'px';
      }, () => save('resize'));
    }
  }
  fit();
  const observer = new ResizeObserver(() => fit());
  observer.observe(canvas);
  v.cleanups.push(() => observer.disconnect());
}
module.exports = { renderDesk, renderComponents };
