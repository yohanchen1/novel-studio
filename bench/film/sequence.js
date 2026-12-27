'use strict';
window.sequence = function sequence(canvas,lang,screens,targets){
  const en=lang==='en', txt=(zh,english)=>en?english:zh;
  const c=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const W=1920,H=1080,pi=Math.PI;
  const {draw:coast,grain,wash,box,line,oval,path,grad}=window.coast(c);
  const cream='#f8f2db',gold='#f2c67d',mint='#9edec8',sea='#071823',slate='#bdd2cd';
  const display='"Baskerville Old Face", Georgia, "Noto Serif SC", SimSun, serif';
  const serif='"Noto Serif SC", SimSun, Georgia, serif';
  const ui='"Segoe UI", "Noto Sans SC", "Microsoft YaHei", sans-serif';
  const clamp=x=>Math.min(1,Math.max(0,x));
  const ease=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10);};
  const between=(t,a,b)=>ease((t-a)/(b-a));
  const lerp=(a,b,x)=>a+(b-a)*x;
  function opacity(amount,paint){
    if(amount<=0)return;
    c.save();c.globalAlpha*=clamp(amount);paint();c.restore();
  }
  function label(s,x,y,size,color=cream,font=ui,style=500,tracking=0,limit=Infinity){
    c.save();c.textAlign='left';c.textBaseline='alphabetic';c.font=style+' '+size+'px '+font;
    c.letterSpacing=tracking+'px';c.fillStyle=color;
    const width=c.measureText(s).width;
    if(width>limit) {c.translate(x,y);c.scale(limit/width,limit/width);c.fillText(s,0,0);}
    else c.fillText(s,x,y);
    c.restore();return Math.min(width,limit);
  }
  function brand(x,y,s=1,word=true) {
    c.save();c.translate(x,y);c.scale(s,s);
    c.lineCap='round';c.lineJoin='round';c.strokeStyle=gold;c.lineWidth=2.9;
    for (let i=0;i<3;i++) {
      const y0=9*i;
      c.beginPath();c.moveTo(0,y0);c.bezierCurveTo(13,y0-6,21,y0+4,29,y0+5);
      c.bezierCurveTo(37,y0+4,45,y0-6,58,y0);c.stroke();
    }
    path([[29,-4],[22,-14],[29,-27],[36,-14]],gold);
    oval(29,-14,2.7,2.7,sea);
    if(word)label('Novel Studio',81,15,48,cream,display,400,-1.4);
    c.restore();
  }
  function wordmark(x,y,n){
    const first=label('Novel',x,y,n,cream,display,400,-n*.038);
    label('Studio',x+first+n*.19,y,n,gold,'Georgia, "Times New Roman", serif','italic 400',-n*.058);
  }
  function hair(x,y,w=132) {
    line(x,y,x+w,y,'#eec586ad',1.5);path([[x+w-1,y],[x+w+5,y-4],[x+w+11,y],[x+w+5,y+4]],gold);
  }
  function hero(t) {
    coast(t);
    brand(132,262,1.16,false);
    label('OBSIDIAN    /    DESKTOP',231,272,24,mint,ui,600,5);
    wordmark(120,463,150);
    label(txt('把前文和设定，放在落笔的地方。','Your draft, with every clue in reach.'),132,570,en?44:42,cream,en?display:serif,500,en?.2:2,830);
    oval(169,733,37,37,gold);
    path([[161,718],[161,748],[185,733]],sea);
    label(txt('完整短片','Short film'),228,745,en?32:31,cream,ui,600,en?0:2);
    const split=en?421:392;
    line(split,710,split,757,'#e6d5a080',1.3);
    label(txt('潮汐温室','Tideglass'),split+30,745,32,gold,en?display:serif,en?'italic 400':500,en?.4:3);
    label('00:40',split+(en?183:204),744,25,slate,ui,500,2);
  }
  function bookend(t,closing=false) {
    const progress=between(t,0,.86);
    coast(t,closing?[]:[.75,1.375,2],closing ? .65 : 0,.3);
    brand(114,107,.92);
    const shift=(1-progress)*35;
    opacity(.25+.75*progress,()=>{
      c.save();c.translate(0,shift);
      if(closing) {
        wordmark(114,515,151);
        label(txt('在 Obsidian 里，写完你的长篇。','Finish your story in Obsidian.'),128,626,en?48:43,cream,en?display:serif,500,1,845);
        hair(130,721,90);
        label('github.com/yohanchen1/novel-studio',253,732,28,mint,ui,500,1);
      } else {
        label(txt('潮汐温室    /    第一章','TIDEGLASS    /    CHAPTER 01'),128,346,en?27:29,mint,ui,600,4);
        hair(128,393,90);
        label(txt('谁敲了三下？','Who knocked'),117,557,en?128:121,cream,en?display:serif,en?400:600,en?-3:2,830);
        if(en)label('three times?',118,693,119,gold,'Georgia, serif','italic 400',-5);
        else label('凌晨四点，温室外传来一阵闷响。',128,679,39,gold,serif,500,1);
        for (let i=0;i<3;i++){
          const u=clamp((t-.75-.625*i)/.33);
          oval(139+i*55,798,7,7,u>0?gold:null,gold,1.4);
          opacity(1-u,()=>oval(139+i*55,798,7+19*u,7+19*u,null,gold,1.5));
        }
      }
      c.restore();
    });
  }
  function round(x,y,w,h,r=12){
    c.beginPath();c.roundRect(x,y,w,h,r);
  }
  function pen(x,y,t,hit) {
    const d=t-hit;
    c.save();c.translate(x,y);
    if(d>=0&&d<.6){
      opacity(1-d/.6,()=>oval(0,0,13+81*d,13+81*d,null,gold,3));
    }
    const z=1-.23*Math.exp(-Math.pow(d/.085,2));c.scale(z,z);
    c.shadowColor='#020609bf';c.shadowBlur=7;c.shadowOffsetY=3;c.lineJoin='round';
    path([[0,0],[5,37],[13,27],[22,45],[29,41],[20,24],[34,23],[0,0]],cream,'#092028',2.7);
    c.restore();
  }
  function stroke(x,y,w,t) {
    c.save();c.lineCap='round';c.strokeStyle=gold;c.lineWidth=4.4;
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+w*t*.52,y-3*t,x+w*t,y+1);c.stroke();c.restore();
  }
  function backdrop(t){
    box(0,0,W,H,grad(0,H,['#0c2531','#071a25','#061723']));
    wash(1460,290,830,'#28746670');
    for(let j=0;j<3;j++){
      const r=437+105*j+11*Math.sin(t*.8);
      oval(1440,520,r,r,null,'#a4caad23',1.3);
    }
    for(let j=0;j<13;j++){
      c.beginPath();
      for(let x=0;x<=1950;x+=15){
        const y=950+j*13+44*Math.sin(x*.0052+t*.55+j*.115)+34*Math.sin(x*.002-t*.39);
        if(!x)c.moveTo(x,y);else c.lineTo(x,y);
      }
      c.strokeStyle=j%4?'#aecaa91b':'#edce932e';c.lineWidth=1.3;c.stroke();
    }
    opacity(.19,()=>c.drawImage(grain,0,0));
  }
  function heading(index,title) {
    brand(110,92,.76);
    const total=label(index,1375,97,23,gold,ui,600,3);
    line(1399+total,76,1399+total,104,'#a4cbb780',1.5);
    label(title,1428+total,99,27,mint,ui,600,en?.6:2,330);
  }
  // Use a moving matteline along a crest. No cross-fades between different lines of text.
  function reveal(k,render){
    if(k<=0)return;
    if(k>=1)return render();
    c.save();
    const edge=lerp(2240,-410,k);
    const crest=new Path2D();
    crest.moveTo(2260,-30);crest.lineTo(edge,-30);
    crest.bezierCurveTo(edge-450,310,edge+305,790,edge-235,1110);
    crest.lineTo(2260,1110);crest.closePath();
    c.save();c.clip(crest);render();c.restore();
    c.strokeStyle=gold;c.lineWidth=4;c.stroke(crest);c.restore();
  }
  function textBlock(t,at,top,first,second,note,note2=''){
    const a=between(t,at,at+.55);
    opacity(a,()=>{
      c.save();c.translate(119+(1-a)*-36,0);
      hair(3,306,70);
      label(top,104,318,30,mint,ui,600,en?1:3,720);
      label(first,0,480,en?99:94,cream,en?display:serif,en?400:600,en?-1.7:1.4,828);
      label(second,-1,620,en?94:98,gold,en?'Georgia, serif':serif,en?'italic 400':600,en?-3.1:1.6,831);
      label(note,3,746,en?37:38,slate,ui,400,en?0:1,815);
      if(note2)label(note2,3,804,en?37:38,slate,ui,400,en?0:1,815);
      c.restore();
    });
  }
  function frameUI(key,sx,sy,sw,sh,x,y,w,corner=18){
    const h=sh*w/sw;
    c.save();c.shadowColor='#01091570';c.shadowOffsetY=26;c.shadowBlur=49;
    c.fillStyle='#121619';round(x,y,w,h,corner);c.fill();c.restore();
    c.save();round(x,y,w,h,corner);c.clip();
    c.drawImage(screens[key],2*sx,2*sy,2*sw,2*sh,x,y,w,h);
    c.restore();round(x,y,w,h,corner);c.strokeStyle='#8ea99b90';c.lineWidth=1.6;c.stroke();
  }
  function flyChapter(t){
    const a=between(t,4.12,5.65);
    const y=163+(1-a)*58;
    const x=101,z=1718/1340;
    const next=targets.workspace.next;
    const k=between(t,5,6.43);
    const h=6.58;
    backdrop(t); heading('01',txt('沉浸写作','Writing mode'));
    opacity(between(t,4.2,4.9),()=>label(txt('切到第二章，参考资料留在原位。','Turn to chapter two. Keep your notes open.'),468,103,43,cream,en?display:serif,500,.3,814));
    frameUI(t<h?'workspace':'chapter',0,0,1340,646,x,y,z*1340);
    const px=x+(next[0]+84)*z,py=y+(next[1]+17)*z;
    opacity(between(t,4.86,5.28)*(1-between(t,7.18,7.74)),()=>{
      pen(lerp(760,px,k),lerp(612,py,k)-83*Math.sin(k*pi),t,h);
    });
    opacity(between(t,6.94,7.2),()=>{
      stroke(x+288*z,y+158*z,en?277:171,between(t,6.94,7.6));
    });
  }
  // Crop only real panel bounds, obtained from the rendered release. Hit points follow the controls.
  function inspector(t,refs=false) {
    const firstSwitch=14.4;
    const through=15.45,open=17.1,clock=22.92;
    const endIntro=between(t,8.0,8.92);
    const back=between(t,20.35,21.24);
    const handoff=between(t,22.92,23.63);
    const zoom=between(t,16.8,19.37);
    const sw=targets.belief.memory[2];
    const inspect=between(t,9.55,11.94);
    const z=refs?2.09:2.03+inspect*.25+zoom*.14;
    const x=refs?1041+(1-back)*97:1069+(1-endIntro)*124-inspect*60-zoom*34;
    const y=(refs?161:158+(1-endIntro)*228+zoom*24)+Math.sin(t*.65)*4;
    const [sx,sy]=targets.belief.memory;
    let key=t<10.5?'chapter':t<through?'belief':t<open?'past':'quote';
    if(refs)key=t<clock?'catalog':'reference';
    const top=refs?targets.catalog.library[1]:sy;
    const height=refs?targets.catalog.library[3]:396-58*inspect-38*zoom;
    const shift=targets.reference.note[1]-targets.catalog.library[1];
    backdrop(t);heading(refs?'03':'02',!refs?txt('全局记忆','Story memory'):txt('作品相关','References'));
    if(t<firstSwitch)opacity(1-between(t,13.85,firstSwitch),()=>{
      textBlock(t,8.26,txt('第二章   /   潮尺','CHAPTER 02    /    THE GAUGE'),
        txt('岑露以为，','Cen Lu thinks'),txt('堤外有人。','someone is there.'),
        txt('在全局记忆里搜「木槌」。','Search story memory for “mallet”.'),
        txt('第二章的记录标着「角色误解」。','The author marked her belief as mistaken.'));
    });
    if(t>=firstSwitch&&!refs){
      textBlock(t,firstSwitch,txt('第一章   /   浮标','CHAPTER 01    /    THE BUOY'),
        txt('她当时','What did she'),txt('听见了什么？','actually hear?'),
        txt('选「截至第 1 章」，展开引文。','Set the cutoff to chapter one.'),
        txt('原句里，只有三声木槌响。','Open the quote. Just three knocks.'));
    }
    if(refs)textBlock(t,20.37,txt('设定集   /   潮汐钟','WORLDBUILDING    /    TIDE CLOCK'),
      txt('什么能让它','What makes it'),txt('连响三下？','strike three times?'),
      txt('点开「潮汐钟」，对照设定。','Open the tide clock note beside the draft.'),
      txt('风浪只会让它响一次。','A wave can only sound it once.'));
    c.save();
    if(t<clock)frameUI(key,sx,top,sw,height,x,y,sw*z);
    else {
      const rise=handoff*shift;
      frameUI('reference',sx,top+rise,sw,height+handoff*19,x,y,sw*z);
    }
    function point(rect,dx,dy=.5,offset=0){
      const [a,b,w,h]=rect;return [x+(a-sx+dx*w)*z,y+(b-top+dy*h-offset)*z];
    }
    function mark(rect,when,duration,width,offset=0){
      const [a,b]=point(rect,0,1,offset);
      const k=between(t,when,when+duration);
      opacity(k,()=>stroke(a,b+6,width*z,k));
    }
    const search=point(targets.chapter.search,.29);
    const cut=point(targets.chapter.cutoff,.91);
    const sum=point(targets.past.summary,.155);
    const clk=point(targets.catalog.clock,.51);
    if(t<13.9) {
      const s=between(t,9.14,10.08);
      opacity(between(t,9,9.32)*(1-between(t,10.42,10.86)),()=>pen(search[0]+(1-s)*309,search[1]+(1-s)*320,t,10.18));
      if(t>=10.5&&t<11.14){
        const [a,b]=point(targets.chapter.search,0,0);
        const w=22+Math.floor(clamp((t-10.5)/.58)*(en?6:2))*(en?6.1:12);
        box(a+w*z,b+4,(130-w)*z,z*25,'#181e21');
        box(a+w*z,b+10,2.4,41,mint);
      }
      opacity(1-between(t,13.5,13.9),()=>mark(targets.belief.truth,11.39,.68,targets.belief.truth[2]));
    }
    if(t>=13.9&&t<19){
      const s=between(t,14.29,15.3),r=between(t,15.92,16.96);
      opacity(between(t,14.25,14.68)*(1-between(t,17.36,17.87)),()=>{
        const a=lerp(cut[0]+97,cut[0],s),b=lerp(cut[1]+269,cut[1],s);
        pen(lerp(a,sum[0],r)+51*Math.sin(pi*r),lerp(b,sum[1],r),t,t<16?through:open);
      });
    }
    if(t>=open&&!refs)mark(targets.quote.quote,17.58,.8,en?201:146);
    if(refs){
      const s=between(t,21.56,22.78);
      opacity(between(t,21.43,21.98)*(1-between(t,23,23.3)),()=>{
        pen(clk[0]+(1-s)*326,clk[1]-(1-s)*224-handoff*shift*z,t,clock);
      });
      if(t>=23.75){
        const [a,b]=point(targets.reference.rule,0,0,shift);
        const h=targets.reference.rule[3]*z;
        const q=between(t,23.83,24.45);
        opacity(q,()=>{
          box(a-8,b-3,(targets.reference.rule[2]+6)*z*q,h+4,'#f4c57718');
          line(a-9,b-3,a-9,b-3+(h+5)*q,gold,5);
        });
      }
    }
    c.restore();
  }

  function gauge(t){
    backdrop(t);heading('04',txt('潮汐温室','Tideglass'));
    const p=between(t,26.23,29.11),level=714-291*p;
    const x=1427, y=527;
    const current=(a,n)=>7*Math.sin(.013*a+t*2+n)+5*Math.cos(a*.031-t*2+n);
    textBlock(t,26.06,txt('第二章   /   潮尺','CHAPTER 02    /    THE GAUGE'),
      txt('白线消失了。','The mark is gone.'),txt('是涨潮。','The tide is rising.'),
      txt('“那道白线已经沉到水下。”','“The white mark was underwater.”'));
    for(let i=0;i<90;i++) {
      const theta=i*2*pi/90;
      line(x+358*Math.cos(theta),y+358*Math.sin(theta),x+(i%5?366:379)*Math.cos(theta),
        y+(i%5?366:379)*Math.sin(theta),'#f7cf8f98',1.6);
    }
    oval(x,y,351,351,'#0b202c','#cfaa6c',2);
    c.save();c.clip();
    box(x-355,y-355,710,710,grad(y-370,y+340,['#173f45','#c9b67e','#29616a']));
    wash(x+86,y-100,318,'#ffdfa0ad');
    oval(x+86,y-85,135,135,'#ffe7a9');
    for(let k=0;k<3;k++){
      const pts=[[x-360,880]];
      for(let j=-359;j<370;j+=7){
        pts.push([x+j,542+41*k+48*Math.sin(.009*j+2.3*k)+9*Math.cos(.047*j+.18*k)]);
      }
      pts.push([x+370,880]);path(pts,['#597562','#385559','#264950'][k]);
    }
    box(x-58,212,114,700,'#251e1c');
    box(x-52,211,85,706,'#ad5639');
    box(x+28,211,15,706,'#622f24');
    for(let i=0;i<18;i++)line(x-48+i*4,231,x-46+i*4,875,i%3?'#e4ba6728':'#3c261629',1.4);
    oval(x-1,211,57,11,'#ce8447','#342b1a',3);
    box(x-57,243,111,9,'#112b2e');
    for(let n=-11;n<16;n++) {
      const q=548+n*24;
      box(x-52,q,n%4===0?53:28,3,'#ffce92');
      if(n%4===0&&n!==0)label(String(Math.abs(n/4-5)),x+8,q+10,25,cream,ui,600);
    }
    box(x-58,540,114,17,'#fff8cf');
    line(x-320,548,x-74,548,'#fff8cf',2);
    line(x+72,548,x+312,548,'#fff8cf',2);
    for(let k=0;k<8;k++){
      c.beginPath();c.moveTo(1035,925);
      for(let j=1035;j<1840;j+=3)c.lineTo(j,level+18*k+current(j,k*.73));
      c.lineTo(1840,925);c.closePath();
      c.fillStyle=k?'#0a35454b':'#10616bb5';c.fill();
      c.lineWidth=k?1.3:4;c.strokeStyle=k?'#65afae77':'#faf5bb';c.stroke();
    }
    for(let i=0;i<107;i++){
      const s=Math.sin(i*1857);
      const q=(i*1097-t*(20+i%47)+6000)%530;
      if(868-q>level+18)oval(x+318*s,868-q,1+i%4,1+i%4,null,'#e3e7b785',1.3);
    }
    opacity(.28,()=>c.drawImage(grain,0,0));c.restore();
    oval(x,y,351,351,null,gold,2.3);
  }
  function nextLine(t){
    backdrop(t);heading('05',txt('专注写作','Focus mode'));
    const p=between(t,30.2,31.1),k=between(t,31.6,34.2);
    opacity(p,()=>{
      label(txt('按 F8，收起面板，继续写。','Press F8 to hide the panels and write.'),489,103,43,cream,en?display:serif,500,.5,814);
    });
    const coords=targets.ending.cursor;
    const steps=Math.min(coords.length-1,Math.floor((coords.length-1)*clamp((t-31.37)/2.9)));
    const [tx,ty,th]=coords[steps];
    const s=2.04+.32*k;
    const l=670-(W/2-101)/s;
    const top=70+(1-p)*-85+(en?98:92)*k;
    const y=161+45*(1-p);
    const cw=W-202,ch=821;
    frameUI('ending',l,top,cw/s,ch/s,101,y,cw,18);
    const ux=101+(tx-l)*s,uy=y+(ty-top)*s;
    c.save();round(101,y,cw,ch,18);c.clip();
    if(steps<coords.length-1)box(ux,uy-4,1254,th*s+8,'#121619');
    if((t<34.3 || Math.sin(t*10)>.05) && t>30.89)box(ux+2,uy+5,3.5,th*s-10,mint);
    opacity(.53*k,()=>box(101,y,cw,Math.max(0,uy-y-50),grad(y,uy-50,['#121619','#121619d0','#12161900'])));
    c.restore();
    opacity(between(t,34.12,34.6),()=>stroke(101+(coords[0][0]-l)*s,uy+th*s+7,
      (coords.at(-1)[0]-coords[0][0])*s,between(t,34.12,34.88)));
  }
  function scene(t) {
    const cuts=[
      [0,()=>bookend(t)],[4.14,()=>flyChapter(t)],[7.94,()=>inspector(t)],[20.35,()=>inspector(t,true)],
      [25.79,()=>gauge(t)],[30.03,()=>nextLine(t)],[35.65,()=>bookend(t-35.65,true)],
    ];
    const i=cuts.findLastIndex(([at])=>t>=at);
    if(i && t<cuts[i][0]+.73){
      cuts[i-1][1]();
      reveal(between(t,cuts[i][0],cuts[i][0]+.73),cuts[i][1]);
    }else cuts[i][1]();
    if(t>39.25)opacity(between(t,39.25,40),()=>box(0,0,W,H,'#020c13'));
  }
  const banner=document.createElement('canvas');banner.width=1920;banner.height=796;
  return (kind,t)=>{
    c.save();
    if(kind==='poster')coast(t);
    else if(kind==='hero')hero(t);
    else if(kind==='loop'){
      const p=t<7.6?9.0+t*1.45:20.02;
      inspector(p);
      if(t>=7.5)reveal(between(t,7.5,8),()=>inspector(9));
    }
    else scene(t);
    c.restore();
    if(kind==='hero'){banner.getContext('2d').drawImage(canvas,0,-128);return banner;}
    return canvas;
  };
};
