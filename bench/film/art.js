'use strict';
window.filmArt=function filmArt(canvas,lang){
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
  return {en,txt,c,W,H,pi,coast,grain,wash,box,line,oval,path,grad,cream,gold,mint,sea,slate,display,serif,ui,clamp,ease,between,lerp,opacity,label,brand,wordmark,hair,round,pen,stroke};
};
