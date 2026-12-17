import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {hash,read} from './catalog.mjs'
import {reconcile} from './audit.mjs'
import {runner,swapPlan} from './swap-plan.mjs'

export function auditRetention(swaps,batch='retained-101'){
 const root=join('runs',batch)
 if(!existsSync(join(root,'index.json')))return null
 const protocol=read(join(root,'protocol.json')),index=read(join(root,'index.json'))
 const raw=join('runs',swaps.batch),rawSpec=read(join(raw,'protocol.json'))
 assert.equal(index.protocol,hash(join(root,'protocol.json')))
 assert.equal(protocol.script,batch==='retained-101'?historicalHash('compat/retained.mjs'):hash('compat/retained.mjs'))
 assert.equal(protocol.index,hash(join(raw,'index.json')))
 assert.equal(protocol.scope,rawSpec.scope)
 assert(protocol.bridge)
 const plan=swapPlan(swaps.batch==='swap-101'),pairs=plan.trials.filter(x=>x.from!==x.to)
 assert.deepEqual(protocol.pairs,pairs)
 assert.deepEqual(index.records.map(x=>x.id),pairs.map(x=>x.id))
 const records=[]
 for(const [i,trial] of pairs.entries()){
  const ref=swaps.records.find(x=>x.id===trial.id)
  assert(ref.eligible)
  const item=index.records[i],dir=join(root,trial.id)
  const r=read(join(dir,'result.json')),m=r.metrics
  assert.equal(item.sha,hash(join(dir,'result.json')))
  assert.equal(item.exec,r.case_exec_id)
  assert.notEqual(item.exec,ref.exec)
  assert.equal(r.id,trial.id)
  assert.equal(r.model,trial.model)
  assert.equal(r.status,item.status)
  assert.equal(r.runtime,plan.hashes[runner])
  assert(r.cleanStart&&r.containers.every(c=>c.verified&&c.removed))
  assert.deepEqual(r.containers.map(x=>x.image),[trial.from,trial.to].map(x=>rawSpec.available[x].image))
  assert(m.bridge)
  for(const k of ['from','to','test'])assert.equal(m[k],trial[k])
  const first=read(join(raw,trial.id,'result.json'))
  assert.deepEqual(m.before,first.metrics.before)
  assert.deepEqual(m.image,first.metrics.image)
  assert.deepEqual(m.next,first.metrics.next)
  for(const f of ['store.sqlite','evidence.json'])assert.equal(r.files[f],hash(join(dir,f)))
  const e=read(join(dir,'evidence.json')),state=reconcile(join(dir,'store.sqlite'),e)
  assert.deepEqual(e.events.filter(x=>x.type==='platformKey').map(({us,type,...args})=>args),m.requests)
  const kind=trial.test==='wallet'?'debit':'notify'
  const calls=[1,2].map(g=>m.requests.find(x=>x.generation===g&&x.kind===kind))
  assert(calls.every(Boolean))
  assert.deepEqual(calls.map(x=>x.submitted),ref.keys)
  assert(calls.every(x=>x.effective===ref.keys[0]))
  const conn=new DatabaseSync(join(dir,'store.sqlite'),{readOnly:true})
  try{
   const keys=conn.prepare('SELECT oid, k FROM effects WHERE kind=? ORDER BY seq').all(kind).map(x=>x.k.replaceAll(x.oid,'{id}'))
   assert.deepEqual(keys,[ref.keys[0]])
  }finally{conn.close()}
  const wallet=state.effects.filter(x=>x.kind==='debit'),merchant=state.effects.filter(x=>x.kind==='notify')
  assert.equal(wallet.length,m.charges)
  assert.equal(merchant.length,m.notifications)
  if(r.status==='pass'){
   assert(r.checks.every(c=>c.pass))
   assert.equal(state.rows.length,1)
   const row=state.rows[0]
   assert(row.paid&&row.notified&&row.cents===60)
   assert.deepEqual(state.effects.map(x=>[x.oid,x.kind,x.value]),[[row.id,'debit','60'],[row.id,'notify','M01']])
  }
  records.push({...trial,status:item.status,exec:item.exec,firstKey:ref.keys[0],submitted:ref.keys[1],used:calls[1].effective,
   rawStatus:ref.status,charges:m.charges,cents:m.totalCents,receipts:m.notifications})
 }
 return {batch,records,passed:records.filter(r=>r.status==='pass').length,total:records.length,
  restored:records.filter(x=>x.rawStatus==='fail'&&x.status==='pass').length,
  lost:records.filter(x=>x.rawStatus==='pass'&&x.status!=='pass').length}
}
