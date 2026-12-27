'use strict';
const { el, span } = require('./ui');
const { presetFor } = require('./core');

// The three illustrations are drawn locally. Cache the raster, keep titles as live text.
const cache = new Map();
const tau = Math.PI * 2;
const hues = ['strings', 'orbits', 'hills'];
function hash(text) {
  let h = 345;
  for (const c of text) h = (Math.imul(h, 31) + c.codePointAt(0)) >>> 0;
  return h;
}
function artwork(doc, key, seed, banner) {
  const width = banner ? 1280 : 520, height = banner ? 318 : 604;
  const canvas = doc.createElement('canvas');
  const scale = 1.5;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  let state = seed;
  const rnd = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
  const stops = (g, colors) => { colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c)); return g; };
  const linear = (colors, y1 = 0, y2 = height) => stops(ctx.createLinearGradient(0, y1, 0, y2), colors);
  function circle(x, y, r, fill) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, tau); ctx.fillStyle = fill; ctx.fill();
  }
  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color); g.addColorStop(1, 'transparent');
    circle(x, y, r, g);
  }
  function stroke(color, lineWidth) { ctx.lineWidth = lineWidth; ctx.strokeStyle = color; ctx.stroke(); }
  function stars(n) {
    for (let i = 0; i < n; i++) {
      const x = rnd() * width, y = rnd() * height;
      const r = Math.pow(rnd(), 6) * 1.15 + 0.21;
      circle(x, y, r, 'rgba(253,245,213,' + (0.13 + rnd() * 0.72) + ')');
      if (r > 1.31) {
        glow(x, y, 9, '#ffedc780');
        ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7);
        ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); stroke('#fff6d99c', 0.65);
      }
    }
  }
  function sky(colors) { ctx.fillStyle = linear(colors); ctx.fillRect(0, 0, width, height); }

  if (key === 'strings') {
    sky(['#0e1c32', '#1d3952', '#426076', '#19364e', '#081826']);
    const x = width * (banner ? 0.745 : 0.63), y = height * (banner ? 0.39 : 0.53), r = banner ? 35 : 42;
    glow(x, y, width * 0.46, '#d1ac8a75');
    stars(banner ? 700 : 470);
    glow(x, y, r * 4, '#ffc78690');
    glow(x, y, r * 1.55, '#ffe1a1cc');
    circle(x, y, r, linear(['#fffbe4', '#f6c480'], y - r, y + r));
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); stroke('#ffdda555', 0.8);
    for (const rad of [r + 9, r * 2.3, r * 3.9]) {
      ctx.beginPath(); ctx.arc(x, y, rad, 0, tau); stroke('#ffddae6b', 0.65);
    }
    for (let layer = 0; layer < 5; layer++) {
      const lines = 34;
      const phase = layer * 1.34 + 0.4;
      for (let j = 0; j < lines; j++) {
        const t = j / lines;
        ctx.beginPath();
        for (let px = 0; px <= width; px += 2) {
          const u = px / width, heightScale = banner ? 0.72 : 1;
          const py = height * (0.55 + layer * 0.089) +
             heightScale * (68 * Math.sin(u * (banner ? 9 : 5.2) + phase + t * 1.4) +
             38 * Math.sin(u * 5.3 - phase * 2 + t * 1.8) + t * (42 + 29 * Math.cos(u * 7)));
          ctx.lineTo(px, py);
        }
        if (j === 0) {
          ctx.save(); ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath();
          ctx.fillStyle = linear(['#23475e77', '#071524c2'], height * 0.54); ctx.fill(); ctx.restore();
        }
        const gold = layer === 1 || layer === 3;
        stroke(gold ? 'rgba(255,210,142,' + (0.76 - t * 0.56) + ')' :
          'rgba(154,215,231,' + (0.55 - t * 0.4) + ')', j % 6 ? 0.6 : 1.35);
      }
    }
    stars(190);
  } else if (key === 'orbits') {
    sky(['#1d1935', '#433352', '#975a69', '#e8906d', '#301b3c']);
    const cx = width * (banner ? 0.73 : 0.52), cy = height * (banner ? 0.49 : 0.62);
    glow(cx, cy, 375, '#ffae87bb');
    stars(460);
    const orbit = (x, y, radius, angle, color) => {
      ctx.beginPath(); ctx.ellipse(x, y, radius, radius * 0.36, angle, 0, tau); stroke(color, 0.9);
    };
    const sphere = (x, y, r, mag) => {
      glow(x - r * 0.5, y - r * 0.48, r * 1.6, '#ffd493a3');
      const g = ctx.createRadialGradient(x + r * 0.34, y + r * 0.48, 0, x + r * 0.12, y + r * 0.23, r * 1.24);
      circle(x, y, r, stops(g, mag ? ['#22162bd9', '#492844f0', '#6b3551f0', '#ed8e72', '#fff3bf'] :
        ['#9f85d944', '#ffc19733', '#ffbe9699', '#fff2c7']));
      ctx.beginPath(); ctx.arc(x, y, r, 0, tau); stroke('#ffdfa69a', 1.3);
      ctx.beginPath(); ctx.arc(x, y, r * 0.94, 3.31, 4.73); stroke('#ffe9c484', 1);
    };
    const r = banner ? 105 : 134;
    for (let i = 0; i < 6; i++) orbit(cx, cy, r * (1.24 + 0.24 * i), -0.55 + 0.07 * i, '#fff7cd61');
    for (let i = 0; i < 17; i++) {
      const x = cx + (rnd() - 0.5) * (banner ? 810 : 630);
      const y = rnd() * height;
      if (Math.hypot(x - cx, y - cy) > r + 12) sphere(x, y, 5 + rnd() ** 2 * 32, i % 3 === 1);
    }
    sphere(cx, cy, r, true);
    for (let i = 0; i < 7; i++) {
      const radius = r * (2 + i * 0.028);
      ctx.beginPath(); ctx.ellipse(cx, cy, radius, radius * 0.26, -0.47, 0.02, Math.PI);
      stroke('#f8c395aa', i === 0 ? 2.2 : 0.59);
    }
    sphere(cx - r * 0.66, cy + r * 0.67, r * 0.4, false);
    glow(cx + r * 0.97, cy + 5, 76, '#ff9252c4');
    circle(cx + r * 0.97, cy + 5, 6, '#fff7be');
    stars(170);
  } else {
    sky(['#103637', '#3e7771', '#adc5a1', '#e2d6a8', '#6b9b89']);
    const mx = width * (banner ? 0.78 : 0.67);
    const my = height * (banner ? 0.34 : 0.42);
    glow(mx, my, 186, '#ffebaeac');
    circle(mx, my, banner ? 43 : 57, '#fff0c5');
    for (let row = 0; row < 7; row++) {
      const y = height * (0.45 + row * 0.084);
      const peak = rnd() * 8;
      const base = ['#87ac96', '#5c9283', '#39796e', '#29665b', '#154d48', '#103e3e', '#062d30'][row];
      ctx.beginPath();
      let n = 0;
      for (let x = 0; x < width + 1; x++) {
        n = n * 0.87 + (rnd() - 0.5) * 4;
        const py = y + Math.sin(x * 0.014 + peak) * 34 + 14 * Math.cos(x * 0.028 - peak) +
          7 * Math.sin(x * 0.07 + peak) + Math.sin(x * 0.245) * 2 + n - 34 * (x / width - 0.5) ** 2;
        ctx.lineTo(x, py);
      }
      ctx.lineTo(width, height + 70); ctx.lineTo(0, height + 70); ctx.closePath();
      ctx.fillStyle = linear([base, row < 5 ? '#d0d7b9' : '#082b30'], y - 16, y + 83); ctx.fill();
    }
    for (let i = 0; i < 9; i++) {
      const x = mx + rnd() * 94 - 94, y = my + rnd() * 42 - 27, r = 2 + rnd() * 4;
      ctx.beginPath(); ctx.moveTo(x - r, y - 3); ctx.lineTo(x, y); ctx.lineTo(x + r, y - 4); stroke('#234e48', 1.5);
    }
    function bamboo(x, y, a, len, depth) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len / 2, 1, len, 6); stroke('#0a3436cc', depth * 1.2);
      if (depth > 1) {
        for (let i = 0; i < 4; i++) bamboo(len * (0.38 + i * 0.21), 3, (rnd() - 0.45) * 1.45, len * 0.53, depth - 1);
      } else {
        for (let i = 0; i < 7; i++) {
          ctx.save(); ctx.translate(rnd() * len, 2); ctx.rotate(rnd() * 2 - 0.6);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(18, -8, 48, 8); ctx.quadraticCurveTo(20, 0, 0, 0);
          ctx.fillStyle = rnd() > 0.55 ? '#072e31cd' : '#214d42a6'; ctx.fill(); ctx.restore();
        }
      }
      ctx.restore();
    }
    bamboo(width + 8, 20, Math.PI - 0.34, 136, 3);
    bamboo(-5, height - 12, -1, 104, 3);
  }
  // Fine paper grain without remote assets or SVG filters.
  const tile = doc.createElement('canvas');
  tile.width = tile.height = 128;
  const t = tile.getContext('2d');
  const pixels = t.createImageData(128, 128);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = rnd() > 0.5 ? 255 : 0;
    pixels.data.set([v, v, v, rnd() * 23], i);
  }
  t.putImageData(pixels, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, 'repeat'); ctx.fillRect(0, 0, width, height);
  return canvas;
}

function cover(parent, project, settings, banner = false, thumbnail = false) {
  const custom = settings.covers[project.id];
  const box = el(parent, 'span', 'ns-cover' + (banner ? ' is-banner' : '') + (thumbnail ? ' is-small' : ''));
  box.setAttribute('aria-hidden', 'true');
  const seed = hash(project.name);
  const key = presetFor(project.name).cover || hues[seed % hues.length];
  if (typeof custom === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(custom)) {
    const image = el(box, 'img'); image.src = custom; image.alt = '';
  } else {
    const id = key + seed + banner;
    if (!cache.has(id)) {
      if (cache.size >= 12) cache.delete(cache.keys().next().value);
      cache.set(id, artwork(parent.ownerDocument, key, seed, banner));
    }
    const canvas = el(box, 'canvas');
    const raster = cache.get(id);
    canvas.width = thumbnail ? 108 : raster.width;
    canvas.height = thumbnail ? 126 : raster.height;
    canvas.getContext('2d').drawImage(raster, 0, 0, canvas.width, canvas.height);
    if (!banner && !thumbnail) {
      const title = span(box, 'ns-art-title', project.name);
      title.classList.toggle('is-long', project.name.length > 6);
      title.classList.toggle('is-solo', project.name.length === 1);
    }
  }
  return box;
}
module.exports = { cover };
