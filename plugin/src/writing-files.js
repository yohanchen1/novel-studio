'use strict';
const { isNotePath } = require('./writing-layout');

const noteDraftId = (project,path) => JSON.stringify([project,path]);
function draftEntries(drafts) {
  const entries=[];
  for (const [id,draft] of Object.entries(drafts || {})) {
    try {
      const pair=JSON.parse(id);
      if (Array.isArray(pair) && pair.length===2 && isNotePath(pair[1]) && typeof draft?.text==='string') {
        entries.push({id,project:pair[0],path:pair[1],draft});
      }
    } catch { /* Leave unreadable entries untouched for recovery. */ }
  }
  return entries;
}

// Obsidian emits rename for individual files and for folders. Only follow a path prefix at a folder boundary.
function renameWritingFiles(settings, oldPath, newPath, previous) {
  if (!oldPath || !newPath || oldPath===newPath) return false;
  const moved=key=>{
    if (!isNotePath(key) || (key!==oldPath && !key.startsWith(oldPath+'/'))) return key;
    const next=newPath+key.slice(oldPath.length);
    return isNotePath(next)?next:key;
  };
  let changed=false;
  function update(layout) {
    if (!Array.isArray(layout?.items)) return;
    const seen=new Set(),items=[];
    let affected=false;
    for (const item of layout.items) {
      if (item?.kind!=='note' || !isNotePath(item.key)) {items.push(item);continue;}
      const key=moved(item.key);
      if (key!==item.key) affected=true;
      if (!seen.has(key)) items.push(key===item.key?item:{...item,key});
      seen.add(key);
    }
    if (affected) {layout.items=items;changed=true;}
  }
  for (const state of Object.values(settings.writingSpaces || {})) {
    update(state);
    update(state?.previous);
    for (const group of Array.isArray(state?.groups)?state.groups:[]) update(group?.layout);
  }
  if (!Object.values(settings.writingSpaces || {}).some(s=>s?.previous===previous)) update(previous);
  for (const [project,paths] of Object.entries(settings.linkedNotes || {})) {
    if (!Array.isArray(paths)) continue;
    const next = paths.map(moved);
    if (next.some((key,i)=>key!==paths[i])) {
      settings.linkedNotes[project]=[...new Set(next)];
      changed=true;
    }
  }
  const titles = settings.noteTitles || {};
  for (const [id,title] of Object.entries(titles)) {
    let pair;
    try { pair=JSON.parse(id); } catch { continue; }
    if (!Array.isArray(pair) || !isNotePath(pair[1])) continue;
    const key=moved(pair[1]);
    if (key===pair[1]) continue;
    const next=noteDraftId(pair[0],key);
    if (Object.hasOwn(titles,next)) continue;
    titles[next]=title;
    delete titles[id];
    changed=true;
  }
  const drafts=settings.writingDrafts;
  for (const {id,project,path,draft} of draftEntries(drafts)) {
    const key=moved(path);
    if (key===path) continue;
    const next=noteDraftId(project,key);
    // A draft for a different version may already exist at the new path. Never overwrite either draft.
    if (Object.hasOwn(drafts,next)) continue;
    drafts[next]=draft;
    delete drafts[id];
    changed=true;
  }
  return changed;
}

module.exports={noteDraftId,draftEntries,renameWritingFiles};
