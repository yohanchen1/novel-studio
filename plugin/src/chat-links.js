'use strict';
const { tr } = require('./i18n');
const { act, dialog, button } = require('./ui');
const { definitions } = require('./layout');
const { libraryTitle, isLibraryDoc } = require('./materials');
const { isChapter } = require('./core');

function references(v) {
  const project=v.activeProject();
  const entries=new Map();
  if (!project) return entries;
  function add(key,entry) {
    if (!key) return;
    const list=entries.get(key) || [];
    if (!list.includes(entry)) list.push(entry);
    entries.set(key,list);
  }
  for (const w of definitions(project,v.layout())) {
    if (w.type!=='notes' && w.type!=='library') continue;
    add(w.name,{label:tr('工作台卡片')+' · '+w.name,glyph:'blocks',open:()=>{
      const space=v.writer.space;
      if (space) return space.openWidget({name:w.name,widget:w});
      v.go(w.enabled?'desk':'components');
      const row=[...v.root.querySelectorAll('[data-ns-widget]')].find(node=>node.dataset.nsWidget===w.name);
      row?.scrollIntoView({block:'center'});
    }});
  }
  for (const doc of v.documents) {
    if (!isLibraryDoc(doc) && !isChapter(doc)) continue;
    const path=doc.rel_path;
    const short=path.split('/').pop().replace(/\.md$/i,'');
    const entry={label:path,glyph:'file-text',open:()=>v.openRelPath(path,1,null,{preview:true})};
    add(path,entry);
    add(short,entry);
    add(short+'.md',entry);
    add(libraryTitle(doc),entry);
    add(path.replace(/\.md$/i,''),entry);
  }
  return entries;
}

function linkReferences(v,root) {
  const nodes=root.querySelectorAll('code:not(pre code),a.internal-link');
  if (!nodes.length || !v.activeProject()) return;
  const project=v.activeProjectId, entries=references(v);
  for (const node of nodes) {
    const text=(node.dataset.href || node.textContent).trim();
    const matches=entries.get(text.replaceAll('\\','/'));
    if (!matches?.length) continue;
    const link=root.ownerDocument.createElement('button');
    link.type='button';
    link.className='ns-reply-reference';
    link.textContent=node.textContent;
    link.title=matches.length===1 ? tr('打开 · ')+matches[0].label : tr('选择要打开的项目');
    link.addEventListener('click',act(()=>{
      if (v.closed || v.activeProjectId!==project) throw Error(tr('作品已切换'));
      if (matches.length===1) return matches[0].open();
      return dialog(v.app,tr('选择要打开的项目'),(body,close)=>{
        for (const entry of matches) button(body,entry.label,entry.glyph,()=>{
          close();
          if (v.activeProjectId===project && !v.closed) return entry.open();
        },'ns-option');
      });
    }));
    node.replaceWith(link);
  }
}

module.exports={linkReferences};
