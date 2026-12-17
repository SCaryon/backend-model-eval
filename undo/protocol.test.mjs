import test from 'node:test'
import assert from 'node:assert/strict'
import {tasks,regular,base,tree,txt,root,read,series} from './common.mjs'
import {names,cause,secondary} from './business/catalog.mjs'
import {assignments,permitted,validate} from './pilot/plan.mjs'
import {plan,suite} from './business/plan.mjs'
import {eligible} from './pilot/lib.mjs'
import {clean,portable,alternative} from './business/reference.mjs'
import {decide,firstFailures} from './pilot/gate.mjs'
import {grade} from '../workshop/business/grade.mjs'
import {testVerdict} from '../repair/judge/tests.mjs'
import {inspect} from '../lab/business/tests.mjs'
import {fixture} from './business/reference.mjs'
const cfg=validate()
const controls=read(root+'/controls.json')
const score=k=>controls.rows.find(v=>v.id==='ref-undo-'+k).score

test('两张常规工单、匿名校准和可执行预算各自独立',()=>{
 const main=assignments(),jobs=permitted(cfg,'pilot')
 assert.deepEqual(regular,['restore','receipt'])
 assert.deepEqual(jobs,assignments('pilot'))
 assert.equal(main.length,24)
 assert.equal(jobs.length,12)
 assert.throws(()=>permitted(cfg,'regular'))
 assert.throws(()=>base('migrate'))
 for(const p of cfg.profiles){
  for(const t of tasks){
   const active=t==='undo'?jobs:main
   assert.deepEqual(active.filter(j=>j.task===t&&j.profile===p.id).map(j=>j.n),series)
  }
 }
 assert.equal(new Set([...main,...jobs].map(x=>x.id)).size,36)
})
test('通过原版题面的正式题单保留四项检出和原有的业务验收',()=>{
 for(const t of tasks){
  assert.deepEqual(names(t),[...cause[t],...secondary(t)])
  assert.equal(cause[t].length,1)
  assert.equal(names(t).length,4)
  const s=suite(t)
  const p=s.plan(1,false)
  assert.equal(p.meta.points.guard,823)
  assert.deepEqual(p.meta,cfg.plans[t][0].meta)
  assert(!tree(base(t)).some(k=>/fixture|answer|internal\/mark|probe|witness|\.git/.test(k)))
  assert.equal(txt(base(t)+'/history_test.go'),txt('lab/desk/history_test.go'))
  assert(!eligible(t,'desk.go')&&!eligible(t,'history_test.go')&&!eligible(t,'internal/contract/types.go'))
  assert(eligible(t,'artist_test.go')&&!eligible(t,'../artist_test.go'))
  const got=portable(t,{'artist_test.go':'package desk_test','zz_witness_test.go':'package desk_test','internal/book/accept.go':'ignore'})
  assert.equal(got['zzz_witness_test.go'],txt('workshop/relay/wrapper.go.txt'))
  assert.notEqual(got['internal/book/accept.go'],'ignore')
  assert.equal(got['artist_test.go'],'package desk_test')
  if(t!=='undo')assert.deepEqual(p.meta,read('runs/workshop-160/inputs.json').plans[t][0].meta)
 }
})
test('中断恢复和重放回执移植只调度正常对照与四个保留副本',()=>{
 for(const t of regular){
  const calls=[]
  const box=(type,key,{Variant})=>{
   calls.push([type,key,Variant])
   const stdout='=== RUN   TestTrial\n--- PASS: TestTrial (0s)\nOBSERVED_VARIANT '+Variant+' 0\n'
   return {r:{exit:0,stdout,stderr:''},clean:true}
  }
  const quality=suite(t).transfer({probe:{image:true}},box,fixture(t))
  assert.equal(quality.runs,15)
  assert.deepEqual(calls,['control',...names(t)].flatMap(k=>series.map(n=>['probe','probe-'+k+'-'+n,k])))
  assert(quality.valid&&quality.detected===0&&quality.rows.every(v=>v.state==='untouched'))
 }
})
test('两次实际交班前后，内容、标记、冲突和票号的手工预期',()=>{
 for(const n of series){
  const p=plan('undo',n)
  assert.equal(p.meta.checks,1042)
  const facts=p.facts.filter(f=>f.group==='chain')
  const rows=facts.find(f=>f.data?.Rows)?.data.Rows
  assert.deepEqual(rows.map(r=>[r.At.Rev,r.At.Pos,r.Erase,r.Card.Key,r.Card.Gen,r.Card.Title]),[[4,1,false,'松',3,'晨'],[4,2,true,'兰',2,'']])
  assert.equal(facts.filter(f=>f.data?.Fresh).length,2)
  assert.deepEqual(facts.filter(f=>f.data?.Added!==undefined).slice(-2).map(f=>[f.data.Rev,f.data.Live]),[[4,2],[2,2]])
  assert.equal(facts.find(f=>f.data?.Head===5).data.Live,3)
  const branch=p.facts.filter(f=>f.group==='partial')
  assert.equal(branch[4].error,'stale')
  assert.equal(branch[5].data.Head,3)
  assert.equal(branch.at(-1).data.Receipts,4)
 }
 assert.notDeepEqual(clean('undo'),alternative())
 assert.equal(controls.boxes,50)
 assert.equal(score('clean').quality.detected,4)
 for(const k of ['clean','alternative','control'])assert(score(k).ready)
 for(const k of names('undo')){
  assert(!score(k).ready)
  assert(firstFailures(score(k),plan('undo',1)).some(id=>id.startsWith(k+'-')))
 }
})
test('模型、检出分、后续连带错误不参与难度门槛',()=>{
 const yes=score('clean'),no=score('partial')
 const sample=n=>Array.from({length:12},(_,i)=>({id:'c'+i,score:i<n?yes:no}))
 for(const [n,decision] of [[0,'floor'],[2,'floor'],[3,'promising'],[9,'promising'],[10,'ceiling'],[12,'ceiling']]){
  assert.equal(decide(sample(n)).decision,decision)
 }
 const rows=sample(9)
 rows[10].score=score('trim')
 rows[11].score=score('replay')
 assert.equal(decide(rows).decision,'inconclusive')
 rows[8].interrupted=true
 assert.equal(decide(rows).decision,'incomplete')
 assert.throws(()=>decide(rows.slice(1)))
 assert.deepEqual(firstFailures({main:[{issues:[{id:'partial-006'},{id:'partial-007'}]},{issues:[{id:'partial-007'}]},{issues:[{id:'partial-007'}]}]},plan('undo',1)),[])
})
test('子测试顺序可变，正常对照异常时不计检出',()=>{
 const files={'sample_test.go':'package desk_test\n t.Fatal("x")\n'}
 const result=(rev,fail)=>{
  const kids=['A','B']
  if(rev)kids.reverse()
  const body=kids.map(sub=>'=== RUN   TestX/'+sub+'\n'+(sub==='A'&&fail?'    sample_test.go:2: x\n    --- FAIL: TestX/A (0.01s)\n':'    --- PASS: TestX/'+sub+' (0.00s)\n')).join('')
  const stdout='=== RUN   TestX\n'+body+'--- '+(fail?'FAIL':'PASS')+': TestX (0s)\nOBSERVED_VARIANT '+(fail?'whole 1':'control 0')+'\n'
  const r={stdout,stderr:'',exit:Number(fail)}
  return inspect(fail?'whole':'control',{r,clean:!fail},files)
 }
 const ctrl=series.map(i=>result(i%2,false)),fault=series.map(i=>result(i%2,true))
 assert.equal(testVerdict(ctrl,fault).state,'caught')
 assert.equal(testVerdict([{ok:false},...ctrl.slice(1)],fault).state,'control')
 const whole=plan('undo',1)
 const out=whole.facts.map(f=>({ID:f.id,Error:f.error,Data:f.data}))
 const first=whole.facts.findIndex(f=>f.id==='whole-005')
 out[first]={...out[first],Data:{...out[first].Data,Live:0}}
 assert.match(grade(out,whole)[first].errors[0],/Live/)
})
