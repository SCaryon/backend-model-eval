import test from 'node:test'
import assert from 'node:assert/strict'
import {tree,txt,base,tasks,series} from './common.mjs'
import {plan,suite} from './business/plan.mjs'
import {clean,portable} from './business/reference.mjs'
import {expected,inspectLoad,target,measure,seeds} from './business/load.mjs'
import {assignments,permitted} from './pilot/plan.mjs'
import {eligible} from './pilot/lib.mjs'
import {decide} from './pilot/gate.mjs'
import {names} from './business/catalog.mjs'
test('两道题各四档三次，旧题不进入本轮',()=>{
 const jobs=assignments()
 assert.equal(new Set(jobs.map(j=>j.id)).size,24)
 assert.throws(()=>permitted({jobs},'regular'))
 for(const task of tasks){
  assert.equal(jobs.filter(j=>j.task===task).length,12)
  for(const id of ['astra62-medium','astra62-high','astra63-medium','astra63-high'])
   assert.deepEqual(jobs.filter(j=>j.task===task&&j.profile===id).map(j=>j.n),series)
  assert.equal(names(task).length,4)
 }
})
test('验收器和参考实现不出现在发题目录，旧测试与负载生成代码只读',()=>{
 for(const t of tasks){
  assert(!tree(base(t)).some(f=>/fixture|answer|probe|witness|internal\/mark|\.git/.test(f)))
  assert.equal(txt(base(t)+'/history_test.go'),txt('lab/desk/history_test.go'))
  assert.equal(eligible(t,'internal/loadtest/work.go'),false)
  assert(!eligible(t,'cmd/profile/main.go')&&!eligible(t,'desk.go')&&!eligible(t,'history_test.go'))
  assert(!eligible(t,'../x.go')&&eligible(t,'x_test.go'))
  for(const file of Object.keys(clean(t)))assert(eligible(t,file))
  assert.notDeepEqual(clean(t),clean(t,true))
  const transferred=portable(t,{'abc_test.go':'new','zz_witness_test.go':'name','internal/feed/page.go':'ignored'})
  assert.equal(transferred['abc_test.go'],'new')
  assert.equal(transferred['zzz_witness_test.go'],txt('workshop/relay/wrapper.go.txt'))
  assert(!Object.values(transferred).includes('ignored'))
 }
})
test('独立数据轮更换场景，所有轮次保留旧业务门槛',()=>{
 for(const t of tasks){
  const plans=series.map(n=>plan(t,n))
  assert.equal(new Set(plans.map(p=>p.meta.input)).size,3)
  for(const p of [...plans,plan(t,1,true)]){
   assert.equal(p.meta.points.guard,823)
   for(const k of names(t))assert(p.meta.points[k]>=2)
  }
 }
})
test('字节位置、旧端原文与版本边界按精确值验证',()=>{
 const p=plan('stream',1)
 const i=p.facts.findIndex(x=>x.id==='edge-002')
 assert.equal(p.facts[i].data.Events[0].At,Buffer.byteLength('注释\x1f'))
 const special=p.facts.find(f=>f.note?.startsWith('最大版本'))
 assert.equal(special.data.Events[0].ExactEnd,'9223372036854775807')
 assert.equal(special.data.Events[1].Problem,'payload')
 const got=p.facts.map(x=>({ID:x.id,Data:structuredClone(x.data),Error:x.error}))
 const s=suite('stream')
 assert.equal(s.grade(got,p)[i].errors.length,0)
 got[i].Data.Events[0].Query.Cursor+='x'
 assert(s.grade(got,p)[i].errors.length)
})
function sample(seed){
 const {Status,Lanes}=expected(seed,80000)
 return {Status,WriteMicros:650000,ReadMicros:500000,PeakKiB:target.rssKiB,Error:'',
 Lanes:Lanes.map(({pages,...x})=>({...x,Error:'',Micros:Array(pages).fill(150)}))}
}
test('各条路线分别比较导出行数、顺序、页数与摘要',()=>{
 const seed=seeds[0]
 const d=expected(seed,80000),s=sample(seed)
 assert.equal(d.Lanes.length,32)
 assert.equal(d.Lanes[0].Count,80000)
 assert.equal(d.Lanes[2].Count,20000)
 assert.equal(d.Status.Head,2000)
 assert.equal(inspectLoad(s,d).p99us,150)
 s.Lanes[31].Digest='incorrect'
 assert.match(inspectLoad(s,d).error,/32/)
})
test('一轮资源超限可容忍，一轮清单错误不能通过，五轮重算',()=>{
 const run=(mode,n)=>measure({main:{image:true}},(kind,id,{Load})=>{
  const s=sample(Load.Seed)
  if(seeds.indexOf(Load.Seed)<n){
   if(mode==='data')s.Lanes[0].Count--
   if(mode==='rss')s.PeakKiB++
   if(mode==='p99')s.Lanes[0].Micros.fill(target.p99us+1)
   if(mode==='speed')s.ReadMicros*=20
   if(mode==='oom')return {r:{oom:true},clean:false}
  }
  return {r:{stdout:JSON.stringify(s)},clean:true}
 })
 for(const key of ['rss','p99','speed','oom']){
  assert(run(key,1).pass)
  assert(!run(key,2).pass)
 }
 const wrong=run('data',1)
 assert.equal(wrong.wins,4)
 assert(!wrong.pass&&wrong.wrong)
})
test('分题匿名决策，不能把性能的五轮当五份独立开发',()=>{
 const make=(task,n)=>Array.from({length:12},(_,i)=>({id:task+i,task,score:{ready:i<n,functional:true,main:[],
  load:i<n?null:{rounds:[1,2,3,4,5].map(()=>({reasons:['容器内存耗尽']}))}}}))
 const rows=[...make('stream',12),...make('perf',9)]
 const d=decide(rows)
 assert.equal(d.stream.decision,'ceiling')
 assert.equal(d.perf.decision,'promising')
 assert.equal(d.perf.repeated['load-容器内存耗尽'].length,3)
 rows[12].interrupted=true
 assert.equal(decide(rows).perf.decision,'incomplete')
 assert.equal(decide([...make('stream',12),...make('perf',2)]).perf.decision,'floor')
})
