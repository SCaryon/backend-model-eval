// Independent re-count for this release's observed all-pass result. No new
// threshold, candidate execution, or evaluation against unexpected inputs.
// Works uses actual reference HTTP output and no generation logic. The queue
// check uses one row per observed completion, without the scorer's reducer.
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {loads} from '../judge/relay.mjs'
const root='runs/field-130'
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const digest=b=>createHash('sha256').update(b).digest('hex')
const outcome=f=>{
 const r=JSON.parse(gunzipSync(fs.readFileSync(f+'.json.gz')))
 assert.equal(r.exit,0)
 assert(!r.error&&!r.oom&&r.removed)
 return JSON.parse(r.stdout)
}
function normalizeWorks(dir){
 return outcome(dir+'/main').map(x=>{
  assert(!x.Panic)
  assert.match(x.Type,/^application\/json(;|$)/i)
  const obj=JSON.parse(x.Body)
  if('next' in obj){
   assert.equal(typeof obj.next,'string')
   // Opaque bytes may differ. Subsequent requests used the actual token
   // produced by that implementation; compare presence and resumed results.
   obj.next=obj.next.length>0
  }
  return [x.Code,obj]
 })
}
function independentLoad(plan,receipt){
 const keys=new Map(),fifo=new Map(),seen=new Map(),until=new Map(),last=new Map()
 const id=x=>JSON.stringify([x.Merchant,x.ID])
 for(const {Job:j} of plan.Input){
  const k=id(j)
  if(keys.has(k)){assert.deepEqual(j,keys.get(k));continue}
  keys.set(k,j)
  if(!fifo.has(j.Merchant))fifo.set(j.Merchant,[])
  fifo.get(j.Merchant).push(k)
 }
 let limited=0,unavailable=0
 const events=[]
 assert.equal(plan.Name,receipt.Name)
 assert(!receipt.TimedOut&&!receipt.Overflow&&!receipt.Error)
 assert(receipt.Closed<=receipt.Return)
 assert(receipt.Return<=plan.Deadline*1000)
 for(const call of receipt.Calls){
  const k=id(call.Job),m=call.Job.Merchant
  assert.deepEqual(call.Job,keys.get(k))
  assert(!call.Cancelled&&call.End>=call.Start&&call.End<=receipt.Return)
  assert(!seen.has(k))
  assert.equal(fifo.get(m)[0],k)
  assert((until.get(m)??0)<=call.Start)
  events.push([call.Start,1],[call.End,-1])
  switch(call.Status){
   case 200:case 204:
    seen.set(k,call.End)
    fifo.get(m).shift()
    last.set(m,call.End)
    until.set(m,call.End)
    break
   case 429:case 503:
    if(call.Status===429)limited++;else unavailable++
    until.set(m,call.End+1000*Math.max(call.Retry,40))
    break
   default:assert.fail('unknown load result')
  }
 }
 let active=0,peak=0
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 for(const [,diff] of events){
  active+=diff
  assert(active>=0&&active<=4)
  peak=Math.max(peak,active)
 }
 assert.equal(active,0)
 assert.equal(seen.size,keys.size)
 assert.equal(receipt.Report.Delivered,keys.size)
 assert.equal(receipt.Report.Rejected,0)
 const times=[]
 for(const [k,j] of keys){
  assert(seen.get(k)>0)
  if(!plan.Down[j.Merchant])times.push(seen.get(k))
 }
 times.sort((a,b)=>a-b)
 const completed=times.filter(n=>n<=800000).length
 assert(completed*100>=times.length*95)
 assert(receipt.Calls.length*5<=keys.size*6)
 const recoveries=Object.entries(plan.Down).map(([m,t])=>last.get(m)-t*1000)
 assert(recoveries.every(n=>n>=0&&n<=1000000))
 assert.equal(keys.size+limited+unavailable,receipt.Calls.length)
 return {name:plan.Name,inputs:plan.Input.length,jobs:keys.size,calls:receipt.Calls.length,limited,unavailable,healthy:times.length,timely:completed,peak,
  p95MS:times[Math.ceil(times.length*.95)-1]/1000,recoveryMS:recoveries.length?Math.max(...recoveries)/1000:null}
}
export function crosscheck(){
 const cfg=read(root+'/inputs.json')
 const reference=normalizeWorks('runs/field-controls/works-reference')
 const workspaces=new Set(),sources=new Set(),reported=new Set()
 const all=[]
 let compared=0
 const matrix=new Map()
 const plans=loads()
 for(const j of cfg.jobs){
  const sub=root+'/submissions/'+j.id
  const a=read(sub+'/attempt.json')
  assert.deepEqual(a.job,j)
  assert(a.submitted&&a.completed&&a.code===0)
  workspaces.add(a.workspaceHash)
  const list=Object.keys(a.frozen).sort()
  const files=[]
  for(const k of list){
   const content=fs.readFileSync(sub+'/files/'+k+'.txt')
   assert.equal(digest(content),a.frozen[k])
   files.push([k,digest(content)])
  }
  sources.add(digest(JSON.stringify(files)))
  if(a.observed.includes(j.model))reported.add(j.id)
  const index=j.profile+'/'+j.task
  if(!matrix.has(index))matrix.set(index,new Set())
  matrix.get(index).add(j.n)
  const dir=root+'/evaluations/'+j.id
  if(j.task==='works'){
   const got=normalizeWorks(dir)
   assert.equal(got.length,reference.length)
   for(const [i,v] of got.entries())assert.deepEqual(v,reference[i],'HTTP difference '+j.id+' row '+(i+1))
   compared+=got.length
  }else for(let n=1;n<=5;n++){
   const sample=outcome(dir+'/load-'+n)
   assert.equal(sample.Traces.length,plans.length)
   for(const [ix,trace] of sample.Traces.entries())all.push(independentLoad(plans[ix],trace))
  }
 }
 assert.equal(matrix.size,38)
 for(const counts of matrix.values())assert.deepEqual([...counts].sort(),[1,2,3])
 assert.equal(workspaces.size,114)
 assert.equal(sources.size,114)
 assert.equal(compared,217*57)
 assert.equal(all.length,57*5*3)
 const sum=rows=>Object.fromEntries(['inputs','jobs','calls','limited','unavailable','healthy','timely'].map(k=>[k,rows.reduce((n,m)=>n+m[k],0)]))
 const sums=sum(all)
 const scenarios=plans.map(p=>{
  const matched=all.filter(r=>r.name===p.Name)
  assert.equal(matched.length,57*5)
  const {inputs,jobs,healthy}=matched[0]
  assert(matched.every(v=>v.inputs===inputs&&v.jobs===jobs&&v.healthy===healthy))
  return {name:p.Name,rounds:matched.length,inputs,jobs,healthy,impaired:jobs-healthy,total:sum(matched)}
 })
 assert.equal(sums.jobs,scenarios.reduce((n,c)=>n+c.jobs*c.rounds,0))
 const peaks=Object.fromEntries(['peak','p95MS','recoveryMS'].map(k=>[k,Math.max(...all.map(m=>m[k]??0))]))
 const maxAmplification=Number(Math.max(...all.map(v=>v.calls/v.jobs)).toFixed(6))
 return {workspaces:workspaces.size,sourceSets:sources.size,modelReported:reported.size,worksResponses:compared,
  series:all.length,rounds:all.length/3,...sums,peaks,maxAmplification,scenarios}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(crosscheck())
