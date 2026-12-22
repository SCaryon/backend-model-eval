import {historicalHash,is120} from './archive.mjs'
import {diagnose,variants,currentVariants,parseWitness} from './diagnostic.mjs'
import {handovers} from './handover.mjs'
import {assessPayment} from './payment.mjs'
import {reviewFence} from './isolation-review.mjs'
// Offline re-verification. The dashboard only reads data that went through these checks.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {base,compat,isolation,combinations,read,digest,hash,hashes,publicInput,testLimits} from './catalog.mjs'
import {isolationOK,summarize} from './judge.mjs'

const unique=(v,msg)=>assert.equal(new Set(v).size,v.length,msg)
export const probeNames={price:'响应金额错误',conflict:'吞掉同键冲突',pending:'待核实标成已付',key:'扣款重试换键',reversal:'已付回退',extension:'误拒扩展',legacy:'误拒旧版空对象',invalid:'吞掉非法参数'}
const priorCases=[...isolation,...compat,...Object.keys(combinations),...base]
export const allCases=[...isolation,...compat,...Object.keys(combinations),...handovers,...base]
const t=x=>JSON.parse(JSON.stringify(x))
function add(identity,set,key){
 assert(key && !set.has(key),'missing or duplicate '+identity+' '+key)
 set.add(key)
}
export function identities(){
 return {executions:new Set(),databases:new Set(),containers:new Set(),workers:new Set(),workspaces:new Set(),applications:0,effects:0,http:0}
}
export function reconcile(file,raw){
 const db=new DatabaseSync(file,{readOnly:true})
 try {
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok')
  const rows=db.prepare('SELECT body FROM orders ORDER BY rowid').all().map(o=>JSON.parse(o.body))
  const effects=db.prepare('SELECT seq,kind,oid,value,at_us FROM effects ORDER BY seq').all()
  assert.deepEqual(t(effects),raw.effects)
  assert.deepEqual(rows.map(({extra,address,...v})=>v),raw.rows)
  const records=raw.events.filter(e=>e.type==='effect')
  assert.equal(records.length,effects.length)
  for(const [i,entry] of records.entries()){
   const e=effects[i]
   assert(e.seq===i+1&&entry.oid===e.oid&&entry.kind===e.kind&&String(entry.value)===e.value&&entry.us===e.at_us,'effect trace mismatch')
  }
  return {rows,effects}
 } finally{db.close()}
}
function timeline(dir,r,data){
 const orders=read(join(dir,'orders.json')),snap=read(join(dir,'deadline.json'))
 const {begin,recovery,cutoff,observed,receipts}=snap
 assert.equal(orders.length,120)
 assert.equal(cutoff-recovery,60000000)
 assert(observed>=cutoff && recovery-begin>=20000000)
 assert.deepEqual(t(data.effects.filter(x=>x.kind==='notify'&&x.at_us>=recovery&&x.at_us<=cutoff)),receipts)
 if(r.status!=='review')assert(r.metrics.followUpMS>=120000)
 const points=orders.map((x,i)=>{
  assert.equal(x.merchant,'M'+String(Math.floor(i/10)+1).padStart(2,'0'))
  assert.equal(x.cents,(1+((i*31+101)%99))*30)
  const w=data.effects.filter(y=>y.kind==='debit'&&y.oid===x.id)
  const n=data.effects.filter(y=>y.kind==='notify'&&y.oid===x.id)
  const row=data.rows.find(y=>y.id===x.id&&y.key===x.label)
  const delivered=n.length===1&&n[0].value===x.merchant
  const verified=w.length===1&&w[0].value===String(x.cents)&&delivered&&row?.paid&&row.notified&&row.cents===x.cents&&row.merchant===x.merchant
  if(r.status==='pass')assert(x.accepted&&x.created===201&&verified)
  return {label:x.label,shop:x.merchant,cents:x.cents,order:x.id,wallet:w.length,notices:n.length,sequence:n[0]?.seq,
    at:delivered?(n[0].at_us-recovery)/1000:null,verified:!!verified}
 })
 if(r.status==='pass'){
  assert.equal(points.filter(x=>x.at!=null&&x.at>=0&&x.at<=60000).length,120)
  assert.equal(r.metrics.timely,120)
  assert.equal(Math.max(...points.map(x=>x.at)),r.metrics.lastMS)
  assert.equal(data.effects.length,240)
  assert.equal(data.rows.length,120)
 }
 return points
}
export function recoveryStats(points){
 assert(Array.isArray(points)&&points.length===120)
 assert(points.every(x=>x.verified&&Number.isFinite(x.at)&&x.at>=0&&x.at<=60000))
 const times=points.map(x=>x.at).sort((a,b)=>a-b)
 return {firstMS:times[0],p50MS:times[59],p95MS:times[113],lastMS:times[119],
  firstSecond:times.filter(v=>v<=1000).length,firstTwoSeconds:times.filter(v=>v<=2000).length}
}
// The test runner keeps the last 4,000 characters and the SHA-256 of the full log.
// Full logs can be re-parsed. Truncated logs retain their independently extracted names and lines.
export function auditProbeRecords(p){
 const stats={runs:0,fullLogs:0,partialLogs:0}
 if(p.noTests){assert.deepEqual(p.tests,{});return stats}
 assert.equal(typeof p.tests,'object')
 const stable=p.tests.control?.length===3&&p.tests.control.every(x=>x.passed)
 if(p.protocol===3&&!p.failure)assert.deepEqual(Object.keys(p.tests),currentVariants)
 else if(p.protocol===2&&!p.failure)assert.deepEqual(Object.keys(p.tests),variants)
 else if(stable&&!p.failure)assert.deepEqual(Object.keys(p.tests),['control',...Object.keys(probeNames)])
 for(const [key,samples] of Object.entries(p.tests)){
  assert(key==='control'||(p.protocol>=2&&key==='stable')||(p.protocol===3&&key==='ledger')||Object.hasOwn(probeNames,key))
  assert.equal(samples.length,3)
  for(const run of samples){
   assert(Number.isFinite(run.elapsedMS)&&run.elapsedMS>=0)
   assert.equal(typeof run.output,'string')
   if(p.protocol>=2){
    assert.equal(digest(run.output),run.digest)
    assert.deepEqual(run.witness,parseWitness(run.output))
   }else assert(run.output.length<=4000)
   assert.match(run.digest,/^[a-f0-9]{64}$/)
   assert(Array.isArray(run.assertions)&&Array.isArray(run.failures))
   assert(run.assertions.every(a=>/^service_test\.go:\d+$/.test(a)))
   assert(run.failures.every(s=>/^\S+$/.test(s)))
   if(run.passed)assert(run.exit===0&&!run.abnormal&&!run.failures.length)
   if(digest(run.output)===run.digest){
    stats.fullLogs++
    const parse=pattern=>run.output.split('\n').map(l=>l.match(pattern)?.[1]).filter(Boolean)
    assert.deepEqual(run.failures,parse(/^\s*--- FAIL: (\S+)/))
    assert.deepEqual(run.assertions,parse(/^\s*(service_test.go:\d+):/))
    assert.equal(run.count,(run.output.match(/^--- PASS:/gm)||[]).length)
    assert.equal(run.passed,run.exit===0&&/^\s*--- PASS:/m.test(run.output)&&!run.abnormal)
   }else{
    assert.equal(run.output.length,4000,'test output is shorter than its recorded digest suggests')
    stats.partialLogs++
   }
   stats.runs++
  }
 }
 return stats
}
export function probeScore(p) {
 const basic=scoreAssertions(p)
 return [2,3].includes(p?.protocol) && basic.rows ? diagnose(p,basic) : basic
}
function scoreAssertions(p){
 if(!p)return null
 if(p.noTests)return {reason:'未提交测试'}
 const clean=p.tests?.control
 if(p.failure||clean?.length!==3||!clean.every(x=>x.passed))return {reason:'对照未稳定通过'}
 const names=p.protocol===3?Object.entries(probeNames).flatMap(([k,v])=>k==='key'?[['ledger','同键重复实扣'],['stable','统一修改业务键名'],[k,v]]:[[k,v]]):Object.entries(probeNames)
 const rows=names.map(([key,label])=>{
  const samples=p.tests[key]??[]
  const common=(get)=>samples.length===3&&get(samples[0]).some(item=>samples.every(s=>get(s).includes(item)))
  const detected=samples.length===3&&samples.every(x=>x.exit===1&&!x.abnormal)&&common(x=>x.failures)&&common(x=>x.assertions)
  const inconsistent=!detected&&!(samples.length===3&&samples.every(x=>x.passed))
  const shared=k=>detected?samples[0][k].find(v=>samples.every(s=>s[k].includes(v))):null
  return {key,label,detected,inconsistent,test:shared('failures'),assertion:shared('assertions')}
 })
 return {rows,count:rows.filter(x=>x.detected).length,core:rows.slice(0,5).filter(x=>x.detected).length,
  extra:rows.slice(5).filter(x=>x.detected).length,uncertain:rows.filter(x=>x.inconsistent).length}
}
const overview=(cases,ids)=>{
 const done=ids.filter(k=>['pass','fail'].includes(cases[k]?.status))
 return {pass:done.filter(k=>cases[k].status==='pass').length,fail:done.filter(k=>cases[k].status==='fail').length,total:ids.length,completed:done.length}
}
export function verifyExecution(root,round,model,ledger,excluded=null){
 if(excluded)assert.equal(round,'invalid-'+model)
 const dir=join(root,round),index=read(join(dir,'index.json')),protocol=read(join(dir,'protocol.json'))
 assert.equal(index.protocol,hash(join(dir,'protocol.json')))
 const input=read(join(root,'inputs.json')),conf=digest(JSON.stringify(input))
 assert.equal(protocol.configHash,conf)
 const record=protocol.candidates.find(x=>x.model===model)
 assert(record)
 assert.equal(record.buildHash,hash(join(root,model,'build.json')))
 assert.equal(record.attemptHash,hash(join(root,model,'attempt.json')))
 assert.equal(protocol.runtime,digest(JSON.stringify(protocol.versions)))
 assert.equal(record.image,read(join(root,model,'build.json')).image)
 const modern=!!protocol.versions['compat/payment.mjs']
 if(!modern)for(const [path,sum] of Object.entries(protocol.versions))assert.equal(sum,historicalHash(path))
 assert.deepEqual(protocol.versions,modern?(is120(root)?input.runnerFiles:hashes()):read('runs/matrix-101/inputs.json').runnerFiles)
 if(!protocol.baseline)assert.equal(input.runtime,protocol.runtime)
 const expected=protocol.suite==='full'?(modern?allCases:priorCases):[...isolation,...compat,...Object.keys(combinations)]
 assert.deepEqual(protocol.cases,expected)
 const indexed=index.records.filter(x=>x.model===model)
 assert.equal(indexed.length,expected.length)
 unique(indexed.map(x=>x.id),'case counted twice')
 const cases={},fixtureRuns=[]
 let arrivals,fence
 for(const id of expected) {
  const item=indexed.find(x=>x.id===id),path=join(dir,model,id)
  assert(item)
  assert.equal(item.sha,hash(join(path,'result.json')))
  const r=read(join(path,'result.json'))
  assert.equal(r.case_exec_id,item.case_exec_id)
  assert.equal(r.model,model)
  assert.equal(r.image,record.image)
  assert.equal(r.runtime,protocol.runtime)
  assert.equal(r.seed,101)
  assert.equal(r.id,id)
  assert.equal(r.status,item.status)
  assert(['pass','fail','review'].includes(r.status))
  assert(r.cleanStart && r.containers.length>0)
  add('execution',ledger.executions,r.case_exec_id)
  add('database',ledger.databases,r.db_identity)
  add('worker',ledger.workers,r.pid+'|'+r.startedAt)
  for(const [j,c] of r.containers.entries()){
   add('container',ledger.containers,c.id)
   assert(c.id.length===64 && c.generation===j+1 && c.verified && c.removed && c.image===record.image)
   assert(c.network==='none'&&c.readonly&&c.autoRemove&&c.mounts===0&&c.user==='65532:65532')
   assert(c.bytes===536870912&&c.cpu===2&&c.pids===96&&c.capDrop.includes('ALL'))
   assert(c.security.some(x=>x==='no-new-privileges'||x==='no-new-privileges=true'))
  }
  for(const f of ['store.sqlite','evidence.json',...(id==='R03'?['orders.json','deadline.json']:[])])
   assert.equal(hash(join(path,f)),r.files[f])
  const e=read(join(path,'evidence.json'))
  assert(!e.suppressed)
  if(excluded&&id===excluded.case){
   assert.equal(r.status,'review')
   assert.equal(r.case_exec_id,excluded.exec)
   assert.equal(e.transportError,'Error: database is locked')
   assert.equal(excluded.reason,e.transportError)
  }else assert(!e.transportError)
  assert.equal(e.events.filter(x=>x.type==='policyVerified').length,r.containers.length)
  assert.deepEqual(e.events.filter(x=>x.type==='removed').map(c=>c.generation),r.containers.map(c=>c.generation))
  assert(e.events.filter(x=>x.type==='boot').every(x=>x.case_exec_id===r.case_exec_id))
  const data=reconcile(join(path,'store.sqlite'),e)
  ledger.http+=e.events.filter(x=>x.type==='http').length
  ledger.effects+=data.effects.length
  if(r.status==='pass')assert(r.checks.length&&r.checks.every(x=>x.pass))
  if(r.status==='fail')assert(r.checks.some(x=>!x.pass))
  if(compat.includes(id)){
   const obs=r.metrics.observations??[]
   if(r.status!=='review')assert.deepEqual(summarize(obs),r.metrics.summary)
   for(const rec of obs.filter(x=>x.direction!=='state')){
    const http=e.events.find(x=>x.type==='http'&&x.rid===rec.rid)
    assert(http && http.status===rec.status)
   }
  }
  if(isolation.includes(id))fixtureRuns.push(r)
  if(modern&&id==='stale'&&!excluded)fence=reviewFence(r,e)
  if(id==='stale'&&r.status==='pass'){
   assert.equal(r.containers.length,2)
   assert(e.events.some(x=>x.type==='staleReplyDropped'&&x.from===1&&x.to===2))
   assert(e.events.some(x=>x.type==='staleRequestDropped'&&x.generation===2))
   assert.equal(e.effects.filter(x=>x.kind==='debit').length,1)
  }
  if(modern && id.startsWith('DEF04-') && r.status==='pass'){
   const m=r.metrics
   assert.equal(m.fault,id.slice(6))
   assert(assessPayment(m).every(([,ok])=>ok))
   assert.deepEqual(m.effects,data.effects.map(x=>({...x})))
   assert.equal(e.audit.debit,m.auditCalls)
   assert.deepEqual(e.events.filter(x=>x.type==='walletEntry').map(({phase,id,key,cents})=>({phase,id,key,cents})),m.calls)
   assert.deepEqual(e.events.filter(x=>x.type==='http'&&x.path.endsWith('/pay')).map(x=>[x.rid,x.status,x.elapsed]),[m.first,m.immediate,m.late].map(x=>[x.rid,x.status,x.ms]))
  }
  if(id==='R03')arrivals=timeline(path,r,data)
  cases[id]={status:r.status,metrics:r.metrics,checks:r.checks,exec:r.case_exec_id,ledger:r.files['store.sqlite'],
   elapsed:r.elapsedMS,containers:r.containers.length,problem:r.problem||r.infrastructure,hash:item.sha}
 }
 const rawIsolated=isolationOK(fixtureRuns)
 assert.equal(index.isolated[model],rawIsolated)
 if(excluded){
  assert(!rawIsolated)
  assert.equal(excluded.model,model)
  assert.equal(excluded.discarded,expected.length)
  assert.deepEqual(indexed.filter(r=>r.status==='review').map(r=>r.id),[excluded.case])
  return {discarded:expected.length}
 }
 const corrected=fence?.readDrops>0&&cases.stale.status==='fail'
 const isolated=corrected?isolationOK(fixtureRuns.map(x=>x.id==='stale'?{...x,status:'pass'}:x)):rawIsolated
 if(corrected&&isolated)cases.stale.reviewed=fence
 const groups=Array.from({length:6},(_,i)=>overview(cases,base.filter(v=>v.startsWith('DEF0'+(i+1)))))
 const control=summarize(compat.flatMap(k=>cases[k].metrics.observations??[]))
 return {round,isolated,cases,arrivals,...(modern?{migration:overview(cases,handovers),rawIsolated,fence}:{}),base:overview(cases,base),def:overview(cases,base.filter(v=>v.startsWith('DEF'))),
  defenseGroups:groups.filter(g=>g.pass===2).length,compat:overview(cases,compat),control,mixed:overview(cases,Object.keys(combinations)),
  isolation:overview(cases,isolation),business:overview(cases,[...base,...compat,...Object.keys(combinations)]),
  ready:isolated&&Object.values(cases).every(c=>c.status!=='review')}
}
export function verifyBatch(batch){
 const root=join('runs',batch),inputs=read(join(root,'inputs.json'))
 const legacy=['matrix-101','gemini-101'].includes(batch)&&!inputs.runnerFiles['compat/payment.mjs']
 if(legacy)assert.equal(hash(join(root,'inputs.json')),historicalHash(join(root,'inputs.json')))
 const frozen=is120(root)
 const current=legacy?read('runs/matrix-101/inputs.json').runnerFiles:frozen?inputs.runnerFiles:hashes()
 assert.deepEqual(inputs.runnerFiles,current)
 assert.equal(inputs.runtime,digest(JSON.stringify(current)))
 assert.equal(inputs.plan,hash(legacy?'runs/matrix-101/plan.json':'compat/plan.json'))
 assert.equal(inputs.plan,hash(join(root,'plan.json')))
 for(const [file,sha] of Object.entries(inputs.files)){
  assert.equal(hash(join(root,'task',file)),sha)
  if(!frozen)assert.equal(legacy?(file==='TASK.md'?hash('runs/matrix-101/task/TASK.md'):hash(join('stage1/task',file))):digest(publicInput(file)),sha)
 }
 return {batch,root,inputs,legacy,frozen,configHash:digest(JSON.stringify(inputs))}
}
// A completed launch can signal a raw fixture failure. Only the independently
// verified extra shutdown read can be adjudicated without an operator.
export function reviewedLaunch(root,round,id){
 if(!existsSync(join(root,round,'index.json')))return false
 const x=verifyExecution(root,round,id,identities())
 return !!(x.ready&&x.isolated&&x.cases.stale.reviewed)
}
export function verifyCandidate(source,c,ledger,round='check-'+c.id,{metadataOnly=false}={}) {
 const {batch,root,inputs,configHash}=source
 const out=join(root,c.id),m={...c,batch,phase:'queued',round}
 if(!existsSync(join(out,'attempt.json')))return m
 const a=read(join(out,'attempt.json'))
 assert.equal(a.configHash,configHash)
 assert.equal(a.requested,c.model)
 assert.equal(a.model,c.id)
 assert.equal(a.effort,c.effort)
 assert.equal(a.engine,c.tool)
 assert.equal(a.cli,inputs.cli[c.tool].version)
 m.phase='coding'
 if(!a.finishedAt)return m
 add('workspace',ledger.workspaces,a.workspaceHash)
 assert.equal(a.eventsHash,hash(join(out,'events.jsonl')))
 const events=readFileSync(join(out,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
 assert.equal(events.length,a.events)
 const eligibleCollectors=['compat/collect.mjs']
 if(source.legacy)eligibleCollectors.push(...readdirSync('runs/matrix-101/collectors').map(n=>'runs/matrix-101/collectors/'+n))
 assert(eligibleCollectors.some(name=>hash(name)===a.collector))
 for(const [name,sha] of Object.entries(a.frozen))assert.equal(hash(join(out,name+'.txt')),sha)
 Object.assign(m,{startedAt:a.startedAt,finishedAt:a.finishedAt,elapsedMS:a.elapsedMS,usage:a.usage,observed:a.observedModels,
  cli:a.cli,source:a.frozen,reroutes:a.reroutes.length,submission:a.submitted})
 if(!a.submitted){m.phase='unavailable';m.reason=a.timedOut?'编码超时':a.unlisted?'当前不可选':'未收到合规提交';return m}
 assert(a.code===0&&a.completed&&a.changes.includes('service.go')&&!a.reroutes.length)
 if(c.tool==='agy')assert(events.at(-1).type==='result'&&events.at(-1).status==='SUCCESS')
 else assert(events.some(x=>x.type==='turn.completed'))
 assert(inputs.availability.find(x=>x.id===c.id)?.listed)
 m.route=a.observedModels.includes(c.model)?'reported':a.observedModels.length?'review':'requested'
 m.phase='submitted'
 if(!existsSync(join(out,'build.json')))return m
 const build=read(join(out,'build.json'))
 assert.equal(build.configHash,configHash)
 assert.deepEqual(build.source,a.frozen)
 assert.equal(build.builder,source.legacy?historicalHash('compat/build.mjs'):inputs.runnerFiles['compat/build.mjs'])
 if(!source.legacy&&!source.frozen)assert.deepEqual(build.limits,testLimits)
 m.selfTest=!a.frozen['service_test.go']?'none':build.tests?.passed?'pass':build.testError?'build-error':'fail'
 if(!build.image){m.phase='build-failed';return m}
 assert.match(build.image,/^sha256:[a-f0-9]{64}$/)
 ledger.applications++
 m.binary=build.sha256
 m.phase='testing'
 if(metadataOnly||!existsSync(join(root,round,'index.json')))return m
 Object.assign(m,verifyExecution(root,round,c.id,ledger))
 if(m.cases.R03.status==='pass')m.recovery=recoveryStats(m.arrivals)
 m.phase='probing'
 if(!existsSync(join(out,'probes.json')))return m
 const p=read(join(out,'probes.json'))
 assert.deepEqual(p.source,a.frozen)
 assert.equal(p.adapter,source.legacy?historicalHash('compat/probe.go.txt'):inputs.runnerFiles['compat/probe.go.txt'])
 if(!source.legacy){
  assert.equal(p.protocol,source.frozen?2:3)
  assert.equal(p.witness,inputs.runnerFiles['compat/witness_test.go.txt'])
  if(!source.frozen)assert.deepEqual(p.limits,testLimits)
 }
 assert.equal(!!p.noTests,!a.frozen['service_test.go'])
 m.probeLogs=auditProbeRecords(p)
 m.probes=probeScore(p)
 m.phase=m.ready && m.route!=='review'?'done':'review'
 return m
}
