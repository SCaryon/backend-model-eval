import assert from 'node:assert/strict'
import {read,root,hash,shaObj,series,tickets,tasks} from '../common.mjs'
import {verifyArchive,trialFile,keyFile} from '../pilot/evaluate.mjs'
import {firstFailures} from '../pilot/gate.mjs'
import {plan} from '../business/plan.mjs'
import {groups,names} from '../business/catalog.mjs'
import {probeLabels} from '../../repair/judge/tests.mjs'
export const labels=probeLabels
export const verdicts={ceiling:'偏易',floor:'偏难',promising:'值得继续验证',inconclusive:'重复失败证据不足',incomplete:'调用异常，暂不定级'}
export const effort=e=>({medium:'Medium',high:'High'})[e]
const count=(a,k)=>a.filter(x=>x[k]).length
const sum=xs=>xs.reduce((a,b)=>a+b,0)
export function median(values){
 const a=values.filter(Number.isFinite).sort((x,y)=>x-y)
 return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null
}
export function loadSummary(rounds){
 const full=rounds.filter(r=>!r.error)
 return {measured:full.length,rounds:rounds.length,wins:count(rounds,'pass'),oom:rounds.filter(x=>x.error==='容器内存耗尽').length,
  timeout:rounds.filter(x=>x.error==='运行超时').length,
  rss:median(full.map(r=>r.rssKiB/1024)),p99:median(full.map(r=>r.p99us/1000)),
  speed:median(full.map(r=>r.pagesSec)),write:median(full.map(r=>r.writeUs/1000))}
}
const context=(task,score,p)=>firstFailures(score,p).map(id=>{
 const i=p.facts.findIndex(f=>f.id===id),f=p.facts[i],op=p.input.Ops[i]
 const start=p.input.Ops.findLastIndex((v,j)=>j<=i&&v.Action==='new')
 return {id,group:groups(task)[f.group],note:f.note||p.facts[start]?.note||op.Action,scene:p.facts[start]?.note,
  action:op.Action,mismatch:score.main.map(x=>x.issues.find(y=>y.id===id).errors.join('，'))}
})
function status(m,s,issues){
 if(!s)return m.timedOut?'开发超时':m.problems.join('、')||'客户端异常'
 if(!s.built)return '业务构建失败'
 if(!s.tested.pass)return s.tested.reason
 if(issues.length)return issues[0].id+' '+issues[0].note
 if(s.wins!==3)return s.main.find(r=>!r.pass)?.reason||'业务结果未稳定通过'
 if(!s.race)return '竞态构建失败'
 if(!s.race.pass)return s.race.reason||'竞态版本业务不符'
 if(s.load&&!s.load.pass)return '大展负载 '+s.load.wins+'/5，'+[...new Set(s.load.rounds.flatMap(r=>r.reasons))].join('、')
 return '完整交付'
}
function row({m,job},key,raw,p,profile){
 const {id,runs,score:s,interrupted}=raw,q=s?.quality
 const issues=context(job.task,s,p),loads=s?.load?.rounds??[]
 const r={id,job:job.id,label:profile.label,profile:job.profile,request:job.model,observed:m.observed,effort:job.effort,n:job.n,
  task:job.task,ticket:tickets[job.task][0],usage:m.usage??{},started:m.startedAt,ended:m.finishedAt,seconds:m.elapsedMS/1000,
  submitted:m.submitted,interrupted,built:s?.built??null,vet:s?.vet??null,self:s?.tested?.pass??null,added:s?.tested?.added??[],
  main:s?.main.map(x=>x.pass)??[],guard:s?.main?.length===3&&s.main.every(x=>x.groups.guard?.points===823&&!x.groups.guard.bad&&!x.groups.guard.missing),
  race:s?.race?.pass??null,alarm:s?.race?.race??null,ready:s?.ready??false,functional:s?.functional??false,reason:status(m,s,issues),
  issues,quality:q?.valid??false,detected:q?.detected??null,control:q?.control??[],
  probes:q?.rows??[],runs,changed:m.changed,proof:shaObj([key.submission,raw.records]),loads,
  load:job.task==='perf'?loadSummary(loads):null}
 if(r.quality)assert.deepEqual(r.probes.map(x=>x.variant),names(job.task))
 return r
}
function summary(rows){
 const valid=rows.filter(r=>r.quality),covered=valid.filter(r=>r.detected===4)
 return {n:rows.length,delivered:count(rows,'ready'),functional:count(rows,'functional'),submitted:count(rows,'submitted'),
  valid:valid.length,complete:covered.length,hits:sum(valid.map(r=>r.detected)),possible:4*valid.length,
  dev:median(rows.map(r=>r.seconds)),vet:count(rows,'vet'),guard:count(rows,'guard'),race:count(rows,'race'),self:count(rows,'self'),
  missingModel:rows.filter(x=>!x.observed.length).length,boxes:sum(rows.map(x=>x.runs)),load:loadSummary(rows.flatMap(r=>r.loads))}
}
function taskData(task,profiles,rows,out,meta){
 const sample=rows.filter(x=>x.task===task),total=summary(sample)
 const groups=profiles.map(p=>{
  const a=sample.filter(x=>x.profile===p.id)
  assert.deepEqual(a.map(x=>x.n),series)
  const measured=task==='perf'&&a.every(x=>x.load.measured===5)
  const typical=Object.fromEntries(['speed','p99','rss'].map(k=>[k,measured?median(a.map(r=>r.load[k])):null]))
  return {...p,...summary(a),typical,trials:a}
 })
 const pairs=['medium','high'].map(e=>{
  const [a,b]=groups.filter(x=>x.effort===e)
  assert(a.id.startsWith('astra62')&&b.id.startsWith('astra63'))
  return {effort:effort(e),from:a.id,to:b.id,delivery:b.delivered-a.delivered,functional:b.functional-a.functional,
   all:a.valid===3&&b.valid===3?b.complete-a.complete:null,hits:a.valid===3&&b.valid===3?b.hits-a.hits:null,
   devRatio:b.dev/a.dev}
 })
 const probes=names(task).map(k=>{
  const values=sample.filter(r=>r.quality).map(r=>r.probes.find(p=>p.variant===k))
  const by=state=>values.filter(p=>p.state===state).length
  return {variant:k,name:values[0]?.name??k,caught:by('caught'),missed:by('missed'),untouched:by('untouched'),review:by('review'),n:values.length}
 })
 const decision=out.decision[task]
 assert.equal(total.delivered,decision.delivered)
 return {task,ticket:tickets[task][0],name:tickets[task][1],total,groups,pairs,probes,decision,verdict:verdicts[decision.decision],meta}
}
export function dataset(){
 const {cfg,out,list,keys}=verifyArchive()
 const profiles=cfg.profiles.map(p=>({...p,label:p.name.replace('GPT-','').replace(' Astra','')+' '+effort(p.effort)}))
 const plans=Object.fromEntries(tasks.map(t=>[t,plan(t,1)]))
 const rows=list.map(x=>{
  const k=keys.find(k=>k.job.id===x.job.id)
  return row(x,k,out.rows.find(y=>y.id===k.id),plans[x.job.task],profiles.find(a=>a.id===x.job.profile))
 })
 const total=summary(rows)
 assert.equal(total.boxes,out.boxes)
 const controls=read(root+'/controls.json')
 const baselines=controls.rows.filter(r=>r.score.load).map(r=>({id:r.id,load:loadSummary(r.score.load.rounds),loads:r.score.load.rounds}))
 return {rows,total,sections:tasks.map(t=>taskData(t,profiles,rows,out,plans[t].meta)),baselines,
  boxes:out.boxes,controlBoxes:controls.boxes,controls:controls.rows.length,config:out.config,cli:cfg.cli.codex.version,
  target:cfg.load.target,blind:hash(trialFile),key:hash(keyFile),start:rows.map(r=>r.started).sort()[0],
  end:out.rows.map(r=>r.finished).filter(Boolean).sort().at(-1)||rows.map(r=>r.ended).sort().at(-1)}
}
