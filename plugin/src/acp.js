'use strict';
const { tr } = require('./i18n');
const crypto = require('crypto');
const path = require('path');
const store = require('./sessions');

function message(e) { return String(e?.message || e || tr('未知原因')).slice(0,240); }
const changed = () => Error(tr('会话已切换，操作取消'));

class Channel {
  constructor(owner) {
    this.owner = owner; this.v = owner.v; this.id = 0;
    this.session = null; this.fallback = null; this.remote = []; this.commands = [];
  }
  get host() { return this.v.app.plugins?.plugins?.['agent-client']; }
  get agentId() {
    const s = this.v.settings;
    return s.agentByProject[this.v.activeProjectId] || s.acpAgentId || this.host?.settings?.defaultAgentId || '';
  }
  get key() { return JSON.stringify([this.v.activeProjectId, this.agentId]); }
  get cwd() { return this.v.activeProject()?.root_path || this.v.vaultBase(); }
  options() { return this.host?.getAvailableAgents?.().map(a => [a.id, a.displayName || a.id]) || []; }
  history() { return store.history(this); }
  external() { return store.external(this); }
  pick() {
    if (this.selected !== undefined) return this.selected;
    const s = this.v.settings.selectedSessions;
    if (Object.hasOwn(s, this.key)) return s[this.key];
    return this.history()[0]?.sessionId || null;
  }
  record(id = this.pick()) {
    return id && [...this.history(), ...this.external()].find(s => s.sessionId === id);
  }
  get title() { return this.alias || this.record()?.title || (this.pick() ? tr('历史会话') : tr('新对话')); }
  loadMessages(sid) { return store.loadMessages(this.v, this.key, sid); }
  cachedInfo() { return this.v.settings.sessionInfoCache[this.key] || null; }
  get items() { return store.optionItems(this.sessionInfo || this.cachedInfo()); }
  changed() { this.owner.renderOptions?.(); }
  save() { return this.v.plugin.saveSettings(); }
  check(id, key = this.connectedKey) {
    if (this.id !== id || key !== this.key || this.v.closed) throw changed();
  }

  async select(agent, sid) {
    const { settings:s, activeProjectId:project } = this.v;
    if (!this.options().some(o => o[0] === agent)) throw Error(tr('该助手尚未启用'));
    const imported = agent===this.agentId && sid && this.external().find(r=>r.sessionId===sid);
    this.disconnect();
    if (!s.legacyAgentId) s.legacyAgentId = this.agentId;
    s.agentByProject[project] = agent;
    this.remote = imported ? [imported] : []; this.nextCursor=null; this.selected = sid;
    if (sid !== undefined && !imported) s.selectedSessions[this.key] = sid;
    await this.save();
  }
  async remember(title) {
    const {key,session:sid,agentId:agent,host} = this;
    if (!sid || this.connectedKey !== key) throw changed();
    const s = this.v.settings;
    const previous = this.record(sid);
    const now = new Date().toISOString();
    const entry = { ...previous, scope:key, sessionId:sid, migrated:false,
      title:String(previous?.title || this.alias || title || tr('新对话')).replace(/\s+/g,' ').trim().slice(0,88),
      createdAt:previous?.createdAt || now, updatedAt:now, cwd:this.sessionCwd };
    if (this.prefs) entry.preferences={...this.prefs};
    s.sessions[key] = [entry,...store.scopedRows(this).filter(row => row.sessionId !== sid)];
    this.selected = s.selectedSessions[key] = sid;
    this.alias = null;
    const saved = host?.settings?.savedSessions;
    if (Array.isArray(saved)) {
      const match = saved.find(r => r.agentId === agent && r.sessionId === sid);
      if (!match) saved.unshift({agentId:agent,sessionId:sid,title:entry.title,cwd:entry.cwd,createdAt:entry.createdAt,updatedAt:now});
      else match.updatedAt = now;
      if (host.saveSettings) Promise.resolve().then(()=>host.saveSettings()).catch(()=>this.owner.warn?.(tr('Agent Client 会话列表同步失败')));
    }
    await this.save();
  }
  async rename(title) {
    const id = this.pick(), s = this.v.settings;
    const entry = this.history().find(row=>row.sessionId === id);
    if (!entry || !title.trim()) throw Error(tr('请先选择本书会话并输入标题'));
    const updated = {...entry, renamed:true, title:title.trim().slice(0,88)};
    s.sessions[this.key] = store.scopedRows(this).map(row=>row.sessionId === id ? updated : row);
    this.alias = null;
    await this.save(); this.changed();
  }
  async listRemote(next = false) {
    const client = await this.connect(), id = this.id;
    if (!client.listSessions || !this.caps?.sessionCapabilities?.list) throw Error(tr('此助手未提供会话列表'));
    const res = await client.listSessions(this.cwd, next ? this.nextCursor : undefined);
    this.check(id);
    this.nextCursor = res.nextCursor;
    this.remote = (next ? this.remote : []).concat(res.sessions || []);
    return this.external();
  }
  async fork() {
    const client = await this.connect(), id = this.id;
    if (!client.forkSession || !this.caps?.sessionCapabilities?.fork) throw Error(tr('此助手不支持原生分支'));
    const title = this.title;
    const result = await client.forkSession(this.session, this.sessionCwd);
    this.check(id);
    if (!result?.sessionId || result.sessionId === this.session) throw Error(tr('助手没有返回独立分支'));
    this.session = result.sessionId; this.usage = null; this.alias = null;
    this.applySessionInfo(result); await this.remember(tr('分支 · ') + title);
    return this.session;
  }

  applySessionInfo(info) {
    const prev = this.sessionInfo || {};
    this.sessionInfo = {
      modes:info?.modes || prev.modes || null,
      configOptions:Array.isArray(info?.configOptions) ? info.configOptions : prev.configOptions || [],
    };
    this.v.settings.sessionInfoCache[this.key] = this.sessionInfo;
    this.changed();
  }
  async setMode(value) { return this.setOption('mode',value); }
  async acceptCurrentModel() {
    const model=this.items.find(o=>o.model);
    if (!model || !this.session) throw Error(tr('助手没有提供当前模型，请重新连接或切换助手'));
    await this.setOption(model.id,model.value);
  }
  async setOption(name, value, restore = false) {
    const client = this.client, sid = this.session, id = this.id;
    if (!client || !sid) throw Error(tr('尚未连接会话'));
    const item = this.items.find(o => o.id === name);
    if (!item?.options.some(o=>o.value === value)) throw Error(tr('助手返回的选项已变化，所选项不可用'));
    if (item.nativeMode) {
      await client.setSessionMode(sid, value); this.check(id);
      this.applySessionInfo({ modes:{...this.sessionInfo.modes, currentModeId:value} });
    } else {
      const res = await client.setSessionConfigOption(sid, name, value); this.check(id);
      const options = Array.isArray(res) ? res : res?.configOptions;
      this.applySessionInfo({ configOptions: options?.length ? options :
        this.sessionInfo.configOptions.map(o => o.id === name ? {...o,currentValue:value} : o) });
      if (this.items.find(o=>o.id === name)?.value !== value) throw Error(tr('助手未采用该选项，请核对当前设置'));
    }
    // Never silently reapply a permission mode to a different chat.
    if (!restore && (item.model || /effort|reasoning/i.test(item.id))) {
      const s = this.v.settings;
      (s.agentPreferences[this.key] ||= {})[name] = value;
      (this.prefs ||= {})[name]=value;
      const entry=this.history().find(r=>r.sessionId===sid);
      if (entry) entry.preferences={...this.prefs};
      if (item.model) this.missingModel=null;
    }
    if (!restore) await this.save();
  }
  async restorePreferences(id, resumed) {
    const prefs = this.prefs;
    const hs = this.host.settings;
    const items = this.items.filter(i=>i.model || /effort|reasoning/i.test(i.id)).sort((a,b)=>Number(!!b.model)-Number(!!a.model));
    for (const item of items) {
      this.check(id);
      const current = this.items.find(o=>o.id === item.id);
      const hostValue = item.model ? hs.lastUsedModels?.[this.agentId] : hs.lastUsedConfigOptions?.[this.agentId]?.[item.id];
      const value = prefs[item.id] ?? (resumed ? undefined : hostValue);
      if (value == null || current?.value === value) continue;
      if (!current?.options.some(o=>o.value === value)) {
        if (item.model && prefs[item.id]!=null) this.missingModel=tr('上次选择的模型已不可用。请选一个模型，或确认使用当前模型。');
        else if (prefs[item.id] != null) this.owner.warn?.(tr('上次选择的') + item.label + tr('已不可用，请检查当前设置。'));
        continue;
      }
      try { await this.setOption(item.id,value,true); }
      catch (e) {
        this.check(id);
        if (item.model && prefs[item.id]!=null) this.missingModel=tr('未能恢复已选模型，请重新选择。');
        else this.owner.warn?.(tr('未能恢复') + item.label + ' · ' + message(e));
      }
    }
  }

  receive(client, key, event) {
    if (client !== this.client || key !== this.key) return;
    const u = event.update || event, type = u.type || u.sessionUpdate;
    const sid = event.sessionId || u.sessionId;
    if (sid && (this.session || this.restoring) && sid !== (this.session || this.restoring)) return;
    if (type==='process_error' && this.session && !this.connecting) {
      const reason=message(u.error?.message || u.error?.title || u.error?.originalError || tr('助手进程已断开'));
      const busy = this.owner.busy;
      if (busy) this.owner.stop?.(true);
      else this.disconnect();
      this.error=reason;
      this.changed();
      this.owner.resumeConnection?.(true);
      return;
    }
    if (type === 'available_commands_update') this.commands = u.commands || u.availableCommands || [];
    else if (type === 'usage_update') this.usage = {size:u.size,used:u.used,cost:u.cost};
    else if (type === 'session_info_update') {
      if (u.title && !this.record()?.renamed) this.alias = u.title;
    } else if (type === 'config_option_update') this.applySessionInfo(u);
    else if (type === 'current_mode_update' && this.sessionInfo?.modes) {
      this.applySessionInfo({modes:{...this.sessionInfo.modes,currentModeId:u.currentModeId}});
    } else if (this.restoring) {
      store.replayEvent(this.replayed, u); return;
    } else {
      if (this.owner.busy && this.session) this.owner.handle(u);
      return;
    }
    this.changed();
  }

  connect() {
    if (this.connectedKey && this.key !== this.connectedKey) this.disconnect();
    if (this.connecting) return this.connecting;
    if (this.session && this.client) {
      if (this.client.isInitialized?.()!==false) return Promise.resolve(this.client);
      this.disconnect();
    }
    const key = this.connectedKey = this.key, id = ++this.id;
    this.fallback = null; this.error = null; this.replayed = [];this.missingModel=null;
    let timer;
    const timeout = new Promise((_,reject) => {
      timer = setTimeout(()=>reject(Error(tr('连接超时，请重试原会话'))),45000);
    });
    const pending = Promise.race([this.start(id,key), timeout]).catch(e => {
      if (this.id === id) {
        this.error = message(e);
        this.id++;
        this.release(false);
      }
      throw e;
    }).finally(() => {
      clearTimeout(timer);
      if (this.connecting === pending) { this.connecting = null; this.changed(); }
    });
    this.connecting = pending; this.changed();
    return pending;
  }
  async start(id,key) {
    const host = this.host, agent = this.agentId;
    const cfg = host?.settings?.presetAgents?.[agent] || host?.settings?.customAgents?.find(a => a.id === agent);
    if (!host?.getOrCreateAcpClient || !cfg || !this.options().some(a=>a[0]===agent)) throw Error(tr('请在 Agent Client 中启用并配置此助手'));
    const cwd = this.cwd, sid = this.pick(), rec = this.record(sid);
    if (sid && !rec) throw Error(tr('该会话已不在当前助手的记录中，请在会话列表重新选择'));
    const viewId = this.viewId = 'novel-studio-' + crypto.randomUUID();
    const client = this.client = host.getOrCreateAcpClient(viewId);
    this.unlisten = client.onSessionUpdate(event => this.receive(client,key,event));
    const init = await client.initialize({...cfg});
    this.check(id,key);
    const caps = this.caps = init?.agentCapabilities || {};
    let result, actual = cwd;
    if (sid) {
      const resume = caps.loadSession && client.loadSession ? 'loadSession' :
        caps.sessionCapabilities?.resume && client.resumeSession ? 'resumeSession' : null;
      actual = rec?.cwd || cwd;
      this.restoring = sid;
      try {
        if (!resume) throw Error(tr('此助手未提供协议恢复'));
        try { result = await client[resume](sid,actual); }
        catch (e) {
          this.check(id,key);
          const alt = path.resolve(actual) === path.resolve(this.v.vaultBase()) ? cwd : this.v.vaultBase();
          if (!/cwd does not match/i.test(message(e)) || !path.relative(actual,alt)) throw e;
          this.replayed = []; actual = alt;
          result = await client[resume](sid,alt);
        }
        this.check(id,key);
        if (result?.sessionId && result.sessionId !== sid) throw Error(tr('助手返回了另一条会话'));
        store.cleanReplay(this.replayed);
      } catch (e) {
        this.check(id,key); this.replayed = [];
        this.fallback = {sessionId:sid,reason:message(e)};
        throw Error(tr('未能恢复原会话 · ') + message(e));
      } finally { if (this.id === id) this.restoring = null; }
    } else {
      result = await client.newSession(cwd);
      this.check(id,key);
    }
    this.session = sid || result?.sessionId;
    if (!this.session) throw Error(tr('未获得 ACP 会话'));
    this.sessionCwd = actual;
    if (rec && !rec.migrated && rec.cwd!==actual) rec.cwd=actual;
    this.prefs={...(sid?rec?.preferences:this.v.settings.agentPreferences[key])};
    this.applySessionInfo(result);
    await this.restorePreferences(id,!!sid);
    this.check(id,key);
    await this.save(); this.check(id,key);
    return client;
  }
  release(cancel) {
    const {client,session,viewId,host} = this;
    this.unlisten?.();
    this.unlisten = this.client = this.session = this.viewId = this.restoring = null;
    if (!client) return;
    const remove = () => host?.removeAcpClient?.(viewId);
    if (cancel && session && client.cancel) {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(resolve,1800); });
      Promise.race([Promise.resolve().then(()=>client.cancel(session)),timeout])
        .catch(()=>{}).finally(()=>{clearTimeout(timer);return remove();}).catch(()=>{});
    } else Promise.resolve().then(remove).catch(()=>{});
  }
  disconnect() {
    this.id++;
    this.release(this.owner.busy);
    this.connecting = this.connectedKey = this.fallback = this.error = this.sessionInfo = null;
    this.alias = this.usage = this.caps = null;
    this.prefs = this.sessionCwd = null;
    this.missingModel=null;
    this.commands = []; this.replayed = [];
  }
}
module.exports = { Channel };
