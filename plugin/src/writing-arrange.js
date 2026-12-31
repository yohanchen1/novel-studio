'use strict';
const {tr}=require('./i18n');
const {div,span,actions,dialog}=require('./ui');
const {layoutSnapshot,panelId,lanes}=require('./writing-layout');

// The picker is the allowlist. Never pass a vault file, a path or a saved layout to the model.
function availablePanels(space) {
  return (space?.quickRows || []).filter(row=>!['template','note'].includes(row.kind)).map(row=>({
    id:row.key ? panelId(row) : row.kind,
    title:row.title,
  }));
}

function arrange(state,allowed,args) {
  const next=layoutSnapshot(state);
  const requested=new Set();
  const original=new Map(next.items.map(item=>[panelId(item),item]));
  const ordered=[];
  for (const lane of Object.keys(lanes)) {
    const ids=args[lane] || [];
    if (lane!=='float' && ids.length) next[lane].hidden=false;
    for (const id of ids) {
      if (!allowed.some(panel=>panel.id===id) || requested.has(id)) throw Error(tr('面板不可用或重复，请刷新写作空间'));
      requested.add(id);
      const separator=id.indexOf(':');
      const value=separator===-1?{kind:id}:{kind:id.slice(0,separator),key:id.slice(separator+1)};
      if (value.kind==='note') throw Error(tr('面板不可用或重复，请刷新写作空间'));
      const key=panelId(value);
      const item=original.get(key) || value;
      original.delete(key);
      ordered.push({...item,lane,collapsed:false});
    }
  }
  if (!requested.size) throw Error(tr('没有变化'));
  next.items=[...ordered,...original.values()];
  return layoutSnapshot(next);
}
function signature(state) {
  const {items,left,right}=layoutSnapshot(state);
  return JSON.stringify([left,right,...Object.keys(lanes).map(lane=>items.filter(item=>item.lane===lane))]);
}

function diagram(parent,space,layout,before) {
  const row=div(parent,'ns-arrangement');
  for (const lane of Object.keys(lanes)) {
    const col=div(row,'ns-arrangement-col');
    div(col,'ns-kicker',tr(lanes[lane]));
    const panels=layout.items.filter(item=>item.lane===lane);
    if (!panels.length) span(col,'ns-detail','—');
    for (const item of panels) {
      const prior=before.items.find(i=>panelId(i)===panelId(item));
      const name=space.describe(item).title;
      const change=prior?.lane!==lane || !!prior.collapsed!==!!item.collapsed || before[lane]?.hidden!==layout[lane]?.hidden;
      div(col,'ns-arrangement-item'+(change?' is-new':'')+(item.collapsed || layout[lane]?.hidden?' is-muted':''),name);
    }
  }
}

async function reviewArrangement(v,args,signal) {
  const space=v.writer.space, review=v.review;
  if (!space?.active || !v.writer.active || space.wide) throw Error(tr('请先回到沉浸写作布局'));
  if (review.busy) throw Error(tr('已有待审修改'));
  const before=layoutSnapshot(space.state), previous=space.previous, epoch=v.epoch;
  const allowed=availablePanels(space);
  const after=arrange(before,allowed,args);
  if (signature(before)===signature(after)) throw Error(tr('没有变化'));
  const check=()=>{
    if (signal?.aborted || v.closed || !space.active || v.writer.space!==space || space.wide || v.epoch!==epoch ||
        v.activeProjectId!==args.project_id || v.writer.switching || JSON.stringify(availablePanels(space))!==JSON.stringify(allowed) ||
        signature(space.state)!==signature(before)) throw Error(tr('布局或笔记已变化，请重新预览'));
  };
  check();
  review.lock=true;
  let cancel;
  try {
    const automatic=v.assistant?.turn?.approval==='full' && !v.assistant.turn.readOnly;
    const ok=automatic || await dialog(v.app,tr('预览写作布局'),(body,close,modal)=>{
      review.modal=modal;
      div(body,'ns-review-source',v.activeProject().name+' · Studio Bridge');
      diagram(div(body,'ns-review-content'),space,after,before);
      div(body,'ns-detail',tr('仅调整面板。原文与笔记保持不变，可在「布局」还原。'));
      actions(body,close,tr('应用布局'),()=>close(true),tr('拒绝'));
      cancel=()=>close(false);
      signal?.addEventListener('abort',cancel,{once:true});
      if (signal?.aborted) cancel();
    },'ns-review ns-review-arrangement');
    if (!ok) return {status:'rejected'};
    check();
    space.switchLayout(after,false);
    try { await space.save(); }
    catch (error) {
      if (space.active && signature(space.state)===signature(after)) {
        space.switchLayout(before,false);
        space.state.previous=previous;
      }
      throw error;
    }
    return {status:'applied',target:tr('我的布局'),...(automatic?{automatic:true}:{})};
  } finally {
    if (cancel) signal?.removeEventListener('abort',cancel);
    review.modal=null;review.lock=false;
  }
}

module.exports={availablePanels,arrange,reviewArrangement};
