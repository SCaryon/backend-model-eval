import {historicalHash} from './archive.mjs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {read,hash} from './catalog.mjs'
import {reconcile} from './audit.mjs'
import {summarize} from './judge.mjs'

export function verifyShapes(models,batch='shapes-101'){
 const root=join('runs',batch),src=join(root,'protocol.json')
 if(!existsSync(src))return null
 const protocol=read(src)
 for(const [file,sha] of Object.entries(protocol.hashes))assert.equal(batch==='shapes-101'?historicalHash(file):hash(file),sha)
 assert.equal(protocol.cases.length,12)
 const ids=new Set(),dbs=new Set(),containers=new Set(),rows=[]
 for(const m of models){
  const dir=join(root,m.id)
  if(!existsSync(join(dir,'index.json')))continue
  const data=read(join(dir,'index.json'))
  assert.equal(data.protocol,hash(src))
  assert.equal(data.model,m.id)
  assert.equal(data.image,read(join('runs',m.batch,m.id,'build.json')).image)
  assert.equal(data.records.length,12)
  const cases=[]
  for(const trial of protocol.cases){
   const item=data.records.find(x=>x.id===trial.id)
   assert(item)
   const base=join(dir,trial.id),result=join(base,'result.json')
   assert.equal(hash(result),item.sha)
   const r=read(result),meta=r.metrics
   assert.equal(r.id,trial.id)
   assert.equal(r.model,m.id)
   assert.equal(r.case_exec_id,item.exec)
   assert.equal(r.status,item.status)
   assert.equal(r.runtime,protocol.hashes['compat/shape-worker.mjs'])
   assert.equal(meta.route,trial.route)
   assert.equal(meta.field,trial.field)
   assert.deepEqual(meta.bad,trial.bad)
   assert(r.cleanStart&&r.containers.length===1)
   const c=r.containers[0]
   assert(c.removed&&c.verified&&c.image===data.image)
   ids.add(r.case_exec_id);dbs.add(r.db_identity);containers.add(c.id)
   for(const file of ['store.sqlite','evidence.json'])assert.equal(hash(join(base,file)),r.files[file])
   const e=read(join(base,'evidence.json'))
   reconcile(join(base,'store.sqlite'),e)
   assert.equal(e.suppressed,0)
   assert.equal(e.events.filter(x=>x.type==='http').length,meta.events.length)
   for(const p of meta.events)assert(e.events.some(y=>y.type==='http'&&y.rid===p.rid&&y.status===p.status))
   const denied=meta.events.find(x=>x.direction==='deny')
   if(r.status==='pass')assert(r.checks.every(c=>c.pass)&&denied?.status===422&&!meta.dirty&&meta.events.every(x=>x.verdict==='pass'))
   cases.push({id:trial.id,status:r.status,dirty:meta.dirty,negative:denied?.status,events:meta.events,exec:item.exec,
    failed:r.checks.filter(c=>!c.pass).map(c=>c.label)})
  }
  rows.push({id:m.id,passed:cases.filter(x=>x.status==='pass').length,review:cases.filter(x=>x.status==='review').length,
   dirty:cases.filter(x=>x.dirty).length,summary:summarize(cases.flatMap(x=>x.events)),cases})
 }
 assert.equal(ids.size,rows.length*12)
 assert.equal(dbs.size,ids.size)
 assert.equal(containers.size,ids.size)
 return {rows,batch,trials:protocol.cases,environments:ids.size,complete:rows.filter(x=>x.passed===12).length}
}
