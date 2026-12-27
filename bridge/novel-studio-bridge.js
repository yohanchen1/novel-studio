#!/usr/bin/env node
'use strict';
// Novel Studio Bridge — MCP stdio server that forwards tool calls to the running Obsidian plugin's local HTTP service.
const { callTool } = require('./client');
const { version } = require('../plugin/manifest.json');
const { tools: TOOLS } = require('./tools');

function ok(id, result) { return JSON.stringify({ jsonrpc: '2.0', id, result }); }
function err(id, code, message) { return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handle(msg) {
  const id = msg.id;
  const method = msg.method;
  const params = msg.params || {};
  if (id === undefined) return null;
  if (method === 'initialize') {
    return ok(id, { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'novel-studio-bridge', version } });
  }
  if (method === 'ping') return ok(id, {});
  if (method === 'tools/list') return ok(id, { tools: TOOLS });
  if (method === 'tools/call') {
    try {
      const out = await callTool(params.name, params.arguments || {});
      return ok(id, { content: [{ type: 'text', text: JSON.stringify(out) }], isError: false });
    } catch (e) {
      return ok(id, { content: [{ type: 'text', text: String((e && e.message) || e) }], isError: true });
    }
  }
  return err(id, -32601, 'method not found: ' + method);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { process.stdout.write(err(null, -32700, 'parse error') + '\n'); continue; }
    handle(msg).then((resp) => { if (resp) process.stdout.write(resp + '\n'); }).catch((e) => process.stdout.write(err(msg.id, -32603, String(e)) + '\n'));
  }
});
