'use strict';
// Map the offline Markdown fixture's DOM selection back to the source. No editor API is mocked in the plugin.
function connectSelection() {
  const w=window.testStudio.writer, ed=w.editor;
  const surface=w.imm.surface, content=surface.querySelector('.cm-content');
  const native=()=>{
    const s=document.getSelection();
    if (!s?.rangeCount || s.isCollapsed || !content.contains(s.getRangeAt(0).commonAncestorContainer)) return null;
    const range=s.getRangeAt(0);
    const lines=ed.getValue().split('\n');
    const row=range.startContainer.parentElement.closest('.cm-line');
    const displayed=[...content.querySelectorAll('.cm-line')];
    const line=lines.length-displayed.length+displayed.indexOf(row);
    const ch=(lines[line]?.indexOf(row?.textContent) || 0)+range.startOffset;
    const to={line,ch:ch+s.toString().length};
    return {from:{line,ch},to,range};
  };
  ed.getCursor=side=>native()?.[side==='from'?'from':'to'] || {line:0,ch:0};
  ed.somethingSelected=()=>!!native();
  ed.cm.state={selection:{main:{head:0}}};
  ed.cm.coordsAtPos=()=>native()?.range.getBoundingClientRect();
  window.selectLine=(part,chars=part.length)=>{
    const row=[...content.querySelectorAll('.cm-line')].find(node=>node.textContent.includes(part));
    if (!row) throw Error('Missing fixture line '+part);
    const offset=row.textContent.indexOf(part);
    content.focus({preventScroll:true});
    const range=document.createRange();
    range.setStart(row.firstChild,offset);
    range.setEnd(row.firstChild,offset+chars);
    const sel=document.getSelection();
    sel.removeAllRanges();sel.addRange(range);
    const {left,top,width,height}=range.getBoundingClientRect();
    return {left,top,width,height};
  };
}
module.exports=connectSelection;
