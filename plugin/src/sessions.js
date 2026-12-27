'use strict';
const { tr } = require('./i18n');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { digest } = require('./edits');

function scopedRows(channel) {
  const { settings } = channel.v;
  const rows = settings.sessions[channel.key];
  return Array.isArray(rows) ? rows.filter(s => s && typeof s.sessionId === 'string' && s.sessionId) : [];
}
function history(channel) {
  // Older clients copied every vault chat into several books. Never infer ownership from a title.
  return scopedRows(channel).filter(s => !s.migrated && (!s.scope || s.scope === channel.key) &&
    (!s.agentId || s.agentId===channel.agentId));
}
function external(channel) {
  const { v, host, agentId } = channel;
  const local = new Set(history(channel).map(s => s.sessionId));
  const shared = new Map();
  const same = (a, b) => typeof a === 'string' && !!a && path.relative(path.resolve(a), path.resolve(b)) === '';
  const saved = host?.settings?.savedSessions || [];
  const legacy = v.settings.legacySessionId || v.settings.acpSessionId;
  const original = saved.find(s => s.sessionId === legacy);
  const legacyAgent = original?.agentId || v.settings.legacyAgentId || host?.settings?.defaultAgentId;
  const add = s => {
    if (!s?.sessionId || local.has(s.sessionId) || (s.agentId && s.agentId !== agentId)) return;
    if (s.sessionId===legacy && legacyAgent!==agentId) return;
    if (s.cwd && !same(s.cwd, v.vaultBase()) && !same(s.cwd, channel.cwd)) return;
    shared.set(s.sessionId, { ...s, migrated:true, cwd:s.cwd || v.vaultBase() });
  };
  for (const s of scopedRows(channel)) if (s.migrated) add(s);
  if (legacy && !original && legacyAgent===agentId) {
    add({ sessionId: legacy, title:tr('旧版悬浮球会话'), cwd:v.vaultBase() });
  }
  for (const s of saved) if (s.agentId === agentId) add(s);
  for (const s of channel.remote || []) add(s);
  return [...shared.values()].sort((a,b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}

// An anchor deliberately omits the manuscript excerpt, surrounding text and tool capability ID.
function anchor(t) {
  if (!t || !['text','widget','chapter'].includes(t.kind)) return undefined;
  return {stored:true,kind:t.kind,projectId:t.projectId,mode:t.mode,version:t.version,widgetVersion:t.widgetVersion,
    path:t.path,label:t.label,title:t.title,material:t.material,name:t.name,partial:t.partial,from:t.from,to:t.to,
    widget:t.widget ? {type:t.widget.type,enabled:t.widget.enabled,builtin:t.widget.builtin} : undefined};
}
function transcript(messages) {
  const result = [];
  for (const m of messages) {
    if ((m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim()) {
      const row = { role:m.role, text:m.text };
      if (m.source) row.source = String(m.source).slice(0,140);
      if (m.interrupted) row.interrupted = true;
      if (m.readOnly) row.readOnly = true;
      if (m.target) row.target = anchor(m.target);
      if (m.applied) row.applied = true;
      if (m.design) row.design = true;
      result.push(row);
    } else if (m.role === 'tool') {
      result.push({ role:'tool', title:String(m.title || tr('工具调用')).slice(0,240), status:String(m.status || '') });
    } else if (m.role === 'plan' && Array.isArray(m.entries)) {
      result.push({ role:'plan', entries:m.entries.map(e => ({ status:e.status, content:e.content })) });
    } else if (m.role === 'system' && m.revision && /^\d+-[0-9a-f-]+$/.test(m.revision)) {
      result.push({role:'system',text:m.text,revision:m.revision});
    }
  }
  return result;
}
function filename(settings, scope, sessionId) {
  if (!scope || !sessionId) throw Error(tr('缺少会话信息'));
  return path.join(path.dirname(settings.dbPath), '.studio-sessions', digest(scope), digest(sessionId) + '.json');
}
const writes = new Map();
async function readStored(file, scope, sessionId) {
  try {
    const raw = JSON.parse(await fs.promises.readFile(file,'utf8'));
    if (raw?.scope !== scope || raw?.sessionId !== sessionId || !Array.isArray(raw.messages)) {
      throw Error(tr('会话文件与作品不匹配'));
    }
    const messages = transcript(raw.messages);
    if (messages.length !== raw.messages.length) throw Error(tr('本地会话含有无法读取的消息'));
    return messages;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    if (e instanceof SyntaxError || e instanceof TypeError) throw Error(tr('本地会话文件格式异常'));
    throw e;
  }
}
function writeTranscript(settings, scope, sessionId, messages) {
  const file = filename(settings, scope, sessionId);
  const data = JSON.stringify({ scope, sessionId, messages:transcript(messages) });
  const pending = (writes.get(file) || Promise.resolve()).catch(() => {}).then(async () => {
    // A failed replay or an external edit must not be silently replaced by the next send.
    await readStored(file,scope,sessionId);
    await fs.promises.mkdir(path.dirname(file), { recursive:true, mode:0o700 });
    const tmp = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.promises.writeFile(tmp, data, { flag:'wx', mode:0o600, flush:true });
      await fs.promises.rename(tmp, file);
    } finally { await fs.promises.unlink(tmp).catch(() => {}); }
  });
  writes.set(file, pending);
  return pending.finally(() => { if (writes.get(file) === pending) writes.delete(file); });
}
async function loadTranscript(settings, scope, sessionId) {
  const file = filename(settings, scope, sessionId);
  await writes.get(file);
  return readStored(file,scope,sessionId);
}

function detailOf(u) {
  const content = Array.isArray(u.content) ? u.content.map(c => {
    if (c.type === 'diff') return [c.path, c.oldText, c.newText].filter(Boolean).join('\n');
    return c.text || c.content?.text || '';
  }).filter(Boolean).join('\n') : '';
  let input = '';
  try {
    if (u.rawInput && Object.keys(u.rawInput).length) input = JSON.stringify(u.rawInput, (k,v) =>
      /^(authorization|api[_-]?key|access[_-]?token|password|secret|env)$/i.test(k) ? '••••' : v, 2);
  } catch (_) { /* Some clients pass non-JSON objects. */ }
  return [input,content].filter(Boolean).join('\n').slice(0,16000);
}
function fromAgentClient(raw) {
  const out = [];
  for (const m of raw.messages || []) {
    if (!['user','assistant','agent'].includes(m.role)) continue;
    const blocks = Array.isArray(m.content) ? m.content : [{ type:'text', text:m.content }];
    for (const b of blocks) {
      if (b?.type === 'tool_call') {
        out.push({ role:'tool', title:b.title || b.kind || tr('工具调用'), status:b.status || '', detail:detailOf(b) });
      } else if (['text','text_with_context'].includes(b?.type) && typeof b.text === 'string' && b.text.trim()) {
        out.push({ role:m.role === 'user' ? 'user' : 'assistant', text:b.text });
      }
    }
  }
  return out;
}
async function loadMessages(v, key, sessionId) {
  if (!sessionId) return [];
  const own = await loadTranscript(v.settings, key, sessionId);
  if (own.length || !/^[\w-]+$/.test(sessionId)) return own;
  const base = v.app.vault?.configDir || '.obsidian';
  const file = path.join(v.vaultBase(), base, 'plugins', 'agent-client', 'sessions', sessionId + '.json');
  try {
    const raw=JSON.parse(await fs.promises.readFile(file,'utf8'));
    if ((raw.agentId && raw.agentId!==JSON.parse(key)[1]) || (raw.sessionId && raw.sessionId!==sessionId)) return [];
    return fromAgentClient(raw);
  }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

function replayEvent(rows, u) {
  const type = u.type || u.sessionUpdate;
  if (type === 'user_message_chunk' || type === 'agent_message_chunk') {
    const role = type === 'user_message_chunk' ? 'user' : 'assistant';
    const text = u.text ?? u.content?.text;
    if (!text) return;
    if (rows.at(-1)?.role === role) rows.at(-1).text += text;
    else rows.push({role,text});
  } else if (type === 'tool_call' || type === 'tool_call_update') {
    const previous = u.toolCallId && rows.findLast?.(m => m.role === 'tool' && m.id === u.toolCallId);
    const m = previous || {role:'tool',id:u.toolCallId};
    m.title = u.title || m.title || u.kind || tr('工具调用');
    m.status = u.status || m.status; m.detail = detailOf(u) || m.detail;
    if (!previous) rows.push(m);
  }
}
function cleanReplay(rows) {
  for (const row of rows) {
    if (row.role !== 'user' || !row.text.includes('【Novel Studio】')) continue;
    const prefix = row.text.indexOf('作者请求：\n');
    if (prefix >= 0) row.text = row.text.slice(prefix + '作者请求：\n'.length).split('\n【请求结束】')[0];
  }
  return rows;
}
function carryText(messages) {
  return messages.filter(m => (m.role === 'user' || m.role === 'assistant') && m.text?.trim() && !m.interrupted)
    .slice(-16).map(m => (m.role === 'user' ? tr('作者：') : tr('助手：')) + m.text.slice(0,1600)).join('\n\n').slice(-12000);
}
function optionItems(info) {
  const items = [];
  const modes = info?.modes;
  if (modes?.availableModes?.length) {
    items.push({id:'mode', nativeMode:true, label:tr('模式'), value:modes.currentModeId,
      options:modes.availableModes.map(m => ({value:m.id,label:m.name || m.id,description:m.description}))});
  }
  for (const o of info?.configOptions || []) {
    if (!o?.id || o.type !== 'select' || !Array.isArray(o.options)) continue;
    const mode = o.category === 'mode' || o.id === 'mode';
    if (mode && modes?.availableModes?.length) continue;
    const model = o.category === 'model' || o.id === 'model';
    const options = [];
    const append = (item,group) => {
      if (item.value != null) options.push({value:item.value,label:item.name || String(item.value),group,description:item.description});
    };
    for (const x of o.options) {
      if (Array.isArray(x.options)) x.options.forEach(item => append(item,x.name || x.group));
      else append(x);
    }
    if (!options.length) continue;
    const label = model ? tr('模型') : mode ? tr('模式') : /effort|reasoning/i.test(o.id) ? tr('推理强度') : o.name || o.id;
    items.push({id:o.id,model,mode,label,value:o.currentValue,options});
  }
  return items;
}
module.exports = { history, external, scopedRows, transcript, loadTranscript, writeTranscript, loadMessages,
  detailOf, replayEvent, cleanReplay, carryText, optionItems, fromAgentClient };
