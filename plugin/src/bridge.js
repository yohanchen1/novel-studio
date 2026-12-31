'use strict';
const { tr } = require('./i18n');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { validate } = require('../../bridge/tools');
const { definitions } = require('./layout');
const { digest, resolveChapter, spliceEdit, editorMatches, validateFile } = require('./edits');
const { chapterName } = require('./core');
const { isLibraryDoc, libraryIndex, librarySummary, libraryTitle, widgetDocuments } = require('./materials');
const { checkScope, targetSource, targetInfo, widgetTarget, reviewTarget } = require('./targets');
const { notify } = require('./ui');
const { systemPanels } = require('./writing-layout');
const { availablePanels, reviewArrangement } = require('./writing-arrange');

function state(v) {
  const p = v.activeProject();
  const turn = v.assistant?.turn, t = turn?.target;
  const chapter = t?.material ? null : turn?.chapter || v.writer.doc || v.lastDoc;
  const space=v.writer.space?.state;
  const writingSpace = space ? {
    available:availablePanels(v.writer.space),
    panels:space.items.filter(i=>i.kind!=='note').map(i=>({kind:i.kind,name:i.key,lane:i.lane,collapsed:!!i.collapsed})),
    noteCount:space.items.filter(i=>i.kind==='note').length,
  } : undefined;
  if (turn?.arranging) return {
    projectId:p?.id || null, screen:v.writer.active?'immersive':v.screen,
    writingSpace, pending:v.review.busy, loading:!!v.loading,
  };
  const panels=space ? Object.fromEntries(Object.keys(systemPanels).map(kind=>[kind,space.items.some(item=>item.kind===kind)])) : v.settings.immersivePanels;
  const info = d => ({ id: d.id, chapter_no: d.chapter_no, rel_path: d.rel_path, title: chapterName(d) });
  return {
    project: p?.name || null, projectId: p?.id || null,
    screen: v.writer.active ? 'immersive' : v.screen,
    nativeImmersive: v.writer.active, chapter: chapter ? info(chapter) : null,
    chapters: v.chapters().map(info), panels,
    writingSpace,
    library: p ? librarySummary(v.documents) : null,
    components: p ? definitions(p, v.layout()).map(w => ({ ...w, pos: w.position })) : [],
    target: t ? {target_id:t.id,kind:t.kind,doc_type:t.material,label:t.label,rel_path:t.path,name:t.name} : null,
    at: turn?.at ?? (v.writer.active ? chapter?.chapter_no : v.at) ?? null, readOnly:!!turn?.readOnly,
    pending: v.review.busy, loading: !!v.loading,
  };
}
async function run(v, name, args, signal) {
  validate(name, args);
  if (name === 'studio_get_state') return state(v);
  checkScope(v,name,args);
  const turn = v.assistant?.turn;
  const abort = turn?.controller?.signal;
  if (abort) signal = signal ? AbortSignal.any([signal,abort]) : abort;
  if (signal?.aborted) throw Error(tr('请求已取消'));
  const project = v.activeProject();
  const epoch = v.epoch;
  if (!project || v.closed || v.loading || (args.project_id && args.project_id !== project.id)) {
    throw Error(tr('请先打开目标作品并等待加载完成'));
  }
  if (v.writer.switching) throw Error(tr('正在切换章节，请稍后重试'));
  if (v.review.busy && !name.endsWith('_read') && !['studio_memory','studio_search'].includes(name)) throw Error(tr('已有待审修改'));
  const current = turn?.chapter || v.writer.doc || v.lastDoc;
  const review = async promise => {
    const result = await promise;
    if (turn && turn === v.assistant?.turn) {
      if ((turn.target || turn.design || turn.arranging) && result?.status === 'applied') turn.applied = result;
      v.assistant.reportReview?.(result);
    }
    return result;
  };
  if (name === 'studio_space_arrange') return review(reviewArrangement(v,args,signal));
  if (name === 'studio_target_read') {
    await targetSource(v,turn.target);
    if (signal?.aborted) throw Error(tr('请求已取消'));
    const target = turn.target;
    const info = targetInfo(target);
    if (target.widget?.type === 'library') info.library = librarySummary(widgetDocuments(v.documents,target.widget));
    return info;
  }
  const full=turn?.approval==='full' && !turn.readOnly;
  const automatic=full || (turn?.approval==='edits' && !turn.readOnly && !!turn.target);
  if (name === 'studio_target_patch') {
    return review(reviewTarget(v,turn.target,args.replace,{signal,origin:tr('指定修改'),automatic:automatic && !!args.replace.trim()}));
  }
  if (name === 'studio_memory' || name === 'studio_search') {
    const bound = turn ? turn.at : (v.writer.active ? current?.chapter_no : v.at ?? current?.chapter_no);
    const at = args.at ?? bound;
    if (at < 0 || (bound != null && at > bound)) throw Error(tr('请指定不超过当前章的 at'));
    if (name === 'studio_search') {
      if (!args.needle.trim() || args.needle.length > 200 || (args.limit != null && (args.limit < 1 || args.limit > 80))) throw Error(tr('请输入 1–200 字的检索词，返回条数应在 1–80 之间'));
      return v.plugin.callEngine('grep', { project:project.id, needle:args.needle, doc_types:'chapter',
        limit:args.limit ?? 20, ...(at != null ? {chapter_max:at} : {}) });
    }
    return v.plugin.callEngine('memory_snapshot', { project: project.id, at });
  }
  if (name === 'studio_component_read' || name === 'studio_component_set') {
    const t = widgetTarget(project,v.layout(),args.name,0,0);
    if (name === 'studio_component_read') return {component:t.widget,text:t.text,version:t.widgetVersion,
      ...(t.widget.type === 'library' ? { library:librarySummary(widgetDocuments(v.documents, t.widget)) } : {})};
    if (args.version!==t.widgetVersion) throw Error(tr('组件已变化，请重新读取'));
    return review(reviewTarget(v,t,args.text,{signal,origin:'Studio Bridge',automatic:full && !!args.text.trim()}));
  }
  if (name.startsWith('studio_component_')) {
    if (turn?.target?.kind === 'widget') {
      await targetSource(v,turn.target);
      if (signal?.aborted || v.epoch !== epoch) throw Error(tr('作品或请求已切换'));
    }
    const action=name.slice('studio_component_'.length);
    return review(v.review.layout(action,args,signal,false,'Studio Bridge',full && action!=='remove'));
  }
  if (name === 'studio_exit_immersive') {
    if (v.writer.active) await v.writer.exit();
    return { screen: v.screen };
  }
  if (name === 'studio_library_list') {
    if (!args.component) return libraryIndex(v.documents,args);
    const widget = definitions(project,v.layout()).find(w => w.name === args.component);
    if (widget?.type !== 'library') throw Error(tr('请指定本书中的资料库组件'));
    if (widget.sourceError) throw Error(tr('请先修复该组件的资料范围'));
    return libraryIndex(widgetDocuments(v.documents,widget),args);
  }
  if (name === 'studio_library_read') {
    const doc = v.documents.find(d => d.rel_path === args.rel_path);
    if (!doc || !isLibraryDoc(doc)) throw Error(tr('找不到这份资料，请先用 studio_library_list 查看可用资料'));
    const file = v.fileFor(doc);
    if (!file) throw Error(tr('找不到资料文件，请检查作品目录'));
    validateFile(v.vaultBase(), project, doc, file);
    const before = await v.app.vault.read(file);
    if (v.closed || epoch !== v.epoch || v.fileFor(doc) !== file || signal?.aborted) throw Error(tr('文件或作品已切换'));
    editorMatches(v.app, file, before);
    return { rel_path: doc.rel_path, title: libraryTitle(doc), doc_type: doc.doc_type, text: before, version: digest(before) };
  }
  if (name === 'studio_open_chapter' && args.rel_path == null && args.chapter_no == null) throw Error(tr('请提供章节路径或章号'));
  const doc = resolveChapter(v.chapters(), current, args);
  if (turn?.at != null && doc.chapter_no != null && doc.chapter_no > turn.at) throw Error(tr('指定章节超出本轮时间点'));
  if (name === 'studio_open_chapter' || name === 'studio_enter_immersive') {
    if (v.writer.active || name === 'studio_enter_immersive') await v.writer.open(doc);
    else { v.lastDoc = doc; v.go('chapters'); }
    return { opened: doc.rel_path, screen: v.writer.active ? 'immersive' : v.screen };
  }
  const file = v.fileFor(doc);
  if (!file) throw Error(tr('找不到正文文件'));
  validateFile(v.vaultBase(), project, doc, file);
  const before = await v.app.vault.read(file);
  if (v.closed || epoch !== v.epoch || signal?.aborted || v.fileFor(doc) !== file) throw Error(tr('文件或作品已切换'));
  editorMatches(v.app, file, before);
  if (name === 'studio_chapter_read') return { rel_path: doc.rel_path, text: before, version: digest(before) };
  if (name !== 'studio_chapter_patch') throw Error(tr('未知工具'));
  if (turn?.target?.kind==='chapter' && digest(before)!==turn.target.version) throw Error(tr('指定章节已变化，请作者重新指定'));
  return review(v.review.propose({ kind: 'text', target: doc.rel_path, edit: spliceEdit(before, args),
    origin: 'Studio Bridge', signal, doc, file, redirect:args.append ?? args.replace,
    automatic:(full || (automatic && turn.target.kind==='chapter')) && !!(args.append ?? args.replace)?.trim() }));
}

class StudioBridge {
  constructor(plugin) { this.plugin = plugin; }
  start() {
    const token = crypto.randomBytes(24).toString('hex');
    this.token = token;
    this.file = this.plugin.settings.bridgeFile;
    const server = http.createServer((req, res) => {
      function send(code, obj) {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(obj));
      }
      if (req.headers['x-ns-token'] !== token || req.headers.origin) return send(401, { error: 'unauthorized' });
      if (!((req.method === 'GET' && req.url === '/state') || (req.method === 'POST' && req.url === '/tool'))) {
        return send(404, { error: 'not found' });
      }
      let bytes = 0;
      const chunks = [];
      const controller = new AbortController();
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      req.on('error', () => controller.abort());
      req.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 5000000) return send(413, { error: 'request too large' });
        chunks.push(chunk);
      });
      req.on('end', async () => {
        if (res.writableEnded || controller.signal.aborted) return;
        try {
          const view = this.plugin.getStudioView();
          if (req.url === '/state') return send(200, { ok: true, state: view ? state(view) : null });
          if (!view) throw Error(tr('请先打开 Novel Studio'));
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const out = await run(view, payload.name, payload.args ?? {}, controller.signal);
          send(200, { ok: true, result: out });
        } catch (error) { send(400, { ok: false, error: error.message }); }
      });
    });
    this.server = server;
    server.on('error', err => notify(tr('Studio Bridge 启动失败 · ') + err.message));
    server.listen(0, '127.0.0.1', () => {
      if (this.server !== server) return;
      try {
        const port = server.address().port;
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.' + port + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify({ port, token, updated: Date.now() }), { mode: 0o600, flag: 'wx' });
        fs.renameSync(tmp, this.file);
        this.port = port;
      } catch (error) { this.stop(); notify(tr('Studio Bridge 连接文件写入失败 · ') + error.message); }
    });
  }
  stop() {
    this.server?.close();
    this.server?.closeAllConnections?.();
    this.server = null;
    this.port = null;
    if (!this.file || !this.token) return;
    try {
      if (JSON.parse(fs.readFileSync(this.file, 'utf8')).token === this.token) fs.unlinkSync(this.file);
    } catch (e) { if (e.code !== 'ENOENT') console.warn('Novel Studio: bridge cleanup', e.message); }
  }
}
module.exports = { StudioBridge, state, run };
