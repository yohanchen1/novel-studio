'use strict';
// This is an allowlist. Never copy a project tree, a vault, or raw production files to Pages.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const siteFiles = ['index.html', 'player.css', 'guide.js', 'player.js', 'mark.svg'];
const assets = ['demo.mp4', 'demo.en.mp4', 'demo.zh.vtt', 'demo.en.vtt', 'poster.webp',
  'studio.mp4', 'studio.en.mp4', 'studio.zh.vtt', 'studio.en.vtt', 'studio.zh.webp', 'studio.en.webp'];
const publish = path.join(root, 'temp', 'pages');
const files = [...siteFiles, ...assets.map(asset => 'media/' + asset), '.nojekyll'];
function buildSite() {
  fs.mkdirSync(path.join(publish, 'media'), { recursive: true });
  for (const name of siteFiles) fs.copyFileSync(path.join(root, 'site', name), path.join(publish, name));
  for (const name of assets) fs.copyFileSync(path.join(root, 'media', name), path.join(publish, 'media', name));
  fs.writeFileSync(path.join(publish, '.nojekyll'), '');
  for (const item of fs.readdirSync(publish, { recursive: true, withFileTypes: true })) {
    const relative = path.relative(publish, path.join(item.parentPath, item.name)).split(path.sep).join('/');
    if (!(item.isDirectory() && relative === 'media') && !(item.isFile() && files.includes(relative))) {
      throw new Error('Unexpected file. Check temp/pages before publishing: ' + relative);
    }
  }
  return publish;
}
if (require.main === module) console.log(buildSite());
module.exports = { buildSite, files };
