import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {unpackHistory,convertHistory} from './history-codec.mjs'
import {reconcile} from './audit.mjs'
import {read,hash,digest} from './catalog.mjs'

export function auditHistory(batch='history-101'){
 const dir=join('runs',batch)
 if(!existsSync(join(dir,'index.json')))return null
 const index=read(join(dir,'index.json')),spec=read(join(dir,'protocol.json'))
 assert.equal(index.protocol,hash(join(dir,'protocol.json')))
 assert.deepEqual(spec.images,read('runs/switch-102/protocol.json').images.astra62)
 for(const [f,h] of Object.entries(spec.hashes))assert.equal(batch==='history-101'?historicalHash(f):hash(f),h)
 assert.equal(spec.model,'astra62')
 assert.deepEqual(spec.scenarios,[['v1','v11'],['v11','v1']])
 assert.equal(index.records.length,2)
 const execs=new Set(),dbs=new Set(),containers=new Set()
 const entries=spec.scenarios.map(([from,to])=>{
  const steps=[from,to,from],id=steps.join('-')
  const record=index.records.find(x=>x.id===id)
  const root=join(dir,id)
  assert.equal(record.sha,hash(join(root,'result.json')))
  const r=read(join(root,'result.json')),m=r.metrics
  assert(r.cleanStart&&r.containers.every(c=>c.verified&&c.removed))
  assert.equal(r.id,id)
  assert.equal(r.model,'astra62')
  assert.equal(r.status,record.status)
  assert.equal(r.runtime,spec.hashes['compat/history-worker.mjs'])
  assert.equal(r.case_exec_id,record.exec)
  assert.deepEqual(r.containers.map(c=>c.image),steps.map(v=>spec.images[v].image))
  execs.add(record.exec);dbs.add(r.db_identity)
  for(const c of r.containers)containers.add(c.id)
  for(const f of ['evidence.json','store.sqlite'])assert.equal(hash(join(root,f)),r.files[f])
  const e=read(join(root,'evidence.json')),state=reconcile(join(root,'store.sqlite'),e)
  assert.deepEqual(m.path,steps)
  const events=e.events.filter(x=>['boot','removed','historyConverted'].includes(x.type))
  assert.deepEqual(events.map(x=>x.type),['boot','removed','historyConverted','boot','removed','historyConverted','boot','removed'])
  assert.deepEqual(events.filter(x=>x.type==='historyConverted').map(({us,type,...event})=>event),m.steps)
  assert.equal(state.rows.length,1)
  const {extra,...pub}=state.rows[0]
  assert.equal(pub.id,m.id)
  assert.equal(pub.cents,60)
  for(const [i,s] of m.steps.entries()){
   assert.equal(s.from,steps[i]);assert.equal(s.to,steps[i+1])
   const output=convertHistory({...pub,extra:s.before},s.from,s.to)
   assert.equal(output.extra,s.after)
   assert.equal(digest(JSON.stringify(pub)),s.publicHash)
  }
  const posts=e.events.filter(x=>x.type==='http'&&x.path==='/payment-events')
  assert.deepEqual(posts.map(x=>x.status),[200,m.replays[0].conflict,m.replays[0].duplicate,m.newEvent,...m.replays.slice(1).flatMap(x=>[x.conflict,x.duplicate])])
  if(r.status==='pass'){
   assert.equal(m.steps.length,2)
   assert(r.checks.length>10&&r.checks.every(c=>c.pass))
   const expected={'E-upgrade':true,'E-late':false}
   const stored=Object.fromEntries(unpackHistory(extra,from,pub.id,60).map(x=>[x.event_id,x.success]))
   assert.deepEqual(stored,expected)
   assert.deepEqual(posts.map(x=>x.status),[200,409,200,200,409,200,409,200])
   assert.deepEqual(state.effects.map(x=>[x.oid,x.kind,x.value]),[[pub.id,'debit','60'],[pub.id,'notify','M01']])
   assert.deepEqual(m.steps.map(x=>x.count),[1,2])
   assert(pub.paid&&pub.notified&&e.audit.debit===0)
  }
  return {id,exec:r.case_exec_id,steps,replays:m.replays,newEvent:m.newEvent,events:m.steps.map(x=>x.count),status:r.status}
 })
 assert.equal(execs.size,2)
 assert.equal(dbs.size,2)
 assert.equal(containers.size,6)
 return {batch,entries,count:2,passed:entries.filter(x=>x.status==='pass').length}
}
