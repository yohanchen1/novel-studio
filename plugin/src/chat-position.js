'use strict';
const { tr } = require('./i18n');
const { tool, icon, drag } = require('./ui');
const { clamp } = require('./core');
function indicate(a,b) {
  const waiting=[...a.tools.values()].some(m=>m.permission && !m.resolved && !m.permission.isCancelled && m.permission.selectedOptionId==null);
  b.dataset.activity=waiting?'permission':a.busy?'busy':'idle';
  b.title=waiting?tr('助手等待你确认权限'):a.busy?tr('助手正在回复'):tr('写作助手 · 拖动可移动');
  b.setAttribute('aria-label',b.title);
}
function fab(a,parent,writing=false) {
  const v = a.v;
  const key = writing ? 'writingFabPos' : 'fabPos';
  const action = tool(parent,'bot',tr('写作助手 · 拖动可移动'),()=>{
    if (a.panel && !a.panel.hidden) return a.close();
    const focus=v.doc.activeElement;
    if (focus?.matches?.('textarea.ns-note,textarea.ns-space-source') || v.doc.getSelection?.()?.toString().trim() ||
        (v.writer.editor?.hasFocus() && v.writer.editor.somethingSelected?.())) return a.invoke(focus);
    return a.open(false);
  },'ns-fab');
  indicate(a,action);
  action.addEventListener('mousedown',e=>e.preventDefault());
  const apply=pos=>{
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return;
    action.style.left='clamp(10px,'+pos.x+'px,100% - 56px)';
    action.style.top='clamp(10px,'+pos.y+'px,100% - 56px)';
    action.style.bottom=action.style.right='auto';
  };
  apply(v.settings[key]);
  drag(action,()=>({x:action.offsetLeft,y:action.offsetTop}),(s,dx,dy)=>apply({x:s.x+dx,y:s.y+dy}),()=>{
    v.settings[key]={x:action.offsetLeft,y:action.offsetTop};return v.plugin.saveSettings();
  });
  if (a.panel) a.fit();
}
function place(a) {
  const v=a.v, box=a.panel, writer=v.writer, settings=v.settings.assistantPanel;
  v.doc.body.classList.toggle('ns-agent-open', !!box && !box.hidden);
  const win=v.doc.defaultView;
  const width=win.innerWidth, height=win.innerHeight;
  const frame=writer.active?{x:0,y:54,width,height:height-54}:
    v.expanded?{x:0,y:v.root.getBoundingClientRect().top,width,height:height-v.root.getBoundingClientRect().top}
    :v.contentEl.getBoundingClientRect();
  const canDock=frame.width>=858 && frame.height>=445;
  a.docked=!!box && settings.dock && canDock;
  const maxWidth=a.docked?Math.min(670,frame.width-(writer.active?450:510)):Math.min(670,width-12);
  const w=clamp(settings.width,Math.min(332,maxWidth),maxWidth);
  a.dockWidth=a.docked?w:0;
  v.root.classList.toggle('ns-has-agent',a.docked && !writer.active);
  if (a.docked && !writer.active) v.root.style.setProperty('--ns-chat-width',w+'px');
  else v.root.style.removeProperty('--ns-chat-width');
  if (writer.active) writer.fit();
  if (!box) return;
  const h=a.docked?frame.height:Math.min(730,height-24);
  const x=a.docked ? frame.x+frame.width-w : clamp(settings.pos?.x ?? width-w-24,6,width-w-6);
  const y=a.docked ? frame.y : clamp(settings.pos?.y ?? height-h-38,6,height-h-6);
  Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  box.classList.toggle('is-docked',a.docked);
  a.dock.hidden=!canDock;
  const title=a.docked?tr('切换为浮窗'):tr('停靠在右侧');
  if (title!==a.dock.title) {
    a.dock.title=title;a.dock.setAttribute('aria-label',title);
    a.dock.replaceChildren();icon(a.dock,a.docked?'panels-top-left':'panel-right');
  }
}
module.exports={fab,place,indicate};
