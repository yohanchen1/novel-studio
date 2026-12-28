'use strict';
// Each entry points at an actual frame in the film. Coordinates refer to its 1920 × 1080 master.
// [start of scene, paused frame, center x, center y, magnification, Chinese, English]
window.studioGuides = {
  studio: [
    [0, 4.99, 1190, 541, 1.53,
      '在写作页打开「组件与笔记」。勾选章节目录、全局记忆和作品相关。你还可以在「全库笔记」里挑一页手稿。',
      'Open Panels & notes. Choose Chapters, Story memory and References. Vault notes lets you add a page from elsewhere in the vault.'],
    [6.09, 7.52, 955, 546, 1.10,
      '按住章节目录的标题，拖到正文最左边。等左边出现停靠提示，松开鼠标。',
      'Drag the Chapters title to the left edge of the draft. Release it when the docking guide appears.'],
    [6.09, 11.25, 398, 682, 2.42,
      '把全局记忆放在章节目录下方。切章时，章节记忆跟着正文走，全局记忆可以停在你选的时间。',
      'Dock Story memory below Chapters. Chapter memory follows the draft. Story memory can stay at an earlier chapter.'],
    [11.9, 14.93, 995, 718, 2.08,
      '从「作品相关」打开「潮汐钟」，拖到正文上方变成浮窗。拉住右下角调整大小。',
      'Open Tide Clock from References. Drag it over the page to float it. Pull the lower right corner to resize.'],
    [16.8, 18.54, 1195, 531, 1.85,
      '打开「布局 → 保存组合」，给这套摆法取名「推敲」。保存的是位置和尺寸，笔记仍是原来的文件。',
      'Choose Layouts → Save layout. Name this arrangement “Revise”. It saves panel positions and sizes. Your notes stay in their original files.'],
    [16.8, 21.58, 1510, 328, 2.02,
      '再存一份只留正文的「独写」。从「布局」切回来，目录、记忆和浮窗会回到原位。',
      'Save a second layout called “Draft” with just the manuscript. Pick “Revise” to bring the panels back.'],
    [23.22, 25.22, 1172, 624, 1.5,
      '选中设定里的规则，点「问 AI」或按 Alt + Shift + K。助手把选区作为只读参考。片中使用模拟回复。',
      'Select the rule in the note. Choose Ask AI or press Alt + Shift + K to quote it as read-only context. The replies are scripted.'],
    [23.22, 30.24, 1260, 700, 1.57,
      '“三声敲击能排除什么？” 风浪只能让木槌响一次。三声说明水位已经到达白线。',
      'What do three knocks rule out? A wave could only strike once. Three knocks mean the water reached the white mark.'],
    [31.77, 33.96, 1200, 480, 1.78,
      '回到正文，只选中写白线的那一句。点「指定修改」或按 Alt + K，先确认助手框里的目标。',
      'Select just the sentence about the white mark. Choose Targeted edit or press Alt + K. Check the target in the assistant.'],
    [31.77, 38.18, 1265, 686, 1.63,
      '让助手写出白线在水下颤动的样子。点「审阅替换」，这时正文还没有改动。',
      'Ask for a hint of movement without changing the water level. Choose Review replacement. The draft is still untouched.'],
    [38.73, 40.44, 1193, 480, 1.45,
      '对照红色原句与绿色改稿。旧句也被记忆引用了，接受后需要单独核对那条引文。',
      'Compare the original in red with the edit in green. The old sentence is quoted in story memory. Check that quote separately.'],
    [38.73, 44.75, 1238, 482, 1.37,
      '接受后，正文只改了选中的一句。要退回去，可以在助手里选「审阅撤销」。',
      'Only the selected sentence changed. Use Review undo in the assistant to inspect the previous version before restoring it.'],
  ],
  story: [
    [0, 2.45, 960, 540, 1,
      '凌晨四点，温室外传来三声敲击。先记住这个声音，再去找证据。','Three knocks outside a greenhouse at four in the morning. Keep that sound in mind as you look for evidence.'],
    [4.65, 7.68, 668, 415, 1.53,
      '从左栏的《浮标》切到《潮尺》。右边的作品相关和全局记忆留在原位。',
      'Switch from The Buoy to The Gauge. References and Story memory stay in place on the right.'],
    [8.55, 12.28, 1401, 530, 2.02,
      '在全局记忆里搜「木槌」。岑露以为堤外有人。作者把这条认知标成了角色误解。',
      'Search Story memory for “mallet”. Cen Lu thinks someone was outside. The author marked this belief as a misunderstanding.'],
    [14.65, 18.3, 1380, 576, 1.98,
      '切到「截至第 1 章」，展开「查看引文」。当时只有三声响，还没有人敲桩的判断。',
      'Choose “Through chapter 1” and show the quote. The first chapter records the sound before Cen Lu tries to explain it.'],
    [20.95, 24.65, 1398, 562, 1.99,
      '在「作品相关」打开「潮汐钟」。水升到白线，木槌才会连敲三下。风浪只能让它响一次。',
      'Open Tide Clock in References. A wave can trigger one strike. Three mean the water has reached the mark.'],
    [20.95, 28.74, 1414, 540, 1.48,
      '第二章，白线已经沉到水下。把两处线索对上，原来是涨潮。',
      'In chapter two the white mark is underwater. The two clues now agree. The tide is rising.'],
    [30.65, 35.4, 804, 733, 1.38,
      '按 F8 收起面板接着写。影片多写了一句，下载的样书把结尾留给你。',
      'Press F8 to hide the panels. The film adds one more line. The sample book leaves that ending to you.'],
  ],
};

window.createGuide = function createGuide({ video, film, now, jump, translate, onMode }) {
  const frames = window.studioGuides[film];
  const get = id => document.getElementById(id);
  const inspect = get('inspect');
  let current = -1;

  function draw() {
    const active = current >= 0;
    const { lang, words } = translate();
    inspect.setAttribute('aria-expanded', String(active));
    get('study').textContent = active ? words.close : words.study;
    get('instruction').hidden = get('steppers').hidden = !active;
    get('scene-name').hidden = active;
    get('previous').setAttribute('aria-label', words.previous);
    get('next').setAttribute('aria-label', words.next);
    if (!active) {
      video.style.removeProperty('transform');
      return;
    }
    const frame = frames[current];
    const [, , x, y, zoom] = frame;
    const offset = f => (100 * Math.min(0, Math.max(1 - zoom, .5 - zoom * f))) + '%';
    video.style.transform = 'translate(' + offset(x/1920) + ',' + offset(y/1080) + ') scale(' + zoom + ')';
    get('instruction').textContent = frame[lang === 'zh' ? 5 : 6];
    get('page').textContent = (current + 1) + ' / ' + frames.length;
    get('previous').disabled = current === 0;
    get('next').disabled = current === frames.length - 1;
  }

  function show(index) {
    if (!Number.isInteger(index) || index < 0 || index >= frames.length) return;
    video.pause();
    current = index;
    draw();
    jump(frames[index][1], false, true);
  }
  function close() {
    if (current === -1) return;
    current = -1;
    draw();
    onMode();
  }
  function move(delta) { show(current + delta); }
  inspect.addEventListener('click', () => {
    if (current >= 0) return close();
    const t = now();
    const scene = frames.findLast(f => f[0] <= t)[0];
    const group = frames.filter(f => f[0] === scene);
    const closest = group.reduce((a,b) => Math.abs(t - b[1]) < Math.abs(t - a[1]) ? b : a);
    show(frames.indexOf(closest));
  });
  get('previous').addEventListener('click', () => move(-1));
  get('next').addEventListener('click', () => move(1));
  return {
    draw, close, move, show,
    get step() { return current + 1; },
    scene(t) { show(frames.findIndex(f => f[0] === t)); },
  };
};
