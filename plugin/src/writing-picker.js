'use strict';
const { tr, componentLabel } = require('./i18n');
const { div, el, span, icon, dialog, button, searchBox, select, field, enter, actions, confirmAction, act } = require('./ui');
const { definitions, widgetType, knownType } = require('./layout');
const { isLibraryDoc, libraryTitle, DOC_LABELS, sourceLabel } = require('./materials');
const { chapterName, isChapter } = require('./core');
const { panelId, systemPanels, dataPanels, isNotePath, lanes, saveGroup } = require('./writing-layout');
const { editWidget } = require('./component-dialog');
const { draftEntries } = require('./writing-files');

function widgetRows(v) {
  const tools = Object.entries(systemPanels).map(([kind,[title,glyph,detail]])=>({kind,title:tr(title),glyph,detail:tr(detail),group:tr('写作工具')}));
  const all=definitions(v.activeProject(),v.layout()).filter(w=>knownType(w.type));
  const widgets = all.map(w=>{
    const [label,glyph] = widgetType(w.type);
    const detail = [w.global?tr('全局作品组件'):label!==componentLabel(w) && label,w.type==='library' && (w.sourceError || sourceLabel(w.source)),!w.enabled && tr('工作台已停用')].filter(Boolean).join(' · ');
    return {kind:'widget',key:w.name,title:componentLabel(w),detail,glyph,group:tr('工作台组件')};
  });
  const missing=key=>!all.some(w=>w.type===key);
  const data=dataPanels.filter(missing).map(key=>{
    const [title,glyph]=widgetType(key);
    return {kind:'data',key,title,glyph,group:tr('更多数据'),detail:tr('跟随当前章节')};
  });
  const templates=['notes','motif','library'].filter(missing).map(key=>{
    const [title,glyph]=widgetType(key);
    return {kind:'template',key,title,glyph,group:tr('新增到本书'),detail:tr('命名后添加并打开')};
  });
  return [...tools,...widgets,...data,...templates];
}
function manuscriptRows(v) {
  const rows = [];
  for (const doc of v.documents) {
    const chapter = isChapter(doc);
    if (!chapter && !isLibraryDoc(doc)) continue;
    const key = v.vaultRelOf(doc.rel_path);
    if (!isNotePath(key)) continue;
    rows.push({kind:'note',key,title:chapter?chapterName(doc):libraryTitle(doc),
      glyph:chapter?'book-open':'file-text',detail:doc.rel_path,group:chapter?'正文章节':tr(DOC_LABELS[doc.doc_type])});
  }
  return rows.sort((a,b)=>Number(a.group==='正文章节')-Number(b.group==='正文章节') ||
    a.group.localeCompare(b.group,'zh-CN') || a.key.localeCompare(b.key,'zh-CN',{numeric:true}));
}
function vaultRows(v) {
  // Read names and paths only. Load the contents of a note only after the author selects it.
  const drafts=draftEntries(v.settings.writingDrafts).filter(d=>d.project===v.activeProjectId);
  const paths=new Set(drafts.map(d=>d.path));
  const pending=drafts.map(({path})=>({kind:'note',key:path,title:path.split('/').pop().slice(0,-3),
    glyph:'file-pen-line',detail:path,group:tr('未保存草稿')}));
  return pending.concat(v.app.vault.getMarkdownFiles().filter(f=>isNotePath(f.path) && !paths.has(f.path))
    .sort((a,b)=>(b.stat?.mtime || 0)-(a.stat?.mtime || 0))
    .map(f=>({kind:'note',key:f.path,title:f.basename || f.path.split('/').pop().slice(0,-3),
      glyph:'file-text',detail:f.path,group:tr('按最近修改排序')})));
}
function storeLayout(space) {
  return dialog(space.v.app,tr('保存组合'),(body,close)=>{
    div(body,'ns-explanation',tr('在本书中保存面板、顺序和尺寸。笔记仍然使用原文件。'));
    const name=field(body,tr('组合名称'));
    name.maxLength=32;
    const ok=actions(body,close,tr('保存'),async()=>{
      if (!space.active) return close(null);
      saveGroup(space.state,name.value);
      await space.save();
      close(true);
    });
    enter(name,()=>ok.click());
    name.focus();
  });
}
function manageLayouts(space) {
  return dialog(space.v.app,tr('管理组合'),(body,close)=>{
    const list=div(body,'ns-space-groups');
    function draw() {
      list.replaceChildren();
      for (const group of space.state.groups) {
        const row=div(list,'ns-row');
        const text=div(row,'ns-grow');
        div(text,'ns-line-title',group.name);
        div(text,'ns-detail',group.layout.items.length+tr(' 个面板'));
        button(row,tr('更新'),'',async()=>{
          if (!await confirmAction(space.v.app,tr('更新「')+group.name+'」？',tr('用当前面板和布局覆盖这个组合。'),tr('更新组合'))) return;
          if (!space.active) return close(null);
          saveGroup(space.state,group.name,true);
          await space.save(); draw();
        },'ns-quiet');
        button(row,tr('删除'),'',async()=>{
          if (!await confirmAction(space.v.app,tr('删除「')+group.name+'」？',tr('保留已打开的面板、原笔记和草稿。'),tr('删除组合'))) return;
          if (!space.active) return close(null);
          space.state.groups=space.state.groups.filter(g=>g.name!==group.name);
          await space.save();
          if (!space.state.groups.length) close(true);
          else draw();
        },'ns-quiet');
      }
    }
    draw();
    button(div(body,'ns-actions'),tr('完成'),'check',()=>close(true),'ns-primary');
  });
}
function openPanels(space, destination = 'right', initial = 'widgets') {
  const { writer } = space, v = writer.v;
  return dialog(v.app,tr('组件与笔记'),(body,close)=>{
    let lane = destination, section = initial, limit = 60;
    const bar = div(body,'ns-space-target');
    span(bar,'ns-detail',tr('新面板打开在'));
    const laneChoice = select(bar,tr('新面板位置'),Object.entries(lanes).map(([id, label])=>[id,tr(label)]),lane,value=>{lane=value;});
    div(bar,'ns-space');
    const count = span(bar,'ns-detail');
    const groups=div(body,'ns-space-target ns-space-saved');
    const tabs = div(body,'ns-space-tabs');
    const controls = new Map();
    const sources = {widgets:()=>widgetRows(v),book:()=>manuscriptRows(v),vault:()=>vaultRows(v),
      active:()=>space.state.items.map(item=>space.describe(item))};
    const cached = new Map();
    for (const [key,label] of [['widgets',tr('组件')],['book',tr('本书文稿')],['vault',tr('全库笔记')],['active',tr('已打开')]]) {
      controls.set(key,button(tabs,label,'',()=>{
        section=key; search.value=''; draw(true); search.focus();
      },'ns-quiet'));
    }
    const search = searchBox(body,tr('搜索组件、标题或路径'),'',()=>draw(true));
    const list = div(body,'ns-space-list');
    const foot = div(body,'ns-actions');
    const create = button(foot,tr('新建组件'),'plus',async()=>{
      close(true);
      const result=await editWidget(v);
      if (result?.created && writer.space === space) space.open({kind:'widget',key:result.name},lane);
    },'ns-quiet');
    button(foot,tr('保存组合'),'bookmark-plus',async()=>{
      await storeLayout(space);
      draw();
    },'ns-quiet');
    div(foot,'ns-space');
    button(foot,tr('完成'),'check',()=>close(true),'ns-primary');
    function drawGroups() {
      const saved=space.state.groups;
      groups.replaceChildren();
      groups.hidden=!saved.length && !space.previous;
      if (groups.hidden) return;
      const choices=[['',tr('切换组合')],...saved.map((g,i)=>[i,g.name+' · '+g.layout.items.length+tr(' 项')])];
      if (space.previous) choices.push(['previous',tr('还原上次布局')]);
      select(groups,tr('切换组合'),choices,'',id=>{
        if (!id) return;
        space.switchLayout(id==='previous'?space.previous:saved[Number(id)].layout);
        section='active';search.value='';draw(true);
      });
      if (saved.length) button(groups,tr('管理组合'),'',async()=>{await manageLayouts(space);draw();},'ns-quiet');
    }
    function draw(reset=false) {
      if (writer.space !== space) return close(null);
      if (reset) { limit=60;list.scrollTop=0; }
      const scroll = list.scrollTop;
      const pinned = new Map(space.state.items.map(item=>[panelId(item),item]));
      drawGroups();
      count.textContent=tr('已打开 ') + pinned.size + tr(' 个');
      for (const [key,tab] of controls) tab.setAttribute('aria-pressed',String(key===section));
      create.hidden = section!=='widgets';
      laneChoice.disabled = section==='active';
      if (!cached.has(section) || section==='active') cached.set(section,sources[section]());
      const term = search.value.trim().toLowerCase();
      const result = cached.get(section).filter(r=>[r.title,r.detail,r.group].join(' ').toLowerCase().includes(term));
      list.replaceChildren();
      let group;
      for (const row of result.slice(0,limit)) {
        if (row.group && row.group !== group) { group = row.group; div(list,'ns-kicker',group==='正文章节'?tr(group):group); }
        const item = pinned.get(panelId(row));
        const current = row.kind==='note' && row.key === writer.imm.file?.path;
        const line = div(list,'ns-space-choice');
        const label = el(line,'label','ns-row');
        const box = el(label,'input');
        box.type='checkbox'; box.checked=!!item;
        box.setAttribute('aria-label',row.title);
        box.addEventListener('change',act(async()=>{
          if (writer.space !== space) return close(null);
          if (row.kind==='template') {
            box.checked=false;
            const result=await editWidget(v,null,null,{name:row.title.split(' · ')[0],type:row.key});
            if (result===true) return close(true);
            if (writer.space!==space) return close(null);
            if (result?.created) {
              space.open({kind:'widget',key:result.name},lane);
              cached.delete('widgets');
            }
          } else if (box.checked) space.open({kind:row.kind,key:row.key},lane);
          else space.remove(item);
          const id = panelId(row);
          draw();
          Array.from(list.querySelectorAll('input')).find(cb=>cb.dataset.panelId===id)?.focus({preventScroll:true});
        }));
        box.dataset.panelId = panelId(row);
        icon(label,row.glyph);
        const text=div(label,'ns-grow');
        div(text,'ns-line-title',row.title);
        if (row.detail) div(text,'ns-detail',row.detail);
        line.title=row.detail || row.title;
        if (item) select(line,tr('移动「')+row.title+'」',Object.entries(lanes).map(([id, label])=>[id,tr(label)]),item.lane,value=>{
          if (writer.space !== space) return close(null);
          space.move(item,value);draw();
        });
        else if (current) span(line,'ns-detail',tr('固定当前正文'));
      }
      if (!result.length) div(list,'ns-space-empty',term?tr('没有匹配项。'):section==='active'?tr('尚未勾选面板。'):tr('暂无可用内容。'));
      if (result.length>limit) button(list,tr('继续显示 · 其余 ')+(result.length-limit)+tr(' 项'),'chevron-down',()=>{
        limit+=60;draw();
      },'ns-quiet');
      list.scrollTop=scroll;
    }
    draw(true);search.focus();
  },'ns-space-picker');
}
module.exports = { openPanels, storeLayout, manageLayouts, widgetRows, manuscriptRows, vaultRows };
