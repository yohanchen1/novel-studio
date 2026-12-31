'use strict';
const { tr } = require('./i18n');
const { div, span, icon, drag, act } = require('./ui');
const { saveCard }=require('./placement');
const { clamp } = require('./core');
const { lanes, fitFrame } = require('./writing-layout');

// Positions are relative to the writable surface. The assistant dock and toolbar are outside it.
function dropLane(bounds, rails, x, y) {
  if (y < bounds.top || y > bounds.bottom) return 'float';
  const edge = Math.min(42, bounds.width / 6);
  for (const side of ['left','right']) {
    const box = rails[side].box;
    const rect = box.getBoundingClientRect();
    const over = !box.hidden && x >= rect.left && x <= rect.right;
    const dock = side === 'left' ? x <= bounds.left + edge : x >= bounds.right - edge;
    if (over || dock) return side;
  }
  return 'float';
}

function dragFrame(item, origin, bounds, x, y) {
  const prior = item.frame;
  const width = item.lane === 'float' ? origin.width : prior?.width || Math.max(260, origin.width);
  const height = item.collapsed ? prior?.height || 320
    : item.lane === 'float' ? origin.height : prior?.height || clamp(origin.height, 160, 480);
  const raw = {width, height, x:Math.round(x - bounds.left), y:Math.round(y - bounds.top)};
  const frame = fitFrame({frame:raw, collapsed:item.collapsed},bounds.width,bounds.height,0);
  // Keep the preferred size when a temporary screen constraint clips the preview.
  return {display:frame, saved:{...frame, width, height}};
}

function paint(node, rect) {
  Object.assign(node.style,{left:rect.x+'px', top:rect.y+'px', width:rect.width+'px', height:rect.height+'px'});
}

function preview(space, rec) {
  const layer = div(space.root,'ns-drop-layer');
  layer.setAttribute('aria-hidden','true');
  for (const side of ['left','right']) {
    if (space.rails[side].box.hidden) {
      const hint = div(layer,'ns-drop-edge is-'+side);
      icon(hint,'panel-'+side);
    }
  }
  const guide = div(layer,'ns-drop-guide');
  const badge = div(layer,'ns-flow-drag-preview');
  icon(badge,'grip-vertical');
  const lane = span(badge,'ns-drop-destination');
  span(badge,'ns-drop-name',space.describe(rec.item).title);
  rec.box.classList.add('is-moving');
  return {layer,guide,badge,lane};
}

function bindDrag(space,rec,grip) {
  const clear = s => {
    s.preview?.layer.remove();
    rec.box.classList.remove('is-moving');
    if (s.scroll) space.v.doc.defaultView.cancelAnimationFrame(s.scroll);
    rec.cancelDrag = null;
  };
  const start = e => {
    const origin=rec.box.getBoundingClientRect();
    return {origin,x:e.clientX,y:e.clientY};
  };
  const move = (s,dx,dy) => {
    const win = space.v.doc.defaultView;
    if (s.scroll) win.cancelAnimationFrame(s.scroll);
    if (!space.active || !rec.box.isConnected) return clear(s);
    const x=s.x+dx,y=s.y+dy;
    const bounds=space.floats.getBoundingClientRect();
    const target=s.target=dropLane(bounds, space.rails, x, y);
    const ui=s.preview ||= preview(space, rec);
    rec.cancelDrag = () => clear(s);
    ui.lane.textContent=tr(lanes[target]);
    ui.layer.dataset.lane=target;
    s.before=null;s.frame=null;
    const over=space.v.doc.elementFromPoint(x,y);
    const catalog=over?.closest('.ns-materials[data-related] .ns-material-catalog');
    s.import=!!catalog && rec.box.dataset.widgetType==='notes' && rec.item.kind==='widget';
    ui.layer.classList.toggle('is-importing',s.import);
    if (s.import) {
      const group=over.closest('details.ns-library-group');
      s.folder=group?.dataset.folder || '';
      const rect=(group?.querySelector('summary') || catalog).getBoundingClientRect();
      paint(ui.guide,{x:rect.left-bounds.left,y:rect.top-bounds.top,width:rect.width,height:rect.height});
      ui.lane.textContent=tr('保存到作品相关')+(s.folder?' · '+s.folder:'');
    } else if (target==='float') {
      const r=dragFrame(rec.item,s.origin,bounds,s.origin.left+dx,s.origin.top+dy);
      paint(ui.guide,r.display);
      s.frame=r.saved;
    } else {
      const {box,list}=space.rails[target];
      let placement;
      if (box.hidden) {
        const width=Math.min(space.state[target].width,bounds.width-12);
        placement={x:target==='left'?6:bounds.width-width-6, y:6, width, height:bounds.height-12};
      } else {
        const r=list.getBoundingClientRect();
        const next=[...list.children].find(node=>{
          const rect=node.getBoundingClientRect();
          return node!==rec.box && y<rect.top+rect.height/2;
        });
        s.before=next?.dataset.panelId || null;
        const line=next ? next.getBoundingClientRect().top-5 : r.bottom-7;
        placement={x:r.left-bounds.left+8,y:clamp(line,r.top,r.bottom-6)-bounds.top,width:r.width-16,height:4};
        const speed=y<r.top+34?-9:y>r.bottom-34?9:0;
        if ((speed<0 && list.scrollTop>0) || (speed>0 && list.scrollTop+list.clientHeight<list.scrollHeight-1)) {
          s.scroll=win.requestAnimationFrame(()=>{ list.scrollTop+=speed; move(s,dx,dy); });
        }
      }
      paint(ui.guide,placement);
    }
    ui.guide.classList.toggle('is-line',!s.import && target!=='float' && !space.rails[target].box.hidden);
    ui.badge.style.left=clamp(x-bounds.left+12,6,Math.max(6,bounds.width-ui.badge.offsetWidth-6))+'px';
    ui.badge.style.top=clamp(y-bounds.top+14,6,Math.max(6,bounds.height-ui.badge.offsetHeight-6))+'px';
  };
  const finish = s => {
    clear(s);
    if (!space.active || !rec.box.isConnected || !s.target) return;
    if (s.import) return saveCard(space,rec.item,s.folder);
    space.move(rec.item,s.target,s.before,s.frame);
  };
  for (const handle of [grip,rec.toggle]) drag(handle,start,move,finish,clear);
  grip.onkeydown=act(e=>{
    const step={ArrowUp:-1,ArrowDown:1}[e.key];
    const lane={ArrowLeft:'left',ArrowRight:'right',Home:'float'}[e.key];
    if (!step && !lane) return;
    e.preventDefault();e.stopPropagation();
    if (lane) space.move(rec.item,lane);
    else space.reorder(rec.item,step);
    grip.focus();
  });
}

module.exports={ bindDrag,dropLane,dragFrame };
