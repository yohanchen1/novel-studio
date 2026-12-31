'use strict';
const { tr } = require('./i18n');
const { clamp } = require('./core');
const { RELATED } = require('../../bridge/catalog');

const systemPanels = {
  chapters:['章节目录','list-tree','切换当前正文'],
  info:['章节信息','file-text','标题、字数与行数'],
  memory:['章节记忆','brain','本章事件与人物状态'],
  globalMemory:['全局记忆','brain-circuit','全书人物、事件、关系与认知'],
  ai:['写作助手','bot','打开对话与指定修改'],
};
const lanes = {left:'左栏',right:'右栏',float:'浮窗'};
const dataPanels = ['states','events','relations','beliefs','rhythm','overview'];
const number = (value, fallback, min, max) => Number.isFinite(value) ? clamp(Math.round(value),min,max) : fallback;
const panelId = item => item.kind + ':' + (item.key || '');
const isNotePath = value => typeof value === 'string' && value.length < 4096 && /\.md$/i.test(value) &&
  !/[\\:\x00-\x1f]/.test(value) && value.split('/').every(part=>part && !part.startsWith('.'));
function panelConfig(input) {
  if (!input || typeof input.kind !== 'string') return null;
  const { kind, key } = input;
  if (kind === 'widget') {
    if (typeof key !== 'string' || !key.trim() || key in Object.prototype) return null;
  } else if (kind === 'data') {
    if (!dataPanels.includes(key)) return null;
  } else if (kind === 'note') {
    if (!isNotePath(key)) return null;
  } else if (!Object.hasOwn(systemPanels,kind)) return null;
  const panel = {kind,lane:typeof input.lane==='string' && Object.hasOwn(lanes,input.lane) ? input.lane : 'right'};
  if (['widget','note','data'].includes(kind)) panel.key = key;
  if (kind==='note' && input.preview === true) {
    panel.preview = true;
    if (input.follow === true) panel.follow = true;
  }
  if (input.collapsed) panel.collapsed = true;
  if (Number.isFinite(input.height)) panel.height = number(input.height,280,120,2000);
  if (input.frame) panel.frame = {
    x:number(input.frame.x,12,0,32000), y:number(input.frame.y,12,0,32000),
    width:number(input.frame.width,350,220,2400), height:number(input.frame.height,320,130,2000),
  };
  return panel;
}
function layoutSnapshot(saved, panels = {}, widths = {}) {
  const items = [], seen = new Set();
  const legacy = Object.keys(systemPanels).filter(kind=>panels[kind])
    .map(kind=>({kind,lane:kind==='chapters'?'left':'right'}));
  for (const raw of Array.isArray(saved?.items) ? saved.items : legacy) {
    const panel = panelConfig(raw);
    if (!panel || seen.has(panelId(panel))) continue;
    seen.add(panelId(panel));
    if (panel.preview && items.some(i=>i.preview)) {
      delete panel.preview;
      delete panel.follow;
    }
    items.push(panel);
  }
  const side = (name,fallback) => ({
    width:number(saved?.[name]?.width ?? widths[name],fallback,228,840),
    hidden:saved?.[name]?.hidden === true,
  });
  return {version:2,items,left:side('left',258),right:side('right',306)};
}
function loadSpace(saved, panels, widths) {
  const state = layoutSnapshot(saved,panels,widths);
  // First use (including upgrades from the four legacy switches) always starts with the book's library.
  // After that the author's saved choices, including a deliberately empty space, take precedence.
  if (!Array.isArray(saved?.items)) {
    for (const item of state.items) if (item.kind==='info' || item.kind==='ai') item.collapsed=true;
    const first=state.items.find(item=>item.lane==='right');
    placePanel(state,{kind:'widget',key:RELATED},'right',first && panelId(first));
  }
  // Upgrade only the active layout. Named groups and closed panels remain author-controlled.
  const fresh = !Array.isArray(saved?.items);
  const chapter = state.items.find(item => item.kind === 'memory');
  if ((fresh || (saved?.version === 1 && chapter)) && !state.items.some(item => item.kind === 'globalMemory')) {
    const library = state.items.findIndex(item => item.lane === 'right' && item.kind === 'widget' && item.key === RELATED);
    const firstRight = state.items.findIndex(item => item.lane === 'right');
    const index = library >= 0 ? library + 1 : firstRight >= 0 ? firstRight : state.items.length;
    state.items.splice(index, 0, panelConfig({kind:'globalMemory',lane:'right'}));
    if (fresh && chapter) chapter.collapsed = true;
  }
  const groups = [];
  for (const group of Array.isArray(saved?.groups) ? saved.groups : []) {
    if (!group || typeof group.name!=='string' || !group.name.trim() || !Array.isArray(group.layout?.items) ||
        groups.some(g=>g.name===group.name)) continue;
    groups.push({name:group.name,layout:layoutSnapshot(group.layout)});
  }
  if (Array.isArray(saved?.previous?.items)) state.previous=layoutSnapshot(saved.previous);
  return {...state,groups};
}
function saveGroup(state, name, replace = false) {
  name = name?.trim();
  if (!name || name.length>32 || /[\x00-\x1f]/.test(name)) throw Error(tr('请输入 1 至 32 字的组合名'));
  const index=state.groups.findIndex(group=>group.name===name);
  if (!replace && index>=0) throw Error(tr('已有同名组合，请换一个名称'));
  const entry={name,layout:layoutSnapshot(state)};
  if (index<0) state.groups.push(entry);
  else state.groups[index]=entry;
}
function placePanel(state, value, lane, before = null) {
  const panel = panelConfig({...value,lane});
  if (!panel || !Object.hasOwn(lanes,lane)) throw Error(tr('无法加载这个面板'));
  const id = panelId(panel);
  const items = state.items.filter(row=>panelId(row)!==id);
  const index = items.findIndex(row=>row.lane===lane && panelId(row)===before);
  items.splice(index < 0 ? items.length : index,0,panel);
  state.items = items;
  if (lane !== 'float') state[lane].hidden=false;
  return panel;
}

// Preserve the native editor. A temporarily narrow window may use one overlay without losing the saved layout.
function railGeometry(state, viewport, dock, priority, drawer, focus) {
  const available = Math.max(0,viewport-dock);
  const result = {left:0,right:0,overlay:null};
  if (focus) return result;
  const visible = side => !state[side].hidden && state.items.some(item=>item.lane===side);
  const order = priority === 'right' ? ['right','left'] : ['left','right'];
  let budget = Math.max(0,available-432);
  for (const side of order) {
    if (!visible(side)) continue;
    const reserve = side===order[0] && visible(order[1]) && budget>=456 ? 228 : 0;
    if (budget>=228) {
      result[side] = Math.min(state[side].width, budget-reserve);
      budget -= result[side];
    }
  }
  if (drawer && visible(drawer) && !result[drawer]) {
    result[drawer] = Math.min(state[drawer].width, Math.max(0, available-10));
    result.overlay = drawer;
  }
  return result;
}
function fitFrame(panel, width, height, index) {
  const frame = panel.frame;
  const w = Math.min(Math.max(0,width-12),frame?.width ?? 340);
  const h = Math.min(Math.max(0,height-12),panel.collapsed?40:frame?.height ?? 330);
  return {width:w,height:h,
    x:clamp(frame?.x ?? width-w-18-(index%6)*26,6,Math.max(6,width-w-6)),
    y:clamp(frame?.y ?? 16+(index%6)*34,6,Math.max(6,height-h-6))};
}
function reconcilePins(space, before, after) {
  if (!space?.items || !Array.isArray(space.items)) return space;
  const names = data => new Set((Array.isArray(data.custom)?data.custom:[]).map(w=>w?.name).filter(name=>name && name!==RELATED));
  const old = names(before), next = names(after);
  const added = [...next].filter(name=>!old.has(name));
  const removed = [...old].filter(name=>!next.has(name));
  if (!removed.length) return space;
  const renamed = removed.length===1 && added.length===1;
  const items = [];
  for (const item of space.items) {
    if (item?.kind !== 'widget' || !removed.includes(item.key)) items.push(item);
    else if (renamed) items.push({...item,key:added[0]});
  }
  const result={...space,items};
  if (space.previous?.items) result.previous=reconcilePins(layoutSnapshot(space.previous),before,after);
  if (Array.isArray(space.groups)) result.groups=space.groups.map(group=>({
    name:group.name,layout:reconcilePins(group.layout,before,after),
  }));
  return result;
}
module.exports = { systemPanels, dataPanels, lanes, panelId, isNotePath, loadSpace, layoutSnapshot, saveGroup, placePanel, railGeometry, fitFrame, reconcilePins };
