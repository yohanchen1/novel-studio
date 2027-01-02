'use strict';
const { tr } = require('./i18n');
const { layoutMenu } = require('./writing-layout-menu');
const { pointReading } = require('./assistant-context');
const { el, div, span, icon, button, tool, select, check, act, notify } = require('./ui');
const { renameBook } = require('./book-title');
const { createChapter, renameChapter } = require('./chapters');
const { chapterName } = require('./core');

const commands = [
  ['undo-2', 'undo', '撤销'], ['redo-2', 'redo', '重做'], null,
  ['bold', 'toggle-bold', '粗体'], ['italic', 'toggle-italics', '斜体'], ['strikethrough', 'toggle-strikethrough', '删除线'],
  ['highlighter', 'toggle-highlight', '高亮'], ['code', 'toggle-code', '行内代码'], null,
  ['heading-1', 'set-heading-1', '标题 1'], ['heading-2', 'set-heading-2', '标题 2'], ['heading-3', 'set-heading-3', '标题 3'],
  ['quote', 'toggle-blockquote', '引用'], ['list', 'toggle-bullet-list', '列表'], ['list-ordered', 'toggle-numbered-list', '编号列表'],
  ['link', 'insert-link', '插入链接'], ['minus', 'insert-horizontal-rule', '分隔线'], null,
  ['search', 'open-search', '查找'], ['replace', 'open-search-replace', '查找与替换'],
];

function toolbar(writer, root) {
  const bar = div(root, 'ns-ni-toolbar');
  for (const item of commands) {
    if (!item) { span(bar, 'ns-divider'); continue; }
    const [glyph, id, label] = item;
    const b = tool(bar, glyph, tr(label), () => {
      const editor = writer.editor;
      editor.focus();
      if (id === 'undo' || id === 'redo') return editor[id]();
      if (!writer.v.app.commands.executeCommandById('editor:' + id)) notify(tr('当前编辑器不支持此操作'));
    });
    b.addEventListener('mousedown', e => e.preventDefault());
  }
}

function showMenu(writer, key) {
  const imm = writer.imm;
  if (imm.menu === key) return writer.closeMenu();
  writer.closeMenu();
  writer.space.hideDrawer();
  imm.menu = key;
  const box = div(imm.root, 'ns-flyout');
  const { options, v } = writer;
  const save = () => v.plugin.saveSettings();
  if (key === 'layouts') layoutMenu(writer,box);
  if (key === 'style') {
    div(box, 'ns-kicker', tr('正文排版'));
    select(box, tr('正文字体'), [['serif', tr('宋体 · Noto Serif SC')], ['sans', tr('黑体 · Noto Sans SC')],
      ['kai', tr('行楷')], ['native', tr('跟随 Obsidian')]], options.font, value => {
      options.font = value; writer.fit(); return save();
    });
    for (const [name, label, min, max, step] of [['size', tr('字号'), 14, 30, 1], ['leading', tr('行距'), 1.35, 2.6, 0.05], ['width', tr('行宽'), 460, 1140, 20]]) {
      const row = el(box, 'label', 'ns-slider');
      span(row, '', label);
      const range = el(row, 'input');
      range.type = 'range'; range.min = min; range.max = max; range.step = step;
      range.value = options[name];
      const output = el(row, 'output', '', options[name]);
      range.oninput = () => {
        options[name] = Number(range.value); output.textContent = range.value; writer.fit();
      };
      range.onchange = act(save);
    }
    for (const [name, label] of [['fade',tr('淡化非当前段落')], ['typewriter',tr('打字机居中')]]) {
      check(box, label, options[name], value => { options[name] = value; writer.fit(); return save(); });
    }
    select(box, tr('工作室主题'), [['dark', tr('夜航')], ['light', tr('晨光')], ['paper', tr('暖纸')],
      ...(v.settings.themePreset === 'custom' ? [['custom', tr('自定义')]] : [])],
    v.settings.themePreset, value => v.plugin.setPalette(value));
    check(box, tr('格式工具栏'), options.toolbar, value => {
      options.toolbar = value;
      writer.render(); showMenu(writer, 'style');
      return save();
    });
    div(box, 'ns-detail', tr('F8 专注写作 · Alt + ← / → 切章'));
  }
  writer.fit();
}

function updateChapter(writer) {
  const {root, doc} = writer.imm;
  const list = writer.v.chapters();
  const index = writer.v.chapterPosition(doc.rel_path);
  const title=root.querySelector('.ns-ni-title');
  const note=writer.imm.note;
  const label = note ? writer.space.describe({kind:'note',key:writer.imm.file.path}).title : chapterName(doc);
  if (title.textContent !== label) title.textContent = label;
  const hint = (note ? tr('回到正文') : tr('修改章节标题')) + ' · ' + label;
  if (title.title !== hint) title.title = hint;
  title.setAttribute('aria-label',note ? tr('回到正文') : tr('修改章节标题'));
  root.querySelector('.ns-prev-chapter').disabled = index < 1;
  root.querySelector('.ns-next-chapter').disabled = index >= list.length - 1;
}

function compactMenu(writer, actions) {
  const {imm}=writer;
  if (imm.menu==='more') return writer.closeMenu();
  writer.closeMenu();
  imm.menu='more';
  const menu=div(imm.root,'ns-flyout ns-writing-actions');
  const trigger=imm.root.querySelector('.ns-writing-more');
  trigger.setAttribute('aria-expanded','true');
  for (const action of actions) {
    const row=button(menu,tr(action.label),action.glyph,()=>{
      writer.closeMenu();
      return action.run();
    },'ns-quiet '+action.group);
    row.disabled=action.control.disabled;
  }
  writer.fit();
  [...menu.querySelectorAll('button:not([disabled])')].find(row=>row.offsetWidth)?.focus({preventScroll:true});
}

function renderWriting(writer) {
  const v = writer.v, imm = writer.imm, root = imm.root;
  const prior = root.querySelector('.ns-reader');
  root.replaceChildren();
  const top = div(root, 'ns-ni-top');
  const actions=[];
  function command(glyph,label,run,group,style='') {
    const control=tool(top,glyph,tr(label),run,style+' '+group);
    actions.push({glyph,label,run,group,control});
    return control;
  }
  tool(top, 'arrow-left', tr('退出写作 · Esc'), () => writer.exit(), 'ns-exit');
  tool(top, 'panel-left', tr('展开或收起左栏'), () => writer.space.toggle('left'), 'ns-rail-toggle-left');
  const combo = div(top, 'ns-ni-name');
  const book = v.activeProject();
  const name = button(combo, book.name, '', () => renameBook(v,book), 'ns-ni-project');
  name.title = tr('修改书名') + ' · ' + book.name;
  icon(combo, 'chevron-right');
  button(combo, '', '', () => imm.note ? writer.returnToChapter() : renameChapter(v, writer.doc), 'ns-ni-title');
  command('chevron-left','上一章 · Alt + ←',()=>writer.step(-1),'ns-chapter-nav','ns-prev-chapter');
  command('chevron-right','下一章 · Alt + →',()=>writer.step(1),'ns-chapter-nav','ns-next-chapter');
  command('plus', '新建章节', () => createChapter(v), 'ns-secondary-action', 'ns-new-chapter');
  updateChapter(writer);
  div(top, 'ns-space');
  const status = div(top, 'ns-ni-stats');
  span(status, 'ns-ni-wc'); icon(status, 'check'); span(status, 'ns-save-status');
  const ask = tool(top,'sparkles',tr('呼出 AI · Alt + K，提问 · Alt + Shift + K'),
    ()=>v.assistant.invoke(v.doc.activeElement),'ns-assistant-trigger');
  ask.onmousedown=e=>e.preventDefault();
  actions.push({glyph:'sparkles',label:'呼出写作助手',run:()=>v.assistant.open(false),group:'ns-tiny-action',control:ask});
  command('history','修改记录',()=>v.review.history(),'ns-secondary-action');
  if (imm.note) command('arrow-left','回到正文',()=>writer.returnToChapter(),'ns-secondary-action','is-on');
  else command(imm.reading?'pen-line':'book-open-text',imm.reading?'返回编辑':'连续阅读',
    ()=>writer.setReading(!imm.reading),'ns-secondary-action',imm.reading?'is-on':'');
  const follow = command('align-center','打字机居中',()=>writer.toggleTypewriter(),
    'ns-secondary-action',writer.options.typewriter?'is-on':'');
  follow.classList.add('ns-typewriter-toggle');
  command('type','字体与排版',()=>showMenu(writer,'style'),'ns-secondary-action','ns-menu-trigger');
  const related=button(top,tr('作品相关'),'folder-tree',()=>writer.space.openRelated(),'ns-quiet ns-related-trigger');
  related.title=tr('打开本书的资料与笔记');
  actions.push({glyph:'folder-tree',label:'打开作品相关',run:()=>writer.space.openRelated(),group:'ns-small-action',control:related});
  related.setAttribute('aria-label',tr('打开作品相关'));
  const picker=button(top,tr('组件与笔记'),'panels-top-left',()=>writer.space.picker(),'ns-quiet ns-space-trigger');
  picker.title=tr('组件与笔记 · 勾选、移动或浮动显示');
  picker.setAttribute('aria-label',tr('组件与笔记'));
  const layouts=button(top,tr('布局'),'panels-left-bottom',()=>showMenu(writer,'layouts'),'ns-quiet ns-menu-trigger ns-layout-trigger');
  layouts.setAttribute('aria-label',tr('我的布局'));
  layouts.title=tr('切换组合、保存布局或从空白开始');
  actions.push({glyph:'panels-left-bottom',label:'我的布局',run:()=>showMenu(writer,'layouts'),group:'ns-small-action',control:layouts});
  const more=tool(top,'ellipsis',tr('更多写作操作'),()=>compactMenu(writer,actions),'ns-menu-trigger ns-writing-more');
  more.setAttribute('aria-expanded','false');
  more.setAttribute('aria-haspopup','true');
  tool(top, 'panel-right', tr('展开或收起右栏'), () => writer.space.toggle('right'), 'ns-rail-toggle-right');
  tool(top, writer.options.focus ? 'minimize' : 'focus', tr('专注写作 · F8'), () => writer.toggleFocus(), writer.options.focus ? 'is-on' : '');
  if (writer.options.toolbar && !writer.options.focus && !imm.reading) toolbar(writer, root);
  writer.space.mount();
  v.assistant.fab(root, true);
  if (imm.reading && prior) root.appendChild(prior);
}

// A separate, read-only continuous view avoids conflating chapter boundaries in a single saved file.
async function reading(writer) {
  const imm = writer.imm, v = writer.v;
  const viewport = div(imm.root, 'ns-reader');
  const docs = v.chapters();
  const start = v.chapterPosition(imm.doc.rel_path);
  const article = el(viewport, 'article', 'ns-reader-article');
  const before = div(article, 'ns-reader-anchor');
  const after = div(article, 'ns-reader-anchor');
  const pending = new Set();
  let first = start, last = start;
  async function load(i, front) {
    if (!docs[i] || pending.has(i)) return;
    pending.add(i);
    const d = docs[i], file = v.fileFor(d);
    let text;
    try { text = await v.app.vault.read(file); }
    catch (e) { text = tr('无法读取 · ') + e.message; }
    if (!article.isConnected) return;
    const section = el(article, 'section', 'ns-reading-section');
    const oldHeight = viewport.scrollHeight;
    const header = div(section, 'ns-reading-head');
    el(header, 'h2', '', chapterName(d));
    button(header, tr('编辑本章'), 'pen-line', () => writer.open(d), 'ns-quiet');
    const lines = text.split(/\r?\n/);
    const fm = lines[0]?.trim() === '---' ? lines.findIndex((l, n) => n > 0 && l.trim() === '---') : -1;
    for (let line = fm + 1; line < lines.length; line++) {
      const value = lines[line].replace(/<\/?center>/gi, '').replace(/^#+\s+/, '').trim();
      if (!value) continue;
      const para = el(section, 'p', '', value);
      pointReading(v.assistant,para,d,text,line);
      para.title = tr('双击回到此处编辑');
      para.ondblclick = act(() => writer.open(d, { line, ch: 0 }));
    }
    article.insertBefore(section, front ? before.nextSibling : after);
    if (front) { first = i; viewport.scrollTop += viewport.scrollHeight - oldHeight; }
    else last = i;
  }
  await load(start, false);
  if (!article.isConnected) return;
  const loadVisible = async () => {
    if (!article.isConnected) return;
    if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 700 && last + 1 < docs.length) await load(last + 1, false);
    if (viewport.scrollTop < 300 && first > 0) await load(first - 1, true);
  };
  viewport.onscroll = act(loadVisible);
  viewport.tabIndex = 0; viewport.focus();
  await loadVisible();
  while (article.isConnected && viewport.scrollHeight <= viewport.clientHeight && last + 1 < docs.length) {
    const prior = last;
    await load(last + 1, false);
    if (last === prior) break;
  }
}
module.exports = { renderWriting, reading, updateChapter };
