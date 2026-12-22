import assert from 'node:assert/strict'
import {tasks,anchors} from './lib.mjs'

// A budget decision is per task. No timestamp by itself authorizes a new batch.
export function review(rows){
 assert.equal(rows.length,24)
 const byTask={}
 for(const task of tasks){
  const set=rows.filter(r=>r.job.task===task)
  assert.equal(set.length,12)
  for(const key of anchors)assert.deepEqual(set.filter(r=>r.job.profile===key).map(r=>r.job.n).sort(),[1,2,3])
  const valid=r=>r.m.completed&&r.m.code===0&&!r.m.timedOut&&!r.m.reroutes.length&&r.m.observed.every(x=>x===r.job.model)
  const errors=set.filter(r=>!valid(r)).map(r=>r.job.id)
  const low=set.filter(r=>r.job.effort==='low')
  assert.equal(low.length,6)
  const passes=list=>list.filter(r=>r.score?.primary).length
  const n=passes(set)
  const recurring=set.filter(r=>r.score?.recurring.length).map(r=>r.job.id)
  const coverage=['agy','codex'].every(t=>set.some(r=>r.job.tool===t&&r.score?.main.some(m=>m.checks>0)))
  const stops=[]
  if(errors.length||!coverage)stops.push('infrastructure')
  if(n===12)stops.push('ceiling')
  if(n===0)stops.push('floor')
  if(n>0&&n<12&&!recurring.length)stops.push('no-reproducible-discrepancy')
  byTask[task]={attempts:set.length,passed:n,low:passes(low),high:n-passes(low),lowCeiling:passes(low)===6,
   racePassed:set.filter(r=>r.score?.race?.pass).length,allFour:set.filter(r=>r.score?.quality.detected===4).length,
   errors,recurring,stops,eligible:!stops.length}
 }
 return byTask
}
export function resolveDecision(pilot,decision){
 assert.deepEqual(Object.keys(decision).sort(),[...tasks].sort())
 const approved=[]
 for(const t of tasks){
  const item=decision[t],summary=pilot[t]
  assert(['hold','expand'].includes(item.action))
  assert(typeof item.reason==='string'&&item.reason.trim().length>=10,'explain the decision')
  if(item.action==='expand'){
   assert(summary.eligible&&!summary.stops.length&&summary.passed>0&&summary.passed<12&&summary.recurring.length>0,'paused task '+t)
   assert(summary.recurring.includes(item.example),'reference a reproducible pilot submission')
   if(summary.lowCeiling)assert.equal(item.lowReviewed,true,'review both Low anchors')
   approved.push(t)
  }
 }
 return approved
}
