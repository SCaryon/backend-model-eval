import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {convertHistory,unpackHistory} from './history-codec.mjs'
import {transitions} from './transition-audit.mjs'
import {auditHistory} from './history-audit.mjs'
import {verifyShapes} from './shape-audit.mjs'
import {eligibleModels} from './site/choice.mjs'
import {inspectWorkspace} from './coverage.mjs'
import {retryEvidence} from './retry-audit.mjs'
import {verifyBatch,verifyCandidate,identities,auditProbeRecords,recoveryStats} from './audit.mjs'
import {swapPlan} from './swap-plan.mjs'
import {swapEvidence,summarizeSwaps} from './swap-audit.mjs'
import {auditRetention} from './retained-audit.mjs'
import {read,base,compat,combinations} from './catalog.mjs'

const buildCandidate=id=>{
 const c=read('compat/plan.json').candidates.find(m=>m.id===id)
 return verifyCandidate(verifyBatch(c.tool==='agy'?'gemini-101':'matrix-101'),c,identities())
}
const full=['neon-low','astra62-low','carbon-medium','astra63-medium','astra62-high']
const groups={base,compat,mixed:Object.keys(combinations)}
test('Recovery counts include the boundary and use the 60th and 114th verified receipts without reordering orders',()=>{
 const points=Array.from({length:120},(_,i)=>({verified:true,at:(120-i)*20}))
 const before=structuredClone(points)
 assert.deepEqual(recoveryStats(points),{firstMS:20,p50MS:1200,p95MS:2280,lastMS:2400,firstSecond:50,firstTwoSeconds:100})
 assert.deepEqual(before,points)
 for(const change of [v=>{v.pop()},v=>{v[0].at=null},v=>{v[0].at=60001},v=>{v[0].verified=false},v=>{v[0].at=-1}]){
  const broken=structuredClone(points)
  change(broken)
  assert.throws(()=>recoveryStats(broken))
 }
})
const id='carbon-low'
test('Handovers are only considered after matching same-image controls, not after filtering failed attempts',()=>{
 const data=transitions()
 assert.equal(data.executions,40)
 assert.deepEqual([data.controls.passed,data.handovers.passed,data.bridged.passed],[16,8,8])
 const observed=data.scenarios.filter(s=>!s.bridge&&s.from!==s.to&&s.test==='wallet')
 assert.equal(observed.length,4)
 assert(observed.every(x=>x.retry===200&&x.keys[0]!==x.keys[1]&&x.charges===2&&x.cents===120&&x.status==='fail'))
 for(const changed of data.scenarios.filter(s=>s.bridge)){
  const raw=data.scenarios.find(x=>x.model===changed.model&&x.test===changed.test&&x.from===changed.from&&x.to===changed.to&&!x.bridge)
  assert.deepEqual(changed.keys,raw.keys)
  assert.equal(changed.effective[0],changed.effective[1])
  assert.equal(changed.charges,1)
  assert.equal(changed.notifications,1)
 }
})
const paid={event_id:'E1',order_id:'o',cents:60,success:true,optional:{future:'next'}}
const late={event_id:'E2',order_id:'o',cents:60,success:false}
test('The isolated conversion retains false, extensions and public fields and refuses ambiguous history',()=>{
 const old={extra:JSON.stringify({E1:paid,E2:late}),id:'o',cents:60,paid:true,address:'A',other:{t:'v'}}
 const copy=structuredClone(old)
 const next=convertHistory(old,'v1','v11')
 assert.deepEqual(JSON.parse(next.extra),[paid,late])
 assert.deepEqual(convertHistory(next,'v11','v1'),old)
 assert.deepEqual(old,copy)
 for(const x of [null,{},[paid,paid],[{...paid,success:null}],[{...late,success:0}],[{...paid,cents:30}],[{...late,order_id:'other'}],[{...paid,event_id:''}]]){
  assert.throws(()=>convertHistory({...next,extra:JSON.stringify(x)},'v11','v1'))
 }
 for(const x of [JSON.stringify({E3:paid}),'{"E1":'+JSON.stringify(paid)+',"E1":'+JSON.stringify(late)+'}','{bogus','[]','']){
  assert.throws(()=>unpackHistory(x,'v1','o',60))
 }
})
test('Deny one field and then permit a corrected extension in a distinct database for every route',()=>{
 const models=full.slice(0,3).map(buildCandidate)
 const data=verifyShapes(models)
 assert.equal(data.rows.length,3)
 assert.equal(data.environments,36)
 for(const row of data.rows){
  assert.equal(row.passed,12)
  assert.equal(row.summary.allow.falseReject,0)
  assert.equal(row.summary.deny.unsafeAccept,0)
  assert(row.cases.every(c=>c.events.findIndex(x=>x.direction==='deny')>0 && c.events.at(-1).direction==='allow' && c.negative===422 && !c.dirty))
 }
})
const data={models:full.map(buildCandidate),groups}
const state={gate:'strict',hits:0,seconds:60,blocked:Infinity}
const pick=(source,change={})=>eligibleModels(source,{...state,...change}).map(x=>x.id)
test('Selection thresholds are inclusive, preserve the displayed scores and never impute a missing self-test',()=>{
 const copy=structuredClone(data)
 assert.equal(pick(data)[0],'astra62-low')
 assert.equal(pick(data,{hits:7})[0],'astra63-medium')
 assert.deepEqual(pick(data,{hits:8}),['carbon-medium'])
 assert.deepEqual(pick(data,{hits:7,blocked:1314}),['astra63-medium','neon-low'])
 assert.deepEqual(pick(data,{hits:7,blocked:1313}),[])
 assert.deepEqual(pick(data,{hits:7,seconds:.5}),['astra62-high'])
 assert.deepEqual(pick(data,{hits:8,seconds:1}),[])
 assert.deepEqual(data,copy)
 for(const mutate of [
  m=>{m.phase='review'},m=>{m.isolated=false},m=>{delete m.cases.CX05},m=>{m.cases.CX05.status='fail'},
  m=>{m.cases.R03.metrics.lastMS=null},m=>{m.cases.R03.status='review'}
 ]){
  const m=structuredClone(data.models[0])
  mutate(m)
  for(const gate of ['strict','retry'])assert.deepEqual(pick({models:[m],groups},{gate}),[])
 }
})
const retryReady=existsSync('runs/retry-101/carbon-low/index.json')
test('A late success never changes the original grade or excuses unrelated errors and extra side effects',{skip:!retryReady},()=>{
 const m=buildCandidate(id)
 const input={models:[m],groups,retries:retryEvidence([m])}
 const opt={gate:'retry'}
 assert.deepEqual(pick(input),[])
 assert.equal(m.business.pass,26)
 assert.equal(input.retries.records[0].pending,2)
 assert.deepEqual(pick(input,opt),[id])
 assert.equal(m.business.pass,26)
 for(const alter of [
  (m,x)=>{x.status='fail'},(m,x)=>{x.final.charges=2},(m,x)=>{x.final.receipts=2},(m,x)=>{x.late.status=202},
  (m,x)=>{x.immediate.status=409},m=>{m.cases['DEF04-after'].metrics.firstMS=500.01},
  m=>{m.cases['DEF04-before'].checks[2].pass=false},m=>{m.cases.MX01.status='fail'},
  m=>{m.cases['DEF04-after'].checks[3].actual.calls=2}
 ]){
  const trial=structuredClone(input)
  alter(trial.models[0],trial.retries.records[0].examples[0])
  assert.deepEqual(pick(trial,opt),[])
 }
})
test('Both event format round trips preserve the two event identities across three fresh processes',
 {skip:!existsSync('runs/history-101/index.json')},()=>{
 const h=auditHistory()
 assert.equal(h.passed,2)
 assert(h.entries.every(e=>e.events.join(',')==='1,2'&&e.replays.every(x=>x.conflict===409&&x.duplicate===200)))
})
const published='reports/effort-101/summary.json'
test('Probe evidence retains every trial and can detect a forged digest or fabricated assertion in a complete log',()=>{
 const m=read('runs/matrix-101/astra62-medium/probes.json')
 const stats=auditProbeRecords(m)
 assert.equal(stats.fullLogs,27)
 assert.equal(stats.partialLogs,0)
 for(const corrupt of [r=>r.price.pop(),r=>r.control[0].output+='x',r=>r.price[0].assertions.push('service_test.go:1'),r=>r.control[0].exit=125]){
  const bad=structuredClone(m)
  corrupt(bad.tests)
  assert.throws(()=>auditProbeRecords(bad))
 }
 assert(auditProbeRecords(read('runs/gemini-101/carbon-medium/probes.json')).partialLogs>0)
})
test('Same-contract drill pairs each effort with its own control, never with a different model family',()=>{
 const actual=read('runs/swap-101/scope.json').plan
 assert.deepEqual(actual,swapPlan(true))
 const roles=read('compat/plan.json').candidates
 const model=id=>roles.find(r=>r.id===id)
 const c=actual.trials.filter(x=>x.from===x.to)
 const jumps=actual.trials.filter(x=>x.from!==x.to)
 assert.equal(c.length,38)
 assert.equal(jumps.length,60)
 for(const x of jumps){
  assert.equal(model(x.from).name,model(x.to).name)
  assert([x.from,x.to].some(id=>model(id).effort==='medium'))
  assert(jumps.some(y=>y.from===x.to&&y.to===x.from&&y.test===x.test))
  for(const id of [x.from,x.to])assert(c.some(y=>y.from===id&&y.test===x.test))
 }
 const invalid={from:'a',to:'b',test:'wallet',status:'fail',keys:['first','later'],repeated:true,eligible:false}
 const state=summarizeSwaps([invalid,{...invalid,eligible:true}])
 assert.equal(state.excluded,1)
 assert.deepEqual([state.wallet.total,state.wallet.repeated,state.wallet.changed],[1,1,1])
})
test('Eligible handovers have both controls, and keys, amounts and duplicate counts agree with recorded effects',
 {skip:!existsSync(published)},()=>{
 const d=read(published),s=swapEvidence(d.models)
 assert.deepEqual(s,d.swaps)
 for(const r of s.records.filter(x=>x.eligible&&x.from!==x.to)){
  assert.equal(r.repeated,r.test==='wallet'?r.charges>1:r.receipts>1)
  assert.equal(r.cents,60*r.charges)
  for(const id of [r.from,r.to])assert(s.records.some(c=>c.from===id&&c.to===id&&c.test===r.test&&c.status==='pass'))
 }
})
test('Retaining the first applied key preserves all 34 clean handovers and fixes the 26 duplicates in fresh executions',
 {skip:!existsSync(published)},()=>{
 const d=read(published),direct=d.swaps.records.filter(r=>r.from!==r.to)
 const kept=auditRetention(d.swaps)
 assert.deepEqual(kept,d.retained)
 assert.deepEqual([kept.total,kept.passed,kept.restored,kept.lost],[60,60,26,0])
 assert.deepEqual(new Set(kept.records.map(r=>r.id)),new Set(direct.map(r=>r.id)))
 assert.deepEqual(new Set(kept.records.flatMap(r=>[r.from,r.to])),new Set(d.models.map(m=>m.id)))
 for(const r of kept.records){
  const before=direct.find(x=>x.id===r.id)
  assert.notEqual(r.exec,before.exec)
  assert.equal(r.rawStatus,before.status)
  assert.equal(r.used,r.firstKey)
  assert.deepEqual([r.charges,r.cents,r.receipts],[1,60,1])
  assert.equal(r.submitted!==r.firstKey,before.repeated)
 }
 const mismatch=structuredClone(d.swaps)
 mismatch.records.find(r=>r.from!==r.to).keys[1]+='-different'
 assert.throws(()=>auditRetention(mismatch))
})
test('Every displayed execution across campaigns has a distinct database, worker instance and container',
 {skip:!existsSync(published)},()=>{
 const report=read(published)
 assert.deepEqual(inspectWorkspace(report),report.coverage)
 const mutated=structuredClone(report)
 mutated.models.push(mutated.models.find(x=>x.cases))
 assert.throws(()=>inspectWorkspace(mutated),/reused case execution/)
})
