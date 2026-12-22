import assert from 'node:assert/strict'
import {read,root,hash,shaObj,series,txt} from '../common.mjs'
import {verifyArchive,trialFile,keyFile} from '../pilot/evaluate.mjs'
import {firstFailures} from '../pilot/gate.mjs'
import {plan} from '../business/plan.mjs'
import {checks,groups,names} from '../business/catalog.mjs'
import {history} from '../regular.mjs'
import {probeLabels} from '../../repair/judge/tests.mjs'

export const verdicts={
 ceiling:'偏易，暂不进入正式比较',floor:'偏难，先检查题意和约束',
 promising:'有区分潜力，值得另拟正式题',inconclusive:'失败未集中复现，证据不足',
 incomplete:'存在工具或调度异常，不能完成校准'
}
export const labels=probeLabels
export const effort=e=>({medium:'Medium',high:'High'})[e]
export const short=p=>p.name.replace('GPT-','').replace(' Astra','')+' '+effort(p.effort)
const gates=groups('undo'),variants=names('undo')
const count=(rows,k)=>rows.filter(row=>row[k]).length
const sum=xs=>xs.reduce((a,b)=>a+b,0)
// Descriptive code review after unmasking. These observations are never
// passed to the judge or the difficulty decision.
function explain(rows){
 const samples=rows.map(r=>{
  function location(file,pattern){
   if(!r.changed.includes(file))return ''
   const lines=txt(root+'/submissions/'+r.job+'/files/'+file+'.txt').split('\n')
   const i=lines.findIndex(l=>pattern.test(l))
   return i===-1?'':file+':'+(i+1)
  }
  const revision=location('internal/book/undo.go',/\.At\.Rev != \w+\.Receipt\.Rev/)
  const stored=location('internal/bundle/records.go',/(Before|Restore|Inverse)\s+\[\].*json:/)
  const [a,b]=r.probes
  const shared=!!(a?.line&&a.line===b?.line&&a.test===b.test)
  return {job:r.job,revision,stored,shared,first:a?.line,second:b?.line}
 })
 return {samples,pattern:samples.filter(s=>s.revision&&s.stored).length,shared:count(samples,'shared')}
}
export const median=xs=>{
 const a=xs.slice().sort((x,y)=>x-y)
 return a.length?a[Math.floor(a.length/2)]:null
}
const direct=(score,p)=>firstFailures(score,p).map(id=>{
 const i=p.facts.findIndex(f=>f.id===id),f=p.facts[i],op=p.input.Ops[i]
 const at=p.input.Ops.findLastIndex((v,j)=>j<=i&&v.Action==='new')
 return {id,group:gates[f.group],note:f.note||p.facts[at]?.note||op.Action,scene:p.facts[at]?.note,
  action:op.Action,steps:p.input.Ops.slice(at,i+1).map(x=>x.Action),
  mismatch:score.main.map(x=>x.issues.find(y=>y.id===id).errors.join('，'))}
})
function stage(m,s,issues){
 if(!s)return m.timedOut?'开发超时':m.problems.join('、')||'客户端异常'
 if(!s.built)return '业务构建失败'
 if(!s.tested.pass)return s.tested.reason
 if(issues.length)return issues[0].id+' '+issues[0].note
 if(s.wins!==3)return s.main.find(r=>!r.pass)?.reason||'业务结果未稳定通过'
 if(!s.race)return '竞态构建失败'
 if(!s.race.pass)return s.race.reason||'竞态版业务不符'
 return '交付通过'
}
function row({m,job},k,raw,p,profile){
 const {id,runs,score:s,interrupted}=raw,q=s?.quality
 const issues=direct(s,p)
 const packages=[...new Set(m.changed.filter(k=>!k.endsWith('_test.go')).map(k=>k.split('/')[1]))]
 const info={id,job:job.id,label:short(profile),profile:profile.id,request:job.model,observed:m.observed,effort:job.effort,n:job.n,
  tools:m.tools,usage:m.usage??{},started:m.startedAt,ended:m.finishedAt,seconds:m.elapsedMS/1000,
  submitted:m.submitted,interrupted,built:s?.built??null,vet:s?.vet??null,self:s?.tested?.pass??null,added:s?.tested?.added??[],
  main:s?.main.map(x=>x.pass)??[],guard:s?.main?.length===3&&s.main.every(x=>x.groups.guard?.points===823&&!x.groups.guard.bad&&!x.groups.guard.missing),
  race:s?.race?.pass??null,alarm:s?.race?.race??null,ready:s?.ready??false,reason:stage(m,s,issues),
  issues,quality:q?.valid??false,detected:q?.detected??null,control:q?.control??[],
  probes:q?.rows??[],runs,changed:m.changed,packages,proof:shaObj([k.submission,raw.records])}
 if(info.quality)assert.deepEqual(info.probes.map(x=>x.variant),variants)
 return info
}
function summarize(rows){
 const valid=rows.filter(r=>r.quality),complete=valid.filter(r=>r.detected===4)
 const caught=Object.fromEntries(variants.map(v=>[v,valid.filter(x=>x.probes.some(p=>p.variant===v&&p.state==='caught')).length]))
 return {n:rows.length,delivered:count(rows,'ready'),submitted:count(rows,'submitted'),valid:valid.length,complete:complete.length,
  caught,hits:sum(valid.map(r=>r.detected)),max:valid.length*4,dev:median(rows.map(r=>r.seconds)),
  vet:count(rows,'vet'),guard:count(rows,'guard'),race:count(rows,'race'),self:count(rows,'self'),
  missingModel:rows.filter(x=>!x.observed.length).length,runs:sum(rows.map(x=>x.runs)),multi:rows.filter(r=>r.packages.length>=2).length}
}
export function dataset(){
 const {cfg,out,list,keys}=verifyArchive()
 const p=plan('undo',1)
 const rows=list.map(x=>{
  const k=keys.find(k=>k.job.id===x.job.id)
  return row(x,k,out.rows.find(y=>y.id===k.id),p,cfg.profiles.find(a=>a.id===x.job.profile))
 })
 const total=summarize(rows)
 assert.equal(total.delivered,out.decision.delivered)
 assert.equal(total.runs,out.boxes)
 const profiles=cfg.profiles.map(x=>{
  const sample=rows.filter(r=>r.profile===x.id)
  assert.deepEqual(sample.map(r=>r.n),series)
  return {...x,label:short(x),...summarize(sample),trials:sample}
 })
 const pairs=['medium','high'].map(e=>{
  const [a,b]=profiles.filter(x=>x.effort===e)
  assert(a.id.startsWith('astra62')&&b.id.startsWith('astra63'))
  return {effort:effort(e),from:a.id,to:b.id,difference:b.delivered-a.delivered,
   full:a.valid===3&&b.valid===3?b.complete-a.complete:null,hits:a.valid===3&&b.valid===3?b.hits-a.hits:null,
   ratio:b.dev/a.dev}
 })
 const probes=variants.map(v=>{
  const values=rows.filter(r=>r.quality).map(r=>r.probes.find(p=>p.variant===v))
  const by=state=>values.filter(p=>p.state===state).length
  return {variant:v,name:checks.undo[v],caught:by('caught'),missed:by('missed'),untouched:by('untouched'),review:by('review'),n:values.length}
 })
 const controls=read(root+'/controls.json')
 return {rows,total,probes,profiles,pairs,review:explain(rows),verdict:verdicts[out.decision.decision],decision:out.decision,
  boxes:out.boxes,controlBoxes:controls.boxes,controls:controls.rows.length,config:out.config,cli:cfg.cli.codex.version,
  blind:hash(trialFile),key:hash(keyFile),meta:p.meta,history:history(),start:rows.map(r=>r.started).sort()[0],
  end:out.rows.map(r=>r.finished).filter(Boolean).sort().at(-1)||rows.map(r=>r.ended).sort().at(-1)}
}
