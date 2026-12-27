'use strict';
const { tr } = require('./i18n');
const { div, el, field, select, dialog, button, actions } = require('./ui');
const { types, definitions, knownType } = require('./layout');
const { libraryDocs, libraryTitle, sourceFolders, DOC_LABELS } = require('./materials');
const { librarySource } = require('../../bridge/catalog');

function sourceForm(parent, documents, widget, temporary) {
  const source = widget?.source || {};
  const box = div(parent, 'ns-source-options');
  const row = div(box, 'ns-row ns-wrap');
  div(row, 'ns-line-title', tr('资料范围'));
  div(row, 'ns-space');
  if (temporary?.query?.trim() || temporary?.type) {
    button(row, tr('填入当前筛选'), '', () => {
      if (temporary.query?.trim()) query.value = temporary.query.trim();
      if (temporary.type) kind.value = temporary.type;
      preview();
    }, 'ns-quiet');
  }
  button(row, tr('重置'), '', () => {
    folder.value = kind.value = query.value = '';
    preview();
  }, 'ns-quiet');
  if (widget?.sourceError) div(box, 'ns-detail', tr('旧范围无效。请重新选择范围后保存。'));
  const paths = sourceFolders(documents);
  const options = paths.map(path => [path, path === '.' ? tr('仅根目录') : path]);
  if (source.folder && !paths.includes(source.folder)) options.push([source.folder,source.folder + tr('（暂无资料）')]);
  const choices = div(box, 'ns-source-choices');
  const directory = el(choices, 'label');
  el(directory,'span','ns-detail',tr('目录 · 含子目录'));
  const folder = select(directory, tr('资料目录（包含子目录）'), [['',tr('全部目录')],...options], source.folder || '', preview);
  const category = el(choices, 'label');
  el(category,'span','ns-detail',tr('类型'));
  const kind = select(category, tr('资料类型'), [['',tr('全部类型')],...Object.entries(DOC_LABELS)], source.doc_type || '', preview);
  const query = field(box, tr('标题或路径包含（可选）'), source.query || '');
  query.maxLength = 160;
  query.addEventListener('input', preview);
  const result = div(box, 'ns-detail ns-source-result');
  result.setAttribute('role','status');
  function read() {
    return librarySource({ ...(folder.value && { folder:folder.value }),
      ...(kind.value && { doc_type:kind.value }), ...(query.value.trim() && { query:query.value.trim() }) });
  }
  function preview() {
    try {
      const docs = libraryDocs(documents,read());
      const examples = docs.slice(0,2).map(d => libraryTitle(d)).join('、');
      result.textContent = docs.length ? tr('匹配 ') + docs.length + tr(' 份 · ') + examples + (docs.length>2?tr(' 等'):'') :
        tr('暂无匹配资料。后续添加的文件也会自动收录。');
    } catch (err) { result.textContent = err.message; }
  }
  preview();
  return { box, read };
}

function editWidget(v, w = null, temporary = null, preset = null) {
  const initialProject = v.activeProjectId;
  const initialEpoch = v.epoch;
  const guard = () => {
    if (v.closed || v.loading || v.activeProjectId !== initialProject || initialEpoch !== v.epoch) throw Error(tr('作品已切换，请重新打开组件'));
    if (w) {
      const current = definitions(v.activeProject(),v.layout()).find(item => item.name === w.name);
      if (!current || current.type !== w.type || JSON.stringify(current.source) !== JSON.stringify(w.source) ||
          current.sourceError !== w.sourceError) throw Error(tr('组件已变化，请重新打开后编辑'));
    }
  };
  return dialog(v.app, w?.global ? tr('作品相关 · 本书范围') : w ? tr('编辑组件') : tr('添加组件'), (body, close) => {
    const form = div(body, 'ns-form');
    if (w?.global) {
      div(form,'ns-detail',tr('每部作品自带此组件。这里的筛选和笔记只属于《')+v.activeProject().name+'》。');
      const filters=sourceForm(form,v.documents,w,temporary);
      actions(body,close,tr('保存修改'),async()=>{
        guard();
        const source=filters.read();
        if (!w.sourceError && JSON.stringify(w.source || {})===JSON.stringify(source)) return close(true);
        await v.review.layout('update',{name:w.name,source},null,true);
        close(true);
      });
      return;
    }
    div(form, 'ns-line-title', tr('组件名称'));
    const title = field(form, tr('例如 · 人物动机'), w?.name || preset?.name || '');
    title.maxLength = 32;
    title.setAttribute('aria-label',tr('组件名称'));
    div(form, 'ns-line-title', tr('内容'));
    const describe = value => {
      filters.box.hidden = value !== 'library';
      help.textContent = value === 'library' ? tr('所选范围随卡片保存，自动纳入新增资料。原有笔记仍可在「笔记」页编辑。') :
        tr('组件只对当前作品生效。笔记与关键词会保存在本地。');
    };
    const type = select(form, tr('组件内容'), Object.entries(types).map(([k, t]) => [k, tr(t[0])]),
      knownType(w?.type) ? w.type : knownType(preset?.type) ? preset.type : 'notes', describe);
    const help = div(form, 'ns-detail');
    const filters = sourceForm(form, v.documents, w, temporary);
    const options = () => type.value === 'library' ? { source:filters.read() } : {};
    describe(type.value);
    if (!w) {
      div(form, 'ns-line-title', tr('让 AI 设计（可选）'));
      const idea = el(form, 'textarea', 'ns-acp-input');
      idea.rows = 2;
      idea.placeholder = tr('描述你想在工作台上看到什么，例如「追踪每个角色的谎言与矛盾」');
      idea.setAttribute('aria-label', tr('组件需求描述'));
      // One click hands the idea to the writing assistant: the agent designs it and calls studio_component_add.
      const askAgent = async () => {
        const desc = idea.value.trim(), name = title.value.trim();
        if (!desc && !name) throw Error(tr('请先写下组件名称或需求描述'));
        guard();
        if (v.assistant.busy || v.assistant.changing) throw Error(tr('请先完成当前助手请求'));
        const config = options();
        close(true);
        const existing = definitions(v.activeProject(), v.layout()).map(x => '「' + x.name + '」').join('、');
        v.assistant.open();
        await v.assistant.send(tr('请在工作台为本书设计并添加一个自定义组件。') +
          (name ? tr('组件名称：「') + name + '」。' : tr('组件名称由你拟定（不超过 32 字，不要与已有组件重名）。')) +
          (desc ? tr('需求描述：') + desc + '。' : '') +
          (type.value !== 'notes' ? tr('优先使用类型 ') + type.value + '。' : '') +
          (config.source && Object.keys(config.source).length ? tr('资料范围使用 source=') + JSON.stringify(config.source) + '。' : '') +
          tr('已有组件：') + existing + '。' +
          tr('请提交一个组件提案，笔记可附初始内容，关键词组件可附追踪词。'));
      };
      const ok = actions(body, close, v.writer?.active ? tr('添加并打开') : tr('添加到工作台'), async () => {
        guard();
        const name = title.value.trim();
        await v.review.layout('add', { name, type:type.value, ...options() }, null, true);
        close({created:true,name});
      });
      const row = ok.parentNode;
      const ai = button(row, tr('让 AI 设计'), 'bot', askAgent, 'ns-primary');
      row.insertBefore(ai, ok);
    } else {
      actions(body, close, tr('保存修改'), async () => {
        guard();
        const name = title.value.trim();
        await v.review.layout('update', { name:w.name, new_name:name, type:type.value, ...options() }, null, true);
        close(true);
      });
    }
    title.focus();
  }, 'ns-widget-dialog');
}

module.exports = { editWidget };
