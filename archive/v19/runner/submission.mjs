import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {hash,read,eligible,external,tree,forbidden} from './lib.mjs'
import {configFile,dataDir} from './plan.mjs'
const add=(s,k)=>{assert.match(k,/^[0-9a-f]{64}$/);assert(!s.has(k),'reused session or workspace');s.add(k)}
export function submission(job,cfg,seen=new Set()){
 const dir=dataDir(job.id)
 const m=read(join(dir,'attempt.json'))
 assert.deepEqual(m.job,job)
 assert.equal(m.config,hash(configFile))
 assert.equal(m.collector,hash('v19/runner/collect.mjs'))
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
  assert(!external(k)||!Object.hasOwn(cfg.tasks[job.task],k))
  const file=join(dir,'files',k+'.txt')
  assert.equal(hash(file),digest)
  assert.notEqual(cfg.tasks[job.task][k],digest)
  changes[k]=fs.readFileSync(file)
 }
 assert.equal(m.submitted,!!(m.code===0&&m.completed&&!m.timedOut&&!m.reroutes.length&&!m.problems.length))
 if(m.submitted){
  for(const src of Object.values(changes))assert(!forbidden(String(src)))
  assert.equal(m.reroutes.length,0)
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


export function collectAll(cfg,jobs){
 const seen=new Set(),periods=[]
 const list=jobs.map(job=>{
  const {m,changes,events}=submission(job,cfg,seen)
  const a=Date.parse(m.startedAt),b=Date.parse(m.finishedAt)
  periods.push([a,b])
  return {job,m,changes,events}
 })
 for(const tool of ['agy','codex']){
  const set=list.filter(({job})=>job.tool===tool)
  for(const {m} of set){
   const concurrent=set.filter(({m:q})=>q.startedAt<=m.startedAt&&q.finishedAt>m.startedAt)
   assert(concurrent.length<=cfg.maxConcurrentPerCLI)
  }
 }
 return {list,periods}
}
