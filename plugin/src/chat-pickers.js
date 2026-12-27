'use strict';
const { el, div, span, tool, icon, field, button, searchBox, dialog, actions, confirmAction } = require('./ui');
const { carryText } = require('./sessions');
const { referenceItems, memoryItems, quickActions } = require('./assistant-context');

function shortTime(value) {
  const d=new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
}
function close(a,focus = true) {
  if (!a.popup) return;
  a.popup.remove(); a.popup=null;
  if (focus) a.input?.focus();
}
function picker(a,title,items,{placeholder='搜索',query='',tools,search=true,empty='没有匹配的内容'}={}) {
  close(a,false);
  const box=a.popup=div(a.panel,'ns-chat-picker');
  box.setAttribute('role','dialog'); box.setAttribute('aria-label',title);
  const head=div(box,'ns-picker-head');
  span(head,'ns-picker-heading',title);
  div(head,'ns-space');
  tool(head,'x','返回对话',()=>close(a));
  const nav=div(box,'ns-picker-nav');
  let input, cursor=0, buttons=[], current=items;
  if (search) input=searchBox(box,placeholder,query,()=>{cursor=0;draw();});
  const list=div(box,'ns-pick-list');
  function select(i,scroll=true) {
    buttons[cursor]?.classList.remove('is-current');
    cursor=clampIndex(i,buttons.length);
    buttons[cursor]?.classList.add('is-current');
    if (scroll) buttons[cursor]?.scrollIntoView({block:'nearest'});
  }
  function draw(next) {
    if (a.popup!==box) return;
    if (next) { current=next; cursor=0; }
    const q=input?.value.trim().toLowerCase();
    list.replaceChildren(); buttons=[];
    let group;
    const matches=current.filter(r=>!q || [r.title,r.detail,r.group,r.key].join(' ').toLowerCase().includes(q));
    const render=(i=0)=>{
      const limit=Math.min(matches.length,i+65);
      for (;i<limit;i++) {
        const r=matches[i];
        if (r.group && group!==r.group) {
          group=r.group;div(list,'ns-picker-label',group);
        }
        const b=button(list,'','',async ()=>{
          if (b.disabled || a.popup!==box) return;
          b.disabled=true;
          try {
            const keep=await r.run();
            if (a.popup===box && keep!==false) close(a);
          } finally { b.disabled=false; }
        },'ns-pick-row');
        if (r.glyph) icon(b,r.glyph);
        const body=div(b,'ns-grow');
        div(body,'ns-pick-title',r.title);
        if (r.detail) div(body,'ns-pick-detail',r.detail);
        if (r.selected) { icon(b,'check'); b.setAttribute('aria-pressed','true'); }
        b.title=[r.title,r.detail].filter(Boolean).join('\n');
        b.disabled=!!r.disabled;
        b.onmouseenter=()=>select(buttons.indexOf(b),false);
        buttons.push(b);
      }
      if (matches.length>limit) {
        const more=button(list,'显示更多 · 还剩 '+(matches.length-limit)+' 条','chevron-down',()=>{
          more.remove(); buttons.pop(); render(limit); select(limit);
        },'ns-quiet');
        buttons.push(more);
      }
    };
    render();
    if (!buttons.length) div(list,'ns-picker-nodata',empty);
    select(cursor,false);
  }
  function clampIndex(i,n) { return n ? (i+n)%n : 0; }
  box.addEventListener('keydown',e=>{
    if (e.isComposing || e.keyCode===229) return;
    if (['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation(); select(cursor+(e.key==='ArrowDown'?1:-1));
    } else if (e.key==='Enter' && e.target===input) {
      e.preventDefault();e.stopPropagation(); buttons[cursor]?.click();
    }
  });
  tools?.(nav,draw,box);
  draw();
  if (input) { input.focus(); input.setSelectionRange(input.value.length,input.value.length); }
  else (buttons[0] || head.querySelector('button'))?.focus();
  return {draw,box,nav,input};
}
function agents(a) {
  if (a.busy || a.changing) return;
  const c=a.channel;
  picker(a,'切换助手',c.options().map(([id,title])=>({title,detail:id,glyph:'bot',selected:id===c.agentId,
    run:()=>id===c.agentId ? undefined : a.switchChat(id,undefined)})),
  {placeholder:'按名称查找助手',empty:'请先在 Agent Client 中启用助手',tools:nav=>{
    button(nav,'Agent Client 设置','settings-2',()=>{
      close(a,false);a.v.app.setting.open();a.v.app.setting.openTabById('agent-client');
    },'ns-quiet');
  }});
}
async function settings(a,itemId) {
  if (a.busy || a.changing) return;
  const c=a.channel;
  if (!c.session) {
    const current=a.generation;
    await a.prepare(true);
    if (!a.panel || current!==a.generation || !c.session) return;
  }
  const item=c.items.find(o=>o.id===itemId);
  if (!item) {
    const items=c.items.map(o=>({title:o.label,detail:o.options.find(x=>x.value===o.value)?.label || o.value || '默认',
      glyph:o.model?'box':'sliders-horizontal',run:()=>settings(a,o.id)}));
    if (c.caps?.sessionCapabilities?.fork) items.push({title:'从这里创建分支',detail:'保留原会话，使用助手的会话分支功能',glyph:'git-fork',run:()=>a.fork()});
    if (c.pick() && c.history().some(s=>s.sessionId===c.pick())) items.push({title:'重命名本书会话',glyph:'pencil',run:()=>rename(a)});
    if (a.messages.some(m=>m.role==='user')) items.push({title:'选择历史内容接续',detail:'预览后在新对话中带入最近消息',glyph:'messages-square',run:()=>continueChat(a)});
    if (a.v.activeProject()) items.push({title:'修改记录',glyph:'history',run:()=>a.v.review.history()});
    items.push({title:c.host?.settings?.autoAllowPermissions?'Agent Client · 已自动允许工具':'Agent Client · 按设置确认权限',
      detail:'设计组件、指定目标和只读请求会临时要求确认工具权限（如支持）。点击打开 Agent Client 设置。',glyph:'shield-check',run:()=>{
        a.v.app.setting.open();a.v.app.setting.openTabById('agent-client');
      }});
    items.push({title:'重新连接',glyph:'refresh-cw',run:()=>a.reconnect()});
    picker(a,'会话设置',items,{search:false});
    return;
  }
  picker(a,'选择'+item.label,item.options.map(o=>({title:o.label,detail:o.description,group:o.group,
    key:String(o.value),selected:o.value===item.value,run:()=>a.changeOption(item.id,o.value)})),
  {placeholder:'搜索'+item.label+'或提供商',search:item.options.length>6});
}
async function rename(a) {
  const c=a.channel;
  const value=await dialog(a.v.app,'重命名会话',(box,end)=>{
    const input=field(box,'会话标题',c.title);
    input.maxLength=88;
    actions(box,end,'保存',()=>end(input.value));
    input.select();
  });
  if (value?.trim()) await c.rename(value);
}
async function continueChat(a) {
  const text=carryText(a.messages);
  if (!text) throw Error('没有可接续的本地对话');
  close(a,false);
  const generation=a.generation;
  const carry=await dialog(a.v.app,'带入新对话的内容',(body,finish)=>{
    div(body,'ns-explanation','这里只包含最近的问答。可删减或修改，下一次发送时才会附上。');
    const field=el(body,'textarea','ns-acp-input ns-carry-text');
    field.setAttribute('aria-label','历史对话摘要');field.value=text;
    actions(body,finish,'新建并带入',()=>finish(field.value.trim()));
  });
  if (!carry || generation!==a.generation) return;
  await a.switchChat(a.channel.agentId,null);
  a.carry=carry; a.refreshContext();
}
function sessions(a,external=false) {
  if (a.busy || a.changing) return;
  const c=a.channel;
  function rows() {
    return (external?c.external():c.history()).map(s=>({
      title:s.title || '未命名会话',key:s.sessionId,
      detail:[shortTime(s.updatedAt || s.createdAt),s.sessionId.slice(0,8),external?'需确认导入':''].filter(Boolean).join(' · '),
      glyph:external?'inbox':'message-square',selected:s.sessionId===c.pick(),run:async()=>{
        if (s.sessionId===c.pick()) return;
        if (external && !await confirmAction(a.v.app,'打开库内会话','这条会话可能包含其他作品的上下文。将用原助手恢复，继续发送后才加入本书列表。','打开会话')) return false;
        return a.switchChat(c.agentId,s.sessionId);
      },
    }));
  }
  picker(a,'会话记录',rows(),{placeholder:'搜索标题或会话 ID',empty:external?'还没有可导入的会话':'本书暂无会话。旧对话可在「库内」中找到。',tools:(nav,draw)=>{
    for (const [label,isExternal] of [['本书',false],['库内',true]]) {
      const b=button(nav,label,'',()=>sessions(a,isExternal),'ns-quiet');
      b.setAttribute('aria-pressed',String(external===isExternal));
    }
    div(nav,'ns-space');
    if (external) {
      const refresh=button(nav,c.nextCursor?'更多会话':'从助手获取','refresh-cw',async()=>{
        refresh.disabled=true;
        try { await c.listRemote(!!c.nextCursor); draw(rows()); refresh.querySelector('.ns-label').textContent=c.nextCursor?'更多会话':'从助手获取'; }
        finally { refresh.disabled=false; }
      },'ns-quiet');
    } else {
      button(nav,'新对话','plus',()=>a.switchChat(c.agentId,null),'ns-quiet');
    }
  }});
}
function refs(a,group='全部') {
  if (a.busy) return;
  const items=referenceItems(a), groups=['全部','章节','资料','组件','记忆'];
  const filter=r=>group==='全部' || r.group.includes(group);
  const pop=picker(a,'指定位置或引用资料',items.filter(filter),{
    placeholder:'搜索本书章节、设定、人物、组件…',empty:'当前分类下还没有可引用的内容',
    tools:nav=>groups.forEach(name=>{
      const b=button(nav,name,'',()=>refs(a,name),'ns-quiet');
      b.setAttribute('aria-pressed',String(name===group));
    }),
  });
  if (group==='全部' || group==='记忆') memoryItems(a).then(list=>{
    if (a.popup===pop.box) pop.draw([...items.filter(filter),...list]);
  }).catch(e=>{ if (a.popup===pop.box) div(pop.box,'ns-detail','暂时无法读取记忆 · '+e.message); });
}
function commands(a) {
  if (a.busy) return;
  const items=quickActions(a).map(([title,text,ro])=>({title,detail:text,group:'写作',glyph:'feather',run:()=>a.suggest(text,ro)}));
  if (a.v.activeProject()) {
    items.push({title:'指定修改位置',detail:'点击段落、卡片、章节或记忆',group:'工作室',glyph:'mouse-pointer-2',run:()=>a.point()});
    items.push({title:'引用资料',detail:'插入本书资料或记忆',group:'工作室',glyph:'at-sign',run:()=>refs(a)});
    items.push({title:'修改记录',group:'工作室',glyph:'history',run:()=>a.v.review.history()});
  }
  for (const cmd of a.channel.commands || []) {
    if (!cmd.name) continue;
    const name='/'+cmd.name.replace(/^\//,'');
    items.push({title:name,detail:cmd.description || cmd.input?.hint,group:'Agent Client',glyph:'terminal',
      run:()=>a.setDraft(name+' ')});
  }
  picker(a,'快捷操作',items,{placeholder:'搜索写作操作或 Agent 命令'});
}
module.exports={picker,close,agents,settings,sessions,refs,commands,continueChat};
