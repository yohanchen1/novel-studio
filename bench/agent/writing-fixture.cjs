'use strict';
// In-memory vault and editor surface used by the built plugin in an offline test browser.
module.exports = async function setupWriter() {
  const v=window.testStudio;
  v.assistant.close();
  v.assistant.clearInput();
  v.app=v.plugin.app;
  v.settings.writing.fullscreen=false;
  v.settings.writing.toolbar=true;
  v.settings.immersiveWidths={left:310,right:270};
  v.settings.autoIndex=false;
  Object.assign(v.settings.immersivePanels,{chapters:true,info:true,memory:true,ai:true});
  window.notices=[];
  window.Buffer={byteLength:text=>new TextEncoder().encode(text).length};
  const app=v.app,files=window.demoNotes=new Map();
  v.activeProject().root_path='/fake/book';
  v.documents.push({doc_type:'chapter',chapter_no:2,rel_path:'正文/下一站.md',char_len:46,title:'下一站'});
  const add=(path,text)=>files.set(path,{path,text,basename:path.split('/').pop().slice(0,-3),extension:'md',stat:{mtime:1}});
  const paragraphs=[
    '第一章　归途',
    '列车进站时，那场雨已经下了整整七天。',
    '我站在月台尽头，手里拿着一封寄给三十年前的信。收信人的名字已经有些模糊，邮票却还是新的。',
    '“要去旧城吗？”站务员问我。',
    '我点点头。远处的钟楼在雾里露出一角，一只灰鸟停在它的分针上。',
    '从这里到旧城只要两站。小时候我和姐姐经常搭这趟车，我们总坐在最后一节，数沿途经过的隧道。',
    '“那就等下一班。”他把信推回我手里。',
  ];
  for (const d of v.documents) add('book/'+d.rel_path,d.chapter_no===1?paragraphs.join('\n\n'):
    d.chapter_no===2?'第二章　下一站\n\n站台上的人散去了。':'# '+d.title+'\n\n在旧城，寄出的信件总要等到第七天才有回复。');
  add('素材/城市/站台笔记.md','# 北岸车站\n\n旧城的月台在北岸。\n\n末班车停靠七分钟。钟楼的分针始终慢一格。\n\n参见 [[站台位置]]');
  add('另一部作品/站台笔记.md','同名但不同目录的笔记');
  const events=new Map();
  app.metadataCache={getFirstLinkpathDest:name=>[...files.values()].find(f=>f.basename===name)};
  app.vault={
    adapter:{getBasePath:()=>'/fake'},getMarkdownFiles:()=>[...files.values()],
    getAbstractFileByPath:path=>files.get(path),
    read:async file=>file.text,
    process:async(file,change)=>{file.text=change(file.text);events.get('modify')?.(file);return file.text;},
    on:(name,handler)=>events.set(name,handler),
  };
  v.memoryCache=null;
  v.plugin.callEngine=async (name,args)=> {
    if (name==='events_list') return [{chapter_no:1,summary:'旅人在月台上等车。'}];
    if (name==='grep') return [];
    const full = args?.at == null || args.at >= 2;
    return {
      entities:[{id:'a',name:'站务员',aliases:full?['老陈']:[]}],
      per:{a:{
        states:[{field:'位置',value:'北岸站',since_chapter:1}],
        relations:full?[{from_name:'站务员',to_name:'旅人',rel_type:'旧识',chapter_no:2}]:[],
        beliefs:full?[{subject:'信件',belief:'写给旧城的信',learned_chapter:2,is_true:false}]:[],
      }},
      events:full?[{chapter_no:2,summary:'站台散场',rel_path:'正文/下一站.md',evidence_quote:'站台上的人散去了。'}]:[],
    };
  };
  app.workspace.on=()=>{};
  app.workspace.getLeavesOfType=()=>[];
  v.leaf={getRoot:()=>app.workspace.rootSplit};
  window.switchChecks=[];
  const recordSwitch=phase=>{
    const layer=document.querySelector('.ns-writing-transition');
    window.switchChecks.push({phase, covered:!!layer, chapter:!!layer?.classList.contains('is-chapter')});
  };
  app.workspace.revealLeaf=async()=>{recordSwitch('reveal');};
  app.workspace.setActiveLeaf=()=>{};
  app.workspace.getLeaf=()=>{
    recordSwitch('create');
    const surface=document.createElement('section');
    surface.className='workspace-leaf fixture-leaf';
    surface.innerHTML='<div class="workspace-leaf-content"><div class="view-content"><div class="markdown-source-view mod-cm6"><div class="cm-editor"><div class="cm-scroller"><div class="cm-sizer"><div class="cm-contentContainer"><div class="cm-content" tabindex="0"></div></div></div></div></div></div></div></div>';
    const content=surface.querySelector('.cm-content');
    document.body.append(surface);
    const editor={
      getValue:()=>view.file.text, getCursor:()=>({line:0,ch:0}), setCursor(){}, scrollIntoView(){}, scrollTo(){},setSelection(){},
      lineCount:()=>view.file.text.split('\n').length,getLine:i=>view.file.text.split('\n')[i],hasFocus:()=>content===document.activeElement,
      focus:()=>content.focus({preventScroll:true}),somethingSelected:()=>false,cm:{requestMeasure(){}},
    };
    const view={editor,containerEl:surface,getMode:()=>'source'};
    return {view,async openFile(file) {
      recordSwitch('open');
      await new Promise(resolve=>requestAnimationFrame(resolve));
      view.file=file;
      const body=file.text.replace(/^---\n[\s\S]+?\n---\n\n/,'').replace(/^# /,'');
      content.replaceChildren(...body.split('\n').map(line=>{
        const row=document.createElement('div');row.className='cm-line';row.textContent=line || '\u00a0';return row;
      }));
    },detach(){recordSwitch('detach');surface.remove();}};
  };
  const style=document.createElement('style');
  style.textContent='.fixture-leaf{position:fixed;inset:0}.fixture-leaf .workspace-leaf-content,.fixture-leaf .markdown-source-view,.fixture-leaf .cm-editor,.fixture-leaf .cm-scroller{height:100%}.fixture-leaf .cm-content{outline:none}';
  document.head.append(style);
  v.contentEl.empty=()=>v.contentEl.replaceChildren();
  v.contentEl.addClass=name=>v.contentEl.classList.add(name);
  v.registerEvent=()=>{};
  v.registerDomEvent=(node,name,handler,options)=>node.addEventListener(name,handler,options);
  v.reloadProjects=async()=>{};
  await v.onOpen();
  v.render();
  await v.writer.open(v.chapters()[0]);
};
