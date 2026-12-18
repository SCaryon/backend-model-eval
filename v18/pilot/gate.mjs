import assert from 'node:assert/strict'
import {plan} from '../business/plan.mjs'
import {shaObj} from '../common.mjs'
export const thresholds={min:3,max:9,repeat:2,trials:12}
export function firstFailures(score,p){
 if(!score||score.main.length!==3||score.main.some(x=>x.reason))return []
 const first=score.main.map(round=>{
  const bad=new Set(round.issues.map(x=>x.id)),ids=[]
  let failed=false
  for(const op of p.input.Ops){
   if(op.Action==='new')failed=false
   if(!failed&&bad.has(op.ID)){failed=true;ids.push(op.ID)}
  }
  return ids
 })
 return first[0].filter(id=>first.every(set=>set.includes(id)))
}
// No profile names, durations, test coverage or rank enter this decision.
function group(task,rows){
 const p=plan(task,1)
 assert.equal(rows.length,thresholds.trials)
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
 let delivered=0,unresolved=0
 const cases={},names=new Set(p.facts.filter(f=>f.group!=='guard').map(f=>f.id))
 for(const r of rows){
  if(r.score?.ready)delivered++
  if(r.interrupted)unresolved++
  if(r.score?.functional&&!r.score?.ready&&r.score?.load){
   const reasons=r.score.load.rounds.flatMap(x=>x.reasons)
   for(const k of new Set(reasons)){
    if(reasons.filter(x=>x===k).length>=3)(cases['load-'+k]??=[]).push(r.id)
   }
  }
  for(const id of firstFailures(r.score,p)){
   if(names.has(id))(cases[id]??=[]).push(r.id)
  }
 }
 const repeated=Object.fromEntries(Object.entries(cases).filter(([,a])=>a.length>=thresholds.repeat))
 const decision=unresolved?'incomplete':delivered>thresholds.max?'ceiling':delivered<thresholds.min?'floor':
  Object.keys(repeated).length?'promising':'inconclusive'
 return {delivered,unresolved,repeated,decision,proof:shaObj(rows)}
}
export function decide(rows){
 assert.equal(rows.length,24)
 assert.equal(new Set(rows.map(x=>x.id)).size,24)
 return Object.fromEntries(['stream','perf'].map(k=>[k,group(k,rows.filter(x=>x.task===k))]))
}
