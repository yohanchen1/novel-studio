'use strict';
// Run after uploading all release assets. Verify the published manifest and assets
// before retiring stable releases. A draft or an incomplete upload cannot trigger cleanup.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const repo = 'yohanchen1/novel-studio';
const manifest = require('../manifest.json');
const version = manifest.version;
const stable = /^\d+\.\d+\.\d+$/;
const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8' }).trim();
const api = endpoint => JSON.parse(gh('api', 'repos/' + repo + '/' + endpoint));
const hash = name => 'sha256:' + createHash('sha256').update(readFileSync(path.join(root, 'plugin', name))).digest('hex');

assert.equal(manifest.id, 'novel-studio');
assert.match(version, stable);
if (process.argv[2] === 'publish') {
  const folder = path.resolve(process.argv[3]);
  const notes = path.resolve(process.argv[4]);
  const assets = ['main.js', 'manifest.json', 'styles.css', 'novel-studio-' + version + '.zip',
    'sample-book.zip', 'sample-book-en.zip', 'SHA256SUMS.txt'];
  for (const name of assets.slice(0, 3)) {
    assert.deepEqual(readFileSync(path.join(folder, name)), readFileSync(path.join(root, 'plugin', name)));
  }
  gh('release', 'create', version, ...assets.map(name => path.join(folder, name)), '--repo', repo,
    '--verify-tag', '--latest', '--title', 'Novel Studio ' + version, '--notes-file', notes);
}
const current = api('releases/latest');
assert.equal(current.tag_name, version);
assert.equal(current.draft, false);
assert.equal(current.prerelease, false);
const published = api('contents/manifest.json');
assert.equal(JSON.parse(Buffer.from(published.content, 'base64')).version, version);
for (const name of ['main.js', 'manifest.json', 'styles.css']) {
  const asset = current.assets.find(item => item.name === name);
  assert.equal(asset?.state, 'uploaded', name);
  assert.equal(asset.digest, hash(name), name);
}
const releases = JSON.parse(gh('api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100')).flat();
for (const item of releases) {
  const tag = item.tag_name;
  if (item.draft || item.prerelease || !stable.test(tag) || tag === version) continue;
  const [a, b, c] = tag.split('.').map(Number);
  const [x, y, z] = version.split('.').map(Number);
  if ((a - x || b - y || c - z) >= 0) continue;
  console.log('Retire', tag);
  if (['publish', '--apply'].includes(process.argv[2])) {
    assert.equal(api('releases/latest').tag_name, version);
    gh('release', 'delete', tag, '--repo', repo, '--cleanup-tag', '--yes');
  }
}
