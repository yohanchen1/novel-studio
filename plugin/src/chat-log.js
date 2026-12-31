'use strict';
const { tr } = require('./i18n');
const { MarkdownRenderer, Component } = require('obsidian');
const { el, div, span, button, tool, icon } = require('./ui');
const { detailOf } = require('./sessions');
const { locateTarget } = require('./assistant-context');
const { linkReferences } = require('./chat-links');
const { renderProposal } = require('./chat-preview');
const { widgetReply, actionLabels } = require('./layout');

const statusText = { pending:'等待中', in_progress:'进行中', completed:'已完成', failed:'失败', cancelled:'已取消' };
const pageSize = 48;
const nearEnd = log => !log || log.scrollHeight-log.scrollTop-log.clientHeight<66;
const { displayMarkdown } = require('./safe-markdown');
class ChatLog {
  constructor(a) { this.a=a; this.tools=new Map(); this.resetTurn(); }
  get log() { return this.a.log; }
  resetTurn() {
    this.stream=this.plan=null; this.tools.clear(); this.activity='';
  }
  start() {
    this.release();
    if (Component) { this.scope=new Component(); this.scope.load(); }
    const a=this.a;
    a.log.onscroll=()=>{ if (a.latest) a.latest.hidden=nearEnd(a.log); };
    this.draw();
  }
  release() {
    this.cancelPaint();
    this.scope?.unload(); this.scope=null;
    for (const m of this.a.messages) { m.node=m.row=null; }
  }
  clear() { this.resetTurn(); this.a.messages=[]; if (this.log) this.draw(); }
  draw() {
    const log=this.log, a=this.a;
    if (!log) return;
    log.replaceChildren();
    if (!a.messages.length) {
      const start=div(log,'ns-chat-empty');
      icon(start,'feather');
      div(start,'ns-chat-title',a.v.activeProject()?tr('从这里开始'):tr('今天想写什么？'));
      div(start,'ns-detail',!a.channel.options().length?tr('请先在 Agent Client 中配置助手。'):
        a.v.activeProject()?tr('选中文字按 Alt + K，或点击下方指针指定段落与卡片。'):tr('打开一部作品后，可在这里引用章节、记忆与设定。'));
    }
    this.startAt=a.messages.length; this.older();
    this.bottom();
  }
  older() {
    const log=this.log, oldHeight=log.scrollHeight, oldTop=log.scrollTop;
    log.querySelector('.ns-older')?.remove();
    const frag=log.ownerDocument.createDocumentFragment();
    const end=this.startAt;
    this.startAt=Math.max(0,end-pageSize);
    if (this.startAt) button(frag,tr('载入更早的记录 · ')+this.startAt+tr(' 条'),'chevron-up',()=>this.older(),'ns-quiet ns-older');
    for (const m of this.a.messages.slice(this.startAt,end)) this.render(m,frag);
    log.prepend(frag);
    if (oldHeight) log.scrollTop=oldTop+log.scrollHeight-oldHeight;
  }
  bottom() {
    if (!this.log) return;
    this.log.scrollTop=this.log.scrollHeight;
    if (this.a.latest) this.a.latest.hidden=true;
  }
  add(role,text='',data={}) {
    const m={role,text,...data},log=this.log;
    const stick=nearEnd(log) || role==='user';
    this.a.messages.push(m);
    if (log) {
      log.querySelector('.ns-chat-empty')?.remove();
      this.render(m,log);
      if (stick) this.bottom(); else this.a.latest.hidden=false;
    }
    return m;
  }
  redraw(m) {
    if (!m?.row?.isConnected) return;
    const old=m.row, frag=this.log.ownerDocument.createDocumentFragment();
    const stick=nearEnd(this.log);
    this.render(m,frag);old.replaceWith(frag);
    if (stick) this.bottom();
  }
  rich(m) {
    const node=m.node, scope=this.scope, v=this.a.v;
    if (!scope || !MarkdownRenderer || !m.text) return;
    const tmp=node.ownerDocument.createElement('div');
    const path=v.fileFor(v.writer.doc || v.lastDoc)?.path || '';
    Promise.resolve().then(()=>MarkdownRenderer.render(v.app,displayMarkdown(m.text),tmp,path,scope)).then(()=>{
      if (this.scope!==scope || m.node!==node || !node.isConnected) return;
      const stick=nearEnd(this.log);
      linkReferences(v,tmp);
      node.replaceChildren(...tmp.childNodes);node.classList.add('markdown-rendered');
      if (stick) this.bottom();
    }).catch(()=>{ /* The plain text is still visible. */ });
  }
  render(m, parent) {
    const a=this.a, row=m.row=div(parent,'ns-message is-'+m.role);
    if (m.role==='plan') {
      const count=m.entries.filter(e=>e.status==='completed').length;
      div(row,'ns-plan-label',tr('执行计划 · ')+count+' / '+m.entries.length);
      for (const e of m.entries) {
        const line=div(row,'ns-plan-entry is-'+e.status);
        icon(line,e.status==='completed'?'check-circle-2':e.status==='in_progress'?'circle-dot':'circle');
        span(line,'',e.content);
      }
      return;
    }
    if (m.role==='tool') {
      const details=el(row,'details','ns-tool-details');
      const summary=el(details,'summary','ns-fold-head');
      icon(summary,m.status==='completed'?'check':'wrench');
      const title=m.title?.includes('studio_component_remove') ? tr('清理工作台卡片') : m.title;
      span(summary,'ns-fold-title',title || tr('工具调用'));
      span(summary,'ns-tool-status',tr(statusText[m.status]) || m.status || '');
      if (m.detail) {
        icon(summary,'chevron-down'); el(details,'pre','ns-fold-detail',m.detail);
        details.open=!!m.open;details.ontoggle=()=>{m.open=details.open;};
      } else summary.onclick=e=>e.preventDefault();
      this.permission(m,row);return;
    }
    if (m.source) {
      const label=m.target ? button(row,m.source,'scan-text',()=>locateTarget(a,m.target),'ns-source-link ns-quiet') : div(row,'ns-message-source',m.source);
      label.title=m.source;
    }
    if (m.role==='assistant') {
      const by=div(row,'ns-message-by');
      icon(by,'sparkles');span(by,'',a.agentName);
    }
    m.node=div(row,'ns-message-text',m.text);
    if (m.role==='system' && m.revision) {
      const undo=button(row,tr('审阅撤销'),'undo-2',async()=>{
        const result=await a.v.review.undo(m.revision);
        if (result?.status==='applied') {
          undo.disabled=true;m.revision=null;
          if (m.node) m.node.textContent=tr('已撤销 · ')+result.target;
          await a.persist();
        }
      },'ns-quiet');
    }
    if (m.role==='assistant' && !m.streaming) {
      const proposal = widgetReply(m.applied ? {...m,applied:false} : m);
      if (proposal) renderProposal(m.node,m,proposal,a.v.documents);
      else this.rich(m);
      if (m.interrupted) div(row,'ns-detail',tr('回复已中断'));
      const controls=div(row,'ns-reply-actions');
      const copy=tool(controls,'copy',tr('复制回复'),async()=>{
        await a.v.doc.defaultView.navigator.clipboard.writeText(m.text);
        copy.replaceChildren();icon(copy,'check');setTimeout(()=>{copy.replaceChildren();icon(copy,'copy');},1400);
      });
      tool(controls,'quote',tr('引用这条回复'),()=>a.quote(m));
      const t=m.target;
      if (!m.interrupted && !proposal && a.v.activeProject() && m.text?.trim()) {
        button(controls,tr('审阅并放置'),'map-pin',()=>a.placeReply(m),'ns-quiet ns-place-reply');
      }
      if (m.interrupted || m.readOnly || m.applied) return;
      if (proposal) {
        const label=tr('审阅') + ' · ' + tr(actionLabels[proposal.action]) + ' · ' + proposal.args.name;
        button(controls,tr('审阅提案'),'blocks',()=>a.applyComponentReply(m),'ns-quiet ns-apply-reply').title=label;
      } else if ((m.design || t?.mode==='layout') && a.v.activeProject()) {
        button(controls,tr('查看组件'),'blocks',()=>a.v.writer.space ? a.v.writer.space.picker() : a.v.go('components'),'ns-quiet ns-apply-reply');
      } else if (t && t.mode!=='layout' && !m.applied) {
        button(controls,t.kind==='chapter'?tr('审阅章末追加'):t.mode==='insert'?tr('审阅插入'):t.kind==='widget'?tr('审阅卡片'):tr('审阅替换'),'file-pen-line',
          ()=>a.applyReply(m,t),'ns-quiet ns-apply-reply');
      } else if (a.v.activeProject()) {
        button(controls,tr('用在指定位置'),'mouse-pointer-2',()=>a.place(m),'ns-quiet ns-apply-reply');
      }
    }
    if (m.role==='user' && !m.streaming && m.text) {
      tool(row,'pencil',tr('取回这条消息继续编辑'),()=>a.suggest(m.request || m.text),'ns-edit-message');
    }
  }
  permission(m,row) {
    const p=m.permission;
    if (!p || p.isActive===false || p.selectedOptionId!=null || p.isCancelled || m.resolved) return;
    const client=this.a.channel.client, area=div(row,'ns-permission');
    row.classList.add('has-permission');
    div(area,'ns-pick-title',tr('等待你确认权限'));
    if (m.detail) el(area,'pre','ns-fold-detail',m.detail);
    const group=div(area,'ns-decision');
    for (const opt of p.options || []) {
      button(group,opt.name || opt.kind,'',async()=>{
        if (client!==this.a.channel.client || m.resolved || !this.a.busy) return;
        const buttons=group.querySelectorAll('button');
        buttons.forEach(b=>{b.disabled=true;});
        try {
          await client.respondToPermission(p.requestId,opt.optionId);
          m.resolved=true;this.redraw(m);this.a.update();
        } finally { buttons.forEach(b=>{b.disabled=false;}); }
      },'ns-quiet');
    }
  }
  cancelPaint() {
    if (this.paint != null) this.log?.ownerDocument.defaultView.cancelAnimationFrame(this.paint);
    this.paint = null;
  }
  paintStream(m) {
    if (!m.node || this.paint != null) return;
    const win = this.log.ownerDocument.defaultView;
    this.paint = win.requestAnimationFrame(() => {
      this.paint = null;
      if (!this.log || !m.node?.isConnected || this.stream !== m) return;
      const stick = nearEnd(this.log);
      const offset = m.node.firstChild?.length || 0;
      m.node.firstChild?.appendData(m.text.slice(offset));
      if (!m.node.firstChild) m.node.textContent=m.text;
      if (stick) this.bottom();
    });
  }
  finishStream(interrupted=false) {
    this.cancelPaint();
    const m=this.stream;
    if (!m) return;
    this.stream=null; m.streaming=false; m.interrupted=interrupted;
    this.redraw(m);
  }
  finish(interrupted=false) {
    this.finishStream(interrupted);
    for (const m of this.tools.values()) {
      if (m.permission || (interrupted && !['failed','completed'].includes(m.status))) {
        m.permission=null;
        if (interrupted && !['failed','completed'].includes(m.status)) m.status='cancelled';
        this.redraw(m);
      }
    }
    this.resetTurn();
  }
  handle(u) {
    const type=u.type || u.sessionUpdate;
    if (type==='agent_thought_chunk') {
      if (this.activity!==tr('思考中')) { this.activity=tr('思考中'); this.a.update(); }
      return;
    }
    if (type==='agent_message_chunk') {
      const value=u.text ?? u.content?.text ?? u.content?.content?.text;
      if (!value) return;
      if (this.activity!==tr('回复中')) {this.activity=tr('回复中');this.a.update();}
      const turn=this.a.turn;
      const m=this.stream ||= this.add('assistant','',{streaming:true,target:turn?.target,readOnly:!!turn?.readOnly,applied:!!turn?.applied,design:turn?.design && !turn?.readOnly});
      m.text+=value;
      this.paintStream(m);
      return;
    }
    if (type==='plan') {
      this.finishStream();
      this.activity=tr('执行计划');
      if (!this.plan) this.plan=this.add('plan','',{entries:u.entries || []});
      else {this.plan.entries=u.entries || [];this.redraw(this.plan);}
    } else if (type==='tool_call' || type==='tool_call_update') {
      this.finishStream();
      const id=u.toolCallId || u.title || 'tool', existing=this.tools.get(id);
      const m=existing || {role:'tool'};
      m.title=u.title || m.title || u.kind || tr('工具调用');
      m.detail=detailOf(u) || m.detail;
      m.status=u.status || m.status;
      if (u.permissionRequest) { if (m.permission?.requestId!==u.permissionRequest.requestId) m.resolved=false;m.permission=u.permissionRequest; }
      if (['completed','failed','cancelled'].includes(m.status)) m.permission=null;
      if (existing) this.redraw(m);
      else this.tools.set(id,this.add('tool','',m));
      this.activity=m.title;
    }
    this.a.update();
  }
}
module.exports = { ChatLog, displayMarkdown };
