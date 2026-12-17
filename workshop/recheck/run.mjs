import fs from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,series,hash,shaObj,at,read,stamp,hashes} from '../common.mjs'
import {clean,fixture,portable,reference as withCounters} from '../business/reference.mjs'
import {guard,observe,serial,ledger,locked,seriesProof} from '../runtime/observe.mjs'
import {submission} from '../pilot/submission.mjs'
import {validate,configFile} from '../pilot/plan.mjs'
import {decisionFile,pilotFile,checkedDecision} from '../pilot/gate.mjs'
import {extensionFile} from '../pilot/evaluate.mjs'
import {campaignLock} from '../pilot/collect.mjs'
import {subject,origin,cursor,corrected,followPlan,followSuite,edge} from './plan.mjs'

export const proposal=root+'/supplement-plan.json',outFile=root+'/supplement.json'
export const baseline='follow-original',reference='follow-corrected',counter='follow-counter'
const auditId=id=>'follow-'+id
const sources=()=>[...read(pilotFile).rows,...read(extensionFile).rows].filter(r=>r.job.task===subject)
function cause(old,raw){
 const q=old.score.quality
 assert(!q.valid&&q.control.length===3&&q.control.every(x=>x==='断言失败'))
 const path='continuation_test.go'
 const errors=['newline-in-b64','cr-in-b64','newline-in-b64']
 const lines=[577,577,766],traces=[]
 for(const n of series){
  const key='probe-control-'+n
  if(raw){
   const data=at(origin,key)
   assert.equal(hash(root+'/evidence/'+origin+'/'+key+'.json.gz'),old.records[key+'.json.gz'])
   assert.equal(data.exit,1)
   const rows=data.stdout.split('\n').filter(s=>s.includes('_test.go:')).map(s=>s.trim())
   assert.deepEqual(rows,errors.map((err,i)=>path+':'+lines[i]+': Pull('+err+') err = <nil>, want ErrCursor'))
  }
  traces.push([key,old.records[key+'.json.gz']])
 }
 return {id:origin,path,errors,lines,traces}
}
export function spec(raw=false){
 const decision=checkedDecision()
 const extra=read(extensionFile),all=sources()
 const prior=all.find(r=>r.job.id===origin)
 assert(prior&&all.every(r=>r.job.phase==='pilot')&&!decision.allowed.includes(subject))
 assert.equal(all.length,12)
 assert(all.every(r=>r.m.submitted))
 const plans=[...series.map(n=>followPlan(n)),followPlan(1,true)].map(p=>({meta:p.meta,signature:p.signature}))
 const protocols=Object.fromEntries([configFile,pilotFile,decisionFile,extensionFile].map(p=>[p,hash(p)]))
 const original=clean(subject),changed=corrected(original)
 assert.deepEqual(Object.keys(changed).filter(p=>changed[p]!==original[p]),[cursor])
 return {scope:subject,originals:all.map(r=>[r.job.id,r.digest]),after:extra.finished??decision.decidedAt,
  rootCause:cause(prior,raw),programs:hashes('workshop/recheck'),protocols,plans,edge,
  controls:[baseline,reference,counter],before:shaObj(original),afterRepair:shaObj(changed)}
}
export function configuration(freeze=false,raw=false){
 const frozen=spec(raw||freeze)
 if(freeze){
  assert(!fs.existsSync(campaignLock)&&!fs.existsSync(proposal)&&!fs.existsSync(outFile))
  locked(proposal,{preparedAt:stamp(),...frozen})
 }
 const {preparedAt,...other}=read(proposal)
 assert.deepEqual(other,frozen)
 assert(Date.parse(preparedAt)>=Date.parse(frozen.after))
 return {preparedAt,...other}
}
export function summary(rows,plan){
 const ids=[...plan.controls,...plan.originals.map(([id])=>auditId(id))]
 assert.deepEqual(rows.map(r=>r.id),ids)
 const controls=rows.slice(0,3),candidates=rows.slice(3)
 const [old,fixed,marked]=controls
 for(const r of rows){
  assert.equal(r.task,subject)
  assert.equal(r.digest,shaObj(r.records))
  assert(r.score.built&&r.score.main.length===3&&r.score.race)
  assert(Date.parse(r.started)>=Date.parse(plan.preparedAt))
 }
 for(const round of [...old.score.main,old.score.race]){
  assert(!round.pass&&!round.reason&&!round.race)
  assert.deepEqual(round.issues.map(x=>x.id),edge)
  assert(round.issues.every(x=>x.errors[0]==='期望 cursor，实际 成功'))
 }
 assert(fixed.score.ready&&fixed.score.quality.valid&&fixed.score.quality.detected===8)
 assert(marked.score.ready)
 for(const [i,r] of candidates.entries()){
  assert.equal(r.original,plan.originals[i][0])
  assert(r.score.quality&&r.score.tested)
 }
 return {...seriesProof(rows),config:hash(proposal),decision:hash(decisionFile)}
}
export function follow(live=false){
 return guard('follow',live,()=>{
  assert(!fs.existsSync(campaignLock))
  const cfg=validate(),plan=configuration(false,true),book=ledger(),rows=[],suite=followSuite()
  function run(id,overlay,verify=false,original=null){
   if(live)console.log(stamp(),'supplement',id)
   const options=verify?{tests:true,transfer:corrected(portable(subject,overlay))}:{}
   const sample=observe({id,task:subject,overlay,suite,options,live,book})
   const result=original?{...sample,original}:sample
   rows.push(result)
   if(live)console.log('result',id,sample.score.wins,sample.score.race?.pass,sample.score.quality?.detected,'first',sample.score.main[0].issues.slice(0,1))
  }
  run(baseline,clean(subject))
  run(reference,{...corrected(clean(subject)),...fixture(subject)},true)
  run(counter,corrected(withCounters(subject)))
  for(const r of sources()){
   const {m,changes}=submission(r.job,cfg)
   assert.deepEqual(r.m,m)
   run(auditId(r.job.id),changes,true,r.job.id)
  }
  const out=summary(rows,plan)
  assert.equal(serial(book),out.boxes)
  if(live)locked(outFile,out)
  assert.deepEqual(read(outFile),out)
  return out
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 if(mode==='prepare')console.log(configuration(true).originals.length,hash(proposal))
 else{
  assert(['run','check'].includes(mode))
  const res=follow(mode==='run')
  console.log(res.rows.length,res.boxes,res.proof)
 }
}
