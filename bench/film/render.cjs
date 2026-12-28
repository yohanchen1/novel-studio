'use strict';
// Offline renderer. The only inputs are the two generated fixture runs and a local audio mix.
const { chromium } = require('../../plugin/node_modules/playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const root=path.resolve(__dirname,'../..');
const [lang='zh',mode='proof',...args]=process.argv.slice(2);
if(!['zh','en'].includes(lang) || !['proof','hero','film','sample','loop'].includes(mode)) throw Error('Use zh|en and proof|hero|film|sample|loop');
const dir=path.join(root,'temp/demo',lang);
const out=path.join(root,'temp/film',lang);
fs.mkdirSync(out,{recursive:true});
const name=n=>path.join(out,n);
const fps=30, length=40;

async function render() {
  const executablePath=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
  let child;
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1920,height:1080}});
    await page.setContent('<canvas width="1920" height="1080"></canvas>');
    for(const file of ['coast.js','art.js','sequence.js']) await page.addScriptTag({path:path.join(__dirname,file)});
    const targets=JSON.parse(fs.readFileSync(path.join(dir,'targets.json'),'utf8'));
    const images={};
    for(const key of Object.keys(targets)) images[key]='data:image/png;base64,'+fs.readFileSync(path.join(dir,key+'.png')).toString('base64');
    await page.evaluate(async ({lang,targets,images})=>{
      const screens={};
      for(const [key,url] of Object.entries(images)){
        const img=new Image();img.src=url;await img.decode();screens[key]=img;
      }
      await document.fonts.ready;
      window.paint=window.sequence(document.querySelector('canvas'),lang,screens,targets);
    }, {lang,targets,images});
    async function frame(kind,t,format='png') {
      const result=await page.evaluate(([kind,t,format])=>window.paint(kind,t).toDataURL('image/'+format,.96).split(',')[1],[kind,t,format]);
      return Buffer.from(result,'base64');
    }
    if(mode==='proof'||mode==='sample'){
      const times=args.length?args.map(Number):[0.9,3.5,6,8,10,12,14,16,18,20,22,24,26,28,30,32,34,36,38.5];
      fs.writeFileSync(name('poster.png'),await frame('poster',2.5));
      fs.writeFileSync(name('hero.png'),await frame('hero',0));
      for(const time of times)fs.writeFileSync(name('at-'+time+'.png'),await frame('film',time));
      console.log(lang,'proofs ready',times.length);return;
    }
    const film=mode==='film', hero=mode==='hero';
    const rate=film?fps:hero?12:10;
    const n=film?length*rate:hero?6*rate:8*rate;
    const ff=['-nostdin','-v','error','-y','-f','image2pipe','-framerate',String(rate),'-i','pipe:0'];
    if (film) {
      const audio=path.resolve(args[0] || path.join(root,'media/demo.mp4'));
      if(!fs.existsSync(audio))throw Error('Pass a 40s audio mix or existing trailer as the third argument');
      ff.push('-i',audio,'-map','0:v:0','-map','1:a:0','-map_metadata','-1','-t',String(length),
        '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,hqdn3d=1.3:1:1.6:1.3','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',
        '-c:v','libx264','-threads','6','-preset','slow','-tune','animation','-crf','20','-maxrate','3500k','-bufsize','7200k','-g','120',
        '-c:a',audio.endsWith('.mp4')?'copy':'aac');
      if(!audio.endsWith('.mp4'))ff.push('-b:a','192k','-ar','48000');
      ff.push('-movflags','+faststart',name('demo.mp4'));
    } else {
      ff.push('-an','-vf',hero?'scale=1152:-2:flags=lanczos':'scale=960:-2:flags=lanczos',
        '-c:v','libwebp_anim','-quality',hero?'80':'84','-compression_level','4','-loop','0',name(mode+'.webp'));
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
