'use strict';
const { tr } = require('./i18n');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { digest } = require('./core');
const { layoutChanges } = require('./layout-history');

const validId = id => typeof id === 'string' && /^\d+-[a-f0-9-]+$/.test(id);
const checksumPattern = /^[a-f0-9]{64}$/;
function decode(raw, id, projectId) {
  let row;
  try { row = JSON.parse(raw); }
  catch { throw Error(tr('历史快照校验失败')); }
  const {checksum, ...body} = row || {};
  const legacy = body.format === undefined && checksum === undefined && body.layoutChanges === undefined;
  if ((!legacy && (body.format !== 2 || checksum !== digest(JSON.stringify(body)))) ||
      (legacy && body.kind === 'note') || body.id !== id || body.projectId !== projectId || !Number.isFinite(body.time) ||
      !['text','material','layout','note'].includes(body.kind) || typeof body.target !== 'string' ||
      typeof body.before !== 'string' || body.beforeHash !== digest(body.before) ||
      !checksumPattern.test(body.afterHash)) throw Error(tr('历史快照校验失败'));
  return body;
}
class Journal {
  constructor(settings, projectId) {
    this.projectId = projectId;
    this.dir = path.join(path.dirname(settings.dbPath), '.studio-revisions', digest(projectId).slice(0, 24));
  }

  async prepare(kind, target, edit, origin, undoOf = null) {
    const id = Date.now() + '-' + crypto.randomUUID();
    const record = { id, time: Date.now(), projectId: this.projectId, kind, target, origin, undoOf,
      before: edit.before, beforeHash: digest(edit.before), afterHash: digest(edit.after) };
    if (kind === 'layout') {
      const delta = layoutChanges(JSON.parse(edit.before), JSON.parse(edit.after));
      if (delta) record.layoutChanges = delta;
    }
    record.format = 2;
    record.checksum = digest(JSON.stringify(record));
    await fs.promises.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const pending = path.join(this.dir, id + '.pending');
    await fs.promises.writeFile(pending, JSON.stringify(record), { flag: 'wx', mode: 0o600, flush: true });
    return {
      id,
      commit: () => fs.promises.rename(pending, path.join(this.dir, id + '.json')),
      discard: () => fs.promises.unlink(pending).catch(() => {}),
    };
  }


  async ids() {
    let files;
    try { files = await fs.promises.readdir(this.dir); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    return [...new Set(files.filter(f => /\.(json|pending)$/.test(f))
      .map(f=>f.slice(0,f.lastIndexOf('.'))).filter(validId))].sort().reverse();
  }

  async read(id) {
    if (!validId(id)) throw Error(tr('快照编号无效'));
    // A pending record may be committed between the directory listing and the read.
    for (const suffix of ['.json','.pending','.json']) {
      try {
        const raw = await fs.promises.readFile(path.join(this.dir,id + suffix),'utf8');
        return { ...decode(raw,id,this.projectId), pending:suffix === '.pending' };
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    throw Error(tr('未找到此版本的快照'));
  }
  async page({ before, limit = 20 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 60 || (before && !validId(before))) throw Error(tr('快照分页参数无效'));
    const ids = (await this.ids()).filter(id => !before || id < before);
    const entries = [], skipped = [];
    for (const id of ids.slice(0,limit)) {
      try {
        const { time, kind, target, origin, pending, undoOf } = await this.read(id);
        entries.push({ id, time, kind, target, origin, pending, undoOf });
      } catch { skipped.push(id); }
    }
    return { entries, skipped, next:ids.length > limit ? ids[limit-1] : null };
  }

  // Keep the strict diagnostic API for callers that need the complete original content.
  async list() {
    const entries = [];
    for (const id of (await this.ids()).slice(0,60)) entries.push(await this.read(id));
    return entries;
  }
}
module.exports = { Journal };
