'use strict';
const { tr } = require('./i18n');
const { div, el, span, icon, dialog, button } = require('./ui');
const { chapterName, count } = require('./core');
const { widgetType, actionLabels } = require('./layout');
const { wantsComponent } = require('./assistant-context');
const { libraryDocs, sourceLabel } = require('./materials');

function renderProposal(node, message, proposal, docs) {
  const { action, args } = proposal;
  node.replaceChildren();
  node.classList.add('ns-proposal');
  const head = div(node,'ns-proposal-head');
  icon(head, 'blocks');
  span(head,'ns-grow',tr(actionLabels[action]) + ' · ' + args.name);
  span(head,'ns-proposal-state',message.applied ? tr('已接受') : tr('待审阅'));
  const rows = [];
  if (args.new_name) rows.push(tr('新名称 · ') + args.new_name);
  if (args.type) rows.push(widgetType(args.type)[0]);
  if (args.source || (args.type === 'library' && (action === 'add' || !message.target?.stored))) {
    const source = args.source ?? message.target?.widget?.source;
    rows.push(sourceLabel(source) + ' · ' + libraryDocs(docs,source).length + tr(' 份'));
  }
  if (args.text) rows.push((args.type==='motif'?tr('关键词'):tr('初始笔记')) + ' · ' + args.text.slice(0,90) + (args.text.length>90?'…':''));
  if (action === 'move') rows.push(tr('位置 · ') + args.x + ', ' + args.y);
  if (action === 'resize') rows.push(tr('尺寸 · ') + args.width + ' × ' + args.height);
  if (action === 'collapse') rows.push(args.value?tr('收起卡片'):tr('展开卡片'));
  if (action === 'toggle') rows.push(args.value?tr('显示卡片'):tr('停用卡片'));
  for (const text of rows) div(node,'ns-proposal-row',text);
  const details = el(node,'details','ns-proposal-raw');
  el(details,'summary','',tr('查看原始回复'));
  el(details,'pre','ns-fold-detail',message.text);
}

function excerpt(parent, label, value) {
  if (!value) return;
  const block = el(parent,'details','ns-context-excerpt');
  el(block,'summary','',label + ' · ' + count(Array.from(value).length) + tr(' 字'));
  div(block,'ns-ref-body',value);
}
function showContext(a) {
  const ctx = a.turn || a.context();
  const t = ctx.target;
  return dialog(a.v.app,tr('本轮上下文'),(body,close) => {
    const command = a.draft.trim().match(/^\/([^\s]+)/)?.[1];
    const native = a.turn ? a.turn.command : command && (a.channel.commands || []).some(c=>c.name?.replace(/^\//,'')===command);
    if (native) {
      div(body,'ns-detail',tr('将单独发送助手原生命令，本轮不附加工作室上下文。'));
      button(div(body,'ns-actions'),tr('知道了'),'',()=>close(true),'ns-primary');
      return;
    }
    const summary = div(body,'ns-context-summary');
    div(summary,'ns-line-title',[
      ctx.project ? '《' + ctx.project.name + '》' : tr('作品库'),
      ctx.chapter && chapterName(ctx.chapter),
      ctx.at != null && tr('截至第 ') + ctx.at + tr(' 章'),
    ].filter(Boolean).join(' · '));
    div(summary,'ns-detail',ctx.readOnly ? tr('本轮 Studio Bridge 只读。') :
      (a.turn ? ctx.design : wantsComponent(ctx,a.draft)) ? tr('仅允许提议新增一张卡片。') :
      t ? tr('工作室只接受针对指定目标的修改提案。') : tr('工作室中的修改需要你逐次审阅。'));
    if (t) {
      div(body,'ns-kicker',tr('指定目标'));
      div(body,'ns-line-title',t.label);
      if (t.widget?.type === 'library') {
        div(body,'ns-detail',t.widget.sourceError || sourceLabel(t.widget.source) + ' · ' + (ctx.library?.count ?? 0) + tr(' 份资料'));
        if (ctx.library?.folders?.length) excerpt(body,tr('目录摘要'),ctx.library.folders.map(f=>(f.folder||tr('根目录'))+' · '+f.count+tr(' 份')).join('\n'));
      }
      if (t.path) div(body,'ns-detail',t.path);
      excerpt(body,tr('前文'),t.before);
      excerpt(body,tr('指定内容'),t.text);
      excerpt(body,tr('后文'),t.after);
    }
    if (ctx.refs?.length || ctx.carry) div(body,'ns-kicker',tr('引用与接续'));
    for (const ref of ctx.refs || []) excerpt(body,ref.label,ref.text);
    excerpt(body,tr('接续的对话'),ctx.carry);
    const files = a.turn?.files || a.files;
    if (files.length) div(body,'ns-kicker',tr('附件'));
    for (const {file,image} of files) {
      div(body,'ns-context-file',file.name + ' · ' + (image?tr('图片'):/\.(txt|md)$/i.test(file.name)?tr('文本内容'):tr('库内副本路径')));
    }
    div(body,'ns-detail ns-context-hint',tr('这里列出工作室本轮附加的内容。原会话历史及助手随后调用工具读取的资料另计。'));
    button(div(body,'ns-actions'),tr('返回对话'),'',()=>close(true),'ns-primary');
  },'ns-context-dialog');
}
module.exports = { renderProposal, showContext };
