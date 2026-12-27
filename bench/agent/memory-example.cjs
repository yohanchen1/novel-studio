'use strict';
// Each call starts a new process. Only the sample and a fresh database are used.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const args = process.argv.slice(2);
const english = args.includes('--english');
const binary = path.resolve(args.find(arg => arg !== '--english') || path.join(__dirname, '../../engine/target/release',
  'novel-memory-engine' + (process.platform==='win32'?'.exe':'')));
if (!fs.existsSync(binary)) throw Error('Build the engine or supply its path as the first argument.');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-example-'));
const db = path.join(dir,'example.sqlite');
const env = {...process.env, NOVEL_MEMORY_DB:db};

function call(operation, params) {
  const raw=execFileSync(binary,['call',operation,JSON.stringify(params)],{
    cwd:dir,env,encoding:'utf8',windowsHide:true,
  });
  return JSON.parse(raw);
}
try {
  const [book,needle,entity,field,south,east] = english
    ? ['Tideglass','mallet','Cen Lu','Duty station','South greenhouse','East breakwater']
    : ['潮汐温室','木槌','岑露','值班地点','南岸温室','东堤'];
  const root = path.resolve(__dirname, '../../demo', book);
  const {id:project}=call('project_add',{root});
  assert.ok(project);
  call('index_project',{project});
  assert.ok(call('grep',{project,needle}).length>0);
  assert.equal(call('memory_snapshot',{project}).entities.length,0);
  call('entity_add',{project,name:entity});
  for (const [chapter,value] of [[1,south],[2,east]]) {
    call('state_add',{project,entity,field,chapter,value});
  }
  const rows=[];
  for (const [at,expected] of [[2,east],[1,south],[2,east]]) {
    const state=call('state_query',{project,entity,at});
    assert.equal(state[0]?.value,expected);
    rows.push({chapter:at,station:state[0].value});
  }
  console.table(rows);
} finally {
  for(const suffix of ['','-wal','-shm','-journal']){
    fs.rmSync(db + suffix, { force: true });
  }
  fs.rmdirSync(dir);
}
