'use strict';
// Publish only the two edits, subtitle tracks, covers and short README loops.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const output = name => path.join(root, 'media', name);
const run = (command, args) => execFileSync(command, args, { windowsHide: true, encoding: 'utf8' });
const ffmpeg = (...args) => run('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...args]);
const languages = ['zh', 'en'];
function verify(movie, lang) {
  const details = JSON.parse(run('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', movie]));
  const [v, a, ...tracks] = details.streams;
  assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate, +v.nb_frames, +v.duration],
    ['h264', 1920, 1080, '30/1', 1440, 48]);
  assert.deepEqual([a.codec_name, a.channels, +a.sample_rate, Math.round(+a.duration * 100)], ['aac', 2, 48000, 4800]);
  if (lang) {
    assert.deepEqual(tracks.map(t => [t.codec_name, t.tags.language, t.disposition.default]),
      [['mov_text', 'zho', Number(lang === 'zh')], ['mov_text', 'eng', Number(lang === 'en')]]);
    ffmpeg('-xerror', '-i', movie, '-f', 'null', '-');
  }
}
const captions = languages.map(l => output('studio.' + l + '.vtt'));
const cues = captions.map(file => {
  const raw = fs.readFileSync(file, 'utf8').trim().replace(/\r/g, '').split('\n\n');
  assert.equal(raw.shift(), 'WEBVTT');
  let end = 0;
  return raw.map(block => {
    const [range, ...lines] = block.split('\n');
    const [a, b] = range.split(' --> ').map(time => Number(time.replace(/^00:00:/, '')));
    assert.ok(a >= end && b > a && b <= 48 && lines.join('').trim().length, block);
    end = b;
    return range;
  });
});
assert.deepEqual(...cues);
assert.ok(cues[0].length >= 12);
for (const lang of languages) {
  const source = name => path.join(root, 'temp/tour', lang, name);
  const dest = output(lang === 'zh' ? 'studio.mp4' : 'studio.en.mp4');
  verify(source('studio.mp4'), false);
  ffmpeg('-i', source('studio.mp4'), '-i', captions[0], '-i', captions[1],
    '-map', '0:v:0', '-map', '0:a:0', '-map', '1:0', '-map', '2:0', '-map_metadata', '-1',
    '-c:v', 'copy', '-c:a', 'copy', '-c:s', 'mov_text', '-disposition:s:0', lang === 'zh' ? 'default' : '0', '-disposition:s:1', lang === 'en' ? 'default' : '0',
    '-metadata:s:s:0', 'language=zho', '-metadata:s:s:1', 'language=eng',
    '-metadata:s:s:0', 'handler_name=简体中文', '-metadata:s:s:1', 'handler_name=English',
    '-movflags', '+faststart', dest);
  verify(dest, lang);
  for (const [file, prefix] of [['poster','studio'], ['cover','play']]) {
    ffmpeg('-i', source(file + '.png'), '-frames:v', '1', '-c:v', 'libwebp', '-quality', '92',
      '-map_metadata', '-1', output(prefix + '.' + lang + '.webp'));
  }
  ffmpeg('-i',path.join(root,'temp/demo',lang,'tour','together.png'),'-vf','scale=1742:-2:flags=lanczos',
    '-quality','93','-map_metadata','-1',output('desk.' + lang + '.webp'));
  fs.copyFileSync(path.join(root,'temp/demo',lang,'arrangement.png'),output('layout.' + lang + '.png'));
  for (const part of ['arrange', 'assist']) {
    const loop = fs.readFileSync(source(part + '.webp'));
    assert.equal(loop.toString('ascii', 8, 12), 'WEBP');
    assert.equal(loop.toString('latin1').split('ANMF').length - 1, part === 'arrange' ? 120 : 144);
    fs.writeFileSync(output(part + '.' + lang + '.webp'), loop);
  }
  console.log(lang, '48 s, 1440 frames, full decode, two caption tracks, covers and both loops verified');
}
