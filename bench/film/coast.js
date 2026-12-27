'use strict';
// All scenery is drawn in world coordinates. A fixed seed keeps the ink and glass stable.
window.coast = function coast(ctx) {
  const tau=Math.PI*2, sin=Math.sin, cos=Math.cos, W=1920, H=1080;
  const layer = (w=W,h=H) => { const s=document.createElement('canvas');s.width=w;s.height=h;return s; };
  let c=ctx, seed=73821;
  const rnd=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  const ink='#082026', brass='#cf9455', light='#ffdc91';
  function box(x,y,w,h,color) {c.fillStyle=color;c.fillRect(x,y,w,h);}
  function line(x,y,x2,y2,color,width=1) {
    c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke();
  }
  function path(points,color,stroke,width=1) {
    c.beginPath();c.moveTo(...points[0]);
    for(const p of points.slice(1)) c.lineTo(...p);
    if (color) { c.closePath();c.fillStyle=color;c.fill(); }
    if (stroke) { c.strokeStyle=stroke;c.lineWidth=width;c.stroke(); }
  }
  function oval(x,y,rx,ry,color,stroke,width=1) {
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);
    if(color){c.fillStyle=color;c.fill();}
    if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
  }
  function wash(x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    box(x-r,y-r,r*2,r*2,g);
  }
  function grad(y1,y2,stops) {
    const g=c.createLinearGradient(0,y1,0,y2);
    stops.forEach((p,i)=>g.addColorStop(i/(stops.length-1),p));return g;
  }
  function sprig(x,y,len,angle,col,leaves=9) {
    c.save();c.translate(x,y);c.rotate(angle);
    const bend=(rnd()-.5)*len*.55;
    c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(0,-len*.6,bend,-len);
    c.lineWidth=Math.max(1,len/62);c.strokeStyle=col;c.stroke();
    for(let i=2;i<leaves*2;i++) {
      const t=i/(2*leaves), d=(i%2?1:-1)*len*.15*(.35+sin(t*Math.PI))*(.75+.5*rnd());
      const a=t*t*bend,b=-len*t,tipY=b-Math.abs(d)*(.76+t);
      c.beginPath();c.moveTo(a,b);c.quadraticCurveTo(a+d*.35,b-Math.abs(d),a+d,tipY);
      c.quadraticCurveTo(a+d*.8,b,a,b);c.fillStyle=col;c.fill();
    }
    c.restore();
  }
  function greenhouse() {
    // Cast-iron winter garden, two side rooms and a ribbed lantern.
    c.save();c.translate(1410,706);
    const glass=(x,y,w,h,hot)=>{
      const t=rnd();
      box(x,y,w,h,grad(y,y+h,hot?
        [t<.3?'#7d5b38':'#99713c','#f2b452',t<.5?'#ffdd87':'#ffc96e','#815330']:
        [t<.5?'#153942':'#29494b','#5b6a55',t<.5?'#d09652':'#b37f4c','#364338']));
      if(t>.46)path([[x,y],[x+w*.7,y],[x,y+h*.8]],'#fff6b414');
    };
    for(const flip of [-1,1]){
      c.save();c.scale(flip,1);
      path([[82,-8],[82,-181],[298,-181],[323,-155],[323,-8]],ink);
      for(let j=0;j<9;j++){
        const x=86+j*24;
        glass(x,-163,21,148,j<5 || rnd()>.6);
        path([[x-6,-212],[x+15,-212],[x+46,-169],[x+22,-169]], j%3?'#2a4e51':'#436763',ink,2);
        line(x,-210,x+31,-170,'#dfbb79aa',1.2);
      }
      for(let j=0;j<45;j++) sprig(91+rnd()*209,-16,25+rnd()*90,rnd()*1.5-.6,j%2?'#182e29':'#283b31',6);
      for(let j=0;j<=9;j++){
        const x=84+24*j;box(x,-166,4,157,ink);box(x,-165,1,153,brass);
        if(j%3===0){box(x-2,-167,7,157,ink);box(x-5,-167,13,8,'#132828');}
      }
      for(const h of [-170,-151,-114,-59,-28,-17])box(82,h,226,h===-170?8:3,ink);
      box(84,-172,226,2,'#dfbd76');box(73,-217,215,6,ink);box(73,-217,215,1,light);
      for(let i=0;i<=5;i++) line(83+39*i,-217,83+39*i,-227,ink,2);
      line(84,-225,278,-225,ink,2);
      c.restore();
    }
    const roof=grad(-365,-191,['#26454b','#3b665f','#77947c','#d89c53']);
    c.beginPath();c.moveTo(-136,-192);c.bezierCurveTo(-134,-325,-50,-300,-30,-358);
    c.lineTo(30,-358);c.bezierCurveTo(50,-300,134,-325,136,-192);c.fillStyle=roof;c.fill();
    for(let j=-6;j<=6;j++){
      const q=sin(j*Math.PI/12);
      c.beginPath();c.moveTo(q*29,-359);c.bezierCurveTo(q*47,-302,q*133,-326,q*136,-194);
      c.strokeStyle=ink;c.lineWidth=4;c.stroke();c.strokeStyle='#ffcf7780';c.lineWidth=1.1;c.stroke();
    }
    for(const [y,w] of [[-337,41],[-312,74],[-287,107],[-258,124],[-223,134],[-204,136]]) {
      line(-w,y,w,y,ink,2.8);line(-w,y-2,w,y-2,'#deb96c94');
    }
    for(let j=-5;j<5;j++) glass(26*j,-196,25.5,185,Math.abs(j)<4);
    wash(-8,-99,122,'#ffdd88c5');
    for(let j=-4;j<=4;j++){
      const x=j*26+8, b=-158+rnd()*37;
      line(x,-191,x,b,ink,1.4);
      path([[x-6,b],[x,b-7],[x+6,b]],ink);oval(x,b+1,3,4,'#fff5bd');wash(x,b+3,18,'#ffe596b9');
    }
    for(let j=0;j<75;j++){
      const x=(rnd()<.5?1:-1)*(28+96*rnd());
      sprig(x,-12,37+104*rnd(),(rnd()-.5)*1.24,j%3?'#263729':'#152826',7);
    }
    for(let j=-5;j<=5;j++){
      const x=26*j;
      box(x-3,-198,6,184,ink);box(x-2,-191,1,173,'#c99757');
      box(x-6,-199,12,12,ink);box(x-5,-171,10,6,ink);
      if(j<5) {
        line(x,-190,x+25,-168,ink,1.6);line(x,-168,x+25,-190,ink,1.6);
      }
    }
    for(const y of [-203,-194,-167,-116,-67,-26,-17])box(-139,y,278,y===-203?9:4,ink);
    box(-141,-205,282,2,light);box(-138,-15,276,15,ink);
    box(-27,-118,54,101,ink);
    for(const x of [-23,2]) {
      glass(x,-111,21,72,true);box(x,-82,21,3,ink);
      box(x,-34,21,14,'#594b30');oval(x<0?-5:5,-51,2,2,light);
    }
    box(-36,-363,72,8,ink);box(-24,-393,48,31,ink);
    for(let i=-2;i<2;i++)box(i*10+1,-390,8,27,'#ffd476');
    path([[-35,-392],[-12,-404],[0,-428],[12,-404],[35,-392]],ink);
    line(0,-415,0,-462,ink,3);line(-20,-443,24,-443,ink,2.7);
    path([[25,-443],[14,-448],[14,-438]],ink);path([[-9,-443],[-21,-451],[-21,-435]],ink);
    oval(0,-461,3,3,ink);wash(0,-376,39,'#ffbc5592');
    // Pilings, rails, moorings.
    box(-362,-15,710,20,ink);box(-362,-16,710,2,'#deae65');
    for(let j=-7;j<7;j++){
      const x=j*49;box(x,0,10,51,ink);line(x,5,x+49,50,ink,4);
      if(j%2)line(x+49,4,x,52,ink,3);
    }
    for(let j=-10;j<11;j++){
      const x=j*35;box(x,-45,3,32,ink);
      if(j!==-1 && j<10 && j!==0)line(x,-42,x+35,-42,ink,2);
    }
    for(const flip of [-1,1]){
      c.save();c.scale(flip,1);
      for(let j=0;j<40;j++)sprig(302+rnd()*38,-14,26+104*rnd(),(rnd()-.33)*1.45,ink);
      c.restore();
    }
    c.restore();
  }
  const sky=layer(), ocean=layer(), grain=layer(), stars=[];
  c=sky.getContext('2d');
  box(0,0,W,H,grad(0,740,['#05111e','#102b3b','#245056','#66927d','#d7b577']));
  wash(1430,525,685,'#ffd7766a');
  for(let i=0;i<440;i++) {
    const x=W*rnd(),y=600*rnd(),r=.45+rnd()*1.2;
    oval(x,y,r,r,'#ffeece65');
    if(i%9===0)stars.push([x,y,r*2,rnd()*tau]);
  }
  // Chart rings and a printed moon.
  for(const r of [252,261,315,398])oval(1410,390,r,r,null,'#ffe5aa57',1.15);
  for(let j=0;j<144;j++){
    const a=j*tau/144,d=261+(j%6?4:11);
    line(1410+261*cos(a),390+261*sin(a),1410+d*cos(a),390+d*sin(a),'#f9d1827a',1.2);
  }
  wash(1410,389,404,'#ffdf7bb8');
  oval(1410,389,218,218,grad(174,591,['#fff6cd','#ffe5a0','#ecae64']));
  c.save();c.clip();
  for(let i=0;i<3600;i++){
    const x=1190+rnd()*443,y=171+rnd()*436;
    line(x,y,x+2+rnd()*10,y,'#af773a14',1);
  }
  c.restore();
  for(let j=0;j<65;j++) {
    const x=rnd()*2200-160,y=309+rnd()*339,w=24+220*rnd();
    path([[x-w,y+4],[x-.34*w,y-3],[x,y-6],[x+w,y+4]],'#f7dfaf15');
  }
  for(let j=0;j<4;j++){
    const pts=[[0,756]];
    for(let x=0;x<=W+9;x+=10){
      const y=579+j*41+33*sin(x/102+j*2)+25*sin(x/240)+12*sin(x/39)+rnd()*7;
      pts.push([x,y]);
    }
    pts.push([W,756]);path(pts,['#537367','#385c55','#244b49','#153234'][j]);
  }
  for(let j=0;j<320;j++){
    const x=1800+(rnd()-.5)*330,h=36+rnd()*70,y=689+35*cos(x/79);
    path([[x-7,y+32],[x,y-h],[x+7,y+32]],'#20423f');
  }
  for(let i=0;i<14;i++) {
    const x=1600+rnd()*400;
    box(x,650+rnd()*38,4,2,'#e8bd78');
  }
  greenhouse();
  c=ocean.getContext('2d');
  box(0,737,W,343,grad(737,1080,['#29595b','#153d48','#091f2d','#051623']));
  c.save();c.translate(0,1474);c.scale(1,-1);c.globalAlpha=.37;
  c.drawImage(sky,0,394,W,343,0,394,W,343);c.restore();
  c=grain.getContext('2d');
  const noise=c.createImageData(W,H);
  for(let i=0;i<noise.data.length;i+=4) {
    const b=rnd()>.56?255:0;
    noise.data[i]=b;noise.data[i+1]=b;noise.data[i+2]=b;noise.data[i+3]=rnd()*15;
  }
  c.putImageData(noise,0,0);c=ctx;
  const waves=Array.from({length:3200},()=>[rnd()*W,Math.pow(rnd(),1.7),rnd(),rnd()*tau]);
  const flecks=Array.from({length:90},()=>[rnd()*W,rnd()*H,rnd()*tau]);
  function draw(t,hits=[],glow=0,texture=1) {
    seed=7241;
    const a=t*tau/6;
    c.drawImage(sky,0,0);
    for(const [x,y,r,p] of stars){
      c.save();c.globalAlpha=.5+.49*sin(a+p);
      line(x-r*2,y,x+r*2,y,'#ffe2a9',1);line(x,y-r*2,x,y+r*2,'#ffe2a9',1);c.restore();
    }
    // Three swifts wheel over the glass dome.
    for(let i=0;i<6;i++){
      const x=1010+i*37+53*sin(a+i*.17),y=313-i*22+26*cos(i*2+a),s=9+i%3*4;
      const wing=s*(.36+.4*sin(4*a+i));
      c.beginPath();c.moveTo(x-s,y-wing);c.quadraticCurveTo(x-3,y-2,x,y+3);
      c.quadraticCurveTo(x+3,y-1,x+s,y-wing-2);c.strokeStyle='#143234';c.lineWidth=2.6;c.stroke();
    }
    for(let y=737;y<H;y+=3){
      const h=(y-737)/343, dx=(3+16*h)*(sin(y/14+a)+sin(y*.41-2*a)+.7*sin(y/3+a*3));
      c.drawImage(ocean,0,y,W,3,dx-44,y,W+88,3);
    }
    for(const [x,h,l,phase] of waves){
      const y=737+338*h+sin(phase+a)*(1+5*h),u=x+sin(phase+a)*(2+h*16);
      const m=sin(phase+2*a);
      const shine=(Math.abs(u-1420)<(65+165*h)*l || (Math.abs(u-1420)<302&&l>.66&&h<.6));
      const w=(3+48*h)*(.74+.26*m)*l+1.5;
      line(u,y,u+w,y-.8*m,shine?(m>.2?'#f6ce76b8':'#ffbd6461'):(l>.65?'#81beb245':'#031c2a79'),.8+1.75*h);
    }
    // Red tide post and its swinging mallet.
    c.save();c.translate(1009,845);
    for(let j=0;j<6;j++)oval(0,0,42+j*31+6*cos(a),6+j*5+sin(a),null,j%2?'#7dbfb279':'#debb6770',1.3);
    for(const h of hits){
      const k=(t-h)/1.9;
      if(k>0&&k<1){
        c.save();c.globalAlpha=1-k;
        oval(0,0,26+360*k,6+63*k,null,light,3-k*2);c.restore();
      }
    }
    const hit=hits.reduce((b,h)=>b+Math.exp(-Math.pow((t-h)/.1,2)),0);
    box(-13,-158,26,158,'#431f1e');box(-8,-158,17,158,'#c35332');box(-6,-158,4,139,'#f59752');
    for(let j=0;j<4;j++)box(-13,-135+31*j,26,5,j%2?'#f1c789':'#402d29');
    oval(0,-159,13,4,'#ecb56c');box(-18,-10,37,12,ink);
    c.save();c.translate(0,-159);c.rotate(.48-.51*hit+.05*sin(a));box(-57,-4,104,7,ink);
    box(-61,-11,17,22,'#543829');box(-59,-11,4,22,'#ab6b38');c.restore();
    line(40,-140,49,-1,'#dab876',2);
    wash(0,-158,32+85*hit,'#ffb05280');oval(0,-162,3+2*hit,3+2*hit,'#ffefac');c.restore();
    for(let i=0;i<46;i++)sprig(1820+rnd()*154,1108,60+rnd()*256,-.6+rnd()*.9+.05*sin(a+i),i%4?ink:'#20433b',10);
    const veil=c.createLinearGradient(0,0,1300,0);
    veil.addColorStop(0,'#041421fa');veil.addColorStop(.52,'#041923ea');veil.addColorStop(.85,'#05172240');veil.addColorStop(1,'#04172200');
    box(0,0,W,H,veil);
    for(const [x,y,p] of flecks) {
      const r=1+1.3*(1+sin(a+p));oval(x+15*sin(p+a),y+20*cos(a+p),r,r,'#f9d58667');
    }
    if(glow>0) { c.save();c.globalAlpha=glow;wash(1400,400,1100,'#ffae6357');c.restore(); }
    c.save();c.globalAlpha=texture;c.drawImage(grain,0,0);c.restore();
  }
  return {draw,grain,wash,box,line,oval,path,grad};
};
