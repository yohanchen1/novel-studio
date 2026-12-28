'use strict';
// Offline renderer. The only inputs are the two generated fixture runs and a local audio mix.
const { chromium } = require('../../plugin/node_modules/playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const root=path.resolve(__dirname,'../..');
const [lang='zh',mode='proof',...args]=process.argv.slice(2);
if(!['zh','en'].includes(lang) || !['proof','film','arrange','assist'].includes(mode)) throw Error('Use zh|en and proof|film|arrange|assist.');
const dir=path.join(root,'temp/demo',lang,'tour');
const out=path.join(root,'temp/tour',lang);
fs.mkdirSync(out,{recursive:true});
const name=n=>path.join(out,n);
const length=48;
async function render() {
  const executablePath=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
  let child;
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1920,height:1080}});
    await page.setContent('<canvas width="1920" height="1080"></canvas>');
    for(const file of ['coast.js','art.js','tour-timeline.js','tour.js']) await page.addScriptTag({path:path.join(__dirname,file)});
    const shots=JSON.parse(fs.readFileSync(path.join(dir,'shots.json'),'utf8'));
    await page.evaluate(()=>{window.sources={};});
    for (const key of Object.keys(shots)) {
      const src='data:image/png;base64,'+fs.readFileSync(path.join(dir,key+'.png')).toString('base64');
      await page.evaluate(([key,src])=>{window.sources[key]=src;},[key,src]);
    }
    await page.evaluate(async ({lang,shots})=>{
      await document.fonts.ready;
      window.renderFrame=window.deskFilm(document.querySelector('canvas'),lang,shots,window.sources);
    }, {lang,shots});
    async function frame(kind,t,format='png') {
      const result=await page.evaluate(async ([kind,t,format])=>(await window.renderFrame(kind,t)).toDataURL('image/'+format,.97).split(',')[1],[kind,t,format]);
      return Buffer.from(result,'base64');
    }
    if(mode==='proof'){
      const times=args.length?args.map(Number):[0,1.63,3.58,4.62,5.46,7.4,9.5,11.4,13.3,15.6,17.51,18.65,19.65,20.65,21.6,22.5,25.3,27.38,30.2,33.7,35.7,38,40.44,42.4,43.1,44.6,46.6];
      fs.writeFileSync(name('poster.png'),await frame('poster',2.24));
      fs.writeFileSync(name('cover.png'),await frame('cover',2.24));
      for(const time of times)fs.writeFileSync(name('at-'+time+'.png'),await frame('film',time));
      console.log(lang,'proofs ready',times.length);return;
    }
    const film=mode==='film';
    const rate=film?30:12;
    const n=film?length*rate:(mode==='arrange'?10:12)*rate;
    const ff=['-nostdin','-v','error','-y','-f','image2pipe','-framerate',String(rate),'-i','pipe:0'];
    if (film) {
      const audio=path.resolve(args[0] || path.join(root,'media/studio.mp4'));
      if(!fs.existsSync(audio))throw Error('Supply a 48s original mix or a published workspace tour as argument three.');
      ff.push('-i',audio,'-map','0:v:0','-map','1:a:0','-map_metadata','-1','-t',String(length),
        '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',
        '-c:v','libx264','-threads','6','-preset','slow','-tune','animation','-crf','18','-maxrate','4200k','-bufsize','8400k','-g','90',
        '-c:a',audio.endsWith('.mp4')?'copy':'aac');
      if(!audio.endsWith('.mp4'))ff.push('-b:a','192k','-ar','48000');
      ff.push('-movflags','+faststart',name('studio.mp4'));
    } else {
      ff.push('-an','-vf','scale=1080:-2:flags=lanczos','-c:v','libwebp_anim','-quality','82','-compression_level','5','-loop','0',name(mode+'.webp'));
    }
    child=spawn('ffmpeg',ff,{windowsHide:true,stdio:['pipe','ignore','inherit']});
    const finished=once(child,'close');
    child.stdin.on('error',err=>{if(err.code!=='EPIPE')throw err;});
    for(let i=0;i<n;i++){
      const data=await frame(mode,i/rate,film?'jpeg':'png');
      if(child.exitCode!==null)throw Error('FFmpeg stopped before frame '+i);
      if(!child.stdin.write(data))await once(child.stdin,'drain');
      if(i%(rate*4)===0)console.log(lang,mode,i+'/'+n);
    }
    child.stdin.end();
    const [status]=await finished;
    if(status!==0)throw Error('FFmpeg exited with '+status);
    console.log(lang,mode,'complete');
  } finally {
    if(child&&child.exitCode===null)child.kill();
    await browser.close();
  }
}
render().catch(e=>{console.error(e.message);process.exitCode=1;});
