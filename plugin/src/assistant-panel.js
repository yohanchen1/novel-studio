'use strict';
const { tr } = require('./i18n');
const { el, div, span, icon, button, tool, drag, act, dialog } = require('./ui');
const { chapterName, clamp, count } = require('./core');
const { showContext } = require('./chat-preview');
const { sourceLabel } = require('./materials');
const { quickActions, locateTarget, wantsComponent, wantsArrangement } = require('./assistant-context');
const menus = require('./chat-pickers');

const approvals = {
  ask:['请求批准','每次写入前查看修改。'],
  edits:['默认接受修改','自动应用指定的文字修改，保留撤销快照。'],
  full:['完全控制','自动应用本书文字和组件布局。清理卡片仍需确认。'],
};
function chooseApproval(a) {
  const generation=a.generation;
  return dialog(a.v.app,tr('本次会话的操作权限'),(body,close)=>{
    for (const [id,[name,detail]] of Object.entries(approvals)) {
      const row=button(body,'',a.approval===id?'check':'circle',()=>{
        if (a.generation===generation && !a.busy && !a.changing) {
          a.approval=id;
          a.update();
        }
        close();
      },'ns-option ns-approval-choice');
      const text=div(row,'ns-grow');
      div(text,'ns-line-title',tr(name));
      div(text,'ns-detail',tr(detail));
    }
    div(body,'ns-detail',tr('仅限当前作品。外部文件和网络权限由 Agent Client 管理。'));
  });
}
const title = (b,text) => { b.title=text; b.setAttribute('aria-label',text); };
function chip(parent,label,glyph,run,remove) {
  const line=div(parent,'ns-chip-set');
  const b=button(line,label,glyph,run,'ns-chip');title(b,label);
  if (remove) tool(line,'x',tr('移除 · ')+label,remove,'ns-del-chip');
  return b;
}
function inspect(a,label,body) {
  return dialog(a.v.app,label,box=>div(box,'ns-ref-body',body));
}
function refreshContext(a) {
  if (!a.panel) return;
  const ctx=a.turn || a.context(), box=a.contextBar, t=ctx.target;
  for (const el of (a.v.writer.imm?.root || a.v.root).querySelectorAll('[data-ns-widget], [data-ns-path]')) {
    const bound=(t?.name && el.dataset.nsWidget===t.name) || (t?.path && el.dataset.nsPath===t.path);
    el.classList.toggle('ns-point-bound',!!bound);
  }
  box.replaceChildren();
  const topic=[ctx.project?.name,ctx.chapter?chapterName(ctx.chapter):null].filter(Boolean).join('  /  ');
  a.topic.textContent=topic || tr('作品库'); a.topic.title=topic || tr('作品库');
  if (ctx.at!=null) a.topic.title+=tr(' · 记忆截至第 ')+ctx.at+tr(' 章');
  if (t) {
    const line=div(box,'ns-target-row');
    const label=button(line,'',t.kind==='widget'?'blocks':t.mode==='insert'?'text-cursor':'scan-text',()=>locateTarget(a,t),'ns-target-jump');
    const txt=div(label,'ns-grow');
    div(txt,'ns-target-title',t.label+(t.text?' · '+count(Array.from(t.text).length)+tr(' 字'):''));
    const excerpt=t.widget?.type==='library' && t.mode==='layout' ?
      (t.widget.sourceError || sourceLabel(t.widget.source)+' · '+(ctx.library?.count || 0)+tr(' 份')) : t.text || (t.mode==='insert' ? (t.before.slice(-30)+'│'+t.after.slice(0,22)) : t.title);
    if (excerpt) div(txt,'ns-target-body',excerpt.replace(/\s+/g,' ').trim());
    title(label,tr('定位到 ')+t.label);
    if (t.text) tool(line,'eye',tr('查看指定原文'),()=>inspect(a,t.label,t.text));
    tool(line,'x',tr('取消指定'),()=>a.unpin()).disabled=a.busy;
  }
  const refs=div(box,'ns-acp-files');
  for (const r of ctx.refs || []) chip(refs,r.label,'at-sign',()=>inspect(a,r.label,r.text),()=>{
    if (!a.busy) { a.refs=a.refs.filter(x=>x!==r); a.refreshContext(); }
  });
  if (ctx.carry) chip(refs,tr('接续内容'),'messages-square',()=>inspect(a,tr('接续内容'),a.carry),()=>{
    if (!a.busy) { a.carry='';a.refreshContext(); }
  });
  for (const entry of a.turn?.files || a.files) {
    const f=entry.file;
    const b=chip(refs,f.name,entry.image?'image':'paperclip',()=>inspect(a,f.name,
      Math.ceil(f.size/1024)+' KB · '+(entry.image?tr('作为图片发送'):/\.(txt|md)$/i.test(f.name)?tr('发送文本内容'):tr('发送时在库内保存副本，并附上本地路径'))),()=>{
        if (!a.busy) { a.files=a.files.filter(x=>x!==entry);a.refreshContext();a.update(); }
      });
    if (entry.image) {
      const img=el(b,'img'),url=URL.createObjectURL(f);
      img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;
    }
  }
  for (const b of box.querySelectorAll('.ns-del-chip')) b.disabled=a.busy;
  a.quick.replaceChildren();
  for (const [name,value,ro] of quickActions(a)) {
    const b=button(a.quick,name,'',()=>a.suggest(value,ro),'ns-quiet');
    b.title=value; b.disabled=a.busy;
  }
  a.quick.hidden=a.busy;
  a.input.placeholder=a.channel.options().length ? (t?tr('想怎么改？也可以直接提问…'):tr('写下要求，@ 引用，/ 查看操作…')) : tr('请先选择助手…');
  updateMode(a);
}
function updateMode(a) {
  const ctx = a.turn || {project:a.v.activeProject(),screen:a.v.writer.active?'immersive':a.v.screen,target:a.target,readOnly:a.readOnly};
  const design = a.turn ? ctx.design : wantsComponent(ctx,a.draft);
  const arranging = a.turn ? ctx.arranging : wantsArrangement(ctx,a.draft);
  const mode = ctx.readOnly ? tr('只读') : arranging ? tr('排列面板') : design ? tr('新增组件') : tr('提案');
  const level=ctx.readOnly || !Object.hasOwn(approvals,a.approval) ? 'ask' : a.approval;
  const approval=approvals[level];
  a.approvalButton.disabled=!!(a.busy || a.changing || !ctx.project || ctx.readOnly);
  a.approvalButton.dataset.approval=level;
  a.approvalButton.querySelector('.ns-label').textContent=tr(approval[0]);
  title(a.approvalButton,tr(approval[0])+' · '+tr(approval[1]));
  if (a.mode.dataset.scope === mode) return;
  a.mode.dataset.scope = mode;
  a.mode.querySelector('.ns-label').textContent=mode;
  a.mode.setAttribute('aria-pressed',String(!!ctx.readOnly));
  title(a.mode,ctx.readOnly?tr('本轮 Studio Bridge 只读，点击允许提交提案'):arranging?
    tr('本轮只允许提议排列写作面板，点击切换只读提问'):design?
    tr('本轮只允许提议新增一张卡片，点击切换只读提问'):tr('点击切换只读提问'));
}
function drawOptions(a) {
  if (!a.panel) return;
  const c=a.channel, live=!!c.session && !c.connecting;
  a.agent.querySelector('.ns-label').textContent=a.agentName;
  title(a.agent,tr('切换助手 · ')+a.agentName);
  a.sessions.querySelector('.ns-label').textContent=c.title;
  title(a.sessions,tr('会话记录 · ')+c.title);
  const options=c.items, model=options.find(o=>o.model), rest=options.filter(o=>o!==model);
  const selected=o=>o?.options.find(x=>x.value===o.value);
  const label=selected(model)?.label || (live?tr('默认模型'):c.connecting?tr('正在连接…'):tr('连接并选择模型'));
  a.model.querySelector('.ns-label').textContent=label;
  title(a.model,tr('模型 · ')+[selected(model)?.group,label].filter(Boolean).join(' / ')+(live?'':tr('（上次配置，连接后核对）')));
  a.model.dataset.id=model?.id || '';
  const bar=a.optionsBar;
  const signature=JSON.stringify(rest.map(item=>[item.id,item.label,item.value,selected(item)?.label]));
  if (bar.dataset.signature!==signature) {
    bar.dataset.signature=signature;
    bar.replaceChildren();
  }
  if (!bar.childElementCount) for (const item of rest) {
    const b=button(bar,selected(item)?.label || item.label,'',()=>menus.settings(a,item.id),'ns-quiet');
    b.disabled=a.busy || a.changing;
    title(b,item.label+' · '+(selected(item)?.label || tr('选择')));
  }
  a.dot.dataset.state=live?'live':c.error?'error':c.connecting?'busy':'off';
  a.dot.title=live?tr('已连接'):c.error || (c.connecting?tr('正在连接'):tr('尚未连接'));
  const usage=c.usage;
  a.usage.hidden=!usage?.size;
  if (usage?.size) {
    const n=Math.round(100*usage.used/usage.size);
    a.usage.textContent=n+'%';
    a.usage.title=tr('上下文 ')+count(usage.used)+' / '+count(usage.size)+(usage.cost?.amount!=null?' · '+usage.cost.amount+' '+usage.cost.currency:'');
  }
  if (a.status) update(a);
}
function update(a) {
  if (!a.panel) return;
  updateMode(a);
  const c=a.channel, busy=a.busy, lock=busy || a.changing;
  const permission=a.log.querySelector('.has-permission');
  const state=busy?'stop':'send';
  if (a.sendButton.dataset.state!==state) {
    a.sendButton.dataset.state=state;
    a.sendButton.replaceChildren();icon(a.sendButton,busy?'square':'arrow-up');title(a.sendButton,busy?tr('停止生成'):tr('发送'));
  }
  a.sendButton.disabled=!busy && (a.changing || !!a.historyError || !c.options().length || !!c.fallback || !!c.missingModel || (!a.draft.trim() && !a.files.length));
  for (const b of [a.newButton,a.agent,a.sessions,a.model,a.config,a.clip,a.atButton,a.pointButton,a.mode,...a.optionsBar.querySelectorAll('button')]) b.disabled=!!lock;
  a.atButton.disabled ||= !a.v.activeProject(); a.pointButton.disabled ||= !a.v.activeProject();
  a.status.textContent=permission?tr('查看权限请求'):a.changing?tr('正在切换…'):c.connecting?tr('连接中…'):busy?a.chat.activity || tr('等待回复…'):
    a.historyError?tr('记录不可用'):c.error?tr('连接失败'):c.session?tr('已连接'):a.loading?tr('读取记录…'):tr('待连接');
  a.status.title=permission?tr('定位待处理的权限请求'):a.status.textContent;
  a.status.classList.toggle('needs-action',!!permission);
  const msg=a.historyError || (c.fallback?tr('会话未恢复。可以重试，或选择本地记录接续。'):c.missingModel || c.error || a.warning);
  a.banner.hidden=!msg;
  const key=[msg,c.fallback?.sessionId,!!c.error,busy,a.messages.length>0].join('|');
  if (a.banner.dataset.key!==key) {
    const box=a.banner;
    box.dataset.key=key;box.replaceChildren();
    if (msg) {
      const desc=div(box,'ns-warning-text',msg); desc.title=c.error || msg;
      const group=div(box,'ns-decision');
      if (a.historyError && !busy) {
        button(group,tr('重新读取'),'refresh-cw',()=>a.reconnect(),'ns-quiet');
        button(group,tr('新对话'),'plus',()=>a.switchChat(c.agentId,null),'ns-quiet');
        return;
      }
      if (c.missingModel && !busy) {
        button(group,tr('重新选择'),'box',()=>menus.settings(a,a.model.dataset.id),'ns-quiet');
        button(group,tr('使用当前模型'),'check',async()=>{await c.acceptCurrentModel();a.renderOptions();},'ns-quiet');
      }
      if (c.error && !busy) button(group,tr('重试'),'refresh-cw',()=>a.reconnect(),'ns-quiet');
      if (c.fallback && !busy) {
        if (a.messages.some(m=>m.role==='user')) button(group,tr('选择历史接续'),'messages-square',()=>menus.continueChat(a),'ns-quiet');
        button(group,tr('新对话'),'plus',()=>a.switchChat(c.agentId,null),'ns-quiet');
      }
      if (!c.fallback && a.warning) tool(group,'x',tr('忽略提示'),()=>a.warn(''));
    }
  }
}
function resizeInput(a) {
  const input=a.input;
  if (!input) return;
  input.style.height='auto';
  input.style.height=clamp(input.scrollHeight+2,52,Math.min(175,a.v.doc.defaultView.innerHeight*.2))+'px';
}
function bindComposer(a,parent) {
  const composer=div(parent,'ns-composer');
  a.contextBar=div(composer,'ns-acp-ctx');
  const input=a.input=el(composer,'textarea','ns-acp-input');
  input.value=a.draft; input.rows=2;input.setAttribute('aria-label',tr('写作助手输入框'));
  input.addEventListener('input',act(e=>{
    a.draft=input.value; resizeInput(a);a.update();
    if (e.isComposing || a.busy) return;
    const pos=input.selectionStart, before=input.value.slice(0,pos);
    const at=e.data==='@' && a.v.activeProject() && !/[a-z0-9._+-]@$/i.test(before);
    if (at || (e.data==='/' && before==='/')) {
      input.setRangeText('',pos-1,pos,'end');a.draft=input.value;a.update();
      if (at) menus.refs(a); else menus.commands(a);
    }
  }));
  input.addEventListener('keydown',act(e=>{
    if (e.key!=='Enter' || e.shiftKey || e.isComposing || e.keyCode===229) return;
    const shortcut=a.channel.host?.settings?.sendMessageShortcut;
    if (shortcut && shortcut!=='enter' && !e.ctrlKey && !e.metaKey) return;
    e.stopPropagation();e.preventDefault();
    if (!a.busy && !a.sendButton.disabled) return a.send();
  }));
  input.addEventListener('paste',act(e=>{
    const files=Array.from(e.clipboardData?.files || []);
    if (!files.length || a.busy) return;
    e.preventDefault(); a.attach(files);
  }));
  for (const type of ['dragover','drop']) composer.addEventListener(type,act(e=>{
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();e.stopPropagation();
    if (type==='drop' && !a.busy) a.attach(e.dataTransfer.files);
  }));
  const row=div(composer,'ns-composer-controls');
  const file=el(row,'input');file.type='file';file.hidden=true; file.multiple=true;
  file.accept='image/jpeg,image/png,image/webp,.pdf,.txt,.md,.doc,.docx';
  file.onchange=act(()=>{a.attach(file.files);file.value='';});
  a.pointButton=tool(row,'mouse-pointer-2',tr('指哪改哪 · 点击段落、卡片、章节或记忆'),()=>a.point());
  a.atButton=tool(row,'at-sign',tr('引用本书内容 · @'),()=>menus.refs(a));
  a.clip=tool(row,'paperclip',tr('添加附件 · 支持粘贴和拖入，文档将存入库内'),()=>file.click());
  tool(row,'command',tr('快捷操作与 Agent 命令 · /'),()=>menus.commands(a));
  a.mode=button(row,tr('提案'),'',()=>{a.readOnly=!a.readOnly;a.refreshContext();},'ns-quiet ns-mode');
  div(row,'ns-space');
  a.sendButton=button(row,'','',()=>a.busy?a.stop():a.send(),'ns-primary ns-send');
  resizeInput(a);
}
function build(a) {
  const v=a.v,c=a.channel,box=a.panel;
  box.setAttribute('role','dialog');box.setAttribute('aria-label',tr('写作助手'));
  const head=div(box,'ns-acp-head');
  const badge=div(head,'ns-agent-mark'); icon(badge,'bot'); a.dot=span(badge,'ns-connect-dot');
  a.agent=button(head,tr('选择助手'),'',()=>menus.agents(a),'ns-quiet ns-agent');
  icon(a.agent,'chevron-down');
  div(head,'ns-space');
  a.newButton=tool(head,'square-pen',tr('新对话'),()=>a.switchChat(c.agentId,null));
  a.config=tool(head,'sliders-horizontal',tr('模型、模式与会话设置'),()=>menus.settings(a));
  a.dock=tool(head,'panel-right',tr('停靠或浮动'),async()=>{
    v.settings.assistantPanel.dock=!a.docked;a.fit();await v.plugin.saveSettings();
  });
  tool(head,'x',tr('关闭助手 · Esc'),()=>a.close());
  const session=div(box,'ns-session-line');
  a.sessions=button(session,tr('会话记录'),'history',()=>menus.sessions(a),'ns-quiet ns-session');
  icon(a.sessions,'chevrons-up-down');
  a.usage=span(session,'ns-usage');
  a.status=span(session,'ns-acp-status');
  a.status.onclick=()=>a.log.querySelector('.has-permission')?.scrollIntoView({block:'center'});
  a.banner=div(box,'ns-chat-banner');a.banner.hidden=true;
  const area=div(box,'ns-log-wrap');
  a.log=div(area,'ns-acp-msgs');a.log.setAttribute('role','log');a.log.setAttribute('aria-label',tr('会话消息'));
  a.latest=tool(area,'arrow-down',tr('跳至最新消息'),()=>a.chat.bottom(),'ns-latest');a.latest.hidden=true;
  const foot=div(box,'ns-chat-foot');
  const topic=button(foot,'','',()=>showContext(a),'ns-topic-action ns-quiet');
  a.topic=span(topic,'ns-topic');
  span(topic,'ns-context-label',tr('本轮上下文'));
  icon(topic,'chevron-right');
  title(topic,tr('查看本轮上下文'));
  a.quick=div(foot,'ns-quick');
  bindComposer(a,foot);
  const config=div(foot,'ns-config-line');
  a.approvalButton=button(config,tr('请求批准'),'shield-check',()=>chooseApproval(a),'ns-quiet ns-review-mode');
  a.model=button(config,tr('选择模型'),'box',()=>menus.settings(a,a.model.dataset.id),'ns-quiet ns-model');
  icon(a.model,'chevron-down');
  a.optionsBar=div(config,'ns-acp-options');
  const grip=div(box,'ns-acp-grip');grip.title=tr('拖动调整宽度');
  drag(grip,()=>({width:box.offsetWidth,x:box.offsetLeft,y:box.offsetTop}),(s,dx)=>{
    const conf=v.settings.assistantPanel;
    conf.width=clamp(s.width-dx,332,670);
    if (!a.docked) conf.pos={x:s.x+s.width-conf.width,y:s.y};
    a.fit();
  },()=>v.plugin.saveSettings());
  drag(head,e=>a.docked || e.target.closest('button')?null:{x:box.offsetLeft,y:box.offsetTop},(s,dx,dy)=>{
    v.settings.assistantPanel.pos={x:s.x+dx,y:s.y+dy};a.fit();
  },()=>v.plugin.saveSettings());
  a.fit();a.chat.start();refreshContext(a);drawOptions(a);
}
module.exports = { build,drawOptions,update,refreshContext,resizeInput };
