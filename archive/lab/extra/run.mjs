import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,series,hash,read,txt,manifest,list,write,stamp,shaObj} from '../common.mjs'
import {observe,guard,ledger,serial,seriesProof,locked} from '../runtime/observe.mjs'
import {fixture,reference} from '../business/reference.mjs'
import {validate,configFile} from '../pilot/plan.mjs'
import {collectAll} from '../pilot/submission.mjs'
import {resultFile} from '../pilot/evaluate.mjs'
import {control,portable,sampleNames,follow,more} from './models.mjs'
import {suite,cursorPlan,standardWithProbes,groups} from './protocol-check.mjs'

export const keys=['ycheck-original','ycheck-corrected','ycheck-positive']
export const validation=root+'/followup-controls.json',specFile=root+'/followup-plan.json',file=root+'/followup.json'
function before(){
 const cfg=validate()
 assert.equal(hash(resultFile),'0abd713ef3d97799eaa2a5dd796ded386857f07542a40071bd415479784fe1ac')
 assert.equal(hash(root+'/primary-index.json'),'4d7f25be6a0f05fc40bd14a897d5b9e85e894c77bd0713dfd03462d0e53d3f2c')
 assert.equal(hash(root+'/primary.sha256'),'a17a5366b6b2e7a013f0c15ffb94cae6646f40d17d5c63f6d5c1e6164ceeed40')
 const {list,periods}=collectAll(cfg)
 const a=read(resultFile)
 for(const [i,x] of a.rows.entries()){
  assert.deepEqual(x.m,list[i].m)
  assert(x.m.submitted)
 }
 return {cfg,jobs:list,periods,end:a.rows.at(-1).finished}
}
export function description(){
 return {purpose:'exploratory',campaign:hash(configFile),pilot:hash(resultFile),samples:sampleNames,more,
  rules:manifest(list('lab/extra')),validation:hash(validation),
  scenarios:[...series.map(n=>cursorPlan(n)),cursorPlan(1,true)].map(p=>p.signature)}
}
function calibrate(book,live,end){
 const tests={...fixture(),'adjacent_test.go':txt('lab/extra/neighbor.go.txt')}
 const rows=keys.map((id,i)=>{
  if(live)console.log(id,stamp())
  const overlay=i===0?reference():i===1?control():{...control(),...tests}
  const options=i===2?{tests:true,transfer:portable(tests)}:{}
  const r=observe({id,book,task:'desk',overlay,options,suite:i===2?standardWithProbes:suite,live})
  assert(Date.parse(r.started)>=Date.parse(end))
  if(i===0){
   assert(!r.score.ready)
   for(const x of [...r.score.main,r.score.race]){
    assert.deepEqual(x.issues.map(q=>q.id),['classic-004','modern-004'])
    assert(x.issues.every(q=>q.errors[0]==='期望 cursor，实际 成功'))
   }
  }else{
   assert(r.score.ready,id)
   if(i===2){
    const q=r.score.quality
    if(live)console.log('probe',q.detected,q.rows.filter(x=>x.state!=='caught'))
    assert.equal(q.detected,sampleNames.length-1)
    assert(r.score.vet)
   }
  }
  return r
 })
 return seriesProof(rows)
}
export function run(mode='check'){
 const live=mode==='run'||mode==='prepare'
 return guard('followup-'+mode,live,()=>{
  const {jobs,end,periods}=before()
  const book=ledger()
  const c=calibrate(book,mode==='prepare',end)
  if(mode==='prepare')locked(validation,c)
  assert.deepEqual(read(validation),c)
  const plan=description()
  if(mode==='prepare'&&!fs.existsSync(specFile))write(specFile,{preparedAt:stamp(),...plan})
  const {preparedAt,...body}=read(specFile)
  assert.deepEqual(body,plan)
  assert(Date.parse(preparedAt)>=Date.parse(c.finished))
  if(mode==='prepare')return c
  const results=[]
  for(const {job,changes} of jobs){
   const id='y-'+job.id
   if(live)console.log(id,stamp())
   const r=observe({id,book,task:'desk',overlay:changes,suite,options:{transfer:portable(changes)},live})
   assert(Date.parse(r.started)>=Date.parse(preparedAt))
   if(live){
    const q=r.score.quality
    console.log('record',r.score.ready,r.score.recurring,'control',q.valid,'original',q.rows.slice(0,6).filter(k=>k.state==='caught').length,
     'adjacent',q.rows.slice(6).filter(k=>k.state==='caught').length)
   }
   results.push(r)
  }
  const out={plan:hash(specFile),...seriesProof(results)}
  assert.equal(serial(book,periods),c.boxes+out.boxes)
  if(live)locked(file,out)
  assert.deepEqual(read(file),out)
  return out
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['prepare','run','check'].includes(mode))
 const r=run(mode)
 console.log(mode,r.rows.length,r.boxes,r.proof)
}
