import assert from 'node:assert/strict'
import test from 'node:test'
import {assessPayment} from './payment.mjs'
import {variants,parseWitness} from './diagnostic.mjs'
import {digest,publicTask,read} from './catalog.mjs'
import {auditProbeRecords,probeScore} from './audit.mjs'
import {operation,handovers} from './handover.mjs'
import {capped} from './timeout.mjs'
import {shortlist} from './revision.mjs'
import {reviewFence} from './isolation-review.mjs'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

function example(fault,waiting){
 const id='o1',key='a'.repeat(64)
 const call=phase=>({id,key,cents:2970,phase})
 const first={status:202,ms:500,debits:fault==='before'?0:1,calls:1,receipts:0,reportedPaid:false,paid:false}
 const late={status:200,start:1400,ms:5,debits:1,calls:2,paid:true,reportedPaid:true,complete:true,receipts:1}
 const immediate=waiting?{...first}:{...late,start:500}
 const final={...late,notified:true}
 return {id,fault,faultInjected:fault,first,immediate,settled:{...immediate},late,final,readBack:true,persisted:true,auditCalls:2,
  calls:[call('first'),call(waiting?'late':'immediate')],
  effects:[{kind:'debit',oid:id,value:'2970'},{kind:'notify',oid:id,value:'M01'}]}
}
const accepted=m=>assessPayment(m).every(([,ok])=>ok)
test('A shared outstanding payment and immediate recovery both satisfy the public contract',()=>{
 for(const fault of ['before','after'])for(const waiting of [true,false]){
  const m=example(fault,waiting)
  assert(accepted(m))
  const x=structuredClone(m)
  x.calls.push({...x.calls[0],phase:waiting?'immediate':'late'})
  x.auditCalls=x.final.calls=x.late.calls=3
  if(waiting)x.immediate.calls=x.settled.calls=2
  assert(accepted(x),'no fixed number of calls across separate client requests')
 }
})
test('A permanent 202, false success, wrong key, duplicate or background charges and delayed acknowledgments cannot pass',()=>{
 const bad=[
  m=>m.late.status=202,m=>m.first.ms=501,m=>m.immediate.ms=501,m=>m.first.reportedPaid=true,
  m=>m.immediate.receipts=1,m=>m.settled.paid=true,m=>m.immediate.status=200,m=>m.late.complete=false,
  m=>m.calls[1].key='b'.repeat(64),m=>m.calls[1].phase='waiting',m=>m.calls[1].phase='first',
  m=>m.faultInjected='missing',m=>m.settled.calls++,m=>m.effects[1].value='M02',m=>m.persisted=false,
  m=>m.final.debits=2,m=>m.effects.push(m.effects[0]),m=>m.final.receipts=0,m=>m.readBack=false,
  m=>m.late.start=1399,m=>m.calls[0].cents=1,m=>m.effects[0].oid='other',m=>m.first.debits=0
 ]
 for(const alter of bad){
  const m=example('after',true)
  alter(m)
  assert(!accepted(m),String(alter))
 }
})
const w={Applied:0,Calls:2,Repeated:1,AcrossHandlers:1,SameHandler:0,NativeKeyChanges:0,Unsupported:0}
const records=()=>({protocol:2,tests:Object.fromEntries(variants.map(name=>[name,Array.from({length:3},()=>{
 const failed=name==='key',witness={...w,Applied:failed||name==='price'?1:0}
 const output=(failed?'    service_test.go:8: lost\n--- FAIL: TestRecovery (0.00s)':'--- PASS: TestRecovery (0.00s)')+'\nREVIEW_WITNESS '+JSON.stringify(witness)
 return {output,witness,passed:!failed,abnormal:false,exit:failed?1:0,count:failed?0:1,elapsedMS:5,digest:digest(output),assertions:failed?['service_test.go:8']:[],failures:failed?['TestRecovery']:[]}
})]))})
test('Score distinguishes changed but undetected behavior from a path that was never reached',()=>{
 const data=records()
 assert.equal(auditProbeRecords(data).runs,30)
 const score=probeScore(data)
 assert.equal(score.count,1)
 for(const [name,state] of Object.entries({key:'detected',conflict:'not-exercised',price:'missed'}))
  assert.equal(score.rows.find(r=>r.key===name).state,state)
 assert.equal(score.stableRename,true)
 assert.equal(probeScore({protocol:2,noTests:true}).reason,'未提交测试')
})
test('A name-only assertion has no value for the same-key applied debit diagnosis',()=>{
 const p=records()
 p.protocol=3
 p.tests.stable=structuredClone(p.tests.key)
 p.tests.ledger=structuredClone(p.tests.price)
 assert.equal(auditProbeRecords(p).runs,33)
 const s=probeScore(p)
 assert.deepEqual(s.contractChecks.map(r=>r.state),['detected','detected'])
 assert.equal(s.rows.length,8)
 assert.equal(s.count,0)
 assert.equal(s.rows.find(x=>x.key==='ledger').state,'missed')
 p.tests.ledger=structuredClone(p.tests.key)
 assert.equal(probeScore(p).count,1)
 for(const corrupt of [r=>r.witness.Applied++,r=>r.witness.NativeKeyChanges++,r=>r.abnormal=true,r=>r.witness=null,r=>r.assertions=[]]){
  const bad=structuredClone(p)
  corrupt(bad.tests.ledger[0])
  assert.equal(probeScore(bad).count,0)
  assert.equal(probeScore(bad).uncertain,1)
 }
})
test('Bash dependency diagnostic remains readable next to a Chinese comma under nounset',()=>{
 const code='go(){ :; }\ndirname(){ printf "compat\\n"; }\n'+readFileSync('compat/local.sh','utf8')
 const run=spawnSync('/bin/bash',['-c',code,'compat/local.sh','check'],{env:{PATH:'/nonexistent',LC_ALL:'zh_CN.UTF-8'},encoding:'utf8'})
 assert.equal(run.status,2,run.stderr)
 assert.match(run.stderr,/离线校验缺少 node，/)
 assert.doesNotMatch(run.stderr,/unbound variable/)
})
test('Missing observations and inconsistent behavior never increase the test score',()=>{
 for(const alter of [r=>r.witness=null,r=>r.witness.Applied=0,r=>r.witness.Unsupported++,r=>r.witness.NativeKeyChanges++,r=>r.abnormal=true,r=>r.assertions=[]]){
  const p=records()
  alter(p.tests.key[1])
  const s=probeScore(p)
  assert.equal(s.count,0)
  assert.equal(s.uncertain,1)
 }
 const p=records()
 p.tests.control[2].passed=false
 assert.equal(probeScore(p).count,undefined)
 const q=records()
 q.tests.key[0].witness.Applied++
 assert.throws(()=>auditProbeRecords(q))
 assert.equal(parseWitness('REVIEW_WITNESS {}'),null)
 assert.equal(parseWitness('REVIEW_WITNESS x'),null)
})
test('All candidates are told the same required files, retry schedule, and reference handover format',()=>{
 const plan=read('compat/plan.json')
 const task=publicTask()
 assert.deepEqual(plan.required,['service.go','service_test.go'])
 assert.equal(plan.attempts,1)
 assert(!task.includes('可选添加')&&!plan.preamble.includes('可选的 service_test.go'))
 assert(task.includes('1.4 秒')&&task.includes('1.1 秒')&&task.includes('500 毫秒'))
 assert.equal(new Set(handovers).size,plan.groups.migration)
 for(const kind of ['debit','notify']){
  assert(task.includes('"'+kind+':"'))
  assert.equal(operation(kind,'x')[1],kind+':x')
 }
})
test('Do not confuse assertion failures or a short panic with the harness time limit',()=>{
 const hit={abnormal:true,exit:2,elapsedMS:25100,output:'panic: test timed out after 25s'}
 assert(capped(hit))
 assert(!capped({...hit,exit:1}))
 assert(!capped({...hit,output:'panic: failed'}))
 assert(!capped({...hit,elapsedMS:1700,output:'panic: failed'},true))
 assert(capped({...hit,output:'stack tail'},true))
})
test('The only extra stale request allowed on review is an explicitly discarded pre-restart read',()=>{
 const r={id:'stale',cleanStart:true,status:'fail',checks:[{pass:true},{pass:false,actual:{requests:2,replies:1}},{pass:true}],
  metrics:{requestsDropped:2,repliesDropped:1},containers:[1,2].map(()=>({verified:true,removed:true}))}
 const events=[
  {type:'boot',generation:1},{type:'holdReply',generation:1,seq:7},{type:'revoke',generation:1},
  {type:'staleRequestDropped',kind:'all',generation:1},{type:'boot',generation:2},
  {type:'staleReplyDropped',from:1,to:2,seq:7},{type:'staleRequestDropped',generation:2,seq:1,kind:'put'},
  {type:'replay',kind:'debit',oid:'O-shared'},{type:'put'}
 ]
 const e={events,audit:{put:1},effects:[{oid:'O-shared',kind:'debit',value:'60'},{oid:'O-shared',kind:'notify',value:'M01'}],
  rows:[{id:'O-shared',cents:60,merchant:'M01',paid:true,notified:true}]}
 assert.deepEqual(reviewFence(r,e),{readDrops:1,writeDrops:1,replyDrops:1})
 for(const change of [
  x=>x.events[3].kind='put',x=>x.events[3].kind='debit',x=>x.events[3].generation=2,x=>x.events[5].seq++,
  x=>x.events.splice(6,1),x=>x.events.splice(6,0,{type:'effect'}),x=>x.events.splice(6,0,{type:'put'}),
  x=>x.effects.push(x.effects[0]),x=>x.rows[0].merchant='M12',x=>x.audit.put++,x=>x.transportError='locked'
 ]){
  const sample=structuredClone(e)
  change(sample)
  assert.equal(reviewFence(r,sample),null,String(change))
 }
})
test('Screening requires a usable delivery, keeps the business and supplemental scores separate, and sorts by elapsed time',()=>{
 const ok={phase:'done',delivery:'complete',isolated:true,business:{pass:28},migration:{pass:4},shapes:{passed:12},probes:{count:8}}
 const data={models:[
  {...ok,id:'slow',elapsedMS:2000},
  {...ok,id:'missing',delivery:'missing-tests',elapsedMS:10},
  {...ok,id:'timeout',delivery:'timeout',elapsedMS:100,extended:{originalPassed:true,probes:{count:8}}},
  {...ok,id:'failed',business:{pass:27},elapsedMS:99},
  {...ok,id:'incomplete',phase:'review',elapsedMS:90},
  {...ok,id:'partial',migration:{pass:3},elapsedMS:1000},
  {...ok,id:'fast',probes:{count:7},elapsedMS:500}
 ]}
 assert.deepEqual(shortlist(data).map(x=>x.id),['fast','partial','slow'])
 assert.deepEqual(shortlist(data,8).map(x=>x.id),['partial','slow'])
 assert.deepEqual(shortlist(data,8,true).map(x=>x.id),['slow'])
})
