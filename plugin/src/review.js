'use strict';
const { tr, componentLabel,lineLabel } = require('./i18n');
const { el, div, span, button, actions, dialog, empty, notify } = require('./ui');
const { count, bodyText } = require('./core');
const { digest, difference, validateFile, validateNote, checkedContent, editorMatches, Journal } = require('./edits');
const { changeLayout, definitions, widgetType, actionLabels } = require('./layout');
const { isLibraryDoc, widgetDocuments, sourceLabel } = require('./materials');
const { layoutChanges, restoreLayout } = require('./layout-history');
const { placeContent } = require('./placement');
const { lanes } = require('./writing-layout');
const { noteDraftId } = require('./writing-files');

function reviewContext(edit) {
  const {before,offset,removed}=edit;
  const end=offset+removed.length;
  const left=before.slice(Math.max(0,offset-135),offset).split(/\r?\n/).at(-1);
  const right=before.slice(end,end+135).split(/\r?\n/)[0];
  const lead=Array.from(left), tail=Array.from(right);
  return {left:lead.length>64?'…'+lead.slice(-64).join(''):left,
    right:tail.length>64?tail.slice(0,64).join('')+'…':right};
}

function losesEvidence(edit,records) {
  if (!Array.isArray(records) || !records.length) return false;
  const before=bodyText(edit.before),after=bodyText(edit.after);
  return records.some(row=>{
    const quote=typeof row?.quote==='string'?row.quote.trim().replace(/\r\n/g,'\n'):'';
    return quote && before.includes(quote) && !after.includes(quote);
  });
}

function renderDiff(parent, edit) {
  const { removed, inserted } = edit;
  const {left,right}=reviewContext(edit);
  div(parent, 'ns-diff-stat', lineLabel(edit.line) + '　− ' + count(Array.from(removed).length) + tr(' 字　＋ ') + count(Array.from(inserted).length) + tr(' 字'));
  for (const [label, text, kind] of [[tr('原文'), removed, 'remove'], [tr('修改后'), inserted, 'insert']]) {
    div(parent, 'ns-kicker', label);
    const section = div(parent, 'ns-diff ' + kind);
    span(section, '', left);
    const change=span(section, 'ns-diff-change', text || (kind === 'remove' ? tr('（插入位置）') : tr('（删除）')));
    span(section, '', right);
    const top=change.offsetTop-section.offsetTop;
    if (top>section.clientHeight*.6) section.scrollTop=top-section.clientHeight*.25;
  }
}

function layoutSide(area, label, widget, docs) {
  const box = div(area, 'ns-layout-entry' + (!widget || widget.enabled ? '' : ' is-off'));
  div(box,'ns-kicker',label);
  if (!widget) { div(box,'ns-detail',tr('无此组件')); return; }
  div(box, 'ns-line-title', componentLabel(widget) + ' · ' + widgetType(widget.type)[0]);
  const pos = widget.position, size = widget.size;
  div(box, 'ns-detail', [widget.enabled ? (widget.collapsed ? tr('收起') : tr('显示')) : tr('停用'),
    pos ? '(' + pos.x + ', ' + pos.y + ')' : tr('自动排列'),
    size ? size.width + ' × ' + size.height : tr('自适应')].join(' · '));
  if (widget.type === 'library') {
    div(box, 'ns-source-result', widget.sourceError || (sourceLabel(widget.source) +
      ' · ' + widgetDocuments(docs,widget).length + tr(' 份')));
  }
}

function renderLayoutDiff(parent, project, edit, docs) {
  const old = JSON.parse(edit.before), next = JSON.parse(edit.after);
  const delta = layoutChanges(old,next);
  if (!delta) {
    renderDiff(parent, difference(JSON.stringify(old,null,2), JSON.stringify(next,null,2)));
    return;
  }
  const byName = layout => new Map(definitions(project,layout).map(w=>[w.name,w]));
  const a = byName(old), b = byName(next);
  const names = delta.changes.map(c=>c.name);
  const removed = names.filter(name=>a.has(name) && !b.has(name));
  const added = names.filter(name=>!a.has(name) && b.has(name));
  const renamed = removed.length === 1 && added.length === 1 && names.length === 2;
  for (const {name,keys} of delta.changes) {
    if (renamed && name === added[0]) continue;
    const to = renamed ? added[0] : name;
    if (keys.some(k=>k !== 'notes' && k !== 'queries')) {
      const area = div(parent, 'ns-layout-preview');
      layoutSide(area,tr('当前'),a.get(name),docs);
      layoutSide(area,tr('修改后'),b.get(to),docs);
    }
    for (const key of ['notes','queries']) {
      const before = old[key]?.[name] || '', after = next[key]?.[to] || '';
      const label = key === 'notes' ? tr('笔记') : tr('追踪词');
      if (before === after) {
        if (before && keys.includes('custom')) div(parent,'ns-detail',tr('保留原有') + label + ' · ' + count(Array.from(before).length) + tr(' 字'));
        continue;
      }
      div(parent,'ns-line-title',to + ' · ' + label);
      renderDiff(parent,difference(before,after));
    }
  }
}

function cleanupDetails(parent,v,layout,name) {
  const card=definitions(v.activeProject(),layout).find(w=>w.name===name);
  const space=v.writer?.space?.state || v.settings.writingSpaces?.[v.activeProjectId];
  const hasCard=state=>state?.items?.find(i=>i.kind==='widget' && i.key===name);
  const item=hasCard(space);
  const groups=(space?.groups || []).filter(g=>hasCard(g.layout)).map(g=>g.name);
  const info=div(parent,'ns-cleanup');
  div(info,'ns-cleanup-name',name);
  div(info,'ns-detail',[tr('工作台'),widgetType(card?.type)[0],card?.enabled ? tr('显示') : tr('停用')].join(' · '));
  if (item) div(info,'ns-detail',tr('沉浸写作')+' · '+tr(lanes[item.lane]));
  if (groups.length) div(info,'ns-detail',tr('涉及的布局组合')+' · '+groups.join('、'));
  if (hasCard(space?.previous)) div(info,'ns-detail',tr('也会从上一次布局移除'));
  const text=layout.notes?.[name] || layout.queries?.[name];
  const label=layout.notes?.[name]?tr('卡片笔记'):tr('追踪词');
  div(info,'ns-cleanup-scope',tr('删除这张卡片及其布局记录。正文和资料文件保留。'));
  if (text) {
    div(info,'ns-kicker',tr('一起清理的内容')+' · '+label+' · '+count(Array.from(text).length)+tr(' 字'));
    div(info,'ns-cleanup-text',text);
  } else div(info,'ns-detail',tr('这张卡片没有手写内容。'));
  div(info,'ns-detail',tr('删除后可在修改记录中恢复卡片及内容。'));
}

class Review {
  constructor(view) { this.view = view; }

  cancel() { this.modal?.close(); }
  get busy() { return !!this.lock; }

  // Hold a single review across the complete transaction, including rollback.
  async propose({ kind, target, edit, origin, signal, undoOf, file, doc, trusted = false, compose, preview, redirect, cleanup, clearNote, automatic=false }) {
    if (this.busy) throw Error(tr('已有待审修改，请先完成当前审阅'));
    if (edit.before === edit.after) throw Error(tr('没有变化'));
    const v = this.view, p = v.activeProject(), app = v.app;
    const epoch = v.epoch;
    const journal = new Journal(v.settings, p.id);
    const check = () => {
      if (signal?.aborted || v.closed || v.activeProjectId !== p.id || epoch !== v.epoch) throw Error(tr('会话或作品已变化，操作取消'));
      if (file && !(kind==='note' && trusted) && v.settings.writingDrafts?.[noteDraftId(p.id,file.path)]) {
        throw Error(tr('写作空间中还有这份文稿的草稿，请先保存或放弃草稿'));
      }
      if (kind === 'note') {
        validateNote(v,target,file);
        if (v.writer?.imm?.file === file) throw Error(tr('这篇笔记已在正文编辑器中打开，请直接编辑正文'));
      } else if (file && (v.fileFor(doc) !== file || file.path !== v.vaultRelOf(target))) throw Error(tr('文件已移动，请重新读取'));
      if (kind === 'material' && (!file || !v.documents.some(d => d.rel_path === target &&
        d.doc_type === doc.doc_type && isLibraryDoc(d)))) throw Error(tr('资料已移出本书或分类已变化'));
    };
    check();
    this.lock = true;
    try {
      const title = clearNote ? tr('删除笔记') : cleanup ? tr('清理工作台卡片') : kind === 'note' ? tr('审阅笔记修改') : kind === 'material' ? tr('审阅资料修改') : file ? tr('审阅正文修改') : tr('审阅工作台修改');
      const approved = trusted || automatic || await dialog(app, undoOf ? tr('还原快照') : title, (body, close, modal) => {
        this.modal = modal;
        div(body, 'ns-review-source', '《' + p.name + '》　' + (cleanup ? '' : target + '　·　') + origin);
        const content = div(body, 'ns-review-content');
        if (clearNote) {
          const before=JSON.parse(edit.before);
          const card=definitions(p,before).find(w=>w.name===clearNote);
          const canRemove=card && !card.builtin && card.type==='notes';
          div(content,'ns-cleanup-name',clearNote);
          div(content,'ns-cleanup-scope',canRemove
            ?tr('清空笔记会保留卡片。删除整张卡片会同时移除布局中的面板。两种操作都可在修改记录中撤销。')
            :tr('只清空这张卡片的笔记，保留卡片和资料文件。可在修改记录中撤销。'));
          div(content,'ns-cleanup-text',before.notes[clearNote]);
          const remove=canRemove?{label:tr('删除卡片及内容'),glyph:'trash-2',run:()=>close({remove:true})}:null;
          const clear=actions(body,close,tr('清空笔记'),()=>close(true),tr('保留笔记'),remove);
          clear.classList.add('ns-delete-card');
          return;
        }
        if (cleanup) {
          cleanupDetails(content,v,JSON.parse(edit.before),cleanup);
          const space=v.writer?.space;
          const item=space?.state.items.find(i=>i.kind==='widget' && i.key===cleanup);
          const hide=item?{label:tr('仅关闭写作面板'),glyph:'panel-right-close',run:()=>close({hide:true})}:null;
          const remove=actions(body,close,tr('删除卡片及内容'),()=>close(true),tr('保留卡片'),hide);
          remove.classList?.add('ns-delete-card');
          signal?.addEventListener('abort',()=>close(false),{once:true});
          return;
        }
        const facts=kind==='text' && file ? app.metadataCache?.getFileCache?.(file)?.frontmatter?.novel_memory : null;
        const draw = () => {
          content.replaceChildren();
          if (preview || file) renderDiff(content, preview || edit); else renderLayoutDiff(content, p, edit, v.documents);
          if (losesEvidence(edit,facts)) {
            div(content,'ns-review-warning',tr('改后正文将不再包含一条或多条记忆引文。请核对本章的 novel_memory。'));
          }
        };
        draw();
        let field;
        if (compose) {
          div(body, 'ns-kicker', tr('提交前可继续修改'));
          field = el(body, 'textarea', 'ns-acp-input ns-revise');
          field.value = compose.text;
          field.setAttribute('aria-label', tr('修改建议'));
          field.rows = 4;
        }
        div(body, 'ns-detail', tr('接受后创建本地快照。若原内容有变化，此操作将取消。'));
        const other=redirect && !undoOf ? {label:tr('选择其他位置'),glyph:'map-pin',run:()=>{
          const text=field ? field.value : redirect;
          if (!text.trim()) throw Error(tr('请输入要放置的文字'));
          close({text});
        }} : null;
        const accept = actions(body, close, undoOf ? tr('确认还原') : tr('接受修改'), () => close(true), tr('拒绝'),other);
        if (field) field.oninput = () => {
          try {
            const next = compose.build(field.value);
            edit = next.edit; preview = next.preview;
            draw(); accept.disabled = false;
          } catch (e) { content.textContent = e.message; accept.disabled = true; }
        };
        signal?.addEventListener('abort', () => close(false), { once: true });
      }, 'ns-review');
      this.modal = null;
      if (!approved) return cleanup ? {status:'rejected',target:cleanup,cleanup:true} : {status:'rejected'};
      if (approved.remove && clearNote) {
        check();
        if (JSON.stringify(v.layout())!==edit.before) throw Error(tr('布局或笔记已变化，请重新预览'));
        edit={before:edit.before,after:JSON.stringify(changeLayout(p,v.layout(),'remove',{name:clearNote}))};
        target=tr('清理工作台卡片')+' · '+clearNote;
        cleanup=clearNote;
      }
      if (approved.hide) {
        check();
        const space=v.writer?.space;
        const item=space?.state.items.find(i=>i.kind==='widget' && i.key===cleanup);
        if (!item) throw Error(tr('布局或笔记已变化，请重新预览'));
        await space.remove(item);
        return {status:'closed',target:cleanup,cleanup:true};
      }
      if (approved.text) {
        this.lock=false;
        return await placeContent(v,approved.text,{signal,origin,reviewed:true}) || {status:'rejected'};
      }
      check();
      const entry = await journal.prepare(kind, target, edit, origin, undoOf);
      try {
        check();
        if (file) {
          if (kind !== 'note') validateFile(v.vaultBase(), p, doc, file);
          await app.vault.process(file, current => checkedContent(app, file, edit, current, check));
        } else {
          await v.plugin.store.commitLayout(p.id,edit,check);
        }
      } catch (error) {
        if (!error.keepPending) await entry.discard();
        throw error;
      }
      try { await entry.commit(); }
      catch (e) { notify(tr('修改已生效，快照仍在待核验列表。') + e.message); }
      if (file) {
        if (doc) {
          v.plugin.queueIndex(p.id);
          v.updateCount(doc, edit.after);
        }
        v.writer?.space?.fileChanged(file);
      } else {
        v.render();
      }
      if (!trusted) notify(cleanup ? tr('已清理工作台卡片')+' · '+cleanup : undoOf ? tr('已还原，可在修改记录中查看') : tr('已接受修改，已保存快照'));
      return { status: 'applied', revision: entry.id, target, version: digest(edit.after),
        ...(cleanup ? {cleanup:true} : {}), ...(automatic ? {automatic:true} : {}) };
    } finally { this.lock = false; this.modal = null; }
  }

  async layout(action, args, signal, trusted = false, source = 'Studio Bridge', automatic=false) {
    const v = this.view, before = v.layout();
    const space=v.writer?.space;
    const after = changeLayout(v.activeProject(), before, action, args);
    const result=await this.propose({ kind: 'layout', target: (tr(actionLabels[action]) || tr('修改')) + ' · ' + (args.name || tr('工作台')),
      edit: { before: JSON.stringify(before), after: JSON.stringify(after) }, signal, trusted,
      automatic:automatic && action!=='remove',cleanup:action==='remove' ? args.name : null,origin: trusted ? tr('本地操作') : source });
    if (action==='add' && !trusted && result.status==='applied' && space && space===v.writer.space) {
      try { space.open({kind:'widget',key:args.name},'right'); }
      catch (error) { notify(tr('组件已保存，无法自动打开。')+error.message); }
    }
    return result;
  }

  async history() {
    const v = this.view, p = v.activeProject();
    if (!p) throw Error(tr('请先选择作品'));
    const journal = new Journal(v.settings, p.id);
    const epoch = v.epoch;
    const active = () => v.activeProjectId === p.id && !v.closed && v.epoch === epoch;
    const first = await journal.page();
    if (!active()) return;
    const id = await dialog(v.app, tr('修改记录 · ') + p.name, (body, close) => {
      const list = div(body,'ns-history-list');
      const status = div(body,'ns-detail ns-history-status');
      let skipped = 0, cursor;
      const more = button(body,tr('查看更早的记录'),'chevron-down',async () => {
        if (!cursor || more.disabled) return;
        more.disabled = true;
        try {
          const next = await journal.page({before:cursor});
          if (!active()) return close(null);
          append(next);
        } finally { more.disabled = false; }
      },'ns-quiet ns-history-more');
      function append(page) {
        for (const row of page.entries) {
          const line = div(list,'ns-line');
          const text = div(line,'ns-grow');
          div(text,'ns-line-title',row.target);
          div(text,'ns-detail',new Date(row.time).toLocaleString('zh-CN') + ' · ' + row.origin +
            (row.pending ? tr(' · 待核验') : ''));
          button(line,row.undoOf ? tr('恢复') : tr('撤销'),'undo-2',()=>close(row.id),'ns-quiet');
        }
        skipped += page.skipped.length;
        status.textContent = skipped ? tr('有 ') + skipped + tr(' 条记录无法读取，已跳过并保留原文件。') : '';
        cursor = page.next;
        more.hidden = !cursor;
      }
      append(first);
      if (!first.entries.length && !skipped && !cursor) empty(body,'history',tr('还没有快照'),tr('接受的改稿和组件变更会保存在这里。'));
    });
    if (!id || !active()) return;
    return this.restore(await journal.read(id),p);
  }
  async undo(id) {
    const v = this.view, p = v.activeProject();
    if (!p) throw Error(tr('请先选择作品'));
    const entry = await new Journal(v.settings,p.id).read(id);
    return this.restore(entry,p);
  }
  async restore(entry, p) {
    const v = this.view;
    if (entry.projectId !== p.id || v.activeProjectId !== p.id || v.closed) throw Error(tr('作品已切换'));
    if (!['material','text','layout','note'].includes(entry.kind)) throw Error(tr('未知快照类型'));
    const note = entry.kind === 'note' ? v.app.vault.getAbstractFileByPath(entry.target) : null;
    if (entry.kind === 'note') validateNote(v,entry.target,note);
    const doc = note ? v.editorDocument(note) : entry.kind === 'material' ? v.documents.find(d => d.rel_path === entry.target && isLibraryDoc(d)) :
      entry.kind === 'text' ? v.chapters().find(d => d.rel_path === entry.target) : null;
    if (entry.kind !== 'layout' && !doc && !note) throw Error(tr('找不到原文件'));
    const file = note || (doc ? v.fileFor(doc) : null);
    if (doc && !file) throw Error(tr('请检查文件路径'));
    if (file && !note) validateFile(v.vaultBase(), p, doc, file);
    const current = file ? await v.app.vault.read(file) : JSON.stringify(v.layout());
    if (v.activeProjectId !== p.id || v.closed) throw Error(tr('作品已切换'));
    let restored = entry.before;
    if (file) {
      if (digest(current) !== entry.afterHash) throw Error(tr('此版本之后已有改动，为避免覆盖，未执行还原'));
      editorMatches(v.app, file, current);
    } else {
      restored = restoreLayout(entry,current);
      const count = layout=>definitions(p,layout).filter(w=>!w.global).length;
      if (count(JSON.parse(restored)) > Math.max(32,count(v.layout()))) throw Error(tr('恢复后普通组件将超过 32 个，请先移除不需要的组件'));
    }
    return this.propose({ kind: entry.kind, target: entry.target, file, doc, edit: difference(current, restored),
      undoOf: entry.id, origin: tr('撤销 · ') + entry.origin });
  }
}
module.exports = { Review, reviewContext, losesEvidence };
