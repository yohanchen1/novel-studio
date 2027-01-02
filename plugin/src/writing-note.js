'use strict';
const { tr } = require('./i18n');
const { MarkdownRenderer, Component } = require('obsidian');
const { div, el, span, button, tool, act, dialog, actions, confirmAction, notify } = require('./ui');
const { bodyText } = require('./core');
const { noteTools, previewMarkdown, showImages } = require('./note-tools');
const { noteField, liveAvailable } = require('./live-note');
const { trashNote }=require('./note-removal');
const { NoteDocument } = require('./note-document');
const { targetAt, textPosition } = require('./targets');
const { pointDoc } = require('./assistant-context');
const { excerpt } = require('./assistant-invoke');

class WritingNote {
  constructor(space,item,body) {
    this.space=space;
    this.v=space.writer.v;
    this.item=item;
    this.body=body;
    this.sequence=0;
    this.load().catch(notify);
  }
  dispose() {
    clearTimeout(this.saveTimer);
    this.v.plugin.store?.flush().catch(notify);
    this.sequence++;
    this.disposed=true;
    this.component?.unload();
  }
  async load(editAfterRead=false) {
    if (this.disposed) return;
    const seq=++this.sequence;
    const doc=new NoteDocument(this.v,this.item.key);
    const current=this.space.writer.imm?.file?.path===this.item.key;
    const scroll=this.content?.scrollTop || 0;
    this.component?.unload();
    this.body.inert=false;
    this.field=this.content=null;
    this.doc=doc;
    if (current) {
      this.body.replaceChildren();
      if (this.space.writer.imm.note) {
        div(this.body,'ns-detail',tr('正在主编辑区写这篇笔记'));
        button(this.body,tr('回到正文'),'arrow-left',()=>this.space.writer.returnToChapter(),'ns-quiet');
        return;
      }
      div(this.body,'ns-detail',tr('已固定当前正文。切换章节后，这里会显示原章节。'));
      button(this.body,tr('回到正文'),'pen-line',async()=>{
        await this.space.writer.setReading(false);
        this.space.writer.editor?.focus();
      },'ns-quiet');
      return;
    }
    if (!this.body.firstChild) div(this.body,'ns-detail',tr('正在打开…'));
    this.body.inert=true;
    try {
      await doc.read();
      if (this.sequence!==seq) return;
      this.body.inert=false;
      const draft=doc.draft;
      if (draft && typeof draft.text==='string') this.edit(draft.text);
      else if (editAfterRead || liveAvailable) this.edit(doc.text);
      else await this.preview(seq,scroll);
    } catch (error) {
      if (this.sequence!==seq) return;
      this.body.inert=false;
      this.body.replaceChildren();
      div(this.body,'ns-detail',tr('无法打开笔记。') + error.message);
      if (doc.draft) {
        div(this.body,'ns-detail',tr('文件不可用，下面是原来保留的草稿。'));
        const raw=el(this.body,'textarea','ns-space-source');
        raw.readOnly=true;raw.value=doc.draft.text;
        button(this.body,tr('删除草稿'),'trash-2',async()=>{
          const draft=doc.draft;
          if (!await confirmAction(this.v.app,tr('删除草稿'),doc.path+' · '+tr('仅删除这份未保存草稿。'),tr('删除草稿'))) return;
          if (this.disposed || draft!==doc.draft) throw Error(tr('草稿已更新，请核对最新内容'));
          await doc.discard();
          this.space.remove(this.item);
        },'ns-quiet');
      }
      button(this.body,tr('重试'),'refresh-cw',()=>this.load(),'ns-quiet');
    }
  }
  toolbar() {
    const bar=div(this.body,'ns-note-actions');
    const path=span(bar,'ns-note-path',this.item.key);
    path.title=this.item.key;
    return bar;
  }
  async preview(seq,scroll,text=this.doc.text) {
    const {body,doc,v}=this;
    body.replaceChildren();
    const bar=this.toolbar();
    const indexed=v.editorDocument(doc.file);
    if (indexed) tool(bar,'at-sign',tr('引用到助手'),pointDoc(v.assistant,bar,indexed));
    const pick=tool(bar,'text-select',indexed?tr('指定选中文字'):tr('仅引用选中的文字'),()=>this.point());
    pick.onmousedown=e=>e.preventDefault();
    tool(bar,'pencil',tr('编辑笔记'),()=>this.edit(text));
    if (doc.draft) button(bar,tr('保存'),'',()=>{
      this.edit(text);
      return this.save();
    },'ns-primary');
    const content=this.content=div(body,'ns-space-markdown');
    content.tabIndex=0;
    const markdown=bodyText(text);
    if (!markdown.trim()) div(content,'ns-detail',tr('这是空笔记，点击上方铅笔开始写作。'));
    else if (MarkdownRenderer && Component && markdown.length<500000) {
      const scope=this.component=new Component();
      scope.load();
      try {
        const safe=previewMarkdown(v,this.item.key,markdown);
        await MarkdownRenderer.render(v.app,safe.markdown,content,this.item.key,scope);
        if (this.sequence!==seq || !content.isConnected) return;
        showImages(v,content,safe.images);
        content.classList.add('markdown-rendered');
        for (const control of content.querySelectorAll('input,button')) control.disabled=true;
        content.addEventListener('click',act(e=>{
          const link=e.target.closest('a.internal-link');
          if (!link) return;
          e.preventDefault(); e.stopPropagation();
          const raw=link.getAttribute('data-href') || link.getAttribute('href') || '';
          const [name,heading]=raw.split('#');
          const file=name?v.app.metadataCache.getFirstLinkpathDest(name,this.item.key):doc.file;
          if (!file || file.extension!=='md') throw Error(tr('未找到链接的 Markdown 笔记'));
          this.space.openFile(file,{heading,preview:true});
        }),true);
      } catch { content.textContent=markdown; }
    } else content.textContent=markdown;
    content.scrollTop=scroll;
    if (this.pending) this.reveal(this.pending);
  }
  reveal(location) {
    this.pending=location;
    if (!this.content && !this.field) return;
    this.pending=null;
    const {quote,line,heading,from,to}=location;
    if (location.edit) {
      if (!this.field) this.edit(this.doc.text);
      this.field.focus();
    }
    if (from && to) {
      if (!this.field) this.edit(this.doc.text);
      const offset=pos=>this.field.value.split('\n').slice(0,pos.line).reduce((n,t)=>n+t.length+1,0)+pos.ch;
      this.field.focus();
      this.field.setSelectionRange(offset(from),offset(to));
      return;
    }
    if (!line && !quote && !heading) return;
    const lines=this.doc.text.split('\n');
    const text=quote || heading || (lines[line-1] || '').trim().replace(/^#+\s*/,'').slice(0,60);
    if (!text) return;
    if (this.field) {
      const start=this.field.value.indexOf(text);
      if (start>=0) { this.field.focus();this.field.setSelectionRange(start,start+text.length); }
      return;
    }
    const candidates=this.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote');
    const block=[...candidates].find(n=>n.textContent.includes(text));
    if (block) {
      block.scrollIntoView({block:'center',inline:'nearest'});
      block.classList.add('ns-point-active');
      setTimeout(()=>block.classList.remove('ns-point-active'),1300);
    } else if (line>1) this.content.scrollTop=(line-1)/lines.length*this.content.scrollHeight;
  }

  edit(text) {
    if (this.saving || this.disposed) return;
    this.component?.unload();this.component=null;
    this.sequence++;
    this.content=null;
    const {doc,v}=this;
    const body=this.body.cloneNode(false);
    const bar=div(body,'ns-note-actions');
    tool(bar,'maximize-2',tr('保存并用正文编辑器打开'),()=>this.space.writer.openNote(this));
    const status=this.status=span(bar,'ns-note-path',doc.conflict?tr('原文已变化'):doc.draft?tr('草稿已保留'):tr('编辑 Markdown'));
    const indexed=!!v.editorDocument(doc.file);
    const pick=tool(bar,indexed?'sparkles':'at-sign',indexed?tr('指定笔记选区给助手'):tr('仅引用选中的文字'),()=>this.point());
    pick.onmousedown=e=>e.preventDefault();
    const cancel=button(bar,tr('取消'),'',async()=>{
      if (this.saving) return;
      if (doc.draft && !await confirmAction(v.app,tr('放弃这份草稿？'),tr('原笔记保持不变。'),tr('放弃草稿'))) return;
      await doc.discard();
      await this.load();
    },'ns-quiet');
    const commit=button(bar,tr('保存'),'',()=>this.save(),'ns-primary');
    const paper=div(body,'ns-space-paper');
    const input=this.field=noteField(v,paper,'ns-space-source',text,this.item.key);
    const tools=noteTools(v,body,input,this.item.key,async()=>{
      if (this.saving || this.field!==input) return;
      const text=input.value;
      await doc.update(text);
      if (this.disposed || this.field!==input || input.value!==text) return;
      this.field=null;
      await this.preview(++this.sequence,0,text);
    });
    body.insertBefore(tools,paper);
    this.body.replaceChildren(...body.childNodes);
    input.liveView?.requestMeasure();
    input.spellcheck=false;
    (input.liveView?.contentDOM || input).setAttribute('aria-label',tr('编辑 · ')+this.item.key);
    this.controls=[cancel,commit];
    if (input.liveView) cancel.hidden=!doc.draft;
    if (input.liveView && !v.chapters().some(c=>v.vaultRelOf(c.rel_path)===this.item.key)) {
      tool(bar,'trash-2',tr('删除笔记文件'),()=>trashNote(v,doc.file),'ns-trash-note');
    }
    const scheduleSave=()=>{
      clearTimeout(this.saveTimer);
      if (input.liveView && !input.liveView.composing) {
        this.saveTimer=setTimeout(()=>{
          if (!this.disposed && this.field===input && doc.draft && !doc.conflict && !v.review.busy) this.save(true).catch(notify);
        },1600);
      }
    };
    if (doc.draft) scheduleSave();
    let pending;
    input.addEventListener('input',()=>{
      if (status.textContent!==tr('保留草稿中…')) status.textContent=tr('保留草稿中…');
      const value=input.value;
      if (input.liveView) cancel.hidden=value===doc.text;
      scheduleSave();
      const saving=doc.update(value,false,true);
      if (saving===pending) return;
      pending=saving;
      saving.then(()=>{
        if (this.field!==input || this.saving || v.plugin.store.deferred) return;
        status.textContent=doc.conflict?tr('原文已变化'):doc.draft?tr('草稿已保留'):tr('编辑 Markdown');
      }).catch(()=>{if (this.field===input) status.textContent=tr('草稿未落盘，请保存');});
    });
    if (this.pending) this.reveal(this.pending);
  }
  point(edit=false) {
    this.doc.assertCurrent();
    const d=this.v.editorDocument(this.doc.file);
    const value=this.field?.value ?? this.doc.draft?.text ?? this.doc.text;
    let start=this.field?.selectionStart,end=this.field?.selectionEnd;
    let text;
    if (this.field) text=value.slice(start,end);
    else {
      const selection=this.v.doc.getSelection();
      if (!selection?.rangeCount || !this.content?.contains(selection.getRangeAt(0).commonAncestorContainer) ||
          !(text=selection.toString().trim())) throw Error(tr('请先在这份笔记里选中文字'));
      start=value.indexOf(text);
      if (d && (start<0 || value.indexOf(text,start+1)!==-1)) {
        throw Error(tr('原文有重复或包含排版标记，请点击铅笔，在编辑区准确指定选段'));
      }
      end=start+text.length;
    }
    if (!d) {
      if (!text.trim()) throw Error(tr('请选择要引用的文字。本书以外的笔记只支持引用选区。'));
      const a=this.v.assistant;
      if (a.busy || a.changing) throw Error(tr('请等本轮结束，再引用选区'));
      return a.ask(excerpt(text,tr('笔记摘录')));
    }
    if (this.doc.draft) throw Error(tr('请先保存笔记，再指定选区'));
    return this.v.assistant.pin(targetAt(this.v.activeProjectId,d,value,
      textPosition(value,start),textPosition(value,end)),edit);
  }
  async save(automatic=false) {
    if (this.saving || !this.field) return;
    clearTimeout(this.saveTimer);
    const {field,doc,controls,status}=this;
    this.saving=true;
    if (!automatic) field.readOnly=true;
    controls.forEach(b=>b.disabled=true);
    status.textContent=tr('正在保存…');
    try {
      await this.v.plugin.store?.flush().catch(notify);
      doc.assertCurrent();
      if (doc.conflict || await this.v.app.vault.read(doc.file)!==doc.original) {
        if (automatic) status.textContent=tr('原文已变化');
        else await this.merge(field.value);
        return;
      }
      const result=await doc.save(field.value);
      if (result?.draftCleanupError) notify(tr('已写入原文件，未能同步草稿状态。')+result.draftCleanupError);
      if (!this.disposed) {
        this.saving=false;
        if (field.liveView) {
          status.textContent=doc.draft?tr('草稿已保留'):tr('已保存');
          controls[0].hidden=!doc.draft;
        }
        else await this.load();
      }
    } catch (e) { status.textContent=tr('保存失败，草稿已保留');throw e; }
    finally {
      this.saving=false;
      if (!automatic) field.readOnly=false;
      controls.forEach(b=>b.disabled=false);
    }
  }
  async merge(value) {
    this.status.textContent=tr('原文已变化');
    const latest=new NoteDocument(this.v,this.item.key);
    await latest.read();
    const merged=await dialog(this.v.app,tr('笔记在其他位置发生了变化'),(body,close)=>{
      div(body,'ns-detail',tr('请对照最新文件编辑下方草稿。更新草稿后，仍需点击保存才会写入原文件。'));
      div(body,'ns-kicker',tr('文件当前内容'));
      const disk=el(body,'textarea','ns-acp-input ns-note-compare');
      disk.readOnly=true;disk.value=latest.text;
      div(body,'ns-kicker',tr('你的草稿'));
      const draft=el(body,'textarea','ns-acp-input ns-note-compare');
      draft.value=value;
      actions(body,close,tr('更新草稿'),()=>close({value:draft.value}));
    });
    if (!merged || this.disposed) return;
    latest.assertCurrent();
    this.doc=latest;
    await latest.update(merged.value,true);
    this.saving=false;
    this.edit(merged.value);
  }
  changed() {
    if (this.disposed || this.saving) return;
    if (this.field && (this.doc.draft || this.field.value!==this.doc.text)) {
      this.status.textContent=tr('原文已变化');
      return;
    }
    this.load(!!this.field).catch(notify);
  }
}
module.exports = { WritingNote };
