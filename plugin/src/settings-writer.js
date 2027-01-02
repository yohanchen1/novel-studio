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
    this.deferred = null;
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
    if (this.deferred) return this.flush();
    return this.enqueue(() => this.write(this.snapshot()),true);
  }

  // Drafts stay current in memory while typing. Bound the delay even during
  // continuous input, and share one promise for each group of changes.
  defer() {
    if (!this.deferred) {
      let resolve, reject;
      const promise=new Promise((yes,no)=>{ resolve=yes;reject=no; });
      this.deferred={promise,resolve,reject,deadline:Date.now()+1200};
    }
    const pending=this.deferred;
    clearTimeout(pending.timer);
    pending.timer=setTimeout(()=>this.flush().catch(()=>{}),Math.max(0,Math.min(250,pending.deadline-Date.now())));
    return pending.promise;
  }

  flush() {
    const pending=this.deferred;
    if (!pending) return this.tail;
    clearTimeout(pending.timer);
    this.deferred=null;
    this.enqueue(() => this.write(this.snapshot()),true).then(pending.resolve,pending.reject);
    return pending.promise;
  }

  commitLayout(projectId, edit, verify) {
    this.flush().catch(()=>{});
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
