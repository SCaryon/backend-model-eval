import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,hash,hashes,shaObj,stamp} from '../common.mjs'
import {configFile,dataDir,evidenceDir,validate,permitted} from './plan.mjs'
import {campaignLock} from './collect.mjs'
import {collectAll} from './submission.mjs'
import {suite} from '../business/plan.mjs'
import {portable} from '../business/reference.mjs'
import {calibrate} from '../business/calibrate.mjs'
import {ledger,locked,serial,observe,guard} from '../runtime/observe.mjs'
import {decide} from './gate.mjs'
export const trialFile=root+'/blind.json',keyFile=root+'/key.json'
export function anonymize(list){
 const keys=[],queue=[]
 for(const {job,m,changes} of list){
  const id='case-'+m.workspaceHash.slice(0,16)
  const interrupted=!!(m.reroutes.length||m.problems.includes('model-mismatch')||!m.timedOut&&(!m.completed||m.code!==0))
  keys.push({id,job,submission:hashes(dataDir(job.id))})
  queue.push({id,task:job.task,interrupted,overlay:m.submitted?changes:null})
 }
 assert.equal(new Set(keys.map(k=>k.id)).size,list.length)
 return {keys,queue:queue.sort((a,b)=>a.id.localeCompare(b.id,'en'))}
}
function judge(queue,book,live,latest){
 const rows=[]
 for(const {id,task,interrupted,overlay} of queue){
  if(live)console.log(stamp(),'evaluate',id)
  let r
  if(overlay){
   const options={tests:true,load:task==='perf',transfer:portable(task,overlay)}
   r=observe({id,task,overlay,suite:suite(task),options,book,live})
   assert(Date.parse(r.started)>=latest)
  }else assert(!fs.existsSync(evidenceDir(id)))
  rows.push({id,task,interrupted,score:r?.score??null,runs:r?.runs??0,started:r?.started??null,finished:r?.finished??null,
   records:r?.records??{}})
 }
 return {config:hash(configFile),rows,decision:decide(rows),boxes:rows.reduce((n,r)=>n+r.runs,0)}
}
export function verifyArchive(){
 const cfg=validate()
 const {list}=collectAll(cfg,permitted(cfg,'pilot'))
 const {keys,queue}=anonymize(list),out=read(trialFile)
 assert.equal(out.config,hash(configFile))
 assert.deepEqual(read(keyFile),{bound:hash(trialFile),keys})
 assert.deepEqual(out.rows.map(({id,task,interrupted})=>({id,task,interrupted})),queue.map(({id,task,interrupted})=>({id,task,interrupted})))
 assert.deepEqual(out.decision,decide(out.rows))
 assert.equal(out.boxes,out.rows.reduce((s,x)=>s+x.runs,0))
 for(const [i,r] of out.rows.entries()){
  assert.equal(!!r.score,!!queue[i].overlay)
  assert.equal(Object.keys(r.records).length,r.runs+Number(!!r.score))
  if(!r.score)continue
  const s=r.score
  assert.equal(s.wins,s.main.filter(x=>x.pass).length)
  assert.equal(s.functional,s.wins===3&&s.tested.pass&&!!s.race?.pass)
  assert.equal(!!s.load,r.task==='perf')
  if(s.load){
   assert.equal(s.load.wins,s.load.rounds.filter(r=>r.pass).length)
   assert.equal(s.load.pass,!s.load.wrong&&s.load.wins>=cfg.load.target.minPass)
  }
  assert.equal(s.ready,s.functional&&(!s.load||s.load.pass))
  if(s.quality.valid)assert.equal(s.quality.detected,s.quality.rows.filter(q=>q.state==='caught').length)
 }
 return {cfg,out,list,keys}
}
export function evaluate(live){
 assert(!fs.existsSync(campaignLock),'developer still running')
 const cfg=validate(),book=ledger()
 calibrate(false,book)
 const {list,periods}=collectAll(cfg,permitted(cfg,'pilot'))
 const {keys,queue}=anonymize(list)
 const out=judge(queue,book,live,Math.max(...periods.map(t=>t[1])))
 serial(book,periods)
 if(live)locked(trialFile,out)
 assert.deepEqual(read(trialFile),out)
 console.log('blind',out.boxes,out.decision)
 // Bind the key to an immutable, already decided blind result.
 if(live)locked(keyFile,{bound:hash(trialFile),keys})
 verifyArchive()
 console.log('key',hash(keyFile),'all evidence',book.boxes,shaObj(keys))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['run','full','check'].includes(mode))
 if(mode==='check')console.log(verifyArchive().out.decision)
 else guard('evaluation',mode==='run',()=>evaluate(mode==='run'))
}
