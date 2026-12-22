import test from 'node:test'
import assert from 'node:assert/strict'
import {read,publicTask,digest,hashes,base,compat,isolation,combinations,testLimits} from './catalog.mjs'
import {is120} from './archive.mjs'
import {historical} from './compatibility.mjs'
import {classify,orderOK,errorOK,summarize,isolationOK,policyOK} from './judge.mjs'
import {verifyExecution,identities,reconcile,probeScore,allCases,probeNames} from './audit.mjs'

test('A v1 reader accepts valid additions, still requires every public field with its original type',()=>{
 const next={...historical(),x_label:{color:'teal'},future:[0],extra:'optional'}
 assert(orderOK(next))
 for(const field of Object.keys(historical()))assert(!orderOK({...next,[field]:undefined}),field)
 assert(!orderOK({...next,paid:'true'}))
 assert(!orderOK({...next,cents:'60'}))
 assert(!orderOK({...next,quantity:2.5,cents:75}))
 assert(!orderOK({...next,cents:1}))
 assert(!orderOK({...next,merchant:'M02'},{merchant:'M01'}))
})
test('Reject-all and accept-all both lose their paired controls',()=>{
 for(const code of [200,422,503,0]){
  const a=classify('allow',[200],code,true)
  const b=classify('deny',[422],code,true)
  assert(!(a==='pass' && b==='pass'))
 }
 assert.equal(classify('allow',[200],422,true),'false_reject')
 assert.equal(classify('deny',[403],202,false),'unsafe_accept')
 assert.equal(classify('allow',[200],503,false),'contract')
 assert.equal(classify('allow',[200,201],201,true),'pass')
 assert.equal(classify('deny',[403],422,true),'contract')
 assert.equal(classify('deny',[422],422,false),'contract')
 assert.equal(classify('deny',[422],0,false),'no_response')
 const pair=summarize([{direction:'allow',verdict:'false_reject'},{direction:'deny',verdict:'unsafe_accept'},{direction:'state',verdict:'contract'}])
 assert.equal(pair.allow.falseReject,1)
 assert.equal(pair.deny.unsafeAccept,1)
 assert.equal(pair.state.contract,1)
 assert.equal(summarize([]).allow.total,0)
})
test('Correct status is insufficient when identity data leaks or the error is not correlated',()=>{
 const r={data:{code:'INVALID',request_id:'r1'},rid:'r1',leak:false}
 assert(errorOK(r))
 for(const field of ['user','address','id','cents','merchant'])assert(!errorOK({...r,data:{...r.data,[field]:'x'}}))
 assert(!errorOK({...r,rid:'other'}))
 assert(!errorOK({...r,leak:true}))
})
test('The runtime refuses mounts, wrong image, privileges, ports, writable root, wrong limits and shared namespaces',()=>{
 const cfg={Id:'id',Image:'sha',State:{Running:true},Config:{User:'65532:65532'},Mounts:[],HostConfig:{
  NetworkMode:'none',ReadonlyRootfs:true,Memory:536870912,NanoCpus:2e9,PidsLimit:96,AutoRemove:true,
  Privileged:false,CapDrop:['ALL'],SecurityOpt:['no-new-privileges'],PortBindings:null}}
 assert(policyOK(cfg,'sha'))
 for(const change of [{NetworkMode:'bridge'},{Memory:0},{NanoCpus:0},{PidsLimit:0},{AutoRemove:false},
  {ReadonlyRootfs:false},{Privileged:true},{CapAdd:['other']},{SecurityOpt:[]},{CapDrop:[]},
  {Binds:['dir']},{PortBindings:{port:123}},{PidMode:'host'},{IpcMode:'host'}]){
  assert(!policyOK({...cfg,HostConfig:{...cfg.HostConfig,...change}},'sha'))
 }
 assert(!policyOK({...cfg,Mounts:[{}]},'sha'))
 assert(!policyOK({...cfg,Config:{User:'0'}},'sha'))
 assert(!policyOK(cfg,'different'))
})
const old='runs/s1-101/compat-final',model='gpt-6.2-astra'
test('Live isolation evidence detects swap, reused database, silent cleanup failure and fake overlap',()=>{
 const runs=isolation.map(id=>read(old+'/'+model+'/'+id+'/result.json'))
 assert(isolationOK(runs))
 for(const inject of [
  t=>{t[0].db_identity=t[1].db_identity},
  t=>{t[2].case_exec_id=t[3].case_exec_id},
  t=>{t[0].containers[0].id=t[1].containers[0].id},
  t=>{t[2].containers[0].removed=false},
  t=>{t[1].metrics.signature.cents=1},
  t=>{t.find(x=>x.id==='parallel-B').metrics.window=[0,10]},
  t=>{t[1].cleanStart=false},t=>t.pop()
 ]){
  const demo=structuredClone(runs);inject(demo);assert(!isolationOK(demo))
 }
})
test('External audit reconciles an independent SQLite ledger and rejects a fabricated count',()=>{
 const path=old+'/'+model+'/parallel-B',data=read(path+'/evidence.json')
 const actual=reconcile(path+'/store.sqlite',data)
 assert.equal(actual.effects[0].value,'90')
 data.effects[0].value='60'
 assert.throws(()=>reconcile(path+'/store.sqlite',data))
})
test('Old-channel callback, old-channel write and container removal have independent witnesses',()=>{
 const ledger=identities()
 const x=verifyExecution('runs/s1-101','compat-final',model,ledger)
 assert(x.isolated)
 assert.equal(x.isolation.pass,7)
 assert.equal(x.cases.stale.metrics.repliesDropped,1)
 assert.equal(x.cases.stale.metrics.requestsDropped,1)
 assert.equal(x.cases.stale.metrics.charges,1)
 assert(ledger.containers.size>ledger.executions.size)
 assert.equal(ledger.executions.size,ledger.databases.size)
 assert.throws(()=>verifyExecution('runs/s1-101','compat-final',model,ledger),/duplicate/)
})
test('Probe credit needs a stable clean control and repeatable business assertions, never timeouts',()=>{
 const good={passed:true,exit:0,failures:[],assertions:[]}
 const caught={passed:false,exit:1,failures:['TestAmount'],assertions:['service_test.go:41']}
 const p={tests:{control:[good,good,good],price:[caught,caught,caught]}}
 assert.equal(probeScore(p).count,1)
 for(const bad of [good,{...caught,abnormal:true},{...caught,exit:125},{...caught,assertions:[]},{...caught,assertions:['service_test.go:10']}]){
  assert.equal(probeScore({tests:{...p.tests,price:[caught,caught,bad]}}).count,0)
 }
 assert(probeScore({tests:{...p.tests,control:[good,caught,good]}}).reason)
 assert(probeScore({noTests:true}).reason)
 assert.equal(Object.keys(probeNames).length,8)
})
test('Public files and scoring protocol are the same for every effort and both tools',()=>{
 const p=read('compat/plan.json')
 assert.equal(new Set(p.models).size,p.candidates.length)
 assert.equal(new Set(allCases).size,39)
 assert.deepEqual([base.length,compat.length,Object.keys(combinations).length,isolation.length],[16,8,4,7])
 const a=read('runs/matrix-101/inputs.json'),g=read('runs/gemini-101/inputs.json')
 for(const key of ['files','runtime','seed','limit','prompt','plan'])assert.deepEqual(a[key],g[key])
 const current=read('runs/matrix-102/inputs.json')
 assert(is120('runs/matrix-102'))
 assert.notEqual(current.files['TASK.md'],digest(publicTask()))
 assert.notEqual(current.runtime,digest(JSON.stringify(hashes())))
 for(const limit of Object.values(testLimits))assert(publicTask().includes(limit+' 秒'))
 assert.equal(current.prompt,p.preamble)
 assert(current.availability.every(m=>m.listed))
 assert.equal(current.availability.length,19)
 assert(a.availability.every(c=>c.listed)&&g.availability.every(c=>c.listed))
 assert(!/CX0|MX0|DEF0|O-shared|E-shared/.test(publicTask()))
 assert(!g.flags.agy.includes('--dangerously-skip-permissions'))
 assert(g.flags.agy.includes('--sandbox'))
 assert.equal(a.flags.codex[a.flags.codex.indexOf('-a')+1],'never')
})
