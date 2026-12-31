'use strict';
const { tr } = require('./i18n');
const crypto = require('crypto');
const { div, act, notify } = require('./ui');
const { widgetReply } = require('./layout');
const { Channel } = require('./acp');
const { ChatLog } = require('./chat-log');
const { placeContent }=require('./placement');
const { writeTranscript } = require('./sessions');
const { prepareFiles, promptBlocks } = require('./prompt');
const { editorTarget, targetSource, reviewTarget } = require('./targets');
const { currentContext, wantsComponent, wantsArrangement, reference, beginPoint } = require('./assistant-context');
const { invoke,selectionHint } = require('./assistant-invoke');
const panel = require('./assistant-panel');
const menus = require('./chat-pickers');
const position = require('./chat-position');

class Assistant {
  constructor(view) {
    this.v=view;this.channel=new Channel(this);this.chat=new ChatLog(this);
    this.drafts=new Map();this.points=new WeakMap();this.generation=0;this.messages=[];
    this.clearInput();this.busy=false;this.changing=false;
  }
  clearInput() {
    this.draft=''; this.target=null;this.files=[];this.refs=[];this.carry='';this.readOnly=false;this.approval='ask';
  }
  get agentName() {
    const c=this.channel;
    return c.options().find(([id])=>id===c.agentId)?.[1] || (c.agentId?tr('助手未启用'):tr('选择助手'));
  }
  get draftKey() { return JSON.stringify([this.channel.key,this.channel.pick()]); }
  get tools() { return this.chat.tools; }
  context() { return currentContext(this); }
  fab(parent,writing=false) { position.fab(this,parent,writing); }
  fit() { if (this.v.doc && this.v.root) position.place(this); }
  toggle() { if (this.panel && !this.panel.hidden) this.close(); else this.open(); }
  invoke(node,ask=false) { return invoke(this,node,ask); }
  ask(ref) {
    if (this.busy || this.changing) throw Error(tr('请先停止或等待本轮结束'));
    this.recall();
    const prior=this.refs;
    this.refs=prior.filter(item=>!item.transient);
    try { if (ref) reference(this,ref); }
    catch (error) { this.refs=prior;throw error; }
    this.pendingReply=null;this.target=null;this.readOnly=true;
    this.open(false);
  }
  open(capture=true) {
    if (this.v.closed) return;
    this.recall();
    if (this.panel?.hidden) {this.panel.hidden=false;this.fit();}
    if (!this.panel) {
      this.panel=div(this.v.doc.body,'ns-acp-panel ns-surface');
      panel.build(this);
      const win=this.v.doc.defaultView;
      this.lifecycle=new AbortController();
      const opts={signal:this.lifecycle.signal};
      win.addEventListener('resize',()=>this.fit(),opts);
      this.observer=new win.ResizeObserver(()=>this.fit());
      this.observer.observe(this.v.contentEl);
      this.panel.addEventListener('pointerdown',e=>{
        if (this.popup && !this.popup.contains(e.target)) menus.close(this,false);
      },opts);
    }
    this.hint?.remove();clearTimeout(this.hintTimer);
    if (capture) this.captureSelection();
    this.refreshContext();this.input.focus();
    this.prepare().catch(notify);
  }
  close() {
    this.cancelPoint?.(); this.pendingReply=null;
    if (!this.panel) return;
    this.observer?.disconnect();this.lifecycle?.abort();this.chat.release();
    for (const node of (this.v.writer.imm?.root || this.v.root).querySelectorAll('.ns-point-bound')) node.classList.remove('ns-point-bound');
    this.panel.remove();
    for (const prop of ['panel','input','log','popup','latest','topic','agent','sessions','status','newButton','config','dock',
      'dot','usage','banner','quick','contextBar','clip','pointButton','atButton','mode','sendButton','optionsBar','model','approvalButton']) this[prop]=null;
    this.fit();this.update();
  }
  escape() {
    if (this.cancelPoint) this.cancelPoint();
    else if (this.popup) menus.close(this);
    else this.close();
  }
  stash() {
    if (this.draft || this.refs.length || this.target || this.files.length || this.carry) {
      this.drafts.set(this.draftKey,{draft:this.draft,target:this.target,refs:this.refs,files:this.files,carry:this.carry,readOnly:this.readOnly});
    }
  }
  recall() {
    const data=this.drafts.get(this.draftKey);
    if (data) { Object.assign(this,data);this.drafts.delete(this.draftKey); }
  }
  reset() {
    this.lastPoint=null;this.hint?.remove();clearTimeout(this.hintTimer);
    this.stash();
    if (this.busy) this.stop();
    this.close();this.generation++; this.channel.disconnect();
    this.channel.selected=undefined;this.channel.remote=[];this.channel.nextCursor=null;
    this.chat.clear();this.clearInput();this.loaded=this.loading=this.preparing=null;this.historyError=null;this.warning='';this.changing=false;
  }
  dispose() { this.reset();this.drafts.clear();this.hint?.remove();clearTimeout(this.hintTimer); }
  async switchChat(agent,sid) {
    if (this.busy || this.changing) return;
    this.changing=true;this.update();
    const c=this.channel;
    const seq=++this.generation;
    this.stash(); menus.close(this,false);
    this.loaded=this.loading=this.preparing=null;this.historyError=null;this.warning='';this.chat.clear();this.clearInput();
    try {
      await c.select(agent,sid);
      if (this.generation!==seq) return;
      this.recall();
      if (this.panel) { this.setDraft(this.draft);this.chat.start();this.refreshContext();this.renderOptions(); }
    } finally { if (seq===this.generation) {this.changing=false;this.update();} }
    if (seq===this.generation) {this.input?.focus();this.prepare().catch(notify);}
  }
  // A hidden panel keeps the same client. Restore only a previously opened session,
  // and never retry a prompt or start a new conversation on a focus change.
  resumeConnection(disconnected=false) {
    const c=this.channel;
    if (this.v.closed || !this.v.activeProjectId || this.busy || this.changing ||
        this.preparing || c.connecting || this.v.doc?.hidden) return;
    if (!disconnected && (!c.session || c.client?.isInitialized?.() !== false)) return;
    if (!c.pick() || !c.options().length) return;
    return this.prepare(true).catch(notify);
  }
  async reconnect() {
    if (this.busy || this.changing) return;
    this.generation++;this.preparing=this.loading=null;
    this.warning=''; this.channel.disconnect();
    await this.prepare(true);
  }
  async fork() {
    if (this.busy || this.changing) return;
    this.changing=true;this.update();
    const old=this.draftKey;
    try {
      this.stash(); await this.channel.fork();
      this.loaded=this.channel.session;
      this.clearInput(); this.setDraft('');this.refreshContext();
      await this.persist();
      this.chat.add('system',tr('已从原会话创建独立分支。'));
    } catch(e) { this.drafts.delete(old);throw e; }
    finally {this.changing=false;this.renderOptions();}
  }
  async changeOption(id,value) {
    if (this.changing || this.busy) return;
    this.changing=true;this.update();
    try { await this.channel.setOption(id,value);this.warning=''; }
    finally { this.changing=false;this.renderOptions(); }
  }
  warn(text) { this.warning=text;this.update(); }
  async loadSelectedHistory() {
    const c=this.channel,sid=c.pick(),gen=this.generation;
    if (!sid || this.loaded===sid) return;
    if (this.loading) return this.loading;
    const work=c.loadMessages(sid).then(messages=>{
      if (gen!==this.generation || c.pick()!==sid) return;
      this.historyError=null;
      this.loaded=sid;
      this.messages=messages;
      if (this.panel) this.chat.start();
    }).catch(e=>{
      if (gen!==this.generation || c.pick()!==sid) return;
      this.historyError=tr('无法读取本地对话，原记录已保留。')+e.message;
      this.update();
    }).finally(()=>{ if (this.loading===work) this.loading=null; });
    this.loading=work;return work;
  }
  async prepare(force=false) {
    const c=this.channel,seq=this.generation;
    if (this.preparing) {
      await this.preparing;
      if (!force || c.session || c.error || seq!==this.generation) return;
    }
    const work=(async()=>{
      await this.loadSelectedHistory();
      if (this.historyError || seq!==this.generation || !c.options().length || (c.session && c.client?.isInitialized?.()!==false) || (c.error && !force)) return;
      // A new empty chat uses cached controls until the author sends or opens the model menu.
      if (!force && !c.pick() && c.cachedInfo()) return;
      try {
        await c.connect();
        if (seq!==this.generation) return;
        if (!this.messages.length && c.replayed.length) {
          this.messages=c.replayed; c.replayed=[];
          if (this.panel) this.chat.start();
        } else if (!this.messages.length && c.pick() && !c.replayed.length) {
          this.chat.add('system',tr('已恢复原会话。助手未返回可显示的旧消息。'));
        }
      } catch(e) {
        if (seq===this.generation && !c.error) this.warn(e.message);
      }
    })().finally(()=>{
      if (this.preparing===work) {this.preparing=null;this.renderOptions();}
    });
    this.preparing=work;return work;
  }
  renderOptions() { panel.drawOptions(this); }
  refreshContext() { panel.refreshContext(this); }
  update() {
    panel.update(this);
    if (this.panel) return;
    const root=this.v.writer.imm?.root || this.v.root;
    const fab=root?.querySelector('.ns-fab');
    if (fab) position.indicate(this,fab);
  }
  setDraft(value) {
    this.draft=value;
    if (this.input) { this.input.value=value;panel.resizeInput(this);this.input.focus();this.update(); }
  }
  suggest(text,readOnly=false) {
    this.readOnly=!!readOnly;
    this.setDraft([this.draft.trim(),text].filter(Boolean).join('\n'));this.refreshContext();
  }
  attach(list) {
    for (const file of list) {
      if (this.files.length>=6 || file.size>10*1024*1024 || !/\.(jpg|jpeg|png|webp|pdf|txt|md|doc|docx)$/i.test(file.name)) {
        notify(tr('最多 6 个附件，单个不超过 10 MB。支持图片、TXT、Markdown、PDF 和 Word。'));continue;
      }
      this.files.push({file,image:/^image\/(jpeg|png|webp)$/.test(file.type)});
    }
    this.refreshContext();this.update();
  }
  quote(m) {
    reference(this,{key:'reply:'+m.text,label:tr('引用回复'),text:m.text});this.input?.focus();
  }
  selectionChanged() {
    if (this.v.closed) return;
    clearTimeout(this.hintTimer);
    this.hintTimer=setTimeout(act(()=>{
      selectionHint(this);
      if (this.panel && !this.busy && !this.target && this.v.writer.editor?.hasFocus()) this.captureSelection();
    }),130);
  }
  captureSelection() {
    const w=this.v.writer;
    if (this.readOnly || (w.imm?.note && !w.editorDoc) || !w.editor?.hasFocus() || this.v.doc?.activeElement?.closest?.('.ns-flow-card,.ns-flow-stage')) return;
    if (!this.target && !this.busy && w.editor?.somethingSelected() && !w.imm.reading) {
      const t=editorTarget(this.v);
      if (this.ignored!==this.selectionKey(t)) {this.target=t;this.refreshContext();}
    }
  }
  selectionKey(t) { return JSON.stringify([t.projectId,t.path,t.version,t.from,t.to]); }
  unpin() {
    if (this.target) this.ignored=this.selectionKey(this.target);
    this.target=null;this.refreshContext();this.input?.focus();
  }
  pin(t,edit=false) {
    if (this.busy || this.changing) throw Error(tr('请先停止或等待本轮结束'));
    if (t.projectId!==this.v.activeProjectId) throw Error(tr('作品已切换'));
    this.recall();
    if (this.pendingReply && t.mode==='layout') {
      this.pendingReply=null;throw Error(tr('请指定正文、创作笔记或关键词。数据组件由记忆和章节生成。'));
    }
    if (edit) {
      this.readOnly=false;
      this.refs=this.refs.filter(item=>!item.transient);
    }
    this.target=t;this.ignored=null;this.hint?.remove();
    this.open();
    if (this.pendingReply) {
      const m=this.pendingReply;this.pendingReply=null;
      return this.applyReply(m,t);
    }
  }
  point(m=null) {
    this.pendingReply=m;
    menus.close(this,false);
    beginPoint(this);
  }
  place(m) {
    const t=this.target;
    if (t && t.mode!=='layout') return this.applyReply(m,t);
    if (this.v.writer.editor?.hasFocus() && this.v.writer.editor.somethingSelected() && !this.v.writer.imm.reading) return this.applyReply(m,editorTarget(this.v));
    this.point(m);
  }
  async placeReply(m) {
    if (this.busy || this.changing || m.interrupted || m.streaming || !this.messages.includes(m)) {
      throw Error(tr('请等待回复完成'));
    }
    const generation=this.generation;
    const result=await placeContent(this.v,m.text);
    if (!result || generation!==this.generation) return;
    this.reportReview(result);
    await this.persist();
  }
  async applyComponentReply(m) {
    if (this.busy || this.changing) throw Error(tr('请等待回复完成'));
    const proposal = widgetReply(m);
    if (!proposal || !this.messages.includes(m) || !this.v.activeProject()) throw Error(tr('请重新指定组件'));
    const generation = this.generation;
    if (proposal.action !== 'add') await targetSource(this.v,m.target);
    if (generation !== this.generation || this.busy || this.changing) throw Error(tr('会话已切换'));
    const result = await this.v.review.layout(proposal.action,proposal.args,null,false,tr('助手回复'));
    if (generation !== this.generation) return;
    if (result.status === 'applied') {
      m.applied=true;
      this.chat.redraw(m);
      if (m.target?.widgetVersion && this.target?.widgetVersion === m.target.widgetVersion) this.unpin();
    }
    this.reportReview(result);
    await this.persist();
  }
  async applyReply(m,t) {
    if (this.busy || this.changing || m.interrupted || m.readOnly) throw Error(tr('请用完整的提案回复进行修改'));
    const text=m.text.replace(/^\s*\x60\x60\x60[^\n]*\n([\s\S]*?)\n\x60\x60\x60\s*$/,'$1');
    const result=await reviewTarget(this.v,t,text,{editable:true,origin:tr('助手回复')});
    if (result.status==='applied') {
      m.applied=true;this.chat.redraw(m);
      if (t.id===this.target?.id) this.unpin();
    }
    this.reportReview(result);
    await this.persist();
  }
  reportReview(result) {
    if (!result) return;
    if (result.cleanup) {
      const label=result.status==='applied'?tr('已清理工作台卡片'):result.status==='closed'?tr('已关闭写作面板，保留卡片'):tr('已保留卡片');
      this.chat.add('system',label+' · '+result.target,{revision:result.revision});
      return;
    }
    const label=result.automatic?tr('已自动应用 · '):tr('已接受 · ');
    this.chat.add('system',result.status==='applied'?label+result.target:tr('已拒绝修改'),{revision:result.revision});
  }
  handle(u) { if (this.turn?.dispatched) this.chat.handle(u); }
  persist() {
    const c=this.channel;
    if (this.historyError || !c.session || c.pick()!==c.session) return Promise.resolve();
    return writeTranscript(this.v.settings,c.key,c.session,this.messages);
  }
  stop(disconnected=false) {
    if (!this.busy) return;
    const turn=this.turn;
    turn?.controller.abort();
    this.chat.finish(true);
    if (turn?.dispatched) this.persist().catch(notify);
    this.generation++;this.preparing=this.loading=null;this.channel.disconnect();
    this.busy=false;this.turn=null;
    this.chat.add('system',disconnected?tr('连接中断，已保留收到的回复。'):tr('已停止。再次发送时将恢复原会话。'));
    this.renderOptions();this.refreshContext();
  }
  async send(quick) {
    if (this.busy || this.changing) return;
    const text=quick || this.draft.trim(), c=this.channel, seq=this.generation;
    const files=quick?[]:this.files.slice();
    if (!text && !files.length) return;
    const ctx=quick ? {...currentContext(this,null),line:null,refs:[],carry:'',readOnly:false,design:true} : this.context();
    if (!quick) {
      ctx.arranging=wantsArrangement(ctx,text);
      ctx.design=!ctx.arranging && wantsComponent(ctx,text);
    }
    ctx.approval=ctx.readOnly ? 'ask' : this.approval;
    const originalTarget=ctx.target;
    if (ctx.target) ctx.target={...ctx.target,id:crypto.randomUUID()};
    const valid=()=>this.generation===seq && !this.v.closed && !this.turn?.controller.signal.aborted;
    const turn=this.turn={...ctx,files,projectId:this.v.activeProjectId,controller:new AbortController()};
    this.busy=true; this.chat.resetTurn();this.update();this.refreshContext();
    try {
      await this.prepare(true);
      if (!valid()) return;
      if (this.historyError || !c.session || c.missingModel) {
        if (quick) this.suggest(quick);
        return;
      }
      if (ctx.target) await targetSource(this.v,ctx.target);
      if (ctx.at!=null && ctx.refs.some(r=>r.chapter!=null && r.chapter>ctx.at)) throw Error(tr('引用超出当前时间点，请移除后再发送'));
      const command=text.match(/^\/([^\s]+)/)?.[1];
      turn.command=ctx.command=!!command && c.commands.some(x=>x.name?.replace(/^\//,'')===command);
      if (ctx.command && (files.length || ctx.refs.length || ctx.carry || ctx.target)) throw Error(tr('原生命令请单独发送，先移除指定目标、引用与附件。'));
      if (files.some(f=>f.image) && c.caps?.promptCapabilities?.image===false) throw Error(tr('此助手不支持图片，请移除图片或切换助手'));
      if (!valid()) return;
      const blocks=promptBlocks(ctx,text,await prepareFiles(this.v,files));
      if (!valid()) return;
      await c.remember(text || files[0]?.file.name);
      if (!valid()) return;
      this.loaded=c.session;
      const line=[text,...files.map(f=>tr('附件 · ')+f.file.name)].filter(Boolean).join('\n');
      this.chat.add('user',line,{request:text,target:ctx.target,source:[ctx.target?.label,...ctx.refs.map(r=>r.label)].filter(Boolean).join(' · ')});
      if (!quick && this.draft.trim()===text) this.setDraft('');
      turn.dispatched=true; this.renderOptions();
      await this.persist().catch(e=>this.warn(tr('本地记录保存失败 · ')+e.message));
      if (!valid()) return;
      const size=this.messages.length;
      const client = c.client;
      // Limit the override to this Studio client and this turn. Never write to the host's preferences.
      const confirmTools = (turn.design || turn.arranging || turn.readOnly || turn.target) && c.host?.settings?.autoAllowPermissions === true &&
        typeof client.updateAutoAllow === 'function';
      if (confirmTools) client.updateAutoAllow(false);
      try { await client.sendPrompt(c.session,blocks); }
      finally {
        if (confirmTools && client === c.client) client.updateAutoAllow(c.host?.settings?.autoAllowPermissions === true);
      }
      if (!valid()) return;
      this.chat.finish();
      if (this.messages.length===size) this.chat.add('system',tr('助手已结束本轮，未返回文字。'));
      if (!quick) {
        this.files=[];this.refs=[];this.carry='';
        if (turn.applied && this.target===originalTarget) this.unpin();
      }
      await this.persist().catch(e=>this.warn(tr('本地记录保存失败 · ')+e.message));
    } catch (e) {
      if (!valid()) return;
      this.chat.finish(true);
      if (!quick && !this.draft) this.setDraft(text);
      if (quick && !turn.dispatched) this.suggest(quick);
      this.chat.add('system',tr('未能完成请求 · ')+e.message);
      if (turn.dispatched) {
        this.persist().catch(notify);
        if (c.client?.isInitialized?.()!==true) {
          c.disconnect();
          c.error=e.message;
          turn.restoreSession=true;
        }
      }
    } finally {
      if (seq===this.generation) {
        turn.controller.abort();this.busy=false;this.turn=null; this.renderOptions(); this.refreshContext();
        if (turn.restoreSession) this.resumeConnection(true);
      }
    }
  }
}
module.exports = { Assistant };
