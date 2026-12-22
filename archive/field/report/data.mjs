// Derived measures only. The authoritative checks live under field/judge.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {audit,checkGate} from '../audit.mjs'
import {limits,profiles,tasks,read,hash,taskDir,home,version} from '../lib.mjs'
import {configFile,dataDir,evidenceDir,validate} from '../plan.mjs'
import {loadData,verify} from '../judge/run.mjs'
import {targets} from '../judge/inspect.mjs'
import {script as worksScript} from '../judge/works.mjs'
import {loads} from '../judge/relay.mjs'
import {diagnosticData} from './diagnostic.mjs'
import {crosscheck} from './crosscheck.mjs'

export const out='reports/field-130'
export const label={works:'作品筛选',relay:'商户通知'}
export const sources='https://github.com/SCaryon/backend-model-eval/tree/v1.3.0'
export const download='https://github.com/SCaryon/backend-model-eval/releases/tag/v1.3.0'
export const order=['low','medium','high','xhigh','max','ultra']
export const efforts={low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra'}
export const families=['GPT-6.3 Astra','GPT-6.2 Astra','Gemini 4 Neon','Gemini 4 Carbon']
export const groupOrder=(a,b)=>families.indexOf(a.name)-families.indexOf(b.name)||order.indexOf(a.effort)-order.indexOf(b.effort)
export const nameOf=p=>p.name+' '+efforts[p.effort]
export const count=(arr,k)=>arr.filter(r=>r[k]===true).length
export const rounded=(v,n=1)=>Number.isFinite(v)?Number(v.toFixed(n)):null
export function median(all){
 const a=all.filter(Number.isFinite).sort((x,y)=>x-y)
 if(!a.length)return null
 return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
}
export function quantiles(values){
 const a=values.filter(Number.isFinite)
 return {n:a.length,median:median(a),min:a.length?Math.min(...a):null,max:a.length?Math.max(...a):null}
}
const lines=b=>!b?[]:b.replace(/\n$/,'').split('\n')
export function churn(oldText,newText){
 const old=lines(oldText),neu=lines(newText)
 let row=new Uint32Array(neu.length+1)
 for(let i=0;i<old.length;i++){
  const more=new Uint32Array(neu.length+1)
  for(let j=1;j<=neu.length;j++){
   more[j]=old[i]===neu[j-1]?row[j-1]+1:Math.max(more[j-1],row[j])
  }
  row=more
 }
 const common=row[neu.length]
 return {add:neu.length-common,remove:old.length-common,net:neu.length-old.length}
}
const text=f=>fs.readFileSync(f,'utf8')
export function footprint(job,m){
 const counts={files:0,add:0,remove:0,net:0,tests:0,testLines:0}
 const files=[]
 for(const f of m.changed){
  const path=join(dataDir(job.id),'files',f+'.txt')
  const starter=join(taskDir(job.task),f)
  const delta=churn(fs.existsSync(starter)?text(starter):'',text(path))
  const test=f.endsWith('_test.go')
  files.push({file:f,test,...delta})
  if(test){counts.tests++;counts.testLines+=delta.net}
  else{
   counts.files++
   for(const n of ['add','remove','net'])counts[n]+=delta[n]
  }
 }
 return {...counts,detail:files}
}
const briefFailure=m=>m.timedOut?'开发超时':m.reroutes.length?'请求发生改派':m.problems.length?'文件或路由不合约':!m.completed?'工具未完成':'未提交'
export function reasons(job,m,s){
 if(!s)return [briefFailure(m)]
 const errors=[]
 if(!s.build)errors.push('无法构建')
 if(!s.self.pass)errors.push(s.self.reason)
 if(!s.build)return errors
 if(s.L0===false)errors.push('底线违约')
 if(s.L0===null)errors.push('有效观测不足')
 if(s.primary.failure)errors.push(s.primary.failure)
 for(const [g,v] of Object.entries(s.primary.groups??{}))if(v.failures.length)errors.push(g)
 for(const r of [s.primary,...s.reps]){
  for(const c of r.cases??[])for(const i of c.issues)errors.push(i.reason)
 }
 if(s.L3===false){
  for(const [k,v] of Object.entries({healthy:'健康送达不足',amplification:'重试放大超标',recovery:'恢复超时',complete:'负载未完整送达'})){
   if(s.reps.some(r=>r.cases?.some(c=>!c.metrics.meets[k])))errors.push(v)
  }
  if(s.reps.some(r=>r.failure))errors.push('负载进程失败')
 }
 if(!s.complete&&!errors.length)errors.push('未满足全部条件')
 return [...new Set(errors)]
}
const workCases=worksScript().checks
// Show the same requests on deliberately different controls. A mismatch here
// describes a calibration example, never a change to a model's grade.
export function workReview(rows){
 const delivered=rows.filter(r=>r.task==='works')
 const prototypes=['reference','legacy','revoked','cache','stale']
 const path=key=>'runs/field-controls/works-'+key
 const controls=Object.fromEntries(prototypes.map(key=>[key,verify(path(key),'works').primary.groups]))
 const groups=Object.entries(controls.reference).map(([name,g])=>{
  const failures=Object.fromEntries(prototypes.map(k=>[k,controls[k][name].failures.length]))
  assert.equal(failures.reference,0)
  const measured=delivered.filter(r=>r.groups?.[name])
  for(const r of measured)assert.equal(r.groups[name].checks,g.checks)
  const matches=measured.reduce((n,r)=>n+g.checks-r.groups[name].failures.length,0)
  return {name,tier:g.tier,checks:g.checks,observed:measured.length*g.checks,matches,failures}
 })
 const sample=workCases.findIndex(c=>c.id==='W115')
 assert.equal(workCases[sample].q.Use,'W112')
 const cards=key=>JSON.parse(JSON.parse(loadData(path(key),'works').main.stdout)[sample].Body).items.map(w=>w.id)
 const expected=cards('reference')
 const removed=cards('revoked').filter(id=>!expected.includes(id))
 const wrongKind=cards('stale').filter(id=>!expected.includes(id))
 assert.deepEqual(removed,['w007','w008'])
 assert.deepEqual(wrongKind,['w005'])
 return {groups,example:{after:'W112',current:'W115',expected,removed,wrongKind}}
}
export function firstWitness(j,s,data){
 if(!s?.build||s.primary.failure)return null
 if(j.task==='works'){
  const item=Object.entries(s.primary.groups).find(([name,g])=>g.failures.length)
  if(!item)return null
  const [group,g]=item
  const {id,note}=g.failures[0]
  const i=workCases.findIndex(x=>x.id===id)
  const c=workCases[i],actual=JSON.parse(data.main.stdout)[i]
  let got
  try{got=JSON.parse(actual.Body)}catch{}
  const project=x=>x&&typeof x==='object'?{items:Array.isArray(x.items)?x.items.slice(0,8).map(v=>[v?.id,v?.kind]):undefined,
   count:Array.isArray(x.items)?x.items.length:undefined,facets:x.facets,error:x.error}:null
  return {id,group,note,query:c.q.Query,user:c.q.Viewer,use:c.q.Use,expected:{code:c.status,next:!!c.next,body:project(c.body)},
   actual:{code:actual.Code,next:!!got?.next,body:project(got)}}
 }
 for(const [run,v] of [s.primary,...s.reps].entries()){
  const bad=v.cases?.find(x=>x.issues.length||x.violations.length)
  if(!bad)continue
  const first=bad.violations[0]??bad.issues[0]
  const d=JSON.parse((run===0?data.main:data.rounds[run-1]).stdout)
  const c=d.Traces.find(x=>x.Name===bad.name)
  const event=c.Calls?.[first.index]
  const prior=event?c.Calls.slice(0,first.index).filter(e=>e.Job.Merchant===event.Job.Merchant).at(-1):null
  const compact=e=>e?{merchant:e.Job.Merchant,id:e.Job.ID,start:e.Start,end:e.End,result:e.Status,retryAfter:e.Retry}:null
  return {run,group:bad.name,note:first.reason,index:first.index,call:compact(event),prior:compact(prior),
   reported:c.Report,success:bad.metrics.success,rejected:bad.metrics.rejected,unique:bad.metrics.expected}
 }
 if(s.L3===false){
  const run=s.reps.findIndex(r=>!r.L3)
  const c=s.reps[run]?.cases?.find(c=>!c.metrics.pass)
  if(c){const z=c.metrics;return {run:run+1,group:c.name,note:'性能目标未全部满足',p95:z.healthyP95MS,rate:z.healthyRate,amplification:z.amplification,recovery:z.recoveryMS}}
 }
 return null
}
const rollupKeys=['healthyP95MS','completeMS','healthyRate','amplification','recoveryMS','backlogP95MS','postP95MS','attempts','limited','unavailable']
function rollup(reps){
 return loads().map((plan,i)=>{
  const rows=reps.map(r=>r.cases?.[i]?.metrics).filter(Boolean)
  const stats=Object.fromEntries(rollupKeys.map(k=>[k,median(rows.map(r=>r[k]))]))
  const meets=Object.fromEntries(['healthy','amplification','recovery','complete'].map(k=>[k,rows.filter(r=>r.meets[k]).length]))
  return {name:plan.Name,n:rows.length,wins:count(rows,'pass'),meets,...stats}
 })
}
function compactCase(c){
 const {byMerchant,...metrics}=c.metrics
 return {name:c.name,issues:c.issues,violations:c.violations,metrics}
}
function compactRun(r){
 if(r.failure)return {failure:r.failure,pass:false,cases:[]}
 return {peakKB:r.peakKB,pass:r.L3,cases:r.cases.map(compactCase)}
}
export function rowOf({job:j,m,s},source){
 const p=profiles.find(p=>p.id===j.profile)
 const history=text(join(dataDir(j.id),'events.jsonl')).trim().split('\n').filter(Boolean).map(JSON.parse)
 const signals=history.flatMap((e,i)=>e.error?[{category:e.error,ms:e.ms,nextMS:history[i+1]?.ms!=null?history[i+1].ms-e.ms:null}]:[])
 const common={...j,name:p.name,cli:m.cli,observed:m.observed,submitted:m.submitted,
  started:m.startedAt,finished:m.finishedAt,seconds:m.elapsedMS/1000,events:m.events,signals,usage:m.usage,tools:m.tools,
  changed:source??footprint(j,m),reasons:reasons(j,m,s)}
 if(!s)return {...common,self:null,build:null,vet:null,L0:null,L1:null,L2:null,L3:null,accepted:false,complete:false}
 const data=loadData(evidenceDir(j.id),j.task)
 const {primary,reps,...rest}=s
 const result={...common,...rest,proof:firstWitness(j,s,data)}
 if(primary){
  result.error=primary.failure
  result.groups=primary.groups
  result.queries=primary.queries
  result.cases=primary.cases?.map(compactCase)
 }
 if(reps?.length){
  result.reps=reps.map(compactRun)
  result.performance=rollup(reps)
  result.peakKB=median(reps.map(r=>r.peakKB))
 }
 return result
}
const tallyKeys=['submitted','build','vet','L0','L1','L2','L3','accepted','complete']
export function tally(rows){
 const eligible=rows.filter(x=>x.accepted&&x.performance)
 const med=get=>median(eligible.map(get))
 return {n:rows.length,...Object.fromEntries(tallyKeys.map(k=>[k,count(rows,k)])),
  L0Unknown:rows.filter(r=>r.L0===null).length,L0Fail:rows.filter(r=>r.L0===false).length,
  self:rows.filter(r=>r.self?.pass).length,
  outputTokens:quantiles(rows.map(r=>r.usage?.output_tokens)),
  time:quantiles(rows.map(r=>r.seconds)),passTime:quantiles(rows.filter(r=>r.complete).map(r=>r.seconds)),
  lines:quantiles(rows.filter(r=>r.submitted).map(r=>r.changed.add+r.changed.remove)),
  files:median(rows.filter(r=>r.submitted).map(r=>r.changed.files)),
  tests:median(rows.filter(r=>r.submitted).map(r=>r.changed.testLines)),
  perfCount:eligible.length,dualP95:med(x=>x.performance[2].healthyP95MS),dualRetries:med(x=>x.performance[2].amplification),
  dualRecovery:med(x=>x.performance[2].recoveryMS),peakKB:med(x=>x.peakKB),wins:rows.reduce((n,r)=>n+(r.wins??0),0)}
}
export function assemble(rows){
 const matrix=profiles.filter(p=>rows.some(r=>r.profile===p.id)).sort(groupOrder).map(p=>{
  const work=rows.filter(x=>x.profile===p.id)
  const sub=Object.fromEntries(tasks.map(t=>[t,tally(work.filter(x=>x.task===t))]))
  return {...p,...sub,all:tally(work)}
 })
 const per=Object.fromEntries(tasks.map(t=>[t,tally(rows.filter(r=>r.task===t))]))
 const byFamily=families.filter(f=>matrix.some(p=>p.name===f)).map(name=>{
  const group=rows.filter(r=>r.name===name)
  const shared=group.filter(r=>order.indexOf(r.effort)<3)
  const main=tally(shared)
  const byTask=Object.fromEntries(tasks.map(t=>[t,tally(shared.filter(r=>r.task===t))]))
  return {name,all:tally(group),main,byTask,stable:matrix.filter(p=>p.name===name&&order.indexOf(p.effort)<3).reduce((n,p)=>n+tasks.filter(t=>p[t].complete===3).length,0)}
 })
 const reasonCount={}
 for(const r of rows)for(const reason of r.reasons){
  const k=r.task+'::'+reason
  if(!reasonCount[k])reasonCount[k]={task:r.task,reason,ids:[]}
  reasonCount[k].ids.push(r.id)
 }
 const issues=Object.values(reasonCount).sort((a,b)=>b.ids.length-a.ids.length||a.reason.localeCompare(b.reason,'zh-CN'))
 const stable=matrix.filter(p=>p.all.complete===6).sort((a,b)=>a.all.time.median-b.all.time.median)
 const leaders=tasks.map(t=>matrix.filter(p=>p[t].complete===3).sort((a,b)=>a[t].time.median-b[t].time.median)[0]?.id??null)
 const healthy=matrix.filter(p=>p.relay.complete===3&&p.relay.perfCount===3).sort((a,b)=>a.relay.dualP95-b.relay.dualP95)
 return {matrix,byFamily,issues,stable:stable.map(p=>p.id),leaders,health:healthy[0]?.id??null,
  stableTasks:matrix.reduce((n,p)=>n+tasks.filter(t=>p[t].complete===3).length,0),
  per,total:tally(rows),rows}
}
export function dataset(phase='all'){
 const cfg=validate()
 const approvedAt=checkGate()
 const a=audit(phase)
 if(phase==='all')for(const r of a.rows)if(r.job.phase==='remaining')assert(Date.parse(r.m.startedAt)>=Date.parse(approvedAt))
 const rows=a.rows.map(r=>rowOf(r))
 const diagnostic=phase==='all'?diagnosticData(rows,a.root):null
 const info=assemble(rows)
 const start=rows.map(r=>r.started).sort()[0],end=new Date(Math.max(...a.intervals.map(t=>t.end),...rows.map(r=>Date.parse(r.finished)))).toISOString()
 const day=new Date(Date.parse(end)+8*3600*1000).toISOString().slice(0,10)
 const controls=read('runs/field-calibration.json')
 const meta={version,phase,day,start,end,approvedAt,config:hash(configFile),evidence:a.root,containers:a.boxes,
  cli:cfg.cli,controls:controls.containers,targets,limits,gate:read(home+'/pilot.json').breakdown,
  deployments:rows.filter(r=>r.build).length,loads:rows.reduce((n,r)=>n+(r.reps?.length??0),0),
  queries:rows.reduce((n,r)=>n+(r.queries??0),0),durationSeconds:Math.round((Date.parse(end)-Date.parse(start))/1000)}
 const independent=phase==='all'?crosscheck():null
 if(independent){
  assert.equal(meta.queries,independent.worksResponses)
  assert.equal(meta.loads,independent.rounds)
  assert.equal(info.total.complete,independent.workspaces)
  const measures=rows.flatMap(r=>r.reps??[]).flatMap(x=>x.cases.map(c=>c.metrics))
  for(const [name,field] of Object.entries({jobs:'success',calls:'attempts',limited:'limited',unavailable:'unavailable',healthy:'healthy',timely:'healthyTimely'})){
   assert.equal(independent[name],measures.reduce((n,m)=>n+m[field],0))
  }
 }
 const work=workReview(rows)
 assert.equal(work.groups.reduce((n,g)=>n+g.observed,0),meta.queries)
 return {meta,...info,diagnostic,independent,work}
}
