import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,read,stamp,hash,hashes,shaObj,series,at} from '../common.mjs'
import {guard,locked,observe,ledger,serial,seriesProof} from '../runtime/observe.mjs'
import {suite} from '../business/plan.mjs'
import {fixture,clean,portable} from '../business/reference.mjs'
import {names} from '../business/catalog.mjs'
import {submission} from '../pilot/submission.mjs'
import {campaignLock} from '../pilot/collect.mjs'
import {validate,configFile} from '../pilot/plan.mjs'
import {decisionFile,pilotFile,checkedDecision} from '../pilot/gate.mjs'
import {extensionFile} from '../pilot/evaluate.mjs'
import {outFile as earlier} from '../recheck/run.mjs'
import {task,prefix,before,child,plain,controls,childTests,pack,processEvidence} from './plan.mjs'

export const proposal=root+'/relay-plan.json',outFile=root+'/relay.json'
export const records=()=>[...read(pilotFile).rows,...read(extensionFile).rows].filter(r=>r.job.task===task)
export const legacyCase='carbon-medium-restore-3'
export function failureClass(text){
 const crossed=/\w+_test\.go:\d+: EOF\b/.test(text)
 const legacy=/shift_handover_test\.go:686: bad atelier\/1 case 2: got <nil>, want ErrImage\b/.test(text)
 assert.notEqual(crossed,legacy,'unclassified or mixed normal-control failure')
 return crossed?'input':'legacy'
}
export function originalIssues(list,raw=false){
 return list.filter(r=>!r.score.quality.valid).map(r=>{
  const q=r.score.quality,id=r.job.id
  const cause=id===legacyCase?'legacy':'input'
  const stdout=series.map(n=>{
   const key='probe-control-'+n
   const checksum=r.records[key+'.json.gz']
   assert(checksum)
   if(raw){
    const data=at(id,key)
    assert.equal(hash(root+'/evidence/'+id+'/'+key+'.json.gz'),checksum)
    assert.equal(data.exit,1)
    assert.equal(failureClass(data.stdout),cause,id+' has another cause')
   }
   return checksum
  })
  assert(q.control.length===3&&q.control.every(a=>a==='断言失败'))
  return {id,cause,states:q.control,stdout}
 })
}
export function specification(raw=false){
 const jobs=records(),d=checkedDecision(),ext=read(extensionFile)
 assert.deepEqual(d.allowed,[task])
 assert.equal(jobs.length,57)
 assert(jobs.every(r=>r.m.submitted))
 const issues=originalIssues(jobs,raw)
 const commitments=Object.fromEntries([configFile,pilotFile,decisionFile,extensionFile].map(f=>[f,hash(f)]))
 return {task,controls,issues,commitments,after:ext.finished,originals:jobs.map(x=>[x.job.id,x.digest]),programs:hashes('workshop/relay')}
}
export function configuration(freeze=false,raw=false){
 const spec=specification(raw||freeze)
 if(freeze){
  assert(!fs.existsSync(campaignLock)&&!fs.existsSync(proposal)&&!fs.existsSync(outFile))
  locked(proposal,{preparedAt:stamp(),...spec})
 }
 const {preparedAt,...other}=read(proposal)
 assert.deepEqual(other,spec)
 assert(Date.parse(preparedAt)>=Date.parse(spec.after))
 return {preparedAt,...other}
}
function control(r){
 const s=r.score,q=s.quality
 assert(s.ready&&s.tested.pass,r.id)
 if(r.id===before){
  assert(!q.valid&&q.control.length===3&&q.control.every(x=>x==='断言失败'))
  return
 }
 assert(q.valid&&q.detected===8,r.id)
 for(const [key,trials] of Object.entries(r.channels))for(const t of trials){
  const test=key==='control'?0:1
  assert.equal(t.children,r.id===child?1:0)
  assert.equal(t.direct,r.id===plain?test:0)
  assert.equal(t.indirect,r.id===child?test:0)
 }
}
function verifyChannels(r){
 assert.deepEqual(Object.keys(r.channels),['control',...names(task)])
 for(const [k,rows] of Object.entries(r.channels)){
  assert.equal(rows.length,3)
  for(const [i,t] of rows.entries()){
   if(t.invalid)continue
   assert([t.children,t.direct,t.indirect].every(n=>Number.isSafeInteger(n)&&n>=0))
   if(k==='control')assert.equal(t.direct+t.indirect,0)
   else assert.equal(r.score.quality.rows.find(x=>x.variant===k).hits[i],t.direct+t.indirect)
  }
 }
}
export function summary(rows,plan){
 const ids=[...controls,...plan.originals.map(([id])=>prefix+id)]
 assert.deepEqual(rows.map(x=>x.id),ids)
 const original=records()
 for(const [i,r] of rows.entries()){
  assert.equal(r.task,task)
  assert.equal(r.digest,shaObj(r.records))
  assert(Date.parse(r.started)>=Date.parse(plan.preparedAt))
  assert(r.score.quality&&r.score.tested)
  if(r.id!==before)verifyChannels(r)
  if(i<controls.length)control(r)
  else{
   const old=original[i-controls.length]
   assert.equal(r.original,old.job.id)
   if(r.score.quality.valid&&plan.issues.some(x=>x.id===r.original&&x.cause==='input')){
    assert(r.channels.control.every(z=>z.children>0))
   }
  }
 }
 const notes=rows.map(r=>[r.id,r.channels??null])
 return {...seriesProof(rows),config:hash(proposal),channels:shaObj(notes),decision:hash(decisionFile)}
}
export function replay(live=false){
 return guard('relay',live,()=>{
  assert(!fs.existsSync(campaignLock))
  const cfg=validate(),plan=configuration(false,true)
  const done=read(earlier).finished
  const rows=[],book=ledger(),checks=suite(task)
  function run(id,overlay,original=null){
   if(live)console.log(stamp(),'relay',id)
   const transfer=id===before?portable(task,overlay):pack(overlay)
   const r=observe({id,task,overlay,suite:checks,options:{tests:true,transfer},book,live})
   assert(Date.parse(r.started)>=Date.parse(done))
   if(original===legacyCase&&!r.score.quality.valid){
    for(const n of series)assert.equal(failureClass(at(id,'probe-control-'+n).stdout),'legacy')
   }
   if(id!==before)r.channels=processEvidence(id)
   if(original)r.original=original
   else control(r)
   if(id===before)for(const n of series)assert.match(at(id,'probe-control-'+n).stdout,/handover_test\.go:\d+: EOF\b/)
   if(live)console.log('result',id,'ready',r.score.ready,'transfer',r.score.quality.detected,
    'children',r.channels?.control[0]?.children)
   rows.push(r)
  }
  for(const id of controls)run(id,{...clean(task),...(id===plain?fixture(task):childTests())})
  for(const r of records()){
   const {m,changes}=submission(r.job,cfg)
   assert.deepEqual(r.m,m)
   run(prefix+r.job.id,changes,r.job.id)
  }
  const result=summary(rows,plan)
  assert.equal(serial(book),result.boxes)
  if(live)locked(outFile,result)
  assert.deepEqual(read(outFile),result)
  return result
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 if(mode==='prepare'){
  const v=configuration(true)
  console.log(v.originals.length,v.issues.map(x=>x.id),hash(proposal))
 }else{
  assert(['run','check'].includes(mode))
  const result=replay(mode==='run')
  console.log(result.rows.length,result.boxes,result.proof)
 }
}
