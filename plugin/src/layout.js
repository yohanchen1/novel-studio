'use strict';
const { tr } = require('./i18n');
const { clamp, presetFor } = require('./core');
const { validate } = require('../../bridge/tools');

const { RELATED, types, knownType, widgetSource, initialField, newWidget } = require('../../bridge/catalog');
const cardSections = ['positions','sizes','collapsed','components','notes','queries'];
const widgetType = type => knownType(type) ? [tr(types[type][0]), types[type][1]] : [tr('暂不支持的组件'), 'alert-circle'];
function definitions(project, layout = {}) {
  const base = [...presetFor(project.name).widgets, ['记忆中心', 'overview']];
  const all = base.map(([name, type]) => ({ name, type, builtin: true }));
  // The definition is universal. The source, annotation, position and visibility belong to this book.
  const custom=Array.isArray(layout.custom) ? layout.custom : [];
  const saved=custom.find(w=>w?.name===RELATED);
  const related={name:RELATED,type:'library',builtin:true,global:true};
  try { Object.assign(related,widgetSource('library',saved?.source)); }
  catch (error) { related.sourceError=error.message; }
  all.push(related);
  const names = new Set(all.map(w => w.name));
  // Ignore unreadable and duplicate entries at render time without rewriting the saved layout.
  for (const w of custom) {
    if (typeof w?.name !== 'string' || !w.name.trim() || w.name in Object.prototype || names.has(w.name)) continue;
    names.add(w.name);
    const config = { name:w.name, type:typeof w.type === 'string' ? w.type : '' };
    if (config.type === 'library') {
      try { Object.assign(config, widgetSource(config.type, w.source)); }
      catch (err) { config.sourceError = err.message; }
    }
    all.push(config);
  }
  return all.map(c => ({ ...c, enabled: layout.components?.[c.name] !== false,
    position: layout.positions?.[c.name] || null, size: layout.sizes?.[c.name] || null,
    collapsed: !!layout.collapsed?.[c.name] }));
}

function changeLayout(project, current, action, args) {
  const layout = JSON.parse(JSON.stringify(current || {}));
  const widgets = definitions(project, layout);
  const name = args.name;
  const widget = widgets.find(c => c.name === name);
  if (action === 'add') {
    if (name===RELATED) throw Error(tr('每本书都已内置「作品相关」，在写作页右栏即可打开'));
    if (widget) throw Error(tr('已有同名组件'));
    if (widgets.filter(w=>!w.global).length >= 32) throw Error(tr('单部作品最多 32 个普通组件'));
    if (layout.custom != null && !Array.isArray(layout.custom)) throw Error(tr('自定义组件设置异常，请先恢复布局快照'));
    (layout.custom ||= []).push(newWidget(name, args.type, args.source));
    const field = initialField(args.type, args.text);
    if (field) (layout[field] ||= {})[name] = args.text;
    return layout;
  }
  if (action === 'reset') {
    delete layout.positions; delete layout.sizes; delete layout.collapsed;
    return layout;
  }
  if (!widget) throw Error(tr('组件不存在'));
  const numeric = (value, min, max) => {
    if (!Number.isFinite(value)) throw Error(tr('位置与尺寸必须是有效数字'));
    return Math.round(clamp(value, min, max));
  };
  if (action === 'move') {
    (layout.positions ||= {})[name] = { x: numeric(args.x, 0, 4096), y: numeric(args.y, 0, 8192) };
  } else if (action === 'resize') {
    (layout.sizes ||= {})[name] = { width: numeric(args.width, 218, 900), height: numeric(args.height, 150, 640) };
  } else if (action === 'toggle' || action === 'collapse') {
    if (typeof args.value !== 'boolean') throw Error(tr('请提供布尔值'));
    const key = action === 'toggle' ? 'components' : 'collapsed';
    (layout[key] ||= {})[name] = args.value;
  } else if (action === 'remove') {
    if (widget.builtin) throw Error(tr('预置组件可停用'));
    if (layout.priority === name) delete layout.priority;
    layout.custom = layout.custom.filter(w => w?.name !== name);
    for (const key of cardSections) {
      if (layout[key]) delete layout[key][name];
    }
  } else if (action === 'update') {
    if (widget.global) {
      if ((args.new_name!=null && args.new_name!==name) || (args.type!=null && args.type!=='library')) {
        throw Error(tr('「作品相关」是全局作品组件，只能调整本书的资料范围'));
      }
      if (layout.custom!=null && !Array.isArray(layout.custom)) throw Error(tr('自定义组件设置异常，请先恢复布局快照'));
      const list=layout.custom ||= [];
      const index=list.findIndex(w=>w?.name===name);
      const prior=list[index];
      if (prior && !['notes','library'].includes(prior.type)) throw Error(tr('旧版同名组件有其他用途，请保留原设置'));
      const next=newWidget(name,'library',args.source===undefined ? prior?.source : args.source);
      if (index>=0) list[index]=next;
      else if (next.source) list.push(next);
      else throw Error(tr('已显示本书全部资料'));
      return layout;
    }
    if (widget.builtin) throw Error(tr('预置组件的类型不可改动'));
    const nextType = args.type ?? widget.type;
    const prior = layout.custom.find(w => w?.name === name);
    const source = args.source === undefined && nextType === 'library' ? prior.source : args.source;
    const next = newWidget(args.new_name ?? name, nextType, source);
    if (next.name !== name && widgets.some(w => w.name === next.name)) throw Error(tr('已有同名组件'));
    layout.custom = layout.custom.map(w => w?.name === name ? next : w);
    if (name !== next.name) {
      if (layout.priority === name) layout.priority = next.name;
      for (const key of cardSections) {
        if (layout[key]?.[name] !== undefined) {
          layout[key][next.name] = layout[key][name]; delete layout[key][name];
        }
      }
    }
  } else throw Error(tr('不支持的布局操作'));
  return layout;
}

// Preserve requested positions without persisting the reflow produced by narrower panes.
function arrange(widgets, width, priority) {
  const gap = 14;
  const cols = Math.max(1, Math.floor((width + gap) / 260));
  const cell = Math.floor((width - gap * (cols - 1)) / cols);
  const placed = [];
  const order = [...widgets].sort((a, b) => Number(b.name === priority) - Number(a.name === priority) ||
    Number(!!b.position) - Number(!!a.position) || (a.position?.y || 0) - (b.position?.y || 0));
  for (const w of order) {
    const i = widgets.indexOf(w);
    const defaultHeight = w.type === 'library' ? 354 : 216;
    const size = { width: Math.min(width, clamp(w.size?.width ?? cell, 1, 900)),
      height: w.collapsed ? 48 : clamp(w.size?.height ?? defaultHeight, 150, 640) };
    let x = clamp(w.position?.x ?? (i % cols) * (cell + gap), 0, width - size.width);
    let y = clamp(w.position?.y ?? Math.floor(i / cols) * (216 + gap), 0, 8192);
    const overlaps = r => x < r.x + r.width + gap && x + size.width + gap > r.x &&
      y < r.y + r.height + gap && y + size.height + gap > r.y;
    // In a tight column, prefer the closest clear lane over clipped or inaccessible cards.
    if (placed.some(overlaps)) {
      const origin = x;
      const slots = Array.from({ length: cols }, (_, k) => Math.min(width - size.width, k * (cell + gap)));
      let best = null;
      for (const slot of new Set([origin, ...slots])) {
        x = slot;
        const start = y;
        let hit;
        while ((hit = placed.find(overlaps))) y = hit.y + hit.height + gap;
        const score = Math.abs(x - origin) + (y - start) * 2;
        if (!best || score < best.score) best = { x, y, score };
        y = start;
      }
      x = best.x; y = best.y;
    }
    placed.push({ name: w.name, ...size, x, y });
  }
  return placed;
}
function proposalObject(text) {
  if (typeof text !== 'string') return null;
  const fences = text.match(/^\s*\x60{3}/gm);
  const block = fences && text.match(/^[ \t]*\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\x60{3}[ \t]*\r?$/im);
  if (fences && (fences.length !== 2 || !block)) return null;
  try {
    const data=JSON.parse(block ? block[1] : text.trim());
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}
function componentProposal(text) {
  try {
    const data = proposalObject(text);
    if (!data || data.name?.trim?.() === RELATED || Object.keys(data).some(k=>!['name','type','text','source'].includes(k))) return null;
    newWidget(data.name,data.type,data.source);
    initialField(data.type, data.text);
    return data;
  } catch (_) { return null; }
}
const actionLabels = { reset:'重排', toggle:'切换显示', collapse:'折叠', move:'移动', resize:'调整大小',
  add:'新增', remove:'清理工作台卡片', update:'编辑' };
function widgetReply(message) {
  if (!message || message.readOnly || message.interrupted || message.applied || message.streaming) return null;
  if (message.design) {
    const args = componentProposal(message.text);
    return args ? { action:'add',args } : null;
  }
  const t = message.target;
  if (t?.kind !== 'widget' || !t.widget || t.mode !== 'layout' || t.partial || !t.widgetVersion) return null;
  const data = proposalObject(message.text);
  if (!data || data.name !== t.name) return null;
  const {action,...args} = data;
  if (!['move','resize','toggle','collapse','update'].includes(action)) return null;
  if (Object.hasOwn(args,'project_id')) return null;
  if (t.widget.builtin && action==='update' && (t.name!==RELATED || !args.source ||
      (args.type!=null && args.type!=='library') || (args.new_name!=null && args.new_name!==RELATED))) return null;
  try {
    validate('studio_component_' + action,args);
    if (action === 'update') newWidget(args.new_name ?? args.name, args.type ?? t.widget.type, args.source);
    return {action,args};
  } catch { return null; }
}
module.exports = { RELATED, widgetReply, actionLabels, cardSections, types, knownType, widgetType, definitions, changeLayout, arrange, componentProposal };
