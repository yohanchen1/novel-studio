'use strict';
const crypto = require('crypto');
const { tr } = require('./i18n');
const { div, el, tool, field, dialog, actions, act } = require('./ui');
const { displayMarkdown } = require('./safe-markdown');

const formats = [
  ['bold','粗体','**'],['italic','斜体','*'],['strikethrough','删除线','~~'],
  ['highlighter','高亮','=='],['code','行内代码','`'],
  ['heading-1','标题 1','# '],['heading-2','标题 2','## '],['heading-3','标题 3','### '],
  ['quote','引用','> '],['list','列表','- '],['list-ordered','编号列表','1. '],
  ['link','插入链接','[',']()'],['minus','分隔线','\n---\n',''],
];
const imageTypes = {png:'png',jpeg:'jpg',jpg:'jpg',gif:'gif',webp:'webp',avif:'avif',bmp:'bmp'};
const isImage = file => Object.hasOwn(imageTypes,file?.extension?.toLowerCase());

function insert(input, text, from, to, start=text.length, end=start) {
  input.focus({preventScroll:true});
  if (input.liveView) return input.replaceText(from,to,text,start,end);
  input.setSelectionRange(from,to);
  if (!input.ownerDocument.execCommand?.('insertText',false,text)) {
    input.setRangeText(text,from,to,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  input.setSelectionRange(from+start,from+end);
}

function format(input, prefix, suffix=prefix) {
  const {value, selectionStart:start, selectionEnd:end}=input;
  if (prefix.endsWith(' ')) {
    const from=start ? value.lastIndexOf('\n',start-1)+1 : 0;
    const lastLine=value.indexOf('\n',Math.max(start,end-1));
    const to=lastLine<0 ? value.length : lastLine;
    const lines=value.slice(from,to).split('\n');
    const remove=lines.every(s=>s.startsWith(prefix));
    const replacement=lines.map(s=>remove?s.slice(prefix.length):prefix+s).join('\n');
    return insert(input,replacement,from,to);
  }
  const selected=value.slice(start,end);
  if (prefix==='[') return insert(input,'['+selected+']()',start,end,selected.length+3);
  if (suffix && value.slice(start-prefix.length,start)===prefix && value.slice(end,end+suffix.length)===suffix) {
    return insert(input,selected,start-prefix.length,end+suffix.length,0,selected.length);
  }
  insert(input,prefix+selected+suffix,start,end,prefix.length,prefix.length+selected.length);
}

function search(v,input) {
  return dialog(v.app,tr('查找与替换'),(body,close)=>{
    const query=field(body,tr('查找'),input.value.slice(input.selectionStart,input.selectionEnd));
    const replacement=field(body,tr('替换'), '');
    const match=()=> {
      if (!query.value) throw Error(tr('请输入要查找的文字'));
      const at=input.value.indexOf(query.value,input.selectionEnd);
      const index=at<0 ? input.value.indexOf(query.value) : at;
      if (index<0) throw Error(tr('没有找到这个词'));
      return index;
    };
    actions(body,close,tr('查找'),()=>{
      const index=match();
      close();
      input.focus();
      input.setSelectionRange(index,index+query.value.length);
    });
    tool(body,'replace',tr('替换当前匹配'),()=>{
      const index=input.value.slice(input.selectionStart,input.selectionEnd)===query.value && query.value
        ? input.selectionStart : match();
      close();
      insert(input,replacement.value,index,index+query.value.length);
    });
    query.select();
  });
}

async function insertImage(v,input,source,file) {
  const extension=imageTypes[file.type?.split('/')[1]?.toLowerCase()];
  if (!extension || !file.type.startsWith('image/')) throw Error(tr('请选择 PNG、JPEG、GIF、WebP、AVIF 或 BMP 图片'));
  const {vault,fileManager}=v.app;
  const from=input.selectionStart, to=input.selectionEnd, original=input.value;
  const data=await file.arrayBuffer();
  const path=await fileManager.getAvailablePathForAttachment('image-'+crypto.randomUUID()+'.'+extension,source);
  if (!input.isConnected || input.value!==original) throw Error(tr('笔记已切换，请重新插入图片'));
  const image=await vault.createBinary(path,data);
  if (!input.isConnected) throw Error(tr('图片已保存到知识库，请重新打开笔记插入链接'));
  const link='![['+image.path+']]';
  if (input.value!==original || input.selectionStart!==from || input.selectionEnd!==to) {
    return insert(input,link,input.selectionEnd,input.selectionEnd);
  }
  insert(input,link,from,to);
}

function noteTools(v,body,input,source,preview) {
  const bar=div(body,'ns-note-tools');
  const control=(glyph,title,fn)=>{
    const b=tool(bar,glyph,tr(title),fn);
    b.onmousedown=e=>e.preventDefault();
    return b;
  };
  const picker=el(bar,'input');
  picker.type='file';
  picker.hidden=true;
  picker.accept='image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp';
  const upload=async file=>{
    if (!file || !input.isConnected || input.readOnly) return;
    await insertImage(v,input,typeof source==='function' ? source() : source,file);
  };
  picker.onchange=act(async()=>{
    const file=picker.files[0];
    picker.value='';
    await upload(file);
  });
  control('image-plus','插入图片',()=>picker.click());
  if (!input.liveView) control('eye','预览笔记',preview);
  control('undo-2','撤销',()=>{input.focus();input.liveView ? input.history('undo') : input.ownerDocument.execCommand('undo');});
  control('redo-2','重做',()=>{input.focus();input.liveView ? input.history('redo') : input.ownerDocument.execCommand('redo');});
  for (const [glyph,title,prefix,suffix] of formats) control(glyph,title,()=>format(input,prefix,suffix));
  control('search','查找与替换',()=>search(v,input));
  input.addEventListener('keydown',act(e=>{
    if (!(e.ctrlKey || e.metaKey) || e.isComposing) return;
    const key=e.key.toLowerCase();
    if (!['b','i','f','h'].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (key==='f' || key==='h') return search(v,input);
    format(input,key==='b'?'**':'*');
  }));
  for (const event of ['paste','drop']) input.addEventListener(event,act(e=>{
    const files=e.clipboardData?.files || e.dataTransfer?.files;
    const image=Array.from(files || []).find(f=>f.type.startsWith('image/'));
    if (!image) return;
    e.stopPropagation();
    e.preventDefault();
    if (event==='drop' && input.liveView) {
      const pos=input.liveView.posAtCoords({x:e.clientX,y:e.clientY});
      if (pos!=null) input.setSelectionRange(pos,pos);
    }
    return upload(image);
  }),true);
  input.addEventListener('dragover',e=>{
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  return bar;
}

// Render only local raster files. Other embeds stay ordinary links, even in preview.
function imageFile(v,source,wiki,markdown) {
  const target=(wiki || markdown).split('|')[0].trim();
  if (/^(?:[a-z]+:|\/\/)/i.test(target)) return null;
  let path=target;
  try { if (markdown) path=decodeURIComponent(target); } catch { return null; }
  const file=v.app.vault.getAbstractFileByPath(path) || v.app.metadataCache?.getFirstLinkpathDest(path,source);
  return isImage(file) ? file : null;
}

function previewMarkdown(v,source,value) {
  const images=new Map();
  const text=value.replace(/!\[\[([^\]\n]+)\]\]|!\[[^\]\n]*\]\(([^)\n]+)\)/g,(raw,wiki,markdown)=>{
    const file=imageFile(v,source,wiki,markdown);
    if (!file) return raw;
    const token='NSIMAGE'+crypto.randomUUID().replaceAll('-','')+'X';
    images.set(token,file);
    return token;
  });
  return {markdown:displayMarkdown(text), images};
}

function showImages(v,content,images) {
  if (!images.size) return;
  const doc=content.ownerDocument;
  const walker=doc.createTreeWalker(content,4);
  const nodes=[];
  while (walker.nextNode()) if (walker.currentNode.data.includes('NSIMAGE')) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts=node.data.split(/(NSIMAGE[a-f0-9]+X)/g);
    node.replaceWith(...parts.map(part=>{
      const file=images.get(part);
      if (!file) return part;
      const image=doc.createElement('img');
      image.alt=file.basename;
      image.loading='lazy';
      image.src=v.app.vault.getResourcePath(file);
      return image;
    }));
  }
}

module.exports={noteTools,format,previewMarkdown,showImages,insertImage,imageFile};
