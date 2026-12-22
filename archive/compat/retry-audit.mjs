import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {read,hash} from './catalog.mjs'
import {reconcile} from './audit.mjs'

export function retryEvidence(models,batch='retry-101'){
 const dir=join('runs',batch),src=join(dir,'protocol.json')
 if(!existsSync(src))return null
 const protocol=read(src)
 for(const [f,h] of Object.entries(protocol.hashes))assert.equal(batch==='retry-101'?historicalHash(f):hash(f),h)
 const execs=new Set(),dbs=new Set(),containers=new Set(),records=[]
 assert.deepEqual(protocol.cases,['before','after'].map(fault=>({id:'retry-'+fault,fault,retryMS:1400})))
 for(const m of models){
  const root=join(dir,m.id)
  if(!existsSync(join(root,'index.json')))continue
  const idx=read(join(root,'index.json'))
  assert.equal(idx.protocol,hash(src))
  assert.equal(idx.model,m.id)
  assert.equal(idx.image,read(join('runs',m.batch,m.id,'build.json')).image)
  assert.equal(idx.records.length,2)
  const examples=[]
  for(const trial of protocol.cases){
   const item=idx.records.find(k=>k.id===trial.id)
   assert(item)
   const here=join(root,trial.id)
   const path=join(here,'result.json')
   assert.equal(hash(path),item.sha)
   const r=read(path),o=r.metrics
   assert.equal(r.case_exec_id,item.exec)
   assert.equal(r.model,m.id)
   assert.equal(r.id,trial.id)
   assert.equal(r.status,item.status)
   assert.equal(r.runtime,protocol.hashes['compat/retry-worker.mjs'])
   assert.equal(r.image,idx.image)
   assert(r.cleanStart&&r.containers.length===1&&r.containers[0].verified&&r.containers[0].removed)
   execs.add(item.exec);dbs.add(r.db_identity);containers.add(r.containers[0].id)
   for(const f of ['store.sqlite','evidence.json'])assert.equal(r.files[f],hash(join(here,f)))
   const e=read(join(here,'evidence.json'))
   const state=reconcile(join(here,'store.sqlite'),e)
   const pays=e.events.filter(x=>x.type==='http' && x.path.endsWith('/pay'))
   assert.equal(o.fault,trial.fault)
   assert.equal(pays.length,3)
   assert.equal(e.events.filter(x=>x.type==='walletTimeout'&&x.fault===trial.fault).length,1)
   assert.deepEqual(pays.map(x=>[x.rid,x.status,x.elapsed]),[o.first,o.immediate,o.late].map(x=>[x.rid,x.status,x.elapsedMS]))
   assert.equal(e.audit.debit,o.final.debitCalls)
   if(r.status==='pass'){
    assert(r.checks.every(c=>c.pass))
    assert.equal(o.final.charges,1)
    assert.equal(o.final.receipts,1)
    assert.equal(o.late.status,200)
    assert(o.late.startMS>=trial.retryMS)
    assert.equal(state.effects.length,2)
    assert.equal(state.effects[0].value,'2970')
    assert.equal(state.effects[1].value,'M01')
    assert.equal(state.rows.length,1)
    assert(state.rows[0].paid&&state.rows[0].notified)
   }
   const baseline=m.cases['DEF04-'+trial.fault]
   examples.push({id:trial.id,exec:item.exec,status:r.status,original:baseline.status,originalRetry:baseline.metrics.retryStatus,...o,
    failures:r.checks.filter(x=>!x.pass).map(x=>x.label)})
  }
  records.push({id:m.id,examples,pass:examples.filter(x=>x.status==='pass').length,
   pending:examples.filter(x=>x.immediate.status===202).length})
 }
 assert.equal(records.length*2,execs.size)
 assert.equal(dbs.size,execs.size)
 assert.equal(containers.size,execs.size)
 return {batch,records,environments:execs.size,passed:records.filter(x=>x.pass===2).length}
}
