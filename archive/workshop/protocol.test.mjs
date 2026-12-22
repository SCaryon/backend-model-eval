import test from 'node:test'
import assert from 'node:assert/strict'
import {tasks,anchors,profiles,series,base,tree,size,txt} from './common.mjs'
import {assignments} from './pilot/plan.mjs'
import {decide} from './pilot/gate.mjs'
import {eligible} from './pilot/lib.mjs'
import {names,cause,secondary} from './business/catalog.mjs'
import {clean,portable} from './business/reference.mjs'
import {plan} from './business/plan.mjs'
import {grade} from './business/grade.mjs'
import {old} from '../lab/business/tests.mjs'

test('四档试跑与可选的十五档互斥，每题每档各三次',()=>{
 const list=assignments('pilot'),extra=assignments('expansion')
 assert.equal(list.length,36);assert.equal(extra.length,135)
 assert.equal(new Set([...list,...extra].map(j=>j.id)).size,171)
 for(const task of tasks)for(const p of profiles){
  const set=anchors.includes(p.id)?list:extra
  assert.deepEqual(set.filter(j=>j.task===task&&j.profile===p.id).map(j=>j.n),series)
 }
})
test('三份完整项目只发公开工程和各自工单',()=>{
 assert.equal(old.length,7)
 for(const task of tasks){
  assert(size(task).production>=3000&&size(task).lines<=6000)
  const files=tree(base(task))
  assert(!files.some(f=>/answer|witness|fixture|probe|internal\/mark|\.git/.test(f)))
  assert.equal(txt(base(task)+'/history_test.go'),txt('lab/desk/history_test.go'))
  assert.equal(names(task).length,8)
  assert.deepEqual(names(task),[...cause[task],...secondary(task)])
  assert(!eligible(task,'desk.go')&&!eligible(task,'history_test.go')&&!eligible(task,'internal/contract/types.go'))
  assert(!eligible(task,'internal/../tool.go')&&eligible(task,'check_test.go'))
  const solution=clean(task)
  const mixed=portable(task,{'case_test.go':'package desk_test','zz_witness_test.go':'package desk_test','internal/book/accept.go':'ignored'})
  assert(mixed['zzz_witness_test.go'].includes('TestMain'))
  assert.notEqual(mixed['internal/book/accept.go'],'ignored')
  assert(Object.keys(solution).every(f=>eligible(task,f)))
 }
})
test('三次生成不同输入，竞态版复用第一轮，每轮有换班和全量历史保护',()=>{
 for(const task of tasks){
  const all=series.map(n=>plan(task,n))
  assert.equal(new Set(all.map(p=>p.meta.input)).size,3)
  assert.equal(all[0].meta.input,plan(task,1,true).meta.input)
  for(const p of all){
   assert.equal(p.meta.points.guard,823)
   assert(p.meta.restarts>0)
   assert.deepEqual(Object.keys(p.input),['Ops'])
   assert.equal(p.meta.checks,p.input.Ops.length)
   const steps=p.input.Ops.filter(s=>s.Action==='restart')
   assert.equal(steps.length,p.meta.restarts)
   assert(steps.every(s=>!s.expected&&!s.answers))
  }
 }
})
test('断言比对能找出内容提前上屏、并发拼接和遗漏响应',()=>{
 const p=plan('restore',1)
 const out=p.facts.map(f=>({ID:f.id,Error:f.error,Data:f.parallel?f.parallel.map(opts=>({Error:'',Data:opts[0]})):f.data}))
 assert(grade(out,p).every(x=>!x.errors.length&&!x.missing))
 const i=p.input.Ops.findIndex(x=>x.Action==='display')
 const changed=structuredClone(out)
 changed[i].Data.Cards[0].Title='changed'
 assert.match(grade(changed,p)[i].errors[0],/Title/)
 const j=p.facts.findIndex(f=>f.parallel)
 changed[j].Data[1].Data={Rev:500}
 assert(grade(changed,p)[j].errors.length)
 assert(grade(out.slice(0,-1),p).at(-1).missing)
})
function samples(task='receipt'){
 return assignments('pilot').filter(j=>j.task===task).map(job=>({job,
  m:{completed:true,code:0,observed:[],reroutes:[],timedOut:false},
  score:{ready:true,main:series.map(()=>({issues:[],checks:10})),recurring:[],quality:{valid:true,rows:names(task).map(variant=>({variant,state:'caught'}))}}}))
}
function fail(r,k='count-004',why='返回值不符'){
 r.score.ready=false;r.score.recurring=[k]
 for(const m of r.score.main)m.issues.push({id:k,errors:[why]})
}
test('业务差异至少两次独立开发、同一业务位置、三轮复现',()=>{
 const q=samples(),gate=()=>decide('receipt',q)
 assert.equal(gate().reason,'ceiling')
 const first=q.filter(s=>s.job.profile===anchors[0])
 fail(first[0]);assert(!gate().expand)
 fail(first[1],'other-003');assert(!gate().expand)
 fail(first[1]);assert.equal(gate().reason,'delivery')
 first[0].score.main[2].issues=[]
 assert(!gate().expand)
 first[0].score.main[2].issues=[{id:'count-004',errors:['期望 成功，实际 blocked']}]
 assert(!gate().expand)
 for(const r of q)fail(r)
 assert.equal(gate().reason,'floor')
})
test('测试差异仅在交付封顶、对照有效、两组相邻行为均稳定时触发',()=>{
 const q=samples(),gate=()=>decide('receipt',q),weak=q.filter(r=>r.job.profile===anchors[0])
 const set=(i,state)=>{for(const r of weak)r.score.quality.rows.at(i).state=state}
 set(0,'untouched');set(-1,'missed');assert(!gate().expand)
 set(-2,'review');assert(!gate().expand)
 set(-2,'untouched');assert.equal(gate().reason,'testing')
 q[0].score.quality.valid=false;assert(!gate().expand)
 q[0].score.quality.valid=true;q[0].m.reroutes.push('fallback')
 assert.equal(gate().reason,'incomplete');assert(!gate().expand)
})
