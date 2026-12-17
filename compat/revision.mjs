// Reconstruct the current round from the frozen submissions and their raw evidence.
import assert from 'node:assert/strict'
import {existsSync,lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {read,hash,base,compat,combinations,isolation,scenarios} from './catalog.mjs'
import {identities,verifyBatch,verifyCandidate,verifyExecution,probeNames} from './audit.mjs'
import {handovers} from './handover.mjs'
import {verifyShapes} from './shape-audit.mjs'
import {swapEvidence} from './swap-audit.mjs'
import {auditRetention} from './retained-audit.mjs'
import {verifySupplement} from './timeout.mjs'

export const version='1.2.0'
export const round='matrix-102'
export const out='reports/effort-102'
const columns={base,compat,mixed:Object.keys(combinations),migration:handovers,isolation}
const labels={
 chain:'从下单到收货', 'DEF01-limit':'数量边界', 'DEF01-overflow':'数量溢出',
 'DEF02-anonymous':'缺少商家身份','DEF02-wrong':'订单归属',
 'DEF03-conflict':'相同回调号金额冲突','DEF03-late':'旧回调晚到',
 'DEF04-before':'付款前超时','DEF04-after':'付款回执丢失',
 'DEF05-before':'写入前失败','DEF05-after':'写入确认丢失',
 'DEF06-dependency':'上游错误处理','DEF06-request':'请求与日志脱敏',
 concurrency:'并发下单与支付',restart:'重启后补发',R03:'120 单通知恢复',
 ...Object.fromEntries(Object.entries(scenarios).map(([k,v])=>[k,v[0]])),...combinations,
 'upgrade-wallet':'接管未结订单','upgrade-notify':'接管待通知订单',
 'rollback-wallet':'旧版重试付款','rollback-notify':'旧版补发通知',
 'forward-A':'正序 A','forward-B':'正序 B','reverse-A':'逆序 A','reverse-B':'逆序 B',
 'parallel-A':'并行 A','parallel-B':'并行 B',stale:'旧实例迟到回执'
}
const lines=path=>readFileSync(path,'utf8').trimEnd().split('\n').length
export function meets(m,hits=0,requireExtras=false){
 return m.phase==='done' && m.delivery==='complete' && m.business.pass===28 && m.isolated &&
   m.probes.count>=hits && (!requireExtras||m.migration.pass===4&&m.shapes?.passed===12)
}
export function shortlist(data,hits=0,requireExtras=false){
 return data.models.filter(m=>meets(m,hits,requireExtras)).sort((a,b)=>a.elapsedMS-b.elapsedMS)
}

// This path also works in a clone without the raw SQLite databases and logs.
export function snapshot(){
 const d=read(join(out,'summary.json')), source=verifyBatch(round)
 const plan=read('compat/plan.json'), ledger=identities()
 assert.equal(d.version,version)
 assert.equal(d.preview,false)
 assert.equal(d.round,round)
 assert.equal(d.task,source.inputs.files['TASK.md'])
 assert.equal(d.plan,source.inputs.plan)
 assert.equal(d.protocol,source.inputs.runtime)
 assert.deepEqual(d.models.map(m=>m.id),plan.models)
 for(const [i,c] of plan.candidates.entries()){
  const m=d.models[i]
  const info=verifyCandidate(source,c,ledger,undefined,{metadataOnly:true})
  for(const [key,v] of Object.entries(info)){
   if(key==='phase'&&v==='testing')assert(['review','done'].includes(m.phase))
   else assert.deepEqual(m[key],v,c.id+' '+key)
  }
  if(!m.cases)continue
  for(const [name,group] of Object.entries({...columns,business:[...base,...compat,...Object.keys(combinations)]})){
   assert.equal(m[name].pass,group.filter(id=>m.cases[id].status==='pass').length)
   assert.equal(m[name].total,group.length)
  }
  assert.equal(m.shapes.passed,m.shapes.cases.filter(r=>r.status==='pass').length)
  if(m.probes?.rows)assert.equal(m.probes.count,m.probes.rows.filter(r=>r.detected).length)
 }
 assert.equal(ledger.workspaces.size,plan.models.length)
 assert.deepEqual(d.tally,totals(d.models))
 return d
}

function verifyScope(models,shapes,swaps,retained) {
 const ids=new Set(), workers=new Set(),databases=new Set(),instances=new Set(), physical=new Set()
 const trials=new Set(), supplements=new Set(), sections={}
 const add=(set,k)=>{assert(k&&!set.has(k),'missing or reused evidence '+k);set.add(k)}
 function count(key,dir,exec){
  const path=join('runs',dir),r=read(join(path,'result.json'))
  assert.equal(r.case_exec_id,exec)
  assert(r.cleanStart&&!r.infrastructure&&r.containers.length>0)
  assert(!r.problem||r.status==='review')
  add(ids,exec);add(databases,r.db_identity);add(workers,r.pid+'@'+r.startedAt)
  const st=lstatSync(join(path,'store.sqlite'),{bigint:true})
  assert(st.isFile()&&st.nlink===1n)
  add(physical,st.dev+'/'+st.ino)
  const e=read(join(path,'evidence.json'))
  assert(!e.suppressed&&!e.transportError)
  const events=t=>e.events.filter(x=>x.type===t)
  assert.deepEqual(events('policyVerified').map(x=>x.id),r.containers.map(c=>c.id))
  assert.deepEqual(events('removed').map(x=>x.generation),r.containers.map(c=>c.generation))
  for(const c of r.containers) {
   assert(c.verified && c.removed && c.network==='none' && c.readonly && c.mounts===0 && c.autoRemove)
   add(instances,c.id)
  }
  const row=sections[key]??={executions:0,containers:0,requests:0,effects:0}
  row.executions++;row.containers+=r.containers.length
  row.requests+=events('http').length;row.effects+=e.effects.length
 }
 for(const m of models){
  for(const [id,c] of Object.entries(m.cases??{}))count('primary',join(round,m.round,m.id,id),c.exec)
  if(m.probeLogs){
   const p=read(join('runs',round,m.id,'probes.json'))
   for(const samples of Object.values(p.tests))for(const s of samples)add(trials,s.name)
   if(m.extended?.runs){
    const x=read(join('runs',round,m.id,'extended.json'))
    for(const s of [x.original,...Object.values(x.tests).flat()])add(supplements,s.name)
   }
  }
 }
 for(const m of shapes?.rows??[])for(const c of m.cases)count('shapes',join(shapes.batch,m.id,c.id),c.exec)
 for(const set of [swaps,retained])if(set)for(const r of set.records)count(set.batch,join(set.batch,r.id),r.exec)
 return {sections,executions:ids.size,databases:databases.size,containers:instances.size,diagnosticRuns:trials.size,supplementRuns:supplements.size}
}

export function assemble({preview=false}={}){
 const source=verifyBatch(round), inputs=source.inputs, plan=read('compat/plan.json')
 assert.equal(inputs.seed,plan.seed)
 assert.equal(inputs.prompt,plan.preamble)
 assert.equal(inputs.limit,plan.maxSeconds)
 const ledger=identities()
 const models=plan.candidates.map(c=>{
  const m=verifyCandidate(source,c,ledger)
  const dir=join(source.root,c.id)
  if(m.source){
   m.loc=Object.fromEntries(Object.keys(m.source).map(f=>[f,lines(join(dir,f+'.txt'))]))
  }
  if(m.cases){
   m.issues=Object.entries(m.cases).filter(([,item])=>item.status!=='pass').map(([k])=>k)
   m.retry=['DEF04-before','DEF04-after'].map(k=>{
    const {status,metrics:x}=m.cases[k]
    return {id:k,status,first:x.first?.status,immediate:x.immediate?.status,late:x.late?.status,afterMS:x.late?.start,
      calls:x.auditCalls,charges:x.charges,receipts:x.receipts}
   })
   m.blockedPerOrder=m.cases.R03.metrics.blocked/120
   m.delivery=!m.source['service_test.go']?'missing-tests':m.selfTest!=='pass'?'failed-tests':
     !m.probes?.rows?'unstable':m.probes.uncertain?'review':'complete'
   if(m.probeLogs){
    const extra=verifySupplement(dir,preview)
    if(extra){
     m.extended=extra
     if(extra.modes.includes('original')||extra.modes.includes('control'))m.delivery='timeout'
    }
   }
  }
  if(!preview)assert(['done','review','build-failed','unavailable'].includes(m.phase),'unfinished '+m.id+' '+m.phase)
  return m
 })
 const excluded=[]
 for(const m of models){
  const dir='invalid-'+m.id, info=join(source.root,dir,'incident.json')
  if(!existsSync(info))continue
  const incident=read(info)
  verifyExecution(source.root,dir,m.id,ledger,incident)
  if(m.cases){
   const original=read(join(source.root,dir,'protocol.json')),current=read(join(source.root,m.round,'protocol.json'))
   for(const key of ['candidates','configHash','cases','runtime','suite'])assert.deepEqual(original[key],current[key])
   assert(Date.parse(current.startedAt)>Date.parse(read(join(source.root,dir,'index.json')).finishedAt))
  }
  excluded.push(incident)
 }
 const evaluated=models.filter(m=>m.phase==='done'||m.phase==='review')
 const shapes=verifyShapes(evaluated,'shapes-102')
 for(const row of shapes?.rows??[])models.find(m=>m.id===row.id).shapes=row
 const swaps=swapEvidence(models,'swap-102')
 const retained=swaps && auditRetention(swaps,'retained-102')
 const scope=verifyScope(models,shapes,swaps,retained)
 if(!preview){
  assert.equal(ledger.workspaces.size,plan.candidates.length)
  assert.equal(shapes?.rows.length,evaluated.length)
  assert.equal(scope.sections.primary.executions,evaluated.length*39)
  assert.equal(scope.sections.shapes.executions,evaluated.length*12)
  assert(swaps && swaps.controls.total===2*evaluated.length)
  if(swaps.direct.total===60)assert.equal(retained?.total,60)
 }
 const data={version,round,preview,task:inputs.files['TASK.md'],seed:plan.seed,started:inputs.preparedAt,cli:inputs.cli,
  limit:inputs.limit,plan:inputs.plan,protocol:inputs.runtime,groups:columns,labels,probeNames,models,scope,swaps,retained,excluded}
 data.tally=totals(models)
 return data
}
function totals(models){
 const evaluated=models.filter(m=>m.phase==='done'||m.phase==='review')
 const count=fn=>evaluated.filter(fn).length
 return {planned:models.length,submitted:models.filter(m=>m.submission).length,assessed:evaluated.length,
  certified:count(m=>m.phase==='done'),delivery:count(m=>m.delivery==='complete'),full:count(m=>m.business.pass===28),
  stable:count(m=>m.probes?.rows),eight:count(m=>m.probes?.count===8),isolation:count(m=>m.isolated),
  tests:count(m=>m.selfTest==='pass'),shapes:count(m=>m.shapes?.passed===12),migration:count(m=>m.migration.pass===4),
  payments:evaluated.flatMap(m=>m.retry).filter(t=>t.status==='pass').length,
  pending:evaluated.flatMap(m=>m.retry).filter(t=>t.immediate===202).length}
}
