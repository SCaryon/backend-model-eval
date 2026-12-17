import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,hash,hashes,shaObj,stamp,raw} from '../common.mjs'
import {configFile,dataDir,evidenceDir,validate} from './plan.mjs'
import {campaignLock} from './collect.mjs'
import {collectAll} from './submission.mjs'
import {suite} from '../business/grade.mjs'
import {instrument} from '../business/reference.mjs'
import {calibrate} from '../business/calibrate.mjs'
import {ledger,locked,serial,observe,guard} from '../runtime/observe.mjs'
export const resultFile=join(root,'pilot.json')
export function summary(rows){
 const clean=rows.filter(r=>r.m.submitted)
 const ready=clean.filter(r=>r.score.ready)
 const repeatable=clean.filter(r=>r.score.recurring.length)
 const environment=rows.filter(r=>r.m.reroutes.length||r.m.timedOut||r.m.code!==0||!r.m.completed||r.m.observed.some(a=>a!==r.job.model))
 const signal=environment.length?'incomplete':!ready.length?'floor':ready.length===rows.length?'ceiling':repeatable.length?'mixed':'review'
 return {scheduled:rows.length,delivered:clean.length,ready:ready.length,
  main:clean.filter(r=>r.score.pass).length,race:clean.filter(r=>r.score.race?.pass).length,
  recurring:repeatable.map(r=>r.job.id),environment:environment.map(r=>r.job.id),signal,expand:false}
}
export function evaluate(live=false){
 return guard('evaluate-desk',live,()=>{
  assert(!fs.existsSync(campaignLock))
  const cfg=validate(),book=ledger()
  const calibration=calibrate(false,book)
  const {list,periods}=collectAll(cfg)
  const dirs=fs.readdirSync(join(root,'submissions')).filter(n=>n!=='.DS_Store').sort()
  assert.deepEqual(dirs,list.map(q=>q.job.id).sort())
  const latest=Math.max(...periods.map(p=>p[1])),rows=[]
  for(const {job,m,changes} of list){
   if(live)console.log('evaluate',job.id,stamp(),m.submitted)
   const id=job.id
   let result=null
   if(m.submitted){
    result=observe({id,task:job.task,overlay:changes,suite,options:{tests:true,transfer:instrument(changes)},book,live})
    assert(Date.parse(result.started)>=latest)
   }else assert(!fs.existsSync(evidenceDir(id)))
   const submission=hashes(dataDir(id)),records=result?.records??{}
   const digest=shaObj({submission,records})
   const row={job,m,submission,records,digest,score:result?.score??null,runs:result?.runs??0,
    started:result?.started??null,finished:result?.finished??null}
   if(live)console.log('observed',id,row.score?.wins,'race',row.score?.race?.pass,'transfer',row.score?.quality?.detected,'recurring',row.score?.recurring?.slice(0,3))
   rows.push(row)
  }
  const total=serial(book,periods)-calibration.boxes
  const out={config:hash(configFile),rows,summary:summary(rows),containers:total,proof:shaObj(rows.map(r=>[r.job.id,r.digest]))}
  if(live)locked(resultFile,out)
  assert.deepEqual(read(resultFile),out)
  return out
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assert(['run','check'].includes(process.argv[2]))
 const f=evaluate(process.argv[2]==='run')
 console.log(f.summary,f.containers,f.proof)
}
