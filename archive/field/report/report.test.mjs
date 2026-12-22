import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import {configFile,dataDir} from '../plan.mjs'
import {gateFile} from '../audit.mjs'
import {read,hash,sha} from '../lib.mjs'
import {loads} from '../judge/relay.mjs'
import {loadData} from '../judge/run.mjs'
import {churn,median,quantiles,dataset,tally,workReview} from './data.mjs'
import {diagnosticProfiles,sampleResults} from './diagnostic.mjs'
import {destination,variants} from '../diagnostic/spec.mjs'
import {runOne} from '../diagnostic/run.mjs'
import {verifySummary} from '../check-diagnostic.mjs'
import {timeline} from './web.mjs'
import {contrasts,exportTables} from './tables.mjs'
import {generate} from './generate.mjs'

test('line counts separate implementation and tests with a deterministic minimal line diff',()=>{
 assert.deepEqual(churn('a\nb\nc\n','a\nc\nd\n'),{add:1,remove:1,net:0})
 assert.deepEqual(churn('','a\n\nb\n'),{add:3,remove:0,net:3})
 assert.deepEqual(churn('x\nx\n','x\n'),{add:0,remove:1,net:-1})
 assert.deepEqual(churn('',''),{add:0,remove:0,net:0})
})
test('the frozen summary may omit only an undefined reason, and must reproduce identical bytes',()=>{
 const data={rows:[{id:'a',reason:undefined,runs:15},{id:'b',reason:'no-tests',runs:0}],controls:[{reason:undefined,detected:4}]}
 const bytes=Buffer.from(JSON.stringify(data,null,2)+'\n')
 assert.deepEqual(verifySummary(bytes,data),JSON.parse(bytes))
 assert.throws(()=>verifySummary(bytes,{...data,controls:[{detected:3}]}))
 assert.throws(()=>verifySummary(bytes,{...data,extra:undefined}))
 assert.throws(()=>verifySummary(bytes,{...data,rows:[data.rows[0],{id:'b',runs:0}]}))
 assert.throws(()=>verifySummary(Buffer.from(JSON.stringify(data)),data))
})
test('no eligible measurements never become a zero-millisecond performance winner',()=>{
 assert.equal(median([]),null)
 assert.equal(median([null,undefined,NaN]),null)
 assert.equal(median([9,3,1,4]),3.5)
 assert.deepEqual(quantiles([3,2,5,6,null]),{min:2,max:6,median:4,n:4})
 const x=tally([{seconds:5,L0:null,submitted:false,accepted:false,complete:false}])
 assert.equal(x.dualP95,null)
 assert.equal(x.L0Fail,0)
 assert.equal(x.L0Unknown,1)
})
test('a duplicate callback does not inflate the display of unique healthy deliveries',()=>{
 const d=loadData('runs/field-controls/relay-reference','relay')
 const t=JSON.parse(d.rounds[0].stdout).Traces[2]
 const plan=loads()[2]
 const a=timeline(plan,t)
 assert.equal(a.a.length,94)
 assert.equal(a.b.length,64)
 const sample=t.Calls.find(c=>!plan.Down[c.Job.Merchant]&&c.Status===204)
 t.Calls.push(structuredClone(sample))
 const b=timeline(plan,t)
 assert.deepEqual(a.a,b.a)
 assert.equal(b.calls.length,a.calls.length+1)
})
const pilot=fs.existsSync(gateFile)&&fs.existsSync('runs/field-130/evaluations/neon-low-works-1/main.json.gz')
const full=fs.existsSync('reports/field-130/summary.json')
test('historical responses and seeded regressions are separate from field results',()=>{
 const x=workReview([])
 assert.equal(x.groups.reduce((n,g)=>n+g.checks,0),217)
 assert(x.groups.every(g=>g.observed===0&&g.matches===0&&g.failures.reference===0))
 assert.equal(x.groups.find(g=>g.name==='旧接口').failures.legacy,0)
 assert.equal(x.groups.find(g=>g.name==='缓存切换').failures.cache,10)
 assert.deepEqual(x.example.expected,['w004','w012','w013','w016'])
 assert.deepEqual(x.example.removed,['w007','w008'])
 assert.deepEqual(x.example.wrongKind,['w005'])
})
const reviewID='neon-low-relay-2'
test('inconsistent results for a witnessed early retry remain review-only',{skip:!fs.existsSync(destination(reviewID)+'/cancel-3.json.gz')},()=>{
 const summary=runOne(reviewID,read(configFile))
 const retry=summary.rows.find(x=>x.variant==='retry')
 assert.equal(retry.state,'review')
 assert.deepEqual(retry.applied,[1,1,3])
 assert.deepEqual(sampleResults(reviewID,'relay',retry,read(destination(reviewID)+'/build.json.gz')),['通过','通过','失败'])
})
test('every published number can be reconstructed from original results and linked to a submission',{skip:!pilot},()=>{
 const d=dataset(full?'all':'pilot')
 const expected=full?114:24
 assert.equal(d.total.n,expected)
 assert.equal(d.matrix.length,expected/6)
 assert.equal(d.meta.config,hash(configFile))
 const table=exportTables(d)
 assert.equal(table['attempts.csv'].trimEnd().split('\r\n').length,expected+1)
 assert.equal(table['comparison.csv'].trimEnd().split('\r\n').length,d.matrix.length+1)
 assert.equal(table['performance.csv'].trimEnd().split('\r\n').length,1+d.rows.reduce((n,r)=>n+(r.reps??[]).reduce((m,z)=>m+(z.failure?1:z.cases.length),0),0))
 if(full){
  assert.equal(contrasts(d).length,15)
  assert(contrasts(d).every(q=>Number.isFinite(q.outputChange)))
  for(const p of diagnosticProfiles(d))for(const t of ['works','relay']){
   assert(p[t].all<=p[t].valid&&p[t].valid<=3)
   const rows=d.rows.filter(r=>r.profile===p.profile.id&&r.task===t)
   assert.equal(p[t].all,rows.filter(r=>r.diagnostic.rows.every(e=>e.state==='caught')).length)
  }
  for(const b of d.byFamily)assert.equal(b.byTask.works.n+b.byTask.relay.n,18)
  assert.equal(d.independent.modelReported,d.rows.filter(r=>r.observed.includes(r.model)).length)
  assert.equal(d.independent.calls,d.independent.jobs+d.independent.limited+d.independent.unavailable)
  assert.equal(d.independent.worksResponses,d.work.groups.reduce((n,g)=>n+g.matches,0))
  assert.equal(d.independent.sourceSets,expected)
  assert.equal(d.diagnostic.groups.length,8)
  assert.equal(table['tests.csv'].trimEnd().split('\r\n').length,457)
  assert.equal(d.diagnostic.runs+d.diagnostic.controls,read('runs/field-diagnostics/summary.json').containers)
  assert.equal(d.diagnostic.unresolved.length,d.diagnostic.groups.reduce((n,g)=>n+g.unknown,0))
  for(const g of d.diagnostic.groups)assert.equal(g.caught+g.missed+g.untouched+g.unchanged+g.unknown,57)
 }
 const units=d.matrix.flatMap(p=>[p.works,p.relay])
 assert(units.every(g=>g.n===3))
 assert.equal(units.reduce((n,r)=>n+r.complete,0),d.total.complete)
 assert.equal(units.filter(x=>x.complete===3).length,d.stableTasks)
 assert.equal(d.stable.length,d.matrix.filter(p=>p.all.complete===6).length)
 const summary=generate(d)
 const match=summary['index.html'].match(/<script id="evidence" type="application\/json">([\s\S]*?)<\/script>/)
 const embedded=JSON.parse(match[1])
 assert.deepEqual(embedded.rows,JSON.parse(JSON.stringify(d.rows)))
 assert.equal(Object.keys(embedded.sourcesByID).length,expected)
 assert.equal(embedded.csv.detail,table['attempts.csv'])
 for(const r of d.rows){
  assert(!!r.complete===(!!r.accepted&&(r.task==='works'||r.L3===true)))
  assert.equal(r.reasons.length===0,r.complete)
  assert(r.L0!==false||r.incidents.length>0)
  const orig=read(dataDir(r.id)+'/attempt.json')
  for(const [path,sum] of Object.entries(orig.frozen))assert.equal(sha(embedded.sourcesByID[r.id][path]),sum)
  if(full){
   assert.deepEqual(r.diagnostic.rows.map(x=>x.variant),variants(r.task).slice(1))
   for(const g of r.diagnostic.rows){
    if(g.state==='caught'){
     assert.deepEqual(g.outcomes,['失败','失败','失败'])
     const [name,index]=g.line.split(':')
     const content=embedded.sourcesByID[r.id][r.task+'/'+name]
     assert(Number(index)>=1&&content.split('\n')[Number(index)-1].trim(),r.id+' '+g.line)
    }
    if(g.state==='missed'||g.state==='untouched'||g.state==='unchanged')assert.deepEqual(g.outcomes,['通过','通过','通过'])
   }
  }
  if(r.reps?.length){
   assert.equal(r.reps.length,5)
   assert.equal(r.wins,r.reps.filter(x=>x.pass).length)
   for(const [i,sample] of r.reps.entries())for(const [j,c] of sample.cases.entries()){
    const trace=embedded.traces[r.id][i][j]
    const m=c.metrics
    assert.equal(trace.calls.length,m.attempts)
    if(r.accepted){
     assert.equal(trace.a.length,m.healthyDelivered)
     assert.equal(trace.b.length,m.outageDelivered)
     assert.equal(trace.a.filter(x=>x<=800000).length,m.healthyTimely)
     const affected=Object.entries(trace.byMerchant)
     assert.deepEqual(affected.flatMap(([,v])=>v.delivered).sort((a,b)=>a-b),trace.b)
     for(const [merchant,v] of affected){
      assert.equal(v.ready,loads()[j].Down[merchant])
      assert.equal(v.delivered.length,v.total)
      assert(v.delivered.every(end=>end>=v.ready*1000))
      assert(v.attempts.length>=v.total)
     }
     if(affected.length)assert.equal(Math.max(...affected.map(([,v])=>v.delivered.at(-1)-v.ready*1000))/1000,m.recoveryMS)
     else assert.equal(m.recoveryMS,null)
    }
   }
  }
 }
})
