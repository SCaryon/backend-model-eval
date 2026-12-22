import assert from 'node:assert/strict'
import fs from 'node:fs'
import {root,tasks,read,write,hash,request,at} from './common.mjs'
import {plan} from './business/plan.mjs'
import {followPlan} from './recheck/plan.mjs'
import {checks} from './business/catalog.mjs'

export const examplesFile=root+'/examples.json'
export const named={migrate:'scope-003',restore:'watermark-011',receipt:'count-006'}
export const codes={cursor:'拒绝交接条',image:'存档载入失败',order:'页序错误',stale:'代数过期',input:'请求错误',gap:'历史不可读',reused:'同票内容不同',blocked:'前一步未恢复'}
const sets=new Map()
export function tape(task,n=1){
 const key=task+n
 if(!sets.has(key))sets.set(key,plan(task,n))
 return sets.get(key)
}
export const id=r=>r.id??r.job.id
export const topic=r=>r.task??r.job.task
export function locate(r,key,n=1){
 const task=topic(r),p=id(r).startsWith('follow-')?followPlan(n):tape(task,n)
 const i=p.facts.findIndex(x=>x.id===key)
 assert(i>=0,'此题无该检查点')
 const f=p.facts[i]
 const start=p.input.Ops.findLastIndex((s,j)=>j<=i&&s.Action==='new')
 return {index:i,scene:p.facts[start]?.note,step:p.input.Ops[i],note:f.note,
  expected:{ID:key,Error:f.error,Data:f.parallel??f.data},parallel:!!f.parallel,
  issue:r.score.main[n-1]?.issues.find(v=>v.id===key)??null}
}
export function actual(r,n=1){
 const k='main-'+n,f=request(id(r),k)
 if(!fs.existsSync(f))return
 assert.equal(hash(f),r.records[k+'.json.gz'])
 const raw=at(id(r),k)
 try{return JSON.parse(raw.stdout)}catch{return null}
}
export function inspectPoint(r,k,n=1){
 const step=locate(r,k,n)
 const out=actual(r,n)
 return {...step,...(Array.isArray(out)?{actual:out[step.index]}:{notice:out===null?'没有完整响应':'完整响应请用 v1.6.0 证据包核对'})}
}
const shorten=x=>{
 const s=JSON.stringify(x)
 return s?.length>850?{excerpt:s.slice(0,820)+'…'}:x??null
}
function recalc(r){
 const task=topic(r),errors=r.score?.main[0]?.issues??[]
 const earlier=new Set(),samples=[]
 const consider=errors.filter(i=>{
  if(earlier.has(i.group)||i.errors.some(x=>x.includes('实际 blocked')))return false
  earlier.add(i.group);return true
 })
 if(!consider.length)return []
 const responses=actual(r)
 for(const e of consider){
  const loc=locate(r,e.id)
  samples.push({key:e.id,group:e.group,scene:loc.scene,note:loc.note,step:shorten(loc.step),expected:shorten(loc.expected),
   actual:shorten(responses?.[loc.index]),issue:e.errors[0],repeat:r.score.recurring.includes(e.id)})
 }
 return samples
}
export function starterProof(rows,task){
 const key=named[task]
 const take=v=>rows.find(r=>r.id==='ref-'+task+'-'+v)
 const find=v=>inspectPoint(take(v),key,1)
 const s=find('starter'),c=find('clean')
 assert(!c.issue&&s.issue)
 assert.deepEqual(c.actual,c.expected)
 if(task==='migrate'){
  assert.equal(s.actual.Error,'cursor')
  assert.deepEqual(c.actual.Data.Rows.map(x=>x.Card.Key),['plum','fern'])
  assert.equal(c.actual.Data.End,1)
 }else if(task==='restore'){
  assert.equal(s.actual.Error,'image');assert(c.actual.Data.Fresh&&c.actual.Data.Dock)
 }else{
  assert.deepEqual([s.actual.Data.Live,c.actual.Data.Live],[1,2]);assert.equal(s.actual.Data.Rev,c.actual.Data.Rev)
 }
 return {key,task,scene:s.scene,note:s.note,input:s.step,expected:s.expected,starter:s.actual,reference:c.actual,
  ids:['starter','clean'].map(k=>take(k).id),sources:['starter','clean'].map(k=>take(k).records['main-1.json.gz'])}
}
function retryOrder(d,raw){
 const key='astra63-high-restore-2'
 const rows=[d.rows.find(x=>id(x)===key),d.relay.rows.find(x=>x.original===key)]
 const get=r=>r.score.quality.rows.find(x=>x.variant==='echo')
 return rows.map(r=>{
  const m=get(r)
  assert.equal(m.state,'caught')
  assert.equal(m.line,'shift_test.go:213')
  const output={id:id(r),selected:m.test,line:m.line,digests:[1,2,3].map(n=>r.records['probe-echo-'+n+'.json.gz'])}
  if(raw)output.failures=[1,2,3].map(n=>{
   const src=at(id(r),'probe-echo-'+n).stdout
   const names=Array.from(src.matchAll(/--- FAIL: TestShiftRetryRequiresEntirePage\/(\S+) \(/g),x=>x[1])
   assert.equal(names.length,7)
   assert.equal(src.match(/shift_test\.go:213: changed retry:/g)?.length,7)
   return names
  })
  return output
 })
}
export function examples(d,mode){
 const starters=()=>tasks.map(t=>starterProof(d.c.rows,t))
 const candidates=[...d.rows,...d.supplement.rows.filter(r=>r.original),...d.relay.rows.filter(r=>r.original)]
 const failures=Object.fromEntries(candidates.map(r=>[id(r),r]))
 const reviews={supplement:d.supplement.proof,relay:d.relay.proof}
 if(mode!=='check'){
  const content={pilot:d.pilot.proof,extra:d.extra.proof,reviews,order:retryOrder(d,true),starters:starters(),
   failures:Object.fromEntries(candidates.map(r=>[id(r),recalc(r)]).filter(([,v])=>v.length))}
  if(mode==='freeze'&&!fs.existsSync(examplesFile))write(examplesFile,content)
  assert.deepEqual(read(examplesFile),content)
 }
 const x=read(examplesFile)
 assert.equal(x.pilot,d.pilot.proof);assert.equal(x.extra,d.extra.proof)
 assert.deepEqual(x.reviews,reviews)
 assert.deepEqual(x.order.map(({failures,...r})=>r),retryOrder(d,false))
 for(const r of x.order){
  assert.equal(r.failures.length,3)
  for(const group of r.failures)assert.deepEqual([...group].sort(),['erase','label','length','mark','next','remaining','title'])
 }
 assert.deepEqual(x.starters.map(a=>a.task),tasks)
 for(const s of x.starters){
  assert.equal(s.key,named[s.task])
  for(const [i,k] of ['starter','clean'].entries()){
   const r=d.c.rows.find(v=>v.id==='ref-'+s.task+'-'+k)
   assert.equal(r.records['main-1.json.gz'],s.sources[i])
   assert.deepEqual(locate(r,s.key).expected,s.expected)
  }
 }
 for(const [name,samples] of Object.entries(x.failures)){
  const r=failures[name]
  for(const s of samples){
   const f=locate(r,s.key)
   assert.deepEqual(shorten(f.step),s.step)
   assert.deepEqual(shorten(f.expected),s.expected)
   assert.equal(s.actual?.ID,s.key)
   assert.notEqual(JSON.stringify(s.actual),JSON.stringify(s.expected))
   assert.equal(f.issue.errors[0],s.issue)
   assert.equal(r.score.recurring.includes(s.key),s.repeat)
  }
 }
 return x
}
