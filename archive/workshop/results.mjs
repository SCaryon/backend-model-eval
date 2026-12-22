// All modes are offline. No tool client, compiler or container is started.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,raw,tree,txt,hash,hashes,read,tasks,shaObj,series,write} from './common.mjs'
import {checks,cause,names,secondary} from './business/catalog.mjs'
import {seriesProof,locked} from './runtime/observe.mjs'
import {controls,groupsFor} from './business/calibrate.mjs'
import {validate,configFile,permitted,dataDir} from './pilot/plan.mjs'
import {checkedDecision,decisionFile,pilotFile} from './pilot/gate.mjs'
import {extensionFile,seriesSummary,evaluate} from './pilot/evaluate.mjs'
import {collectAll} from './pilot/submission.mjs'
import {probeLabels} from '../repair/judge/tests.mjs'
import {examplesFile,examples} from './snapshots.mjs'
import {crosscheck} from './audit.mjs'
import {proposal,outFile,configuration,summary as reviewSummary,follow} from './recheck/run.mjs'
import {proposal as relayPlan,outFile as relayFile,configuration as relayConfig,summary as relaySummary,replay} from './relay/run.mjs'

export const evidenceFile=root+'/evidence.sha256',indexFile=root+'/index.json'
const hex=/^[a-f0-9]{64}$/
const sum=(a,k)=>a.reduce((n,o)=>n+o[k],0)
export function verifyRound(x,plan){
 if(!x.checks){
  assert(!x.pass&&x.reason&&!x.observations&&!x.issues.length&&!Object.keys(x.groups).length)
  return
 }
 assert.match(x.digest,hex)
 const gs=Object.values(x.groups)
 assert.deepEqual(Object.keys(x.groups).sort(),Object.keys(plan.points).sort())
 for(const [g,v] of Object.entries(x.groups)){
  assert([v.points,v.missing,v.bad,v.observations].every(n=>Number.isInteger(n)&&n>=0))
  assert.equal(v.points,plan.points[g])
  assert(v.points>=v.missing+v.bad)
  assert.equal(v.bad,x.issues.filter(i=>i.group===g).length)
 }
 assert.equal(new Set(x.issues.map(i=>i.key)).size,x.issues.length)
 assert(x.issues.every(i=>i.errors.length&&i.key===i.id))
 assert.equal(x.checks,plan.checks)
 assert.equal(sum(gs,'points'),x.checks)
 assert.equal(sum(gs,'observations'),x.observations)
 assert.equal(sum(gs,'bad'),x.issues.length)
 if(!sum(gs,'missing'))assert.equal(x.observations,plan.observations)
 assert.equal(x.pass,!x.reason&&!x.race&&!x.issues.length&&!sum(gs,'missing'))
}
export function verifyQuality(task,q){
 assert.deepEqual(q.rows.map(v=>v.variant),names(task))
 assert.equal(q.valid,q.rows.every(v=>v.state!=='control'&&v.state!=='unavailable'))
 const caught=q.rows.filter(v=>v.state==='caught')
 assert.equal(q.detected,q.valid?caught.length:null)
 assert.equal(q.adjacent,q.valid?caught.filter(v=>secondary(task).includes(v.variant)).length:null)
 assert.equal(q.runs,(names(task).length+1)*q.control.length)
 assert([0,series.length].includes(q.control.length))
 if(q.valid)assert(q.control.every(r=>r==='通过'))
 for(const v of q.rows){
  assert.equal(v.name,checks[task][v.variant])
  assert(Object.hasOwn(probeLabels,v.state))
  assert.equal(v.results.length,q.control.length)
  assert.equal(v.hits.length,v.results.length)
  assert.equal(!q.control.length,v.state==='unavailable')
  if(v.state==='caught'){
   assert(v.test&&v.line&&v.hits.length===3&&v.hits.every(h=>h>0))
   assert(v.results.every(c=>c==='断言失败'))
   assert.match(v.line,/^[A-Za-z]\w*_test\.go:\d+$/)
  }
  if(v.state==='missed'||v.state==='untouched'){
   assert(v.results.every(c=>c==='通过'))
   assert(v.hits.every(h=>v.state==='missed'?h>0:h===0))
  }
 }
}
export function verifyScore(r,cfg){
 const task=r.task??r.job.task
 const s=r.score
 if(!s){assert(!r.runs&&!Object.keys(r.records).length);return}
 assert.equal(s.main.length,s.built?3:0)
 for(const [i,x] of s.main.entries())verifyRound(x,cfg.plans[task][i].meta)
 if(s.race)verifyRound(s.race,cfg.plans[task][3].meta)
 assert.equal(s.wins,s.main.filter(x=>x.pass).length)
 assert.equal(s.pass,s.wins===3&&(!s.tested||s.tested.pass))
 assert.equal(s.ready,s.pass&&s.race?.pass===true)
 const recurring=(s.main[0]?.issues??[]).filter(x=>s.main.every(y=>y.issues.some(z=>z.key===x.key))).map(x=>x.key)
 assert.deepEqual(s.recurring,recurring)
 if(s.quality)verifyQuality(task,s.quality)
 if(s.tested?.pass)assert(s.tested.old&&s.tested.added.length)
 const self=Number(!!s.tested&&s.tested.reason!=='测试构建失败')
 assert.equal(r.runs,self+s.main.length+Number(!!s.race)+(s.quality?.runs??0))
 assert.equal(Object.keys(r.records).length,1+r.runs)
}
function controlData(cfg){
 const c=read(controls)
 assert.deepEqual(c,seriesProof(c.rows))
 assert.deepEqual(c.rows.map(r=>r.id),tasks.flatMap(t=>groupsFor(t).map(k=>'ref-'+t+'-'+k)))
 for(const r of c.rows){
  const [_,t,k]=r.id.split('-')
  assert.equal(r.task,t);verifyScore(r,cfg)
  assert.equal(r.digest,shaObj(r.records))
  assert.equal(r.score.ready,k==='clean'||k==='control')
  if(k==='clean')assert.equal(r.score.quality.detected,8)
  if(k==='starter')assert(r.score.tested.old)
  if(!r.score.ready)for(const g of k==='starter'?cause[t]:[k])assert(r.score.recurring.some(p=>p.startsWith(g+'-')))
 }
 return c
}
export function collect(){
 const cfg=validate(),c=controlData(cfg),decision=checkedDecision()
 const pilot=read(pilotFile),extra=read(extensionFile)
 const allJobs=[...cfg.jobs,...permitted(cfg,'expansion')]
 const {list}=collectAll(cfg,allJobs)
 assert.deepEqual(fs.readdirSync(root+'/submissions').filter(s=>s!=='.DS_Store').sort(),allJobs.map(j=>j.id).sort())
 let offset=0
 for(const phase of [pilot,extra]){
  const name=phase===pilot?'pilot':'expansion'
  const jobs=permitted(cfg,name)
  assert.deepEqual(phase,seriesSummary(name,phase.rows))
  assert.deepEqual(phase.rows.map(r=>r.job),jobs)
  const start=Date.parse(phase===pilot?cfg.preparedAt:decision.decidedAt)
  const last=Math.max(...phase.rows.map(r=>Date.parse(r.m.finishedAt)))
  for(const r of phase.rows){
   const {job,m}=list[offset++]
   assert.deepEqual(r.job,job)
   assert.deepEqual(r.m,m)
   assert.deepEqual(r.submission,hashes(dataDir(job.id)))
   assert.equal(r.digest,shaObj({submission:r.submission,records:r.records}))
   assert.equal(m.submitted,!!r.score)
   assert(Date.parse(m.startedAt)>=start)
   if(r.score)assert(Date.parse(r.started)>=last&&r.score.quality&&r.score.tested)
   verifyScore(r,cfg)
  }
 }
 assert.equal(offset,list.length)
 const rows=[...pilot.rows,...extra.rows]
 const plan=configuration(),supplement=read(outFile)
 assert.deepEqual(supplement,reviewSummary(supplement.rows,plan))
 const study={plans:{[plan.scope]:plan.plans}}
 for(const r of supplement.rows)verifyScore(r,study)
 const pipe=relayConfig(),relay=read(relayFile)
 assert.deepEqual(relay,relaySummary(relay.rows,pipe))
 for(const r of relay.rows)verifyScore(r,cfg)
 const all=[...c.rows,...rows.filter(r=>r.score),...supplement.rows,...relay.rows]
 const records={},ids=new Set()
 let end=0
 for(const r of all){
  const id=r.id??r.job.id
  assert.match(id,/^[a-z0-9-]+$/)
  assert(!ids.has(id));ids.add(id)
  assert(Date.parse(r.finished)>=Date.parse(r.started)&&Date.parse(r.started)>=end,id)
  end=Date.parse(r.finished)
  for(const [k,h] of Object.entries(r.records)){
   assert.match(k,/^[\w-]+\.json\.gz$/)
   assert.match(h,hex)
   records[id+'/'+k]=h
  }
 }
 const paths=Object.keys(records).sort()
 const inventory=paths.map(p=>records[p]+'  '+p+'\n').join('')
 const totals={controls:c.boxes,pilot:pilot.containers,expansion:extra.containers,review:supplement.boxes,recovery:relay.boxes,builds:all.length,
  containers:sum(all,'runs'),files:paths.length}
 assert.equal(totals.files,totals.containers+totals.builds)
 assert.equal(totals.containers,totals.controls+totals.pilot+totals.expansion+totals.review+totals.recovery)
 const index={totals,programs:Object.fromEntries([controls,configFile,pilotFile,decisionFile,extensionFile,proposal,outFile,relayPlan,relayFile].map(p=>[p,hash(p)])),
  controls:c.proof,pilot:pilot.proof,expansion:extra.proof,review:supplement.proof,recovery:relay.proof,inventory:shaObj(paths.map(p=>[p,records[p]]))}
 return {cfg,c,pilot,decision,extra,plan,supplement,pipe,relay,rows,all,records,inventory,paths,index}
}
export function verify(mode='check'){
 assert(['freeze','check','full'].includes(mode))
 const d=collect()
 const full=mode!=='check'
 const installed=fs.existsSync(raw)?tree(raw):[]
 if(full||installed.length){
  assert.deepEqual(installed,d.paths,'原始证据不完整。请解压 v1.6.0 完整 ZIP。')
  for(const p of d.paths)assert.equal(hash(join(raw,p)),d.records[p],p)
 }
 let audit
 if(full){
  assert.equal(evaluate('expansion').proof,d.index.expansion)
  assert.equal(follow().proof,d.index.review)
  assert.equal(replay().proof,d.index.recovery)
  audit=crosscheck(d)
  console.log('Independent audit',audit)
 }else audit=read(indexFile).audit
 const tested=d.rows.filter(r=>r.score),ordinary=tested.flatMap(r=>r.score.main)
 const variants=tested.flatMap(r=>r.score.quality.rows)
 assert.equal(audit.ordinary,sum(ordinary,'observations'))
 assert.equal(audit.containers,d.index.totals.containers)
 assert.equal(audit.builds,d.index.totals.builds)
 assert.equal(audit.referenceChecks,24)
 assert.equal(audit.checkedAssertions,audit.checks.caught+audit.referenceChecks+audit.followup.caught+audit.correctedChecks+audit.recovery.caught+audit.relayChecks)
 assert.equal(audit.blocked,ordinary.flatMap(r=>r.issues).filter(i=>i.errors.some(s=>s.includes('实际 blocked'))).length)
 assert(audit.resumed<=audit.restarts&&audit.exactExamples<=ordinary.length)
 for(const k of Object.keys(probeLabels))assert.equal(audit.checks[k],variants.filter(a=>a.state===k).length)
 const witness=examples(d,mode)
 const index={...d.index,audit,examples:hash(examplesFile)}
 if(mode==='freeze'){
  if(!fs.existsSync(evidenceFile))fs.writeFileSync(evidenceFile,d.inventory,{flag:'wx'})
  locked(indexFile,index)
 }
 assert.equal(txt(evidenceFile),d.inventory)
 assert.deepEqual(read(indexFile),index)
 return {...d,index,witness}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]??'check'
 const v=verify(mode)
 console.log(mode,v.decision.allowed,v.index.totals,v.index.inventory)
}
