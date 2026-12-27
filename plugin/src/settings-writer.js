'use strict';
const { tr } = require('./i18n');
const { reconcilePins } = require('./writing-layout');

// One writer per plugin. Coalesce queued input events, but never merge across a reviewed edit.
class SettingsWriter {
  constructor(settings, write) {
    this.settings = settings;
    this.write = write;
    this.tail = Promise.resolve();
    this.queued = null;
  }

  enqueue(task, merge) {
    if (merge && this.queued) return this.queued;
    const work = this.tail.then(() => {
      if (this.queued === work) this.queued = null;
      return task();
    });
    this.tail = work.catch(() => {});
    this.queued = merge ? work : null;
    return work;
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.settings));
  }

  save() {
    return this.enqueue(() => this.write(this.snapshot()),true);
  }

  commitLayout(projectId, edit, verify) {
    return this.enqueue(async () => {
      const check = () => {
        verify();
        if (JSON.stringify(this.settings.layouts[projectId] || {}) !== edit.before) {
          throw Error(tr('布局或笔记已变化，请重新预览'));
        }
      };
      check();
      const next = this.snapshot();
      const before = next.layouts[projectId] || {};
      next.layouts[projectId] = JSON.parse(edit.after);
      const updatePins = spaces => {
        const current = spaces?.[projectId];
        if (current) {
          const adjusted = reconcilePins(current,before,next.layouts[projectId]);
          if (adjusted !== current) Object.assign(current,adjusted);
        }
      };
      updatePins(next.writingSpaces);
      try {
        await this.write(next);
        check();
      } catch (error) {
        // The write can fail after touching disk. Keep the latest local input and put it back.
        try { await this.write(this.snapshot()); }
        catch (recovery) {
          const failure = Error(tr('保存失败，无法核实磁盘状态，已保留待核验快照。') + recovery.message);
          failure.keepPending = true;
          throw failure;
        }
        throw error;
      }
      updatePins(this.settings.writingSpaces);
      this.settings.layouts[projectId] = next.layouts[projectId];
    },false);
  }
}
module.exports = { SettingsWriter };
