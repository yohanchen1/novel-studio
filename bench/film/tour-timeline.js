'use strict';
// Timings are in seconds. All targets are measured in the actual 1340 × 910 fixture.
window.tourTimeline=function timeline(data,art) {
  const {clamp,between,lerp,en}=art;
  const center=([x,y,w,h])=>[x+w/2,y+h/2];
  const aim=(key,id='hit')=>center(data[key][id]);
  const full=[670,455,1];
  function at(t) {
    const glide=(a,b,start,end,arc=0)=>{
      const k=between(t,start,end);
      return a.map((n,i)=>lerp(n,b[i],k)-(i===1?arc*Math.sin(Math.PI*k):0));
    };
    function shot(key,cam=full,cursor=null,click=-1) {return {key,cam,cursor,click};}
    function click(key,start,end,cam=full,prior) {
      const goal=aim(key);
      const from=prior ? aim(prior) : [goal[0]-104,goal[1]+95];
      return shot(key,cam,glide(from,goal,start,end-.12,20),end-.08);
    }
    function drag(key,n,start,end) {
      const i=Math.min(n,Math.max(0,Math.round((t-start)*n/(end-start))));
      const name=i?key+'-'+i:key;
      const goal=aim(name);
      const from=[goal[0]-75,goal[1]+57];
      return shot(name,full,glide(from,goal,start-.4,start-.08),start-.045);
    }
    if (t<2.85) return shot('intro');
    if (t<3.96) return click('blank',3.16,3.96,glide(full,[950,215,1.47],3,4.1));
    const pickerZoom=glide([670,455,1.27],[640,484,2.09],3.97,4.54);
    if (t<4.58) return click('picker',4,4.58,pickerZoom);
    if (t<5.08) return click('pick-memory',4.63,5.08,pickerZoom,'picker');
    if (t<5.58) return click('pick-library',5.13,5.58,pickerZoom,'pick-memory');
    if (t<6.09) return click('picked',5.59,6.09,glide(pickerZoom,[670,568,1.69],5.58,5.95),'pick-library');
    if (t<8.08) return drag('chapters',42,6.65,8.04);
    if (t<8.6) return shot('docked',full,aim('chapters-42'),8.08);
    if (t<10.48) return drag('memory',42,9.05,10.43);
    if (t<11.9) return click('balanced',10.77,11.9,full,'memory-42');
    if (t<13.77) return drag('note',38,12.48,13.72);
    if (t<15.38) return drag('resize',24,14.55,15.34);
    if (t<16.8) return click('arranged',15.55,16.8,full,'resize-24');
    if (t<17.83) return click('layout',16.84,17.83,[1130,233,1.87],'arranged');
    if (t<19.02) return click('named',18.15,19.02,[670,455,1.84]);
    if (t<20.04) return click('switch',19.21,20.04,[1130,250,1.87]);
    if (t<21.07) return click('alone',20.36,21.07);
    if (t<21.9) return click('restore',21.11,21.9,[1130,250,1.6],'alone');
    if (t<23.22) return shot('together',full,aim('restore'),21.91);
    const card=[722,561,2.33];
    if (t<24.42) return shot('rule',glide(full,card,23.23,24.42),glide([945,693],aim('rule','rule'),23.5,24.4));
    if (t<26.06) return click('ask',24.67,26.06,card);
    const bottom=[1095,740,2.23];
    if (t<28.36) return click('question',27.48,28.36,bottom);
    if (t<31.77) return shot('answer',glide(bottom,[1110,235,2.48],28.36,29.29));
    const [x,y]=aim('edit','selection');
    const close=[x,y+25,2.46];
    if (t<32.6) return shot('draft',glide([700,255,1.36],close,31.77,32.61));
    if (t<33.26) {
      const key='selection-'+Math.min(10,Math.floor(1+(t-32.6)*15));
      const [left,top,w,h]=data[key].selection;
      return shot(key,close,[left+w,top+h*.6]);
    }
    if (t<34.43) return click('edit',33.38,34.43,close);
    if (t<36.78) return click('request',35.77,36.78,bottom);
    if (t<38.73) return click('proposal',37.76,38.73,glide(bottom,[1110,424,2.36],36.78,37.36));
    if (t<42.68) {
      const wide=[670,455,en?1.26:1.35],zoom=[670,346,en?1.67:1.76];
      const cam=t<39.9?glide(wide,zoom,38.88,39.6):glide(zoom,wide,41.1,41.96);
      const s=click('review',41.76,42.68,cam);
      if (t<41.76) s.cursor=null;
      return s;
    }
    if (t<43.38) return shot('accepted',[670,294,1.27]);
    if (t<45.05) return shot('finish',glide([670,246,1.36],[670,229,en?1.86:1.59],43.38,44.55));
    return shot('end');
  }
  function timeFor(mode,t) {
    if (mode==='arrange') return 6.1+t*1.05;
    if (mode==='assist') {
      const points=[[0,23.25],[1,24.4],[2,26.08],[3,28.36],[4.4,31.75],[5,33.27],[6,34.43],[7,36.79],[8,38.75],[10.4,42.7],[11,43.4],[12,44.94]];
      const i=points.findIndex(([v])=>v>t);
      if (i<1) return points.at(-1)[1];
      const [a,x]=points[i-1],[b,y]=points[i];
      return lerp(x,y,clamp((t-a)/(b-a)));
    }
    return t;
  }
  return {at,timeFor};
};
