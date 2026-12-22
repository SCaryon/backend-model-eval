import fs from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tasks,names,anchors,profiles,sha,version,variants,limits,source,external,read,official} from '../lib.mjs'
import {dataDir,validate} from '../plan.mjs'
import {gateFile,auditSet} from '../audit.mjs'
import {checkControls} from '../calibrate.mjs'
import {groupNames} from '../judge/assess.mjs'
import {probeLabels} from '../judge/tests.mjs'
export const efforts={low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra'}
const families=['GPT-6.3 Astra','GPT-6.2 Astra','Gemini 4 Neon','Gemini 4 Carbon']
const rank=p=>families.indexOf(p.name)*8+Object.keys(efforts).indexOf(p.effort)
export const byRank=(a,b)=>rank(a)-rank(b)
export const ordered=[...profiles].sort(byRank)
export const tag=official+'/blob/v'+version,folder=official+'/tree/v'+version,download=official+'/releases/tag/v'+version
export const label=p=>p.name+' '+efforts[p.effort]
export const dec=(n,k=1)=>Number.isFinite(n)?n.toFixed(k):'—'
export const median=xs=>{
 const sorted=xs.filter(Number.isFinite).sort((a,b)=>a-b)
 if(!sorted.length)return null
 return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2
}
const lines=s=>s?s.replace(/\n$/,'').split('\n'):[]
// A compact LCS table gives the changed-line counts and the same alignment shown in HTML.
export function changes(a,b,include=false){
 const x=lines(a),y=lines(b)
 let last=new Uint32Array(y.length+1)
 const rows=include?[last]:null
 for(const old of x){
  const next=new Uint32Array(y.length+1)
  for(let j=1;j<=y.length;j++)next[j]=old===y[j-1]?last[j-1]+1:Math.max(next[j-1],last[j])
  if(include)rows.push(next)
  last=next
 }
 const common=last[y.length],info={add:y.length-common,del:x.length-common}
 if(!include)return info
 const out=[]
 let i=x.length,j=y.length
 while(i||j){
  if(i&&j&&x[i-1]===y[j-1]){out.push([i,j,y[j-1]]);i--;j--}
  else if(j&&(!i||rows[i][j-1]>=rows[i-1][j])){out.push([0,j,y[j-1]]);j--}
  else{out.push([i,0,x[i-1]]);i--}
 }
 return {...info,rows:out.reverse()}
}

export function sources(id,task,files,show=false){
 return files.map(p=>{
  const after=fs.readFileSync(join(dataDir(id),'files',p+'.txt'),'utf8')
  const before=fs.existsSync('repair/tasks/'+task+'/'+p)?source(task,p):''
  const info=changes(before,after,show)
  return {path:p,...info,test:external(p)}
 })
}
export const raceText=x=>x?.race?'数据竞争':x?.pass?'通过':x?.reason??(x?'业务不符':'无记录')
export const phaseName=k=>k==='pilot'?'试跑':'扩展'
export const yes=b=>b===true?'通过':b===false?'未通过':'—'
export const reasonName={
 ceiling:'12 份全部通过',floor:'12 份均未通过',infrastructure:'工具或基础设施需复核',
 'no-reproducible-discrepancy':'未见连续复现的业务差异'}
export function rowOf({job:j,m,score:s,digest,runs}){
 const p=profiles.find(v=>v.id===j.profile)
 const files=sources(j.id,j.task,m.changed)
 const impl=files.filter(f=>!f.test)
 const q=s?.quality
 const sum=(arr,k)=>arr.reduce((a,f)=>a+f[k],0)
 const elapsed=m.elapsedMS/1000
 let reason=null
 if(!m.submitted)reason=m.problems.join('、')||(m.timedOut?'开发超时':'工具未完成')
 else if(!s.built)reason='业务构建失败'
 else if(!s.self.pass)reason=s.self.reason
 else if(!s.primary){
  const first=s.main.find(x=>!x.pass)
  const issue=first.issues[0]
  reason=first.reason??(issue?groupNames[j.task][issue.group]+' · '+issue.id:'普通验收未通过')
 }
 const obs=s?.main??[]
 const groups=Object.entries(groupNames[j.task]).map(([group,name])=>{
  const trials=obs.map(x=>x.groups[group]?.failed??null)
  return {group,name,trials,complete:trials.length===3&&trials.every(n=>n!==null),failed:trials.filter(n=>n>0).length,
   checks:obs.reduce((n,r)=>n+(r.groups[group]?.total??0),0)}
 })
 return {id:j.id,task:j.task,n:j.n,profile:j.profile,phase:j.phase,name:p.name,effort:p.effort,tool:j.tool,model:j.model,
  label:label(p),requested:j.model,observed:m.observed,cli:m.cli,elapsed,started:m.startedAt,ended:m.finishedAt,failures:m.failures,
  usage:m.usage??{},submitted:m.submitted,built:s?.built??false,vet:s?.vet??null,self:s?.self.pass??false,added:s?.self.added??[],
  primary:s?.primary??false,ready:s?.ready??false,wins:s?.wins??null,reason,race:raceText(s?.race),racePass:s?.race?.pass??false,
  persistent:s?.recurring??[],groups,rounds:obs.map(x=>({pass:x.pass,reason:x.reason,n:x.n,issues:x.issues,checks:x.checks})),
  raceIssues:s?.race?.issues??[],valid:q?.valid??false,caught:q?.detected??null,allFour:q?.detected===4,
  variants:q?.rows??[],control:q?.control??[],transfers:q?.runs??0,runs,digest,
  files:files.map(f=>f.path),add:sum(impl,'add'),del:sum(impl,'del'),lines:sum(impl,'add')+sum(impl,'del'),
  testLines:sum(files.filter(f=>f.test),'add'),codeFiles:impl.length,testFiles:files.length-impl.length,
  sourceDigest:sha(JSON.stringify(m.frozen))}
}
export function aggregate(rows){
 const number=fn=>rows.filter(fn).length
 const total=k=>rows.reduce((a,r)=>a+r[k],0)
 const out=rows.map(r=>r.usage.output_tokens)
 const times=rows.map(r=>r.elapsed)
 return {n:rows.length,submitted:number(r=>r.submitted),built:number(r=>r.built),vet:number(r=>r.vet),self:number(r=>r.self),
  primary:number(r=>r.primary),race:number(r=>r.racePass),races:number(r=>r.race==='数据竞争'),ready:number(r=>r.ready),
  valid:number(r=>r.valid),allFour:number(r=>r.allFour),caught:total('caught'),overlap:number(r=>r.ready&&r.allFour),
  passedRounds:rows.reduce((a,r)=>a+(r.wins??0),0),rounds:rows.reduce((a,r)=>a+r.rounds.length,0),
  recurring:number(r=>r.persistent.length),mixed:number(r=>r.wins>0&&r.wins<limits.repeats),
  median:median(times),min:rows.length?Math.min(...times):null,max:rows.length?Math.max(...times):null,
  lines:median(rows.filter(r=>r.submitted).map(r=>r.lines)),testLines:median(rows.filter(r=>r.submitted).map(r=>r.testLines)),
  tokens:median(out),usageN:out.filter(Number.isFinite).length,observed:number(r=>r.observed.length),
  errors:number(r=>r.failures.length),runs:total('runs'),transfers:total('transfers')}
}
export function pilotDataset(){
 const cfg=validate(),controls=checkControls(),gate=read(gateFile)
 const data=auditSet(cfg,cfg.jobs.filter(j=>j.phase==='pilot'))
 assert.equal(gate.root,data.root)
 return {...data,cfg,controls,gate,decision:null}
}
export function dataset(result){
 const rows=result.rows.map(rowOf)
 const {cfg,gate,decision,controls,root,boxes,finishedAt}=result
 const phase=decision?'final':'pilot'
 const groups=[],byTask={}
 for(const task of tasks){
  const set=rows.filter(r=>r.task===task)
  const combos=[]
  for(const p of ordered){
   const a=set.filter(r=>r.profile===p.id).sort((x,y)=>x.n-y.n)
   if(!a.length)continue
   assert.deepEqual(a.map(r=>r.n),[1,2,3])
   const g={task,profile:p.id,label:label(p),name:p.name,effort:p.effort,tool:p.tool,phase:a[0].phase,ids:a.map(r=>r.id),...aggregate(a)}
   groups.push(g)
   combos.push(g)
  }
  const passing=combos.filter(g=>g.primary===3)
  const eligible=combos.filter(g=>g.ready===3)
  const complete=eligible.filter(g=>g.allFour===3)
  const first=a=>[...a].sort((x,y)=>x.median-y.median)[0]??null
  const detail=Object.entries(variants[task]).map(([key,name])=>{
   const vr=set.flatMap(r=>r.variants.filter(x=>x.variant===key))
   const summary=Object.fromEntries(Object.keys(probeLabels).map(k=>[k,vr.filter(x=>x.state===k).length]))
   return {key,name,...summary,missing:set.length-vr.length}
  })
  const checks=Object.entries(groupNames[task]).map(([key,name])=>{
   const metrics=set.map(r=>r.groups.find(g=>g.group===key))
   return {key,name,measured:metrics.filter(g=>g.complete).length,failed:metrics.filter(g=>g.complete&&g.failed).length,
    all:metrics.filter(g=>g.failed===3).length,checks:metrics.reduce((s,g)=>s+g.checks,0)}
  })
  const pilot=set.filter(r=>r.phase==='pilot')
  const low=aggregate(pilot.filter(r=>r.effort==='low')),high=aggregate(pilot.filter(r=>r.effort==='high'))
  const run=decision?.byTask[task]??{action:'pending',reason:'试跑结果待复核。'}
  byTask[task]={task,name:names[task],run,gate:gate.breakdown[task],pilot:aggregate(pilot),low,high,
   extended:aggregate(set.filter(r=>r.phase==='remaining')),total:aggregate(set),detail,checks,profiles:combos.length,
   allPrimary:passing.length,allReady:eligible.length,allRobust:complete.length,
   quick:first(eligible),thorough:first(complete),stable:combos.filter(g=>g.allFour===3).length}
 }
 const total=aggregate(rows)
 assert.equal(boxes,total.runs)
 const pairs=[],direct=[]
 const compare=(prev,next)=>({
    task:prev.task,name:prev.name,prev:prev.effort,next:next.effort,from:prev.median,to:next.median,
    time:next.median/prev.median,output:prev.tokens&&next.tokens&&prev.usageN===3&&next.usageN===3?next.tokens/prev.tokens:null,
    primary:next.primary-prev.primary,ready:next.ready-prev.ready,
    quality:prev.valid===3&&next.valid===3?next.allFour-prev.allFour:null,
    impl:prev.lines===null||next.lines===null?null:next.lines-prev.lines,
    tests:prev.testLines===null||next.testLines===null?null:next.testLines-prev.testLines,
    before:prev.profile,after:next.profile
 })
 for(const task of tasks)for(const name of families){
  const a=groups.filter(g=>g.task===task&&g.name===name)
  const trial=a.filter(g=>anchors.includes(g.profile))
  if(trial.length===2)direct.push(compare(...trial))
  for(let i=1;i<a.length;i++){
   const prev=a[i-1],next=a[i]
   if(rank(next)-rank(prev)!==1)continue
   pairs.push(compare(prev,next))
  }
 }
 const common=rows.filter(r=>r.phase==='pilot')
 const anchorsOnly={low:aggregate(common.filter(r=>r.effort==='low')),high:aggregate(common.filter(r=>r.effort==='high'))}
 const stamp=new Date(Date.parse(finishedAt)+8*3600000).toISOString().slice(0,10)
 return {date:stamp,phase,started:cfg.preparedAt,finishedAt,version,root,config:gate.config,decision,boxes,controls,
  tiers:new Set(rows.map(r=>r.profile)).size,uniques:new Set(rows.filter(r=>r.submitted).map(r=>r.sourceDigest)).size,
  cli:cfg.cli,byTask,total,rows,groups,pairs,direct,anchorsOnly,definitions:probeLabels}
}
