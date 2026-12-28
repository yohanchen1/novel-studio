'use strict';
const { types, sourceFields, widgetSource, librarySource, initialField, newWidget } = require('./catalog');
const string = { type: 'string', minLength: 1 };
const number = { type: 'integer' };
const name = { ...string, maxLength: 32 };
const file = { rel_path: string, chapter_no: number };
const scope = { project_id: string };
const target = { ...scope, target_id: string };
const widget = { type:'string', enum:Object.keys(types) };
const source = { type:'object', properties:sourceFields, additionalProperties:false,
  description:'仅 library 可用。完整替换显示范围，省略则保持原范围，传 {} 恢复全部。' };
function tool(name, description, properties = {}, required = []) {
  return { name: 'studio_' + name, description, inputSchema: {
    type: 'object', properties, required, additionalProperties: false,
  } };
}
const placements = {type:'array', items:{...string,maxLength:80}, maxItems:24, uniqueItems:true};
const tools = [
  tool('get_state', '当前作品、章节和组件。操作时传入返回的 projectId 作为 project_id。'),
  tool('space_arrange', '提议在沉浸写作中组合面板。用 studio_get_state.writingSpace.available 里的 ID，按顺序放到 left、right 或 float 数组。保留未指定的面板，不触及文件。先供作者预览，只有 applied 才已生效。', {
    ...scope, left:placements,right:placements,float:placements,
  }, ['project_id']),
  tool('chapter_read', '读取当前作品的 Markdown 正文及版本。同号章节必须指定 rel_path。', { ...scope, ...file }),
  tool('chapter_patch', '提议修改正文，等待作者审阅。先读章节并附 version。用 find + replace 精确替换或 append 追加。line 是 1 起始的起始行。只有 status=applied 才已写入。', {
    ...scope, ...file, version: string, find: string, replace: { type: 'string' }, append: string, line: number,
  }),
  tool('memory', '按当前章节回放状态、关系、事件与认知。at 不得超过当前章。', { ...scope, at: number }),
  tool('search', '在本书正文检索原文证据和行号，遵守当前时间点。', { ...scope, needle: string, at: number, limit: number }, ['needle']),
  tool('library_list', '按完整目录列出本书的非章节 Markdown 资料。component 可限定到某张资料卡，再叠加其他条件。folder 包含子目录，根目录用 .，query 按标题或路径筛选。', {
    ...scope, component:name, ...sourceFields,
  }),
  tool('library_read', '读取本书某份非章节资料（设定、大纲、笔记、审查报告）的原文与版本。rel_path 来自 library_list。', {
    ...scope, rel_path: string,
  }, ['rel_path']),
  tool('target_read', '读取作者本轮指定的正文选区、资料片段、光标或组件。目标只在当前请求中有效。', target, ['project_id','target_id']),
  tool('target_patch', '只修改作者指定的正文、资料或卡片范围。按选区替换或在光标处插入。必须等作者审阅。', { ...target, replace: {type:'string'} }, ['project_id','target_id','replace']),
  tool('component_read', '读取指定组件配置和笔记或关键词内容，返回 version。', { ...scope, name }, ['name']),
  tool('component_set', '用读取时的 version 提议替换卡片笔记或追踪关键词。资料库只能改附带笔记，不能改资料文件。', { ...scope, name, version:string, text:{type:'string'} }, ['project_id','name','version','text']),
  tool('component_collapse', '收起或展开指定组件，等待作者确认。', { ...scope, name, value:{type:'boolean'} }, ['name','value']),
  tool('component_move', '提议移动工作台组件，等待作者确认。', { ...scope, name, x: number, y: number }, ['name','x','y']),
  tool('component_resize', '提议调整组件尺寸，等待作者确认。', { ...scope, name, width: number, height: number }, ['name','width','height']),
  tool('component_add', '提议新增声明式组件。notes 可附初始笔记，motif 可附关键词 text。library 自动发现章节之外的资料，可用 source 指定目录、类型或标题。', { ...scope, name, type: widget, source, text:{type:'string'} }, ['name','type']),
  tool('component_update', '提议更改自定义组件名称、类型或资料范围。保留已有笔记。', { ...scope, name, new_name: name, type: widget, source }, ['name']),
  tool('component_remove', '提议移除一个自定义组件及其内容，等待作者确认。', { ...scope, name }, ['name']),
  tool('component_toggle', '提议启用或停用组件，等待作者确认。', { ...scope, name, value: { type: 'boolean' } }, ['name','value']),
  tool('open_chapter', '选择指定章节，已在沉浸写作时直接切章。', { ...scope, ...file }),
  tool('enter_immersive', '在原生编辑器打开当前或指定章节。', { ...scope, ...file }),
  tool('exit_immersive', '保存并返回工作台。', scope),
];
function validate(name, args) {
  const schema = tools.find(t => t.name === name)?.inputSchema;
  if (!schema || !args || typeof args !== 'object' || Array.isArray(args)) throw Error('工具或参数无效');
  for (const key of schema.required) if (!Object.hasOwn(args, key)) throw Error('缺少参数 ' + key);
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key)) throw Error('未知参数 ' + key);
    const prop = schema.properties[key];
    if (prop.type==='array') {
      if (!Array.isArray(value) || value.length>prop.maxItems ||
          value.some(id=>typeof id!=='string' || !id.trim() || id.length>prop.items.maxLength)) throw Error('参数无效 '+key);
      continue;
    }
    if (value == null || (prop.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== prop.type) ||
        (prop.enum && !prop.enum.includes(value)) || value.length < prop.minLength || value.length > prop.maxLength) {
      throw Error('参数无效 ' + key);
    }
  }
  if (name === 'studio_space_arrange') {
    const ids=[...args.left || [],...args.right || [],...args.float || []];
    if (!ids.length || ids.length>24 || new Set(ids).size!==ids.length) throw Error('请指定 1–24 个不重复的面板');
  } else if (name === 'studio_component_add') {
    newWidget(args.name, args.type, args.source);
    initialField(args.type, args.text);
  } else if (name === 'studio_component_update') {
    widgetSource(args.type ?? 'library', args.source);
    if (args.new_name === undefined && args.type === undefined && args.source === undefined) throw Error('请提供组件修改内容');
  } else if (name === 'studio_library_list') {
    const {project_id, component, ...filters} = args;
    librarySource(filters);
  }
}
module.exports = { tools, validate };
