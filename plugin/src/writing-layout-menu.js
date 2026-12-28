'use strict';
const { tr } = require('./i18n');
const { div, span, button } = require('./ui');
const { storeLayout, manageLayouts } = require('./writing-picker');

// Abstract thumbnails show placement, never the text of the author's notes.
function thumbnail(row,layout) {
  const tile=span(row,'ns-layout-thumb');
  tile.setAttribute('aria-hidden','true');
  for (const lane of ['left','page','right']) {
    if (layout[lane]?.hidden) continue;
    const count=lane==='page'?1:layout.items.filter(item=>item.lane===lane).length;
    if (!count) continue;
    const rail=span(tile,'is-'+lane);
    for (let i=0;i<Math.min(3,count);i++) span(rail,'');
  }
  if (layout.items.some(item=>item.lane==='float')) span(tile,'is-floating');
  row.prepend(tile);
}

function layoutMenu(writer,box) {
  const space=writer.space;
  box.classList.add('ns-layout-menu');
  box.setAttribute('aria-label',tr('我的布局'));
  const option=(name,glyph,run,cls='')=>button(box,name,glyph,()=>{
    writer.closeMenu();
    return run();
  },'ns-quiet '+cls);
  div(box,'ns-kicker',tr('我的布局'));
  for (const {name,layout} of space.state.groups) {
    const row=option(name,'',()=>space.switchLayout(layout),'ns-layout-load');
    thumbnail(row,layout);
    row.title=name;
    span(row,'ns-layout-count',String(layout.items.length));
  }
  if (space.previous) option(tr('还原上次布局'),'undo-2',()=>space.switchLayout(space.previous),'ns-layout-restore');
  if (space.state.groups.length || space.previous) div(box,'ns-layout-divider');
  option(tr('在写作页添加面板'),'plus',()=>space.picker(),'ns-layout-add');
  option(tr('保存组合'),'bookmark-plus',()=>storeLayout(space),'ns-layout-save');
  if (space.state.groups.length) option(tr('管理组合'),'settings-2',()=>manageLayouts(space));
  if (space.state.items.length) option(tr('从空白开始'),'square-dashed',
    ()=>space.switchLayout({...space.state,items:[]}),'ns-layout-clear');
  div(box,'ns-detail',tr('拖动面板标题可换栏或浮动。组合只保存布局，保留原笔记。'));
  box.querySelector('button')?.focus({preventScroll:true});
}
module.exports={layoutMenu};
