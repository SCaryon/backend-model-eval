import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {home,hash,hashes,read,write,limits,sha,eligible,tasks,stamp} from './lib.mjs'
import {phases,validate,verifyControls,configFile,dataDir,evidenceDir} from './plan.mjs'
import {verify,loadData} from './judge/run.mjs'
export const gateFile=home+'/pilot.json'
const add=(s,k)=>{assert.match(k,/^[0-9a-f]{64}$/);assert(!s.has(k),'reused session or workspace');s.add(k)}
export function submission(job,cfg,seen=new Set()){
 const dir=dataDir(job.id)
 const m=read(join(dir,'attempt.json'))
 assert.deepEqual(m.job,job)
 assert.equal(m.config,hash(configFile))
 assert.equal(m.collector,hash('field/collect.mjs'))
 assert.equal(m.cli,cfg.cli[job.tool].version)
 assert(Number.isFinite(m.elapsedMS)&&m.elapsedMS>=0&&Math.abs(Date.parse(m.finishedAt)-Date.parse(m.startedAt)-m.elapsedMS)<1000)
 assert(Date.parse(m.startedAt)>=Date.parse(cfg.preparedAt))
 add(seen,m.workspaceHash)
 if(m.sessionHash)add(seen,m.sessionHash)
 const path=join(dir,'events.jsonl')
 assert.equal(hash(path),m.eventsHash)
 const events=fs.readFileSync(path,'utf8').trimEnd().split('\n').filter(Boolean).map(JSON.parse)
 assert.equal(events.length,m.events)
 assert(events.every((e,i)=>e.ms>=0&&e.ms<=(m.elapsedMS+1000)&&(!i||e.ms>=events[i-1].ms)))
 const changes={}
 assert.deepEqual(m.changed,Object.keys(m.frozen))
 const keys=Object.keys(m.frozen)
 for(const [k,digest] of Object.entries(m.frozen)){
  assert(eligible(job.task,k))
  const file=join(dir,'files',k+'.txt')
  assert.equal(hash(file),digest)
  assert.notEqual(cfg.tasks[job.task][k],digest)
  changes[k]=fs.readFileSync(file)
 }
 assert.equal(m.submitted,!!(m.code===0&&m.completed&&!m.timedOut&&!m.reroutes.length&&!m.problems.length))
 if(m.submitted){
  assert(m.observed.every(n=>n===job.model))
  assert(keys.some(k=>!k.endsWith('_test.go')))
  if(job.tool==='codex')assert(events.some(e=>e.type==='turn.completed'))
  else assert(events.some(e=>e.type==='result'&&e.status==='SUCCESS'))
 }
 return {m,changes,events}
}
export function audit(phase='all'){
 assert([...phases,'all'].includes(phase))
 const cfg=validate(),used=new Set(),boxes=new Set(),paths={},intervals=[],rows=[]
 for(const j of cfg.jobs.filter(j=>phase==='all'||phase===j.phase)){
  const {m}=submission(j,cfg,used)
  const dir=dataDir(j.id)
  const evidence=evidenceDir(j.id)
  paths[dir]=hashes(dir)
  let s=null
  if(m.submitted){
   const data=loadData(evidence,j.task)
   assert.deepEqual(data.build.content,m.frozen)
   assert(Date.parse(data.build.started)>=Date.parse(m.finishedAt))
   paths[evidence]=hashes(evidence)
   s=verify(evidence,j.task,boxes)
   for(const run of [data.test,data.main,...(data.rounds||[])].filter(Boolean)){
    intervals.push({start:Date.parse(run.start),end:Date.parse(run.finished),id:j.id})
   }
  }else assert(!fs.existsSync(evidence))
  rows.push({job:j,m,s})
 }
 intervals.sort((a,b)=>a.start-b.start)
 for(const [i,x] of intervals.entries()){
  if(i>0)assert(x.start>=intervals[i-1].end,'overlapping containers')
  for(const {m} of rows)assert(x.start>=Date.parse(m.finishedAt)||x.end<=Date.parse(m.startedAt),'overlap with development')
 }
 return {rows,boxes:boxes.size/2,root:sha(JSON.stringify(paths)),intervals}
}
export function pilot(){
 verifyControls()
 const auditData=audit('pilot')
 const {rows,boxes,root}=auditData
 assert.equal(rows.length,24)
 const breakdown={}
 for(const task of tasks){
  const part=rows.filter(r=>r.job.task===task)
  assert.equal(part.length,12)
  const count=fn=>part.filter(fn).length
  const d={attempts:part.length,completed:count(r=>r.m.completed),submitted:count(r=>r.m.submitted),built:count(r=>r.s?.build),
    measured:count(r=>r.s?.primary&&!r.s.primary.failure),accepted:count(r=>r.s?.accepted),
    full:count(r=>r.s?.complete),violation:count(r=>r.s?.L0===false)}
  assert(d.measured>0,'no measurable pilot for '+task)
  for(const tool of ['codex','agy'])assert(part.some(r=>r.job.tool===tool&&r.s?.primary&&!r.s.primary.failure))
  assert(part.every(r=>!r.m.reroutes.length&&r.m.observed.every(n=>n===r.job.model)))
  assert(part.every(r=>r.m.completed||r.m.timedOut),'infrastructure error requires review')
  breakdown[task]={...d,ceiling:d.full===12,floor:d.full===0}
 }
 return {config:hash(configFile),assignments:rows.map(r=>r.job.id),breakdown,boxes,root}
}
export function checkGate(){
 const {approvedAt,...actual}=read(gateFile)
 assert.deepEqual(actual,pilot())
 assert(Date.parse(approvedAt)>=Date.parse(read(configFile).preparedAt))
 return approvedAt
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 if(mode==='pilot'){
  const gate=pilot()
  if(!fs.existsSync(gateFile))write(gateFile,{...gate,approvedAt:stamp()})
  console.log(checkGate(),gate.breakdown,gate.root)
 }else if(mode==='all'){
  const approved=checkGate(),r=audit()
  assert.equal(r.rows.length,114)
  for(const {job,m} of r.rows)if(job.phase==='remaining')assert(Date.parse(m.startedAt)>=Date.parse(approved))
  console.log(r.rows.length,'assignments,',r.boxes,'isolated containers, evidence',r.root)
 }else throw Error('use pilot | all')
}
