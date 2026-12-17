import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {home,hash,hashes,read,write,sha,eligible,external,tree,tasks,stamp} from './lib.mjs'
import {phases,validate,configFile,dataDir,evidenceDir} from './plan.mjs'
import {checkControls} from './calibrate.mjs'
import {review,resolveDecision} from './gate.mjs'
import {evidence} from './judge/run.mjs'
export const gateFile=home+'/pilot.json'
const add=(s,k)=>{assert.match(k,/^[0-9a-f]{64}$/);assert(!s.has(k),'reused session or workspace');s.add(k)}
export function submission(job,cfg,seen=new Set()){
 const dir=dataDir(job.id)
 const m=read(join(dir,'attempt.json'))
 assert.deepEqual(m.job,job)
 assert.equal(m.config,hash(configFile))
 assert.equal(m.collector,hash('repair/collect.mjs'))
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
  assert(keys.some(k=>external(k)))
  assert(m.observed.every(n=>n===job.model))
  assert(keys.some(k=>!k.endsWith('_test.go')))
  if(job.tool==='codex')assert(events.some(e=>e.type==='turn.completed'))
  else assert(events.some(e=>e.type==='result'&&e.status==='SUCCESS'))
 }
 const list=['attempt.json','events.jsonl',...keys.map(k=>'files/'+k+'.txt')].sort()
 assert.deepEqual(tree(dir),list)
 return {m,changes,events}
}

export const decisionFile=home+'/expansion.json'
export function auditSet(cfg,jobs){
 const seen=new Set(),used=new Set(),intervals=[],rows=[],evidenceHashes={}
 for(const job of jobs){
  const {m,changes}=submission(job,cfg,seen)
  const dir=evidenceDir(job.id)
  const test=m.submitted?evidence(job.task,dir,changes,{used,intervals}):null
  if(test)assert(Date.parse(test.started)>=Date.parse(m.finishedAt),'judged before submission')
  else assert(!fs.existsSync(dir),'unplanned evidence')
  const record={submission:hashes(dataDir(job.id)),evidence:test?.records??{}}
  evidenceHashes[job.id]=record
  rows.push({job,m,score:test?.score??null,runs:test?.runs??0,digest:sha(JSON.stringify(record))})
 }
 intervals.sort((a,b)=>a[0]-b[0])
 for(const [i,[beg,end]] of intervals.entries()){
  if(i)assert(beg>=intervals[i-1][1],'overlapping verifiers')
  for(const {m} of rows)assert(end<=Date.parse(m.startedAt)||beg>=Date.parse(m.finishedAt),'overlap with development')
 }
 const end=Math.max(...intervals.map(v=>v[1]),...rows.map(r=>Date.parse(r.m.finishedAt)))
 return {rows,boxes:used.size/2,root:sha(JSON.stringify(evidenceHashes)),evidenceHashes,finishedAt:new Date(end).toISOString()}
}
export function pilot(cfg){
 const r=auditSet(cfg,cfg.jobs.filter(j=>j.phase==='pilot'))
 return {config:hash(configFile),root:r.root,boxes:r.boxes,finishedAt:r.finishedAt,
  assignments:r.rows.map(r=>r.job.id),breakdown:review(r.rows)}
}
export function validateDecision(gate,decisions){
 assert.equal(decisions.proof,sha(JSON.stringify(gate)))
 assert(Date.parse(decisions.reviewedAt)>=Date.parse(gate.finishedAt))
 const allowed=resolveDecision(gate.breakdown,decisions.byTask)
 assert.deepEqual(decisions.allowed,allowed)
 return allowed
}
function gateFor(cfg){
 const gate=read(gateFile)
 assert.deepEqual(gate,pilot(cfg),'pilot evidence changed')
 return gate
}
export function permittedJobs(phase,cfg){
 assert(phases.includes(phase))
 checkControls()
 let allowed=tasks
 if(phase==='remaining')allowed=validateDecision(gateFor(cfg),read(decisionFile))
 return cfg.jobs.filter(j=>j.phase===phase&&allowed.includes(j.task))
}
export function finalAudit(){
 const cfg=validate()
 const controls=checkControls()
 const gate=gateFor(cfg),decision=read(decisionFile)
 const allowed=validateDecision(gate,decision)
 const jobs=cfg.jobs.filter(j=>j.phase==='pilot'||allowed.includes(j.task))
 assert.equal(jobs.length,24+45*allowed.length)
 const r=auditSet(cfg,jobs)
 const expected=r.rows.map(x=>x.job.id).sort(),submitted=r.rows.filter(x=>x.m.submitted).map(x=>x.job.id).sort()
 const dirs=name=>fs.readdirSync(home+'/'+name).filter(x=>x!=='.DS_Store').sort()
 assert.deepEqual(dirs('submissions'),expected)
 if(submitted.length||fs.existsSync(home+'/evidence'))assert.deepEqual(dirs('evidence'),submitted)
 for(const {job,m} of r.rows){
  if(job.phase==='remaining')assert(Date.parse(m.startedAt)>=Date.parse(decision.reviewedAt),'started before approval')
  assert(!m.reroutes.length&&m.observed.every(n=>n===job.model),'model mismatch requires separate review')
 }
 return {cfg,gate,decision,controls,...r}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 if(mode==='pilot'){
  checkControls()
  const cfg=validate(),report=pilot(cfg)
  if(!fs.existsSync(gateFile))write(gateFile,report)
  console.log(gateFor(cfg).breakdown)
 }else if(mode==='decide'){
  checkControls()
  const cfg=validate(),gate=gateFor(cfg)
  const byTask=read(process.argv[3])
  const decision={reviewedAt:stamp(),proof:sha(JSON.stringify(gate)),byTask,allowed:resolveDecision(gate.breakdown,byTask)}
  validateDecision(gate,decision)
  write(decisionFile,decision)
  console.log('eligible extensions',decision.allowed,'new sessions',decision.allowed.length*45)
 }else if(mode==='check'){
  const r=finalAudit()
  console.log(r.rows.length,'developments,',r.boxes,'unique containers, verified',r.root)
 }else throw Error('use pilot, decide FILE or check')
}
