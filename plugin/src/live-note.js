'use strict';
const { el } = require('./ui');
const { tr } = require('./i18n');
const { imageFile } = require('./note-tools');

let cm;
const observers=new WeakMap();
try {
  cm={...require('@codemirror/state'),...require('@codemirror/view'),...require('@codemirror/commands')};
} catch { /* A host without CodeMirror can still use the plain Markdown editor. */ }

function headerEnd(doc) {
  if (!/^\uFEFF?---[ \t]*$/.test(doc.line(1).text)) return 0;
  for (let i=2;i<=Math.min(doc.lines,500);i++) {
    const line=doc.line(i);
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) return line.to;
  }
  return 0;
}

function updatedHeader(end, transaction) {
  const firstLine=transaction.startState.doc.line(1);
  if (!end && /^\uFEFF?---[ \t]*$/.test(firstLine.text)) return headerEnd(transaction.state.doc);
  return transaction.changes.touchesRange(0,end || firstLine.to) ?
    headerEnd(transaction.state.doc) : end;
}

function watchField(field) {
  const doc=field.ownerDocument;
  let watch=observers.get(doc);
  if (!watch) {
    const fields=new Set();
    const observer=new doc.defaultView.MutationObserver(()=>{
      for (const entry of fields) {
        if (entry.isConnected) continue;
        fields.delete(entry);
        entry.liveView.destroy();
      }
      if (!fields.size) {
        observer.disconnect();
        observers.delete(doc);
      }
    });
    observer.observe(doc.body,{childList:true,subtree:true});
    watch={fields,observer};
    observers.set(doc,watch);
  }
  watch.fields.add(field);
}

function properties() {
  const {StateField,EditorView,Decoration,WidgetType}=cm;
  class Properties extends WidgetType {
    toDOM(view) {
      const b=view.dom.ownerDocument.createElement('button');
      b.type='button';
      b.className='ns-live-properties';
      b.textContent=tr('属性');
      b.onclick=()=>{
        view.dispatch({selection:{anchor:0},scrollIntoView:true});
        view.focus();
      };
      return b;
    }
  }
  const fold=Decoration.replace({widget:new Properties(),block:true});
  function get(state,end) {
    const editing=state.selection.ranges.some(r=>r.from<=end);
    return {end,decorations:end && !editing?Decoration.set([fold.range(0,end)]):Decoration.none};
  }
  return StateField.define({
    create:state=>get(state,headerEnd(state.doc)),
    update:(prev,t)=>t.docChanged || t.selection?get(t.state,t.docChanged?updatedHeader(prev.end,t):prev.end):prev,
    provide:field=>EditorView.decorations.from(field,value=>value.decorations)
  });
}

function decorations(v,source) {
  const { Decoration, WidgetType, ViewPlugin } = cm;
  class Image extends WidgetType {
    constructor(file) { super(); this.file=file; }
    eq(other) { return other.file===this.file; }
    toDOM(view) {
      const image=view.dom.ownerDocument.createElement('img');
      image.className='ns-inline-image';
      image.alt=this.file.basename;
      image.src=v.app.vault.getResourcePath(this.file);
      image.addEventListener('load',()=>view.requestMeasure(),{once:true});
      return image;
    }
  }
  const imagePattern=/!\[\[([^\]\n]+)\]\]|!\[[^\]\n]*\]\(([^)\n]+)\)/g;
  const formatPattern=/(\*\*|~~|==|`|\*)(.+?)\1/g;
  const styles={'**':'strong','*':'em','~~':'del','==':'mark','`':'code'};
  function render(view,end) {
    const items=[], {doc,selection}=view.state;
    const hide=Decoration.replace({});
    for (const range of view.visibleRanges) {
      for (let line=doc.lineAt(range.from);line.from<=range.to;) {
        const editing=selection.ranges.some(r=>r.from<=line.to && r.to>=line.from);
        if (line.from<=end && end) {
          if (line.to===doc.length) break;
          line=doc.lineAt(line.to+1);
          continue;
        }
        const heading=line.text.match(/^(#{1,6})\s+/);
        const bullet=line.text.match(/^(\s*)([-*+]|\d+\.)\s+/);
        const quote=line.text.match(/^>\s?/);
        if (quote) {
          items.push(Decoration.line({class:'ns-live-quote'}).range(line.from));
          if (!editing) items.push(hide.range(line.from,line.from+quote[0].length));
        }
        if (bullet) {
          items.push(Decoration.line({class:'ns-live-list'}).range(line.from));
          if (!editing && !/\d/.test(bullet[2])) {
            items.push(Decoration.mark({class:'ns-live-bullet'}).range(line.from+bullet[1].length,line.from+bullet[0].length));
          }
        }
        if (heading) {
          items.push(Decoration.line({class:'ns-live-heading ns-h'+heading[1].length}).range(line.from));
          if (!editing) items.push(hide.range(line.from,line.from+heading[0].length));
        }
        const images=[];
        for (const match of line.text.matchAll(imagePattern)) {
          const file=imageFile(v,typeof source==='function'?source():source,match[1],match[2]);
          if (!file) continue;
          const from=line.from+match.index, to=from+match[0].length;
          images.push([from,to]);
          const widget=new Image(file);
          if (selection.ranges.some(r=>r.from<to && r.to>from)) {
            items.push(Decoration.widget({widget,side:1}).range(to));
          } else items.push(Decoration.replace({widget}).range(from,to));
        }
        for (const match of line.text.matchAll(formatPattern)) {
          const from=line.from+match.index, to=from+match[0].length, size=match[1].length;
          if (images.some(([a,b])=>a<to && b>from)) continue;
          items.push(Decoration.mark({tagName:styles[match[1]]}).range(from+size,to-size));
          if (!editing) items.push(hide.range(from,from+size),hide.range(to-size,to));
        }
        const links=/(?:^|\s)(#[^\s#,.!?，。；：、]+)|\[\[([^\]\n]+)\]\]|\[([^\]\n]+)\]\(([^)\n]+)\)/g;
        for (const match of line.text.matchAll(links)) {
          const start=line.from+match.index+(match[1]?match[0].length-match[1].length:0);
          const stop=line.from+match.index+match[0].length;
          if (images.some(([a,b])=>a<stop && b>start)) continue;
          if (match[1]) items.push(Decoration.mark({class:'ns-live-tag'}).range(start,stop));
          else {
            const text=match[2] || match[3], prefix=match[2]?2:1;
            const label=match[2]?.split('|').at(-1) || text;
            const from=start+prefix+text.length-label.length, to=from+label.length;
            if (from===to) continue;
            items.push(Decoration.mark({class:'ns-live-link'}).range(from,to));
            if (!editing) items.push(hide.range(start,from),hide.range(to,stop));
          }
        }
        if (line.to===doc.length) break;
        line=doc.lineAt(line.to+1);
      }
    }
    return Decoration.set(items,true);
  }
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.end=headerEnd(view.state.doc);
      this.decorations=render(view,this.end);
    }
    update(u) {
      if (u.docChanged) this.end=updatedHeader(this.end,u);
      if (u.docChanged || u.viewportChanged || u.selectionSet) this.decorations=render(u.view,this.end);
    }
  },{decorations:p=>p.decorations});
}

function initialPosition(text) {
  const doc=cm.Text.of(text.split(/\r?\n/));
  const end=headerEnd(doc);
  return end ? Math.min(doc.length,end+1) : 0;
}

function noteField(v,parent,cls,text,source,placeholder='') {
  if (!liveAvailable) {
    const field=el(parent,'textarea',cls);
    field.value=text;
    field.placeholder=placeholder;
    return field;
  }
  const { EditorView, EditorState, history, keymap, defaultKeymap, historyKeymap, Compartment }=cm;
  const field=el(parent,'div',cls+' ns-live-note');
  const lock=new Compartment();
  const view=field.liveView=new EditorView({
    parent:field,doc:text,
    selection:{anchor:initialPosition(text)},
    extensions:[EditorView.lineWrapping,history(),keymap.of([...defaultKeymap,...historyKeymap]),
      lock.of(EditorState.readOnly.of(false)),properties(),decorations(v,source),cm.placeholder(placeholder),
      EditorView.updateListener.of(u=>{
        if (u.docChanged) field.dispatchEvent(new Event('input',{bubbles:true}));
      })],
  });
  field.focus=()=>view.focus();
  field.setSelectionRange=(anchor,head)=>view.dispatch({selection:{anchor,head},scrollIntoView:true});
  field.replaceText=(from,to,insert,start,end)=>view.dispatch({
    changes:{from,to,insert},selection:{anchor:from+start,head:from+end},scrollIntoView:true
  });
  field.history=cmd=>cm[cmd](view);
  let lastDoc, lastText;
  Object.defineProperties(field,{
    value:{get:()=>{
      const doc=view.state.doc;
      if (doc!==lastDoc) { lastDoc=doc;lastText=doc.toString(); }
      return lastText;
    }},
    selectionStart:{get:()=>view.state.selection.main.from},
    selectionEnd:{get:()=>view.state.selection.main.to},
    readOnly:{get:()=>view.state.readOnly,set:flag=>view.dispatch({effects:lock.reconfigure(EditorState.readOnly.of(flag))})}
  });
  watchField(field);
  return field;
}

const liveAvailable=!!globalThis.document?.createRange && !!cm?.EditorView && !!cm?.EditorState && !!cm?.history;
module.exports={noteField,liveAvailable,headerEnd,updatedHeader};
