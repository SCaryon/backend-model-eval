import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {read,hash} from './catalog.mjs'
import {swapPlan,runner} from './swap-plan.mjs'
import {reconcile} from './audit.mjs'

const group=(list,category)=>list.filter(x=>x.test===category)
const changed=list=>list.filter(x=>x.keys[0]!==x.keys[1])
function totals(list){
 return {total:list.length,passed:list.filter(x=>x.status==='pass').length,
  changed:changed(list).length,repeated:list.filter(x=>x.repeated).length,
  sameKeyRepeated:list.filter(x=>x.repeated&&x.keys[0]===x.keys[1]).length}
}
export function summarizeSwaps(rows){
 const controls=rows.filter(x=>x.from===x.to)
 const direct=rows.filter(x=>x.from!==x.to)
 const considered=direct.filter(x=>x.eligible)
 return {controls:totals(controls),direct:totals(considered),excluded:direct.length-considered.length,
  wallet:totals(group(considered,'wallet')),notify:totals(group(considered,'notify'))}
}
export function swapEvidence(models,batch='swap-101'){
 const root=join('runs',batch)
 if(!existsSync(join(root,'index.json')))return null
 const scope=read(join(root,'scope.json')),protocol=read(join(root,'protocol.json')),index=read(join(root,'index.json'))
 assert.equal(index.protocol,hash(join(root,'protocol.json')))
 assert.equal(protocol.scope,hash(join(root,'scope.json')))
 assert(Date.parse(scope.frozenAt)<=Date.parse(protocol.startedAt))
 assert.deepEqual(scope.plan,swapPlan(batch==='swap-101'))
 assert.equal(Object.keys(protocol.available).length+protocol.skipped.length,models.length)
 for(const m of models){
  if(protocol.skipped.includes(m.id)){assert(!m.cases);continue}
  const p=join('runs',m.batch,m.id)
  const ref=protocol.available[m.id]
  assert.equal(hash(join(p,'build.json')),ref.build)
  assert.equal(hash(join(p,'attempt.json')),ref.attempt)
  assert.equal(read(join(p,'build.json')).image,ref.image)
 }
 const planned=scope.plan.trials.filter(x=>[x.from,x.to].every(k=>protocol.available[k]))
 assert.deepEqual(index.records.map(x=>x.id),planned.map(x=>x.id))
 const records=[]
 for(const [i,t] of planned.entries()){
  const entry=index.records[i],dir=join(root,entry.id)
  assert.equal(entry.sha,hash(join(dir,'result.json')))
  const r=read(join(dir,'result.json')),m=r.metrics
  for(const [k,expected] of Object.entries({runtime:scope.plan.hashes[runner],id:t.id,model:t.model,case_exec_id:entry.exec,status:entry.status,cleanStart:true}))assert.equal(r[k],expected)
  assert(r.containers.every(c=>c.verified&&c.removed))
  assert.deepEqual(r.containers.map(c=>c.image),[t.from,t.to].map(k=>protocol.available[k].image))
  for(const file of ['store.sqlite','evidence.json'])assert.equal(r.files[file],hash(join(dir,file)))
  const e=read(join(dir,'evidence.json')),state=reconcile(join(dir,'store.sqlite'),e)
  const events=type=>e.events.filter(x=>x.type===type)
  assert.deepEqual(events('platformKey').map(({type,us,...p})=>p),m.requests)
  assert.equal(events('handoff').length,1)
  for(const k of ['from','to','test'])assert.equal(m[k],t[k])
  assert.equal(m.bridge,false)
  assert.equal(m.image,protocol.available[t.from].image)
  assert.equal(m.next,protocol.available[t.to].image)
  const wallet=t.test==='wallet'
  const kind=wallet?'debit':'notify'
  const calls=m.requests.filter(x=>x.kind===kind)
  assert(m.requests.every(x=>x.submitted===x.effective))
  const keys=[1,2].map(gen=>calls.find(x=>x.generation===gen)?.effective||null)
  const payments=events('http').filter(x=>x.path.endsWith('/pay')).map(x=>x.status)
  const staged=wallet?events('walletTimeout').some(x=>x.fault==='after')&&m.before.charges===1&&!m.before.paid&&
    m.before.notifications===0&&payments[0]===202:events('merchantAckHeld').length>0&&m.before.paid&&
    m.before.notifications===1&&!m.before.notified&&m.before.charges===1&&payments[0]===200
  const db=new DatabaseSync(join(dir,'store.sqlite'),{readOnly:true})
  try{
   for(const role of ['debit','notify']){
    const persisted=db.prepare('SELECT k,oid FROM effects WHERE kind=? ORDER BY seq').all(role).map(x=>x.k.replaceAll(x.oid,'{id}'))
    const submitted=[...new Set(m.requests.filter(x=>x.kind===role).map(x=>x.submitted))]
    assert.deepEqual(persisted,submitted)
   }
  }finally{db.close()}
  const charges=state.effects.filter(x=>x.kind==='debit'),receipts=state.effects.filter(x=>x.kind==='notify')
  assert.equal(charges.length,m.charges)
  assert.equal(receipts.length,m.notifications)
  assert.equal(charges.reduce((sum,x)=>sum+Number(x.value),0),m.totalCents)
  if(r.status!=='review')assert.equal(r.checks.every(c=>c.pass),r.status==='pass')
  if(wallet)assert.equal(m.retry,payments[1])
  const repeated=wallet?m.charges>1:m.notifications>1
  const observed=!!(staged&&keys.every(Boolean)&&r.status!=='review'&&r.checks[0]?.pass&&
   models.find(x=>x.id===t.from).isolated&&models.find(x=>x.id===t.to).isolated)
  const controlled=[t.from,t.to].every(id=>records.some(x=>x.from===id&&x.to===id&&x.test===t.test&&x.status==='pass'&&x.eligible))
  const eligible=observed&&(t.from===t.to||controlled)
  records.push({...t,keys,status:r.status,exec:r.case_exec_id,eligible,repeated,charges:m.charges,cents:m.totalCents,
   receipts:m.notifications,payments,failed:r.checks.filter(x=>!x.pass).map(x=>x.label)})
 }
 assert.equal(records.length,new Set(records.map(r=>r.exec)).size)
 const perFamily=[...new Set(records.map(x=>x.model))].map(model=>({model,...summarizeSwaps(records.filter(x=>x.model===model))}))
 return {batch,records,perFamily,...summarizeSwaps(records)}
}
