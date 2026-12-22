import assert from 'node:assert/strict'
import {anchors,series,tasks,hash,read,root,shaObj} from '../common.mjs'
import {secondary} from '../business/catalog.mjs'

export const pilotFile=root+'/pilot.json',decisionFile=root+'/decision.json'
export const reliable=({job,m})=>m.completed&&m.code===0&&!m.timedOut&&!m.reroutes.length&&m.observed.every(x=>x===job.model)
export function stable(s){
 if(!s||s.main.length!==3)return []
 return s.recurring.filter(k=>s.main.every(x=>x.checks>0&&!x.reason&&x.issues.some(i=>i.id===k&&i.errors.length&&
  !i.errors.some(a=>a.includes('实际 blocked')||a.includes('返回记录总数不符')))))
}
export function decide(task,subset){
 assert.equal(subset.length,12)
 const by=anchors.map(profile=>{
  const rows=subset.filter(r=>r.job.profile===profile&&r.job.task===task).sort((a,b)=>a.job.n-b.job.n)
  assert.deepEqual(rows.map(r=>r.job.n),series)
  const ids=rows.map(r=>r.job.id)
  const delivered=rows.filter(r=>r.score?.ready).length
  const repeated={}
  for(const r of rows)for(const key of stable(r.score))(repeated[key]??=[]).push(r.job.id)
  const witnesses=Object.fromEntries(Object.entries(repeated).filter(([k,x])=>x.length>=2))
  const variants=Object.fromEntries(secondary(task).map(k=>[k,rows.map(r=>r.score?.quality?.rows.find(x=>x.variant===k)?.state??'unavailable')]))
  return {profile,ids,delivered,witnesses,variants}
 })
 const errors=subset.filter(r=>!reliable(r)).map(r=>r.job.id)
 const n=by.reduce((s,r)=>s+r.delivered,0)
 const valid=subset.filter(r=>r.score?.quality?.valid).length
 const evidence=[]
 if(!errors.length&&n>0){
  for(const a of by)for(const b of by){
   if(a.profile===b.profile)continue
   const pair={higher:a.profile,lower:b.profile}
   if(a.delivered-b.delivered>=2&&Object.keys(b.witnesses).length){
    const point=Object.keys(b.witnesses)[0]
    evidence.push({...pair,kind:'delivery',point,ids:b.witnesses[point]})
   }
   if(n===12&&valid===12){
    const keys=secondary(task).filter(k=>a.variants[k].every(v=>v==='caught')&&b.variants[k].every(v=>v==='untouched'||v==='missed'))
    if(keys.length>=2)evidence.push({...pair,kind:'testing',keys,ids:[...a.ids,...b.ids]})
   }
  }
 }
 const reason=errors.length?'incomplete':n===0?'floor':evidence.length?evidence[0].kind:
    n===12?(valid===12?'ceiling':'control'):'unconfirmed'
 return {task,by,ready:n,valid,errors,reason,expand:!!evidence.length,evidence}
}
export function review(pilot){
 assert.equal(pilot.rows.length,36)
 const gates=tasks.map(t=>decide(t,pilot.rows.filter(r=>r.job.task===t)))
 return {gates,allowed:gates.filter(g=>g.expand).map(g=>g.task),proof:pilot.proof,first:hash(pilotFile),decisions:shaObj(gates)}
}
export function checkedDecision(){
 const pilot=read(pilotFile),result=review(pilot)
 const {decidedAt,...frozen}=read(decisionFile)
 assert.deepEqual(frozen,result)
 assert(Date.parse(decidedAt)>=Date.parse(pilot.finished))
 return {...result,decidedAt}
}
