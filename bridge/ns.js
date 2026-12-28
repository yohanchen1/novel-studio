#!/usr/bin/env node
'use strict';
// Novel Studio CLI — 任何能跑命令行的 AI 都可以驱动正在运行的 Obsidian 工作室（无需 MCP 注册）。
// 用法：novel-studio <command> [options]   输出 JSON；写操作会在 Obsidian 弹出审阅，作者接受后才生效。
const fs = require('fs');
const { callTool } = require('./client');
const { validate, tools } = require('./tools');
const { types, LIBRARY_TYPES } = require('./catalog');

function parseArgs(argv) {
  const a = Object.create(null);
  a._ = [];
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) { a._.push(t); continue; }
    const eq = t.indexOf('='), key = t.slice(2,eq<0?undefined:eq);
    if (!key || key in a) throw Error('重复或无效的参数 '+t);
    if (['help','json','clear-source'].includes(key)) {
      if (eq >= 0) throw Error('--' + key + ' 不接受参数值');
      a[key]=true;
    } else if (eq>=0) a[key]=t.slice(eq+1);
    else if (argv[i+1]!==undefined && !argv[i+1].startsWith('--')) a[key]=argv[++i];
    else throw Error('缺少 --'+key+' 的值');
  }
  return a;
}
const HELP = [
  'Novel Studio · 读取本书并向作者提议修改',
  '命令后可加 --project 作品ID 和 --json，先用 state 确认 projectId。写入须等作者审阅。',
  '  state                                      当前作品、章节、组件和本次目标',
  '  read [--rel 路径 | --chapter N]             读取原文及 version',
  '  memory [--at N]                            截至第 N 章的记忆快照',
  '  search --needle 关键词 [--at N --limit N]   查询原文及行号',
  '  library-list [--component 资料卡名] [--type ' + LIBRARY_TYPES.join('|') + '] [--folder 目录] [--query 标题或路径]  列出章节之外的资料',
  '  library-read --rel 路径                      读取一份非章节资料原文',
  '  target --project ID --target 目标ID         读取作者指定选区、插入点或组件',
  '  target-patch --project ID --target 目标ID --replace 新文字',
  '  patch --find 原文 --replace 新文字 [--rel 路径 --version 版本 --line 行号]',
  '  append --text 文字 [--rel 路径 --version 版本]  在章末追加',
  '  space-arrange --project ID --left chapters --right globalMemory,widget:作品相关 [--float memory]',
  '  component-read --name 名                    查看组件内容和版本',
  '  component-set --project ID --name 名 --version 版本 --text 文字',
  '  component-add --name 名 --type 类型 [--text 内容]  ' + Object.keys(types).join(' / '),
  '  component-update --name 名 [--new-name 新名 --type 类型]',
  '  资料库组件可设 --folder 目录 --doc-type 类型 --query 关键词，更新时用 --clear-source 恢复全部。',
  '  component-move --name 名 --x N --y N',
  '  component-resize --name 名 --width N --height N',
  '  component-toggle | component-collapse --name 名 --value true|false',
  '  component-remove --name 名',
  '  open --chapter N | --rel 路径',
  '  immersive enter|exit [--chapter N | --rel 路径]',
  '可用 --replace= 明确删除选段。json <studio_工具名> 从标准输入读取 JSON 对象，支持多行文本。',
].join('\n');
const methods = {
  'space-arrange':'space_arrange',state:'get_state', read:'chapter_read', memory:'memory', search:'search',
  'library-list':'library_list', 'library-read':'library_read',
  target:'target_read', 'target-patch':'target_patch', patch:'chapter_patch', append:'chapter_patch',
  open:'open_chapter', 'immersive enter':'enter_immersive', 'immersive exit':'exit_immersive',
};
for (const tool of tools.filter(t => t.name.startsWith('studio_component_'))) {
  const method = tool.name.slice('studio_'.length);
  methods[method.replaceAll('_','-')] = method;
}
const aliases = { rel_path:'rel', chapter_no:'chapter', target_id:'target', new_name:'new-name',
  project_id:'project', doc_type:'type', append:'text' };
function convert(flag, value, prop) {
  if (prop.type === 'array') {
    if (value.startsWith('[')) return JSON.parse(value);
    return value.split(',').map(id=>id.trim());
  }
  if (prop.type === 'boolean') {
    if (!['true','false'].includes(value)) throw Error('--' + flag + ' 需要 true 或 false');
    return value === 'true';
  }
  if (prop.type === 'integer') {
    if (!/^-?\d+$/.test(value)) throw Error('--' + flag + ' 需要整数');
    return Number(value);
  }
  return value;
}
function command(argv, input) {
  const a = parseArgs(argv);
  const [verb, sub] = a._;
  const json = verb === 'json';
  if (a._.length !== (json || verb === 'immersive' ? 2 : 1)) throw Error('命令参数数量不正确，请查看 novel-studio help');
  const cmd = verb === 'immersive' ? verb + ' ' + sub : verb;
  if (!json && !Object.hasOwn(methods,cmd)) throw Error('未知命令，请查看 novel-studio help');
  const name = 'studio_' + (json ? sub.replace(/^studio_/,'') : methods[cmd]);
  const schema = tools.find(tool => tool.name === name)?.inputSchema;
  if (!schema) throw Error('未知工具');
  const args = json ? JSON.parse(input()) : {};
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('参数应为 JSON 对象');
  const allowed = new Set(['_', 'json', 'project']);
  if (!json) {
    for (const [key, prop] of Object.entries(schema.properties)) {
      if (key === 'project_id') continue;
      if (verb === 'append' && ['find','replace','line'].includes(key) || verb === 'patch' && key === 'append') continue;
      if (key === 'source') {
        const source = {};
        for (const field of Object.keys(prop.properties)) {
          const flag = field.replaceAll('_','-');
          allowed.add(flag);
          if (a[flag] !== undefined) source[field] = a[flag];
        }
        if (verb === 'component-update') allowed.add('clear-source');
        if (a['clear-source'] && Object.keys(source).length) throw Error('清除范围时不可指定其他筛选条件');
        if (a['clear-source'] || Object.keys(source).length) args.source = source;
        continue;
      }
      const flag = aliases[key] || key;
      allowed.add(flag);
      if (a[flag] !== undefined) args[key] = convert(flag, a[flag], prop);
    }
    if (verb === 'patch' && (a.replace == null || !a.find)) throw Error('请提供 --find 和 --replace。删除请用 --replace=');
    if (verb === 'append' && !a.text) throw Error('请提供 --text');
  }
  for (const flag of Object.keys(a)) if (!allowed.has(flag)) throw Error('此命令不支持 --' + flag);
  if (a.project != null && name !== 'studio_get_state') {
    if (args.project_id !== undefined && args.project_id !== a.project) throw Error('作品 ID 不一致');
    args.project_id = a.project;
  }
  validate(name,args);
  return { name, args, pretty:a.json };
}
if (require.main === module) (async () => {
  const argv=process.argv.slice(2);
  if (!argv.length || argv[0]==='help' || argv.includes('--help')) { console.log(HELP); return; }
  const {name,args,pretty}=command(argv,()=>fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));
  const result=await callTool(name,args);
  console.log(JSON.stringify(result,null,pretty?2:undefined));
})().catch(e=>{ console.error(JSON.stringify({error:String(e.message || e)})); process.exitCode=1; });
module.exports={command,callTool};
