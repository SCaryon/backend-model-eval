import test from 'node:test'
import assert from 'node:assert/strict'
import {checkPrior,verifyRound,verifyScore} from './results.mjs'
import {base,read,tree,anchors,series} from './common.mjs'
import {plan as desk} from './business/scenarios.mjs'
import {groups} from './business/tape.mjs'
import {grade} from './business/grade.mjs'
import {old,inspect} from './business/tests.mjs'
import {instrument,cases,reference} from './business/reference.mjs'
import {Room,photo,batch,zone,query,Receiver,remove} from './business/oracle.mjs'
import {validate,assignments} from './pilot/plan.mjs'
import {eligible} from './pilot/lib.mjs'
import {summary} from './pilot/evaluate.mjs'
import {testVerdict} from '../repair/judge/tests.mjs'

const cfg=validate()
const prior=checkPrior()

test('旧版本冻结 24 份不同提交，扩展和校准分离',()=>{
 const {old,x,calibration}=prior
 assert.equal(x.rows.length,24)
 assert.equal(new Set(x.rows.map(r=>r.id)).size,24)
 assert.equal(calibration.boxes,48)
 assert.equal(x.boxes,96)
 assert.equal(calibration.rows.filter(r=>r.score.ready).length,2)
 assert.equal(old.rows.length,24)
 for(const [i,r] of x.rows.entries()){
  assert.equal('x-'+old.rows[i].job.id,r.id)
  assert.equal(old.rows[i].score.ready,true)
 }
})
test('复测指标按题报告，读取与状态检查点分开',()=>{
 const rounds=t=>prior.x.rows.filter(r=>r.task===t).flatMap(r=>r.score.main)
 assert.equal(rounds('folio').reduce((a,r)=>a+r.observations,0),5016)
 assert.equal(rounds('stream').reduce((a,r)=>a+r.observations,0),9036)
})
test('每档三份独立工作，模型与工具版本一致',()=>{
 assert.equal(assignments().length,12)
 for(const a of anchors)assert.deepEqual(cfg.jobs.filter(x=>x.profile===a).map(x=>x.n),series)
 assert.equal(cfg.attemptsPerJob,1)
 assert.deepEqual(cfg.cli,read('runs/repair-140/inputs.json').cli)
 assert.deepEqual(cfg.size,{files:32,lines:3260,sourceFiles:31,sourceLines:3054,tests:206})
})
test('可编辑目录和隐藏工程相互隔离',()=>{
 for(const k of ['desk.go','history_test.go','../secret.go','internal/contract/types.go','cmd/courier/main.go','internal/foo_test.go','internal/mark/marker.go']){
  assert(!eligible('desk',k))
 }
 assert(eligible('desk','internal/book/accept.go')&&eligible('desk','case_test.go'))
 assert(!tree(base('desk')).some(s=>s.includes('marker')||s.includes('fixture')))
 const overlay=instrument({'x_test.go':'package desk_test','internal/book/accept.go':'untrusted','zz_witness_test.go':'package desk_test'})
 assert.equal(overlay['internal/book/accept.go'],reference()['internal/book/accept.go'])
 assert(overlay['zzz_witness_test.go'].includes('TestMain'))
 assert.equal(old.length,7)
})
test('对照中只恢复单个问题，重复命中对应分组',()=>{
 assert.equal(prior.d.rows[0].score.quality.detected,6)
 for(const key of cases.slice(1)){
  const r=prior.d.rows.find(r=>r.id==='dcheck-'+key)
  assert(r.score.recurring.some(k=>k.startsWith(key+'-')))
 }
 assert.equal(prior.d.boxes,61)
})
test('拒绝的单不留下记录，同票可重试，删除应保留代数',()=>{
 const room=new Room('a')
 const bad=batch('a',1,[photo('x',5),remove('x',4)])
 assert.equal(room.post(bad),'stale')
 assert.equal(room.rev,0)
 assert.equal(room.post(batch('a',1,[remove('x',7)])).Rev,1)
 assert.equal(room.trim(1),null)
 assert.equal(room.post(batch('a',2,[photo('x',6)])),'stale')
 assert.equal(room.post(bad),'reused')
})
test('多次出入按最后离开时的标记，移出后的新编辑不改写它',()=>{
 const r=new Room('a'),v=zone('a','A')
 r.post(batch('a',1,[photo('x',1,'A')]))
 r.post(batch('a',2,[photo('x',2,'B'),photo('x',3,'A'),photo('x',4,'B'),remove('x',5)]))
 const out=r.page(query(v,1))
 assert.equal(out.Rows.length,1)
 assert.deepEqual(out.Rows[0].At,{Rev:2,Pos:3})
 assert.equal(out.Rows[0].Card.Gen,4)
})
test('两页抵达前保持原展板，完成后重复末页无副作用',()=>{
 const r=new Room('a'),v=zone('a')
 r.post(batch('a',1,[photo('x',1),photo('y',1)]))
 const first=r.page(query(v,0,0,1))
 const last=r.page(query(v,0,0,1,first.Next),{offset:1})
 const receipt=new Receiver(v)
 assert.equal(receipt.take(last),'order')
 receipt.take(first)
 assert.equal(receipt.display().Cards.length,0)
 receipt.take(last);receipt.take(last)
 assert.deepEqual(receipt.display(),r.preview(v))
})
test('每轮重算输入和期望值，不向候选程序下发答案',()=>{
 for(const n of series){
  const p=desk(n,false)
  assert.deepEqual(cfg.plans[n-1].meta,p.meta)
  assert.deepEqual(Object.keys(p.input),['Ops'])
  assert.deepEqual(Object.keys(p.meta.groups),Object.keys(groups))
  assert.equal(p.meta.maxEdits,4096);assert.equal(p.meta.maxKeys,512)
  assert.equal(p.meta.observations,1133)
  if(n===1)assert.equal(p.meta.input,desk(1,true).meta.input)
 }
})
test('接受并发读取的任一完整版本，拒绝拼接与缺测',()=>{
 const p=desk(1),i=p.facts.findIndex(f=>f.parallel)
 const data=p.facts.map(f=>({ID:f.id,Error:f.error,Data:f.parallel?f.parallel.map(x=>({Data:x.at(-1),Error:''})):f.data}))
 assert(grade(data,p).every(c=>!c.errors.length&&!c.missing))
 data[i].Data[1].Data={...data[i].Data[1].Data,Cards:[]}
 assert(grade(data,p)[i].errors.length>0)
 assert(grade(data.slice(1),p)[0].missing)
})
test('同一断言需三次命中并排除超时与对照异常',()=>{
 const files={'x_test.go':'package desk_test\nfunc TestRepro(){}\n t.Fatal(err)'}
 const raw=(status,hits=0)=>({clean:!status,r:{exit:status,stderr:'',stdout:'=== RUN   TestRepro\n'+
  (status?'    x_test.go:3: failed\n--- FAIL':'--- PASS')+': TestRepro (0.00s)\nOBSERVED_VARIANT batch '+hits+'\n'}})
 const ctrl=series.map(()=>inspect('batch',raw(0),files))
 const bad=series.map(()=>inspect('batch',raw(1,1),files))
 assert.equal(testVerdict(ctrl,bad).state,'caught')
 assert.equal(testVerdict(ctrl,ctrl).state,'untouched')
 assert.equal(testVerdict(ctrl,bad.map(r=>({...r,fail:false,ok:false}))).state,'review')
 assert.equal(testVerdict(bad,ctrl).state,'control')
})
test('摘要不能以成功标记覆盖原始不符或篡改检出数',()=>{
 const broken=structuredClone(prior.d.rows.at(-1).score.main[0])
 broken.pass=true
 assert.throws(()=>verifyRound(broken))
 const good=structuredClone(prior.d.rows[0])
 good.score.quality.detected--
 assert.throws(()=>verifyScore(good.score,good.runs))
})
test('试跑始终止于四档，异常和不可复现的差异另标',()=>{
 const item=(ready,repeated=false)=>({job:{id:'sample'},m:{submitted:true,code:0,reroutes:[],observed:[],completed:true},score:{ready,recurring:repeated?['batch-016']:[]}})
 for(const [signal,rows] of [['ceiling',[item(true)]],['floor',[item(false,true)]],['mixed',[item(true),item(false,true)]],['review',[item(true),item(false)]]]){
  assert.equal(summary(rows).signal,signal);assert.equal(summary(rows).expand,false)
 }
 const r=item(true);r.m.timedOut=true
 assert.equal(summary([r]).signal,'incomplete')
})
