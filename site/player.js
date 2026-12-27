'use strict';

(() => {

const byId = id => document.getElementById(id);
const video = byId('film');
const player = byId('projector');
const seek = byId('seek');
const level = byId('level');
const cc = byId('cc');
const cover = byId('premiere');
const duration = 40;
const project = 'https://github.com/yohanchen1/novel-studio';
const editions = {
  zh: {
    title: '潮汐温室', feature: '写作短片', hour: '凌晨四点', question: ['谁敲了', '三下？'],
    intro: '岑露以为有人在敲木桩。翻回第一章，她究竟听见了什么？',
    script: '分镜与字幕', download: '下载 MP4', sample: '下载样书', plugin: '获取插件',
    credit: '虚构样书 · 原创配乐与音效 · 无旁白', scenes: '跳转到分镜',
    points: ['温室外的敲击声', '切换章节', '查找角色的误解', '回到第一章的引文', '翻开潮汐钟的设定', '收起面板，续写一句'],
    play: '播放', pause: '暂停', watch: '播放短片', replay: '重新播放', mute: '静音', unmute: '取消静音',
    full: '全屏', shrink: '退出全屏', volume: '音量', progress: '进度', captions: '字幕', off: '关闭字幕',
    share: '复制此刻链接', copied: '链接已复制', manual: '复制下方链接',
    error: '视频加载失败。请尝试下载 MP4。', trackError: '字幕加载失败。可打开下方的分镜与字幕。',
    blocked: '请点击播放继续。', fullscreenError: '此设备暂时无法进入全屏。',
  },
  en: {
    title: 'Tideglass', feature: 'Short film', hour: '4:00 A.M.', question: ['Who knocked', 'three times?'],
    intro: 'Cen Lu thinks someone struck the post. What did she actually hear in chapter one?',
    script: 'Transcript', download: 'Save MP4', sample: 'Get sample', plugin: 'Get plugin',
    credit: 'Fictional sample · Original score and effects · No narration', scenes: 'Jump to a scene',
    points: ['Three knocks', 'Switch chapters', 'Find a mistaken belief', 'Read the original line', 'Check the Tide Clock', 'Write the next line'],
    play: 'Play', pause: 'Pause', watch: 'Play film', replay: 'Play again', mute: 'Mute', unmute: 'Unmute',
    full: 'Full screen', shrink: 'Exit full screen', volume: 'Volume', progress: 'Seek', captions: 'Subtitles', off: 'Subtitles off',
    share: 'Copy at time', copied: 'Link copied', manual: 'Copy link below',
    error: 'Unable to load this film. Try the MP4 download.', trackError: 'Subtitles unavailable. See the transcript below.',
    blocked: 'Press play to continue.', fullscreenError: 'Full screen is unavailable on this device.',
  },
};
const times = [0, 4.65, 8.55, 14.65, 20.95, 30.65];
const query = new URL(location.href).searchParams;
let lang = query.get('lang') === 'en' ? 'en' : 'zh';
let words = editions[lang];
let pending = null;
let changeId = 0;
let noticeTimer;
let copyTimer;
const stamp = t => '00:' + String(Math.floor(t)).padStart(2, '0');
const clamp = n => Math.max(0, Math.min(duration, Number(n) || 0));
const now = () => pending ?? video.currentTime;
const isPlaying = () => !video.paused && !video.ended;
const file = () => './media/demo' + (lang === 'en' ? '.en' : '') + '.mp4';

function link(t) {
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('lang', lang);
  if (t > 0 && t < duration) url.searchParams.set('t', t.toFixed(2));
  if (cc.value !== 'off') url.searchParams.set('cc', cc.value);
  return url;
}
function remember(t) {
  if (location.protocol !== 'file:') history.replaceState(null, '', link(t));
}
function setName(element, title) {
  element.setAttribute('aria-label', title);
  element.title = title;
}
function icon(id, kind) {
  const btn = byId(id);
  btn.querySelector('use').setAttribute('href', '#i-' + kind);
  setName(btn, words[kind]);
}
function message(key) {
  clearTimeout(noticeTimer);
  const el = byId('notice');
  el.hidden = !key;
  el.textContent = words[key] || '';
  if (key && key !== 'error') noticeTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

const buttons = times.map((t, i) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  const label = document.createElement('span');
  const mark = document.createElement('time');
  mark.textContent = stamp(t);
  mark.dateTime = 'PT' + t + 'S';
  btn.append(label, mark);
  btn.addEventListener('click', () => jump(t, true));
  byId('scenes').append(btn);
  if (i) {
    const tick = document.createElement('span');
    tick.style.left = (t / duration * 100) + '%';
    byId('lines').append(tick);
  }
  return btn;
});

function syncPlay() {
  icon('play', isPlaying() ? 'pause' : 'play');
  byId('watch').textContent = video.ended ? words.replay : words.watch;
  cover.hidden = isPlaying() || (!video.ended && now() > 0);
}
function syncTime() {
  const t = clamp(now());
  seek.value = t;
  seek.style.setProperty('--pct', (100 * t / duration) + '%');
  byId('elapsed').textContent = stamp(t);
  seek.setAttribute('aria-valuetext', stamp(t) + ' / 00:40');
  const index = times.reduce((at, start, i) => t >= start ? i : at, 0);
  buttons.forEach((btn, i) => {
    if (i === index) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  });
}
function syncVolume() {
  const silent = video.muted || video.volume === 0;
  const btn = byId('mute');
  btn.querySelector('use').setAttribute('href', silent ? '#i-muted' : '#i-volume');
  setName(btn, silent ? words.unmute : words.mute);
  level.value = silent ? 0 : video.volume;
  level.style.setProperty('--pct', (100 * level.value) + '%');
  level.setAttribute('aria-valuetext', Math.round(100 * level.value) + '%');
}

const tracks = Array.from(video.querySelectorAll('track'));
function drawCaption() {
  const text = byId('caption');
  const chosen = tracks.find(el => el.srclang === cc.value);
  const cues = Array.from(chosen?.track.activeCues || []);
  text.textContent = cues.map(cue => cue.text).join('\n');
  text.hidden = !text.textContent || !cover.hidden || pending !== null || video.ended;
  text.lang = cc.value === 'zh' ? 'zh-Hans' : 'en';
}
function setCaptions() {
  // Render a single WebVTT track. Some browsers also discover the MP4 subtitle streams.
  const active = tracks.find(el => el.srclang === cc.value);
  for (const track of Array.from(video.textTracks)) {
    track.mode = track === active?.track ? 'hidden' : 'disabled';
  }
  byId('cc-label').textContent = active ? (cc.value === 'zh' ? '中文' : 'EN') : words.captions;
  cc.parentElement.classList.toggle('on', Boolean(active));
  if (active?.readyState === 3) message('trackError');
  drawCaption();
}
function translate() {
  words = editions[lang];
  const en = lang === 'en';
  document.documentElement.lang = en ? 'en' : 'zh-Hans';
  document.title = words.title + ' · Novel Studio';
  for (const el of document.querySelectorAll('[data-i]')) el.textContent = words[el.dataset.i];
  for (const btn of document.querySelectorAll('[data-lang]')) btn.setAttribute('aria-pressed', String(btn.dataset.lang === lang));
  const em = document.createElement('em');
  em.textContent = words.question[1];
  byId('question').replaceChildren(words.question[0], em);
  byId('home').href = project + (en ? '/blob/main/README.en.md' : '#readme');
  byId('sample').href = project + '/releases/download/3.5.1/sample-book' + (en ? '-en' : '') + '.zip';
  byId('transcript').href = project + '/blob/main/docs/film' + (en ? '.en' : '') + '.md';
  byId('download').href = file();
  byId('download').download = 'Tideglass.' + lang + '.mp4';
  byId('share-label').textContent = words.share;
  byId('copy-url').hidden = true;
  buttons.forEach((b,i) => { b.firstChild.textContent = words.points[i]; });
  byId('scenes').setAttribute('aria-label', words.scenes);
  video.setAttribute('aria-label', words.title);
  setName(seek, words.progress);
  setName(level, words.volume);
  setName(cc, words.captions);
  icon('expand', document.fullscreenElement ? 'shrink' : 'full');
  syncVolume();
  syncPlay();
  syncTime();
  setCaptions();
}
async function playFilm() {
  const id = changeId;
  message();
  try { await video.play(); }
  catch (error) {
    if (id === changeId && error.name !== 'AbortError') message(video.error ? 'error' : 'blocked');
  }
  syncPlay();
}
function toggle() {
  if (isPlaying()) video.pause();
  else {
    if (video.ended) video.currentTime = 0;
    if (video.error) video.load();
    playFilm();
  }
}
function jump(time, play = false) {
  const t = clamp(time);
  if (video.readyState) {
    video.currentTime = t;
    pending = null;
  } else {
    pending = t;
    video.preload = 'auto';
    if (video.networkState !== video.NETWORK_LOADING) video.load();
  }
  remember(t);
  syncTime();
  syncPlay();
  drawCaption();
  if (play) playFilm();
}
function changeEdition(next) {
  if (lang === next) return;
  const t = video.ended ? 0 : now();
  const resume = isPlaying();
  ++changeId;
  video.pause();
  pending = t;
  lang = next;
  video.src = file();
  if (resume || t > 0) { video.preload = 'auto'; video.load(); }
  else pending = null;
  message();
  translate();
  remember(t);
  if (resume) playFilm();
}

for (const btn of document.querySelectorAll('[data-lang]')) btn.addEventListener('click', () => changeEdition(btn.dataset.lang));
video.addEventListener('loadedmetadata', () => {
  if (pending !== null) {
    const target = pending;
    pending = null;
    video.currentTime = target;
  }
  setCaptions();
  syncPlay();
  syncTime();
});
video.addEventListener('error', () => message('error'));
for (const event of ['playing', 'play', 'pause', 'ended', 'seeked']) {
  video.addEventListener(event, () => { syncPlay(); syncTime(); drawCaption(); });
}
video.addEventListener('timeupdate', syncTime);
video.addEventListener('volumechange', syncVolume);
for (const el of tracks) {
  el.track.addEventListener('cuechange', drawCaption);
  el.addEventListener('error', () => { if (el.srclang === cc.value) message('trackError'); });
}
cc.addEventListener('change', () => { setCaptions(); remember(now()); });
seek.addEventListener('input', () => jump(Number(seek.value)));
seek.addEventListener('pointermove', event => {
  const bar = seek.getBoundingClientRect();
  const pct = Math.min(1, Math.max(0, (event.clientX - bar.left - 6) / (bar.width - 12)));
  const clock = byId('hover-time');
  clock.style.left = 'clamp(25px,' + (100 * pct) + '%,100% - 25px)';
  clock.textContent = stamp(pct * duration);
  clock.hidden = false;
});
seek.addEventListener('pointerleave', () => { byId('hover-time').hidden = true; });
for (const el of [video, cover, byId('play')]) el.addEventListener('click', toggle);
level.addEventListener('input', () => { video.volume = Number(level.value); video.muted = false; });
byId('mute').addEventListener('click', () => {
  if (video.volume === 0) { video.volume = .6; video.muted = false; }
  else video.muted = !video.muted;
});

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (player.requestFullscreen) await player.requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else message('fullscreenError');
  } catch { message('fullscreenError'); }
}
byId('expand').addEventListener('click', fullscreen);
document.addEventListener('fullscreenchange', () => icon('expand', document.fullscreenElement ? 'shrink' : 'full'));
video.addEventListener('webkitbeginfullscreen', () => {
  const active = tracks.find(el => el.srclang === cc.value);
  if (active) active.track.mode = 'showing';
});
video.addEventListener('webkitendfullscreen', setCaptions);

byId('share').addEventListener('click', async () => {
  const url = link(now()).href;
  const label = byId('share-label');
  const field = byId('copy-url');
  clearTimeout(copyTimer);
  try {
    await navigator.clipboard.writeText(url);
    label.textContent = words.copied;
  } catch {
    field.value = url;
    field.hidden = false;
    field.select();
    label.textContent = words.manual;
  }
  copyTimer = setTimeout(() => { label.textContent = words.share; }, 2500);
});
document.addEventListener('keydown', e => {
  if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
  const key = e.key.toLowerCase();
  if (e.target === seek && ['arrowleft','arrowright'].includes(key)) {
    e.preventDefault();
    jump(now() + (key === 'arrowleft' ? -1 : 1));
    return;
  }
  if (e.target.closest('input,select,textarea,a,[contenteditable]') || (key === ' ' && e.target.closest('button'))) return;
  switch (key) {
    case ' ': case 'k': toggle(); break;
    case 'm': byId('mute').click(); break;
    case 'f': fullscreen(); break;
    case 'c': cc.value = cc.value === 'off' ? lang : 'off'; setCaptions(); remember(now()); break;
    case 'arrowleft': case 'arrowright': jump(now() + (key === 'arrowleft' ? -5 : 5)); break;
    default: return;
  }
  e.preventDefault();
});

cc.value = ['zh','en'].includes(query.get('cc')) ? query.get('cc') : 'off';
if (lang === 'en') video.src = file();
translate();
const start = clamp(query.get('t'));
if (start > 0 && start < duration) jump(start);
video.controls = false;
document.documentElement.classList.add('ready');
})();
