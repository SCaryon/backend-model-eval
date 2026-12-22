import {historicalHash} from './archive.mjs'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {read,hash} from './catalog.mjs'
import {reconcile} from './audit.mjs'

export function transitions(batch='switch-102') {
 const root=join('runs',batch)
 if(!existsSync(join(root,'index.json')))return null
 const index=read(join(root,'index.json')),protocol=read(join(root,'protocol.json'))
 assert.equal(index.protocol,hash(join(root,'protocol.json')))
 for(const [path,h] of Object.entries(protocol.hashes))assert.equal(batch==='switch-102'?historicalHash(path):hash(path),h)
 const ids=new Set(),db=new Set(),containers=new Set(),scenarios=[]
 for(const [model,versions] of Object.entries(protocol.images)){
  for(const [v,image] of Object.entries(versions)){
   const dir=protocol.paths[model][v]
   assert.equal(hash(dir+'/service.go.txt'),image.source)
   assert.equal(hash(dir+'/build.json'),image.build)
   assert.equal(read(dir+'/build.json').image,image.image)
  }
  for(const trial of protocol.scenarios){
   const {test,from,to,bridge}=trial
   const key=[from,to,test,bridge?'bridge':'raw'].join('-'),dir=join(root,model,key)
   const item=index.runs.find(x=>x.model===model&&x.id===key)
   assert(item)
   assert.equal(item.sha,hash(join(dir,'result.json')))
   const result=read(join(dir,'result.json')),m=result.metrics
   assert.equal(result.runtime,protocol.hashes['compat/transition-worker.mjs'])
   assert.equal(result.case_exec_id,item.exec)
   assert.equal(result.model,model)
   assert.equal(result.id,key)
   assert.equal(result.status,item.status)
   assert.equal(result.cleanStart,true)
   assert.equal(result.containers.length,2)
   assert.equal(result.containers[0].image,versions[from].image)
   assert.equal(result.containers[1].image,versions[to].image)
   assert(result.containers.every(x=>x.verified&&x.removed))
   ids.add(result.case_exec_id)
   db.add(result.db_identity)
   result.containers.forEach(x=>containers.add(x.id))
   assert.equal(result.files['store.sqlite'],hash(join(dir,'store.sqlite')))
   assert.equal(result.files['evidence.json'],hash(join(dir,'evidence.json')))
   const e=read(join(dir,'evidence.json')),data=reconcile(join(dir,'store.sqlite'),e)
   assert.equal(e.events.filter(x=>x.type==='handoff').length,1)
   assert.equal(e.events.filter(x=>x.type==='boot').length,2)
   assert.equal(e.suppressed,0)
   assert.equal(result.checks.every(c=>c.pass),result.status==='pass')
   for(const [key,value] of Object.entries(trial))assert.equal(m[key],value)
   const wallet=data.effects.filter(f=>f.kind==='debit'),receipt=data.effects.filter(f=>f.kind==='notify')
   assert.equal(wallet.length,m.charges)
   assert.equal(receipt.length,m.notifications)
   assert.equal(wallet.reduce((a,b)=>a+Number(b.value),0),m.totalCents)
   if(test==='wallet')assert(m.before.charges===1 && m.before.notifications===0 && !m.before.paid && m.initial===202)
   if(test==='notify')assert(m.before.charges===1 && m.before.notifications===1 && !m.before.notified && m.before.paid)
   if(test==='history')assert(m.before.charges===1&&m.before.notifications===1)
   const kind=test==='wallet'?'debit':test==='notify'?'notify':''
   const calls=m.requests.filter(x=>x.kind===kind)
   const keys=[1,2].map(version=>calls.find(c=>c.generation===version)?.submitted)
   const effective=[1,2].map(version=>calls.find(c=>c.generation===version)?.effective)
   const journal=new DatabaseSync(join(dir,'store.sqlite'),{readOnly:true})
   try{
    const recorded=journal.prepare('SELECT k,oid FROM effects WHERE kind=? ORDER BY seq').all(kind).map(x=>x.k.replaceAll(x.oid,'{id}'))
    assert.deepEqual(recorded,[...new Set(calls.map(c=>c.effective))],'reported applied keys disagree with SQLite')
   }finally{journal.close()}
   if(!bridge)assert.deepEqual(keys,effective)
   if(kind){
    assert(keys.every(Boolean)&&effective.every(Boolean),'both generations must reach the intended operation')
    if(bridge)assert.equal(effective[0],effective[1])
   }
   scenarios.push({model,id:key,case_exec_id:item.exec,from,to,test,bridge,keys,effective,initial:m.initial,retry:m.retry,duplicate:m.duplicate,
    conflict:m.conflict,status:result.status,charges:m.charges,cents:m.totalCents,notifications:m.notifications,failed:result.checks.filter(c=>!c.pass).map(c=>c.label)})
  }
 }
 assert.equal(scenarios.length,40)
 assert.equal(index.runs.length,40)
 assert.equal(ids.size,40)
 assert.equal(db.size,40)
 assert.equal(containers.size,80)
 const controls=scenarios.filter(x=>x.from===x.to)
 const handovers=scenarios.filter(x=>x.from!==x.to&&!x.bridge)
 const bridged=scenarios.filter(x=>x.bridge)
 assert(controls.length===16&&handovers.length===16&&bridged.length===8)
 assert(controls.every(c=>c.status==='pass'),'invalid same-version control, exclude drill')
 assert(scenarios.every(c=>c.status!=='review'))
 const summarize=rows=>({passed:rows.filter(x=>x.status==='pass').length,total:rows.length,review:rows.filter(x=>x.status==='review').length})
 return {batch,scenarios,executions:ids.size,containers:containers.size,controls:summarize(controls),handovers:summarize(handovers),
  bridged:summarize(bridged),doubleDebit:handovers.filter(x=>x.test==='wallet'&&x.charges>1).length,
  doubleNotify:handovers.filter(x=>x.test==='notify'&&x.notifications>1).length}
}
