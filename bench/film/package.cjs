'use strict';
// Keep test outputs separate until all scenes, captions and both edits have been checked.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname,'../..');
const output = path.join(root,'media');
function ffmpeg(...args) {
  execFileSync('ffmpeg',['-nostdin','-y','-v','error',...args],{cwd:root,windowsHide:true});
}
function check(movie) {
  const result = execFileSync('ffprobe',['-v','error','-of','json','-show_streams',movie],{windowsHide:true,encoding:'utf8'});
  const video = JSON.parse(result).streams.find(s=>s.codec_type==='video');
  if(video.width!==1920 || video.height!==1080 || Number(video.nb_frames)!==1200 || Number(video.duration)!==40) {
    throw Error('Expected a 40-second, 1080p, 30 fps trailer');
  }
}
for(const lang of ['zh','en']) {
  const film=path.join(root,'temp/film',lang);
  const sample=path.join(root,'temp/demo',lang);
  const suffix=lang==='en'?'.en':'';
  const source=path.join(film,'demo.mp4');
  const file=name=>path.join(output,name+suffix+'.png');
  check(source);
  const captions=['zh','en'].map(l=>path.join(output,'demo.'+l+'.vtt'));
  ffmpeg('-i',source,'-i',captions[0],'-i',captions[1],'-map','0:v:0','-map','0:a:0','-map','1:0','-map','2:0',
    '-map_metadata','-1','-c:v','copy','-c:a','copy','-c:s','mov_text','-disposition:s:0','0','-disposition:s:1','0',
    '-metadata:s:s:0','language=zho','-metadata:s:s:1','language=eng',
    '-metadata:s:s:0','handler_name=简体中文','-metadata:s:s:1','handler_name=English',
    '-movflags','+faststart',path.join(output,'demo'+suffix+'.mp4'));
  fs.copyFileSync(path.join(film,'hero.webp'),path.join(output,'cover.'+lang+'.webp'));
  fs.copyFileSync(path.join(film,'loop.webp'),path.join(output,'recall.'+lang+'.webp'));
  for(const [name,filters] of Object.entries({
    workspace:'scale=1742:-2',reference:'scale=1742:-2',components:'crop=1280:1500:700:160,scale=960:-2',
    memory:'crop=1560:966:560:126,scale=1300:-2',focus:'crop=2112:1150:284:0,scale=1500:-2',
    chapter:'scale=1742:-2',
  })) {
    ffmpeg('-i',path.join(sample,name+'.png'),'-frames:v','1','-vf',filters+':flags=lanczos,format=rgb24',
      '-compression_level','9','-map_metadata','-1',file(name));
  }
}
ffmpeg('-i',path.join(root,'temp/film/zh/poster.png'),'-c:v','libwebp','-quality','88',
  '-map_metadata','-1',path.join(output,'poster.webp'));
// Preserve the original GIF URL for older links and readers without animated WebP support.
ffmpeg('-ss','9','-i',path.join(output,'demo.mp4'),'-t','11.2',
  '-filter_complex','fps=8,scale=704:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
  '-loop','0',path.join(output,'overview.gif'));
