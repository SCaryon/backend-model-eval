import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tag,official,root,base,txt,hash,tasks,tickets,anchors,external} from '../common.mjs'
import {changes,median,label,raceText,ordered,efforts} from '../../repair/report/data.mjs'
import {probeLabels} from '../../repair/judge/tests.mjs'
import {configFile,dataDir} from '../pilot/plan.mjs'
import {stable} from '../pilot/gate.mjs'
import {checks,cause,groups,secondary,kind,incidents} from '../business/catalog.mjs'
import {named} from '../snapshots.mjs'
import {recheck,processReview} from './review.mjs'
export {changes,median,label,probeLabels,efforts,groups,checks,kind,incidents,secondary}
// Use the same decimal rounding as the offline browser. CSV durations retain milliseconds.
const decimals=new Map()
export function dec(n,k=1){
 if(!Number.isFinite(n))return '—'
 if(!decimals.has(k))decimals.set(k,new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:k,maximumFractionDigits:k}))
 return decimals.get(k).format(n)
}
export const link=official+'/blob/'+tag+'/',folder=official+'/tree/'+tag+'/'
export const release=official+'/releases/tag/'+tag,assets=official+'/releases/download/'+tag
export const sourceLink=(id,file,n)=>link+dataDir(id)+'/files/'+file+'.txt'+(n?'#L'+n:'')
export const phaseName=v=>v==='pilot'?'试跑':'扩量'
export const choose=k=>ordered.find(x=>x.id===k)
export const title=t=>tickets[t].join(' ')
export const count=(a,f)=>a.filter(f).length
export const sum=(a,k)=>a.reduce((v,x)=>v+(x[k]??0),0)
const ratio=(a,b)=>Number.isFinite(a)&&b>0?a/b:null
export const gateText={
 incomplete:'试跑有工具记录不完整',floor:'无人完整交付，暂时无法比较',
 delivery:'交付相差至少两份，且较低一档反复出现同一业务偏差',
 testing:'全部交付，且至少两项相邻回退出现同向的 3 比 0',
 ceiling:'全部交付，未形成两项同向的 3 比 0',control:'全部交付，但正常对照未全部有效',
 unconfirmed:'部分交付，未同时满足交付差距与重复错误两项要求'
}
export function sources(task,id,files,diff=false){
 return files.map(path=>{
  const prev=join(base(task),path)
  const src=join(dataDir(id),'files',path+'.txt')
  const before=fs.existsSync(prev)?txt(prev):'',after=txt(src)
  return {path,test:external(path),...changes(before,after,diff)}
 })
}
const stopped=i=>i.errors.some(s=>s.includes('实际 blocked'))
export function groupResults(task,series){
 return Object.entries(groups(task)).map(([key,name])=>{
  const rounds=series.map(x=>{
   const g=x.groups[key]
   if(!g)return {state:'未测',points:0,blocked:0,missing:0,bad:0}
   const blocked=count(x.issues,i=>i.group===key&&stopped(i))
   const bad=g.bad-blocked
   return {state:bad?'偏差':g.missing?'缺失':blocked?'受阻':'通过',points:g.points,blocked,missing:g.missing,bad}
  })
  return {key,name,kind:kind(task,key),rounds,ok:rounds.length===3&&rounds.every(x=>x.state==='通过'),
   bad:sum(rounds,'bad'),blocked:sum(rounds,'blocked'),missing:sum(rounds,'missing')}
 })
}
export function rowOf({job:j,m,score:s,digest,runs},witness){
 const {task,id}=j,p=choose(j.profile)
 const files=sources(task,id,m.changed)
 const impl=files.filter(x=>!x.test),tests=files.filter(x=>x.test)
 const q=s?.quality,obs=s?.main??[],gs=groupResults(task,obs)
 const variants=(q?.rows??[]).map(v=>({...v,kind:kind(task,v.variant),adjacent:secondary(task).includes(v.variant)}))
 const error=obs.find(x=>!x.pass),first=error?.issues.find(i=>!stopped(i))
 const reason=!m.submitted?m.problems.join('、')||(m.timedOut?'开发超时':'工具未完成'):!s.built?'业务构建失败':
  !s.tested.pass?s.tested.reason:error?error.reason??(first?groups(task)[first.group]+' · '+first.id:'普通验收不完整'):
  !s.race?.pass?'竞态版 · '+raceText(s.race):null
 const complaint=gs.find(g=>g.key===incidents[task])
 assert.equal(gs.at(-1).key,'guard')
 const near=secondary(task)
 const add=sum(impl,'add'),del=sum(impl,'del')
 return {id,task,n:j.n,profile:j.profile,phase:j.phase,name:p.name,label:label(p),effort:p.effort,tool:j.tool,
  model:j.model,observed:m.observed,cli:m.cli,usage:m.usage??{},events:m.events,tools:m.tools,problems:m.problems,
  failures:m.failures,code:m.code,timedOut:m.timedOut,started:m.startedAt,finished:m.finishedAt,
  seconds:m.elapsedMS/1000,input:m.usage?.input_tokens??null,output:m.usage?.output_tokens??null,
  files:m.changed,add,del,lines:add+del,tests:sum(tests,'add'),submitted:m.submitted,built:s?.built??false,
  vet:s?.vet??null,self:s?.tested?.pass??false,old:s?.tested?.old??false,added:s?.tested?.added??[],
  complaint:complaint.ok,unresolved:!complaint.ok&&!complaint.bad,groups:gs,guard:gs.at(-1).ok,
  reasons:obs.map(x=>x.reason),issues:obs.map(x=>x.issues),recurring:stable(s),
  primary:s?.pass??false,ready:s?.ready??false,wins:s?.wins??null,reason,race:raceText(s?.race),alarm:s?.race?.race??false,
  racePass:s?.race?.pass??false,raceIssues:s?.race?.issues??[],valid:q?.valid??false,
  caught:q?.detected??null,all:q?.detected===8,adjacent:q?.adjacent??null,allNear:q?.adjacent===near.length,
  original:q?.valid?q.detected-q.adjacent:null,allOriginal:q?.valid?q.detected-q.adjacent===cause[task].length:false,
  variants,control:q?.control??[],transfers:q?.runs??0,samples:witness.failures[id]??[],runs,digest}
}
const measures=['seconds','input','output','lines','tests','caught','adjacent','original']
export function aggregate(rows){
 const valid=rows.filter(r=>r.valid),probes=rows.flatMap(r=>r.variants)
 const status=Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(probes,v=>v.state===k)]))
 const outcome=Object.fromEntries(['submitted','built','self','old','complaint','unresolved','guard','primary','ready','racePass','alarm','valid','all','allNear','allOriginal'].map(k=>[k,count(rows,r=>r[k])]))
 const med=Object.fromEntries(measures.map(k=>[k,median(rows.map(r=>r[k]))]))
 return {n:rows.length,...outcome,med,status,checks:sum(valid,'caught'),possible:8*valid.length,near:sum(valid,'adjacent'),
  adjacentMax:valid.reduce((s,x)=>s+secondary(x.task).length,0),runs:sum(rows,'runs'),transfers:sum(rows,'transfers'),
  vet:count(rows,r=>r.vet===true),badVet:count(rows,r=>r.vet===false),withComplaintOnly:count(rows,r=>r.complaint&&!r.ready),
  blocked:sum(rows.flatMap(r=>r.groups),'blocked'),ordinary:count(rows,r=>r.wins===3),withOutput:count(rows,r=>r.output!=null)}
}
export function compare(left,right,type){
 const delta=k=>Number.isFinite(left.med[k])&&Number.isFinite(right.med[k])?right.med[k]-left.med[k]:null
 return {type,task:left.task,a:left.profile,b:right.profile,left:left.label,right:right.label,
  phases:[left.phase,right.phase],complaint:right.complaint-left.complaint,ready:right.ready-left.ready,
  complete:left.valid===3&&right.valid===3,all:right.all-left.all,adjacent:delta('adjacent'),caught:delta('caught'),
  duration:ratio(right.med.seconds,left.med.seconds),seconds:delta('seconds'),output:ratio(right.med.output,left.med.output),
  lines:delta('lines'),tests:delta('tests')}
}
export function pairsFor(list){
 const out=[]
 for(const l of list)for(const r of list){
  if(l.task!==r.task)continue
  if(l.name===r.name&&l.effort==='low'&&r.effort==='high')out.push(compare(l,r,'effort'))
  if(l.profile.startsWith('astra62-')&&r.profile.startsWith('astra63-')&&l.effort===r.effort)out.push(compare(l,r,'version'))
 }
 return out
}
export function resourceTotals(rows){
 const complete=k=>rows.every(r=>Number.isFinite(r[k]))?sum(rows,k):null
 return {n:rows.length,input:complete('input'),output:complete('output'),
  seconds:Math.round(sum(rows,'seconds')*1000)/1000,identified:count(rows,r=>r.observed.length>0)}
}
export function balanced(rows){
 return anchors.map(profile=>{
  const group=rows.filter(r=>r.profile===profile&&r.phase==='pilot')
  assert.deepEqual(tasks.map(k=>count(group,r=>r.task===k)),[3,3,3])
  const p=choose(profile)
  const quality=aggregate(group)
  return {profile,name:p.name,label:label(p),effort:p.effort,tool:p.tool,...quality,usage:resourceTotals(group)}
 })
}
export function widestSplit(gate){
 const list=[]
 for(const a of gate.by)for(const b of gate.by){
  if(a.profile===b.profile)continue
  const keys=secondary(gate.task).filter(k=>a.variants[k].every(s=>s==='caught')&&
   b.variants[k].every(s=>s==='untouched'||s==='missed'))
  list.push({higher:a.profile,lower:b.profile,keys})
 }
 return list.sort((a,b)=>b.keys.length-a.keys.length)[0]
}
export function dataset(v){
 const {decision,cfg,index,c,witness}=v
 const rows=v.rows.map(r=>rowOf(r,witness)).sort((a,b)=>tasks.indexOf(a.task)-tasks.indexOf(b.task)||
  ordered.indexOf(choose(a.profile))-ordered.indexOf(choose(b.profile))||a.n-b.n)
 const work=tasks.map(task=>{
  const picked=rows.filter(r=>r.task===task),pilot=picked.filter(r=>r.phase==='pilot')
  const gate=decision.gates.find(g=>g.task===task)
  const tiers=ordered.filter(p=>gate.expand||anchors.includes(p.id)).map(p=>{
   const trio=picked.filter(r=>r.profile===p.id)
   assert.deepEqual(trio.map(x=>x.n),[1,2,3])
   return {task,profile:p.id,label:label(p),name:p.name,effort:p.effort,phase:trio[0].phase,ids:trio.map(x=>x.id),...aggregate(trio)}
  })
  const variants=Object.entries(checks[task]).map(([key,name])=>{
   const collect=list=>{
    const tests=list.flatMap(r=>r.variants.filter(v=>v.variant===key))
    return Object.fromEntries(Object.keys(probeLabels).map(k=>[k,count(tests,v=>v.state===k)]))
   }
   return {key,name,kind:kind(task,key),adjacent:secondary(task).includes(key),pilot:collect(pilot),total:collect(picked)}
  })
  const failureGroups=Object.entries(groups(task)).map(([key,name])=>{
   const bad=pilot.filter(r=>r.groups.find(g=>g.key===key).bad>0)
   return {key,name,issues:bad.length,ids:bad.map(r=>r.id),ok:count(pilot,r=>r.groups.find(g=>g.key===key).ok)}
  })
  assert.equal(gate.ready,count(pilot,r=>r.ready))
  assert.equal(gate.valid,count(pilot,r=>r.valid))
  return {task,code:tickets[task][0],title:tickets[task][1],point:named[task],scene:witness.starters.find(x=>x.task===task),
   size:cfg.sizes[task],meta:cfg.plans[task].map(x=>x.meta),incident:incidents[task],near:secondary(task).length,
   gate,split:widestSplit(gate),why:gateText[gate.reason],pilot:aggregate(pilot),total:aggregate(picked),tiers,pairs:pairsFor(tiers),variants,failureGroups}
 })
 const pilot=rows.filter(r=>r.phase==='pilot')
 const data={tag,release,assets,link,folder,rows,work,tiers:work.flatMap(w=>w.tiers),pairs:work.flatMap(w=>w.pairs),
  review:recheck(v,rows),recovery:processReview(v,rows,work),balanced:balanced(pilot),
  usage:Object.fromEntries(['codex','agy'].map(tool=>[tool,resourceTotals(rows.filter(r=>r.tool===tool))])),
  total:aggregate(rows),pilot:aggregate(pilot),extra:aggregate(rows.filter(r=>r.phase==='expansion')),
  controls:c.rows.length,allowed:decision.allowed,decided:decision.decidedAt,prepared:cfg.preparedAt,
  finished:v.relay.finished,primaryFinished:v.extra.finished??v.pilot.finished,config:hash(configFile),totals:index.totals,inventory:index.inventory,
  labels:probeLabels,efforts,cli:cfg.cli,root,audit:index.audit}
 assert.equal(data.total.n,36+45*data.allowed.length)
 assert.equal(data.total.runs,index.totals.pilot+index.totals.expansion)
 return data
}
