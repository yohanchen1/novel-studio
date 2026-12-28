'use strict';
window.deskFilm=function deskFilm(canvas,lang,shots,sources) {
  const art=window.filmArt(canvas,lang);
  const {en,txt,c,W,H,coast,grain,wash,box,line,oval,path,grad,cream,gold,mint,slate,display,serif,
    ui,clamp,between,lerp,opacity,label,brand,wordmark,hair,round,pen,stroke}=art;
  const {at,timeFor}=window.tourTimeline(shots,art);
  const cache=new Map();
  async function picture(key) {
    if (!sources[key]) throw Error('Missing keyframe '+key);
    if (cache.has(key)) return cache.get(key);
    const img=new Image();
    img.src=sources[key]; await img.decode();
    if (cache.size>7) cache.delete(cache.keys().next().value);
    cache.set(key,img);
    return img;
  }
  const plate=document.createElement('canvas');
  plate.width=W;plate.height=H;
  const fill=plate.getContext('2d');
  box(0,0,W,H,grad(0,H,['#0c2630','#0a1d28','#071620']));
  wash(1410,430,1210,'#38807366');
  wash(75,80,600,'#1e64624f');
  for(let y=22;y<H;y+=31)for(let x=12;x<W;x+=31) {
    const a=clamp((x-160)/780)*.19+Math.abs(Math.sin(y*.0042))*.06;
    opacity(a,()=>oval(x,y,1.3,1.3,mint));
  }
  opacity(.26,()=>c.drawImage(grain,0,0));
  fill.drawImage(canvas,0,0);
  function backdrop(t) {
    c.drawImage(plate,0,0);
    c.save();
    for(let i=0;i<10;i++) {
      c.beginPath();
      for(let x=-40;x<1100;x+=15) {
        const y=889+i*18+79*Math.sin(t*.36+x*.004+i*.148)+x*.105;
        if (x===-40) c.moveTo(x,y); else c.lineTo(x,y);
      }
      c.strokeStyle=i===4?'#cfad753c':'#85c2b427';
      c.lineWidth=i===4?2:1;
      c.stroke();
    }
    c.restore();
  }
  const segments=[
    [0,'从正文','开始搭。','勾上章节、全局记忆，','再加上作品相关。','Start with','your draft.','Pick the panels','you want nearby.','组件与笔记','Panels & notes'],
    [6.09,'拖到哪，','放到哪。','章节在上，记忆在下。','拖动标题就能换栏。','Drag it.','Dock it.','Chapters above,','story memory below.','跨栏拖动','Drag by the title'],
    [11.90,'一张笔记，','浮在手边。','从资料库打开设定，','拉住右下角调整大小。','Keep notes','in reach.','Float a reference.','Resize it by the corner.','笔记浮窗','Floating notes'],
    [16.8,'独写，','或是推敲。','两种摆法，各存一份。','切换布局，留在原章。','Two ways','to work.','Save both layouts.','Stay in the same draft.','我的布局','Saved layouts'],
    [23.22,'选中设定，','就地问 AI。','“三声敲击','能排除什么？”','Ask AI','right here.','“What do three knocks','rule out?”','只读提问','Ask about a note'],
    [31.77,'只改','这一句。','“让白线动起来，','水位不变。”','Just this','sentence.','“Give the line movement.','Keep the water level.”','指定修改','Targeted edit'],
    [38.73,'读过改动，','再落笔。','对照原句与修改稿。','接受后仍可撤销。','Read it.','Then decide.','Compare both lines.','Accept or undo.','审阅提案','Review the edit'],
  ];
  function guide(t) {
    const index=segments.findLastIndex(([start])=>start<=t);
    const row=segments[index],progress=between(t,row[0],row[0]+.42);
    const [one,two,a,b]=row.slice(en?5:1);
    brand(79,102,.82);
    const number='0'+(index+1);
    opacity(.6+.4*progress,()=>{
      const x=80-14*(1-progress);
      label(number,x,339,27,gold,ui,600,2);
      line(x+51,330,x+95,330,'#e3c58b99',1.7);
      label(row[en?10:9],x+117,339,en?25:27,mint,ui,550,en?.4:2.3,278);
      label(one,x-4,455,en?89:77,cream,en?display:serif,en?400:600,en?-2:1,436);
      label(two,x-4,555,en?93:77,gold,en?'Georgia, serif':serif,en?'italic 400':600,en?-4:1,444);
      label(a,x,660,en?30:31,slate,ui,400,.15,427);
      label(b,x,712,en?30:31,slate,ui,400,.15,427);
    });
    if (index>=4) {
      if (index<6) {
        const key=index===4?'Alt  +  Shift  +  K':'Alt  +  K';
        round(80,772,index===4?238:148,50,10);
        c.fillStyle='#a3d9c714';c.fill();c.strokeStyle='#acd9c75a';c.lineWidth=1.5;c.stroke();
        label(key,101,806,25,mint,ui,500,.4);
      }
      label(txt('演示助手  ·  模拟回复','DEMO AI   /   SCRIPTED REPLY'),80,889,en?19:23,slate,ui,500,en?2:1.3,433);
    }
    for(let i=0;i<7;i++) {
      const x=80+i*51;
      line(x,970,x+39,970,i<index?'#a8cdbfa0':'#b7e8d52b',3.5);
      if (i===index) line(x,970,x+39*clamp((t-row[0])/((segments[i+1]?.[0]||45)-row[0])),970,gold,4);
    }
  }

  function cardFrame(x,y,w,h,r=17) {
    c.save();
    c.shadowColor='#020b12a8';c.shadowBlur=52;c.shadowOffsetY=24;
    round(x,y,w,h,r);
    c.fillStyle='#101b21';c.fill();c.restore();
    round(x-1,y-1,w+2,h+2,r+1);c.strokeStyle='#bce7d768';c.lineWidth=1.65;c.stroke();
    round(x,y,w,h,r);c.clip();
  }
  function productShot(img,s,t) {
    const x=546,y=91,w=1294,h=w*910/1340;
    const [cx,cy,z]=s.cam;
    const sw=1340/z,sh=910/z;
    const sx=Math.min(1340-sw,Math.max(0,cx-sw/2)),sy=Math.min(910-sh,Math.max(0,cy-sh/2));
    c.save();
    cardFrame(x,y,w,h,21);
    c.drawImage(img,sx*2,sy*2,sw*2,sh*2,x,y,w,h);
    if (s.key==='finish') {
      // Follow the exact glyph runs of the changed sentence, including wrapped lines.
      const marks=shots.finish.marks;
      const span=marks.reduce((sum,r)=>sum+r[2],0);
      let covered=span*between(t,43.56,44.65);
      for (const [a,b,u,v] of marks) {
        const start=x+(a-sx)*w/sw,base=y+(b+v-sy)*h/sh;
        if (covered>0) opacity(.82,()=>stroke(start,base+3,u*w/sw,clamp(covered/u)));
        covered-=u;
      }
    }
    if(s.cursor) {
      const px=x+(s.cursor[0]-sx)*w/sw,py=y+(s.cursor[1]-sy)*h/sh;
      const drag=/^(chapters|note|memory|resize)-/.test(s.key);
      if(drag) wash(px,py,115,'#bceaca23');
      if (s.key.startsWith('selection-')) {
        line(px,py-19,px,py+19,gold,3);line(px-6,py-19,px+6,py-19,gold,3);line(px-6,py+19,px+6,py+19,gold,3);
      } else pen(px,py,t,s.click);
    }
    c.restore();
  }

  // A wider shot keeps the pointer, the empty destination and the landing in a single frame.
  function desk(img,s,t) {
    const floating=t>=11.9;
    const wideTitle=floating?txt('拖出设定笔记，拉宽浮窗。','Float the note. Resize it.'):
      txt('拖动标题，换一栏。','Drag a title across the page.');
    brand(95,83,.85);
    const w=1552,h=843,x=(W-w)/2,y=149;
    const pan=88*between(t,8.15,10.24)-88*between(t,15.39,16.38);
    const sc=w/1340;
    const cn=label(wideTitle,534,102,en?56:51,cream,en?display:serif,en?400:600,en?-.3:2,995);
    hair(563+cn,84,100);
    label(floating?'03    /    07':'02    /    07',1647,99,25,gold,ui,600,2);
    c.save();
    cardFrame(x,y,w,h,21);
    c.drawImage(img,0,2*pan,2680,2*h/sc,x,y,w,h);
    const [px,py]=[x+sc*s.cursor[0],y+sc*(s.cursor[1]-pan)];
    const drag=s.key.match(/^([a-z]+)-(\d+)$/);
    if(drag) {
      const [,key,count]=drag;
      const start=Math.max(0,+count-20);
      c.save();
      c.lineCap='round';
      for(let i=start;i<Number(count);i++) {
        const [a,b]=shots[i?key+'-'+i:key].hit;
        const intensity=(i-start+1)/(count-start);
        opacity(.84*intensity,()=>oval(x+sc*a,y+sc*(b-pan),4.1,4.1,gold));
      }
      c.restore();
      wash(px,py,111,'#f3c87b3b');
    }
    pen(px,py,t,s.click);
    c.restore();
    // The same timeline powers the inline README loop.
    for(let j=0;j<3;j++){
      const start=[6.65,9.05,12.48][j],last=[8.08,10.48,13.77][j],dx=750+j*139;
      line(dx,1032,dx+115,1032,'#a8cdbf5c',3);
      if(t>=start)line(dx,1032,dx+115*between(t,start,last),1032,gold,3);
    }
  }

  function conversation(img,back,s,t) {
    const note=t<31.77, question=['question','request'].includes(s.key);
    const [cx,cy,cw]=shots.edit.selection;
    const card=note?shots.together.note:[cx-92,cy-68,cw+184,126];
    const draw=(source,rect,x,y,w,angle)=>{
      const [sx,sy,sw,sh]=rect,h=sh*w/sw;
      c.save();c.translate(x+w/2,y+h/2);c.rotate(angle);c.translate(-w/2,-h/2);
      cardFrame(0,0,w,h,19);
      c.drawImage(source,2*sx,2*sy,2*sw,2*sh,0,0,w,h);
      if (source===back && !note) {
        const edge=c.createLinearGradient(0,0,w,0);
        for(const [p,color] of [[0,'#121618'],[.155,'#12161800'],[.85,'#12161800'],[1,'#121618']]) edge.addColorStop(p,color);
        box(0,0,w,h,edge);
      }
      c.restore();
    };
    const appear=between(t,note?26.06:34.43,note?26.55:34.94);
    const swap=between(t,note?28.36:36.78,note?28.86:37.18);
    wash(1175,580,740,'#4cbea925');
    draw(back,card,598,126-swap*13,859,-.045);
    const rect=question?[920,649,420,261]:note?[920,54,420,en?302:277]:[920,en?353:328,420,191];
    const width=question?965:1080,scale=width/420;
    const y=(question?336:note?(en?159:215):414)+42*(1-(question?appear:swap));
    const x=1813-width;
    draw(img,rect,x,y,width,0);
    if(s.cursor) {
      const a=x+(s.cursor[0]-920)*scale;
      const b=y+(s.cursor[1]-rect[1])*scale;
      pen(a,Math.min(956,b),t,s.click);
    }
  }
  function title(img,reference,t,poster) {
    backdrop(t);
    wash(1370,476,888,'#28796ca1');
    for(let i=0;i<4;i++) {
      const radius=367+i*86;
      oval(1370,503,radius,radius,null,'#a3d0bf40',1.3);
      const a=t*.12+.28+i*1.75;
      oval(1370+radius*Math.cos(a),503+radius*Math.sin(a),4,4,gold);
    }
    const pieces=[
      [reference,[...shots.balanced.chapter.slice(0,3),206],1005,109,en?432:395,-.075],
      [reference,[...shots.balanced.lib.slice(0,3),410],1389,242,422,.058],
      [reference,[...shots.balanced.memory.slice(0,3),239],889,386,en?379:349,-.047],
      [img,shots.together.note,1098,575,en?570:591,.018],
    ];
    for(const [i,[source,rect,x,y,width,angle]] of pieces.entries()){
      const appear=poster?1:between(t,i*.29-.36,i*.29+.58);
      if (!appear) continue;
      const [sx,sy,sw,sh]=rect,h=width*sh/sw;
      c.save();
      c.globalAlpha=appear;
      c.translate(x+width/2+(1-appear)*(i%2?195:-105),y+h/2+5*Math.sin(t*1.5+i)+(1-appear)*153);
      c.rotate(angle+(1-appear)*(i%2?.13:-.13));
      c.scale(.94+.06*appear,.94+.06*appear);
      cardFrame(-width/2,-h/2,width,h,15);
      c.drawImage(source,sx*2,sy*2,sw*2,sh*2,-width/2,-h/2,width,h);
      c.restore();
    }
    brand(106,116,1);
    label(txt('沉浸写作    /    OBSIDIAN','A WORKSPACE FOR OBSIDIAN'),108,334,en?24:27,mint,ui,600,3);
    label(txt('你的故事，','Your story.'),99,492,en?136:121,cream,en?display:serif,en?400:600,en?-4:1,735);
    label(txt('你的工作台。','Your workspace.'),99,645,en?116:121,gold,en?'Georgia, serif':serif,en?'italic 400':600,en?-6:1,en?706:743);
    hair(110,734,98);
    label(txt('自由组合面板，随处唤起 AI。','Arrange your panels. Ask AI in place.'),109,818,en?34:40,slate,ui,400,.3,730);
    if (poster==='cover') {
      oval(149,942,47,47,'#eec48125');
      oval(149,942,39,39,gold);
      path([[139,923],[139,961],[169,942]],'#0a2130');
      label(txt('播放短片','Play film'),218,954,34,cream,ui,520,1.5);
      label('00:48',en?413:397,953,30,mint,ui,500,1.2);
    }
    opacity(between(t,.65,1.55),()=>pen(lerp(1798,1538,between(t,.6,2.45)),lerp(920,648,between(t,.6,2.45)),t,2.37));
  }
  function end(t) {
    coast(t,[],.41,.38);
    const k=between(t,45.05,45.72);
    brand(120,164,1.03,false);
    opacity(.56+.44*k,()=>{
      wordmark(105,515+(1-k)*19,155);
      label(txt('桌面随你摆，故事由你写。','Make the space yours.'),118,625,en?56:48,cream,en?display:serif,500,1,865);
      hair(120,722,90);
      label('github.com/yohanchen1/novel-studio',247,733,28,mint,ui,500,1);
    });
  }
  return async function paint(mode,time) {
    const t=timeFor(mode,time);
    const s=at(t);
    if (s.key==='intro' || mode==='poster') {
      const [a,b]=await Promise.all([picture('together'),picture('balanced')]);
      title(a,b,t,mode==='cover'?'cover':mode==='poster');
    } else if (s.key==='end') end(t);
    else {
      backdrop(t);
      const img=await picture(s.key);
      if (t>=6.09 && t<16.8) desk(img,s,t);
      else {
        guide(t);
        if (['question','answer','request','proposal'].includes(s.key)) {
          conversation(img,await picture(t<31.77?'ask':'edit'),s,t);
        } else productShot(img,s,t);
      }
    }
    if (mode==='film') {
      for (const edit of [2.85,23.22,31.77,45.05]) {
        const d=Math.abs(t-edit);
        if (d<.19) {
          opacity(1-between(d,0,.19),()=>box(0,0,W,H,'#0e2730'));
          const p=(t-edit)/.19;
          if (Math.abs(p)>.02) path([[0,0],[Math.abs(p)*60,0],[0,H]],'#edc27d55');
        }
      }
    }
    return canvas;
  };
};
