import {join}from 'node:path'
import {read,hash}from '../runner/lib.mjs'
import {validate}from './context.mjs'
import {checked,phase,schedule}from './grade.mjs'
import {names,why,summary,pair}from '../report/data.mjs'
export function distribution(cells){
 const a=cells.filter(x=>x.delivered!==null).map(x=>x.seconds).sort((a,b)=>a-b)
 const n=a.length
 return {n,median:n?(a[Math.floor(n/2)]+a[Math.floor((n-1)/2)])/2:null}
}
export function dataset(path){
 const ctx=validate(path),plan=ctx.plan,matrix=checked(path),limits=schedule(path,ctx)
 const rows=matrix.map(({m,v})=>({
  ...m.job,phase:phase(limits,m),slot:m.job.id,anonymous:m.anonymous,identity:m.identity,observed:m.observed.join('|'),errors:m.failures,
  status:v.status,delivered:v.delivered,issues:v.issues,detail:why(v),artifacts:v.artifacts,clean:v.clean,residue:Object.keys(v.artifacts).length>0,
  newTests:v.tests.length,regression:v.regression,seconds:m.elapsedMS/1000,input:m.usage?.input_tokens??null,output:m.usage?.output_tokens??null,
  thinking:m.usage?.thinking_tokens??null,cache:m.usage?.cache_read_tokens??null,digest:v.digest
 }))
 return aggregate(plan,limits,rows,{began:matrix.map(({m})=>m.startedAt).sort()[0],ended:matrix.map(({m})=>m.endedAt).sort().at(-1),config:hash(join(path,'plan.json')),ledger:hash(join(path,'anonymous.json'))})
}
export function aggregate(plan,limits,rows,proof){
 const groups=limits.map(x=>String(x.limit))
 const phases=[...new Set(rows.map(x=>x.phase))].sort((a,b)=>Number.parseInt(a)-Number.parseInt(b)||a.length-b.length)
 const profiles=summary(rows,plan.models,plan.tasks),pairs=[]
 for(const p of profiles){
  p.waits=Object.fromEntries(phases.map(key=>[key,distribution(p.cells.filter(x=>x.phase===key))]))
  p.stageText=groups.map(key=>p.waits[key]?.median==null?'—':Math.round(p.waits[key].median)).join(' / ')
  delete p.fast
  delete p.totalSeconds
 }
 for(const [i,a]of profiles.entries())for(const b of profiles.slice(i+1)){
  if(a.family===b.family||a.effort===b.effort){
   const r=pair(a,b)
   // Times are secondary. Never pool the three caps into one estimate.
   r.waitDelta=null
   r.waitByStage=Object.fromEntries(groups.map(key=>{
    const left=a.cells.filter((x,n)=>x.phase===key&&b.cells[n].phase===key)
    const q=pair({...a,cells:left},b)
    return [key,{n:q.n,seconds:q.waitDelta}]
   }))
   pairs.push(r)
  }
 }
 return {groups,phases,limits:limits.map(({starts,limit})=>({starts,limit})),version:plan.version,cli:plan.engine,tasks:plan.tasks,labels:names,rows,profiles,pairs,
  all:rows.length,passed:rows.filter(r=>r.delivered).length,missing:rows.filter(r=>r.delivered===null).length,
  verified:rows.filter(r=>r.identity==='matched').length,
  ...proof}
}
