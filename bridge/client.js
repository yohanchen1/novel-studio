'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { validate } = require('./tools');

function readBridge() {
  const file = process.env.NOVEL_STUDIO_BRIDGE_FILE || path.join(__dirname, '..', '.runtime', 'bridge.json');
  try {
    const { port, token } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number.isInteger(port) && port > 0 && port <= 65535 && typeof token === 'string' && token.trim()) {
      return { port, token };
    }
  } catch { /* Missing and incomplete runtime state share the same recovery. */ }
  throw Error('无法连接工作室。请确认 Obsidian 已打开并启用 Novel Studio。');
}
async function callTool(name, args = {}, timeoutMs = 300000) {
  validate(name, args);
  const { port, token } = readBridge();
  const data = JSON.stringify({ name, args });
  return new Promise((resolve, reject) => {
    const req = http.request({ host:'127.0.0.1', port, path:'/tool', method:'POST',
      headers:{ 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(data), 'x-ns-token':token },
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        let message;
        try { message = JSON.parse(body); }
        catch { return reject(Error('工作室响应无效，请重试')); }
        if (message?.ok === true && res.statusCode === 200) resolve(message.result);
        else reject(Error(message?.error || '工作室请求失败'));
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(Error('等待工作室确认超时，请先核实修改记录')));
    req.end(data);
  });
}
module.exports = { callTool };
