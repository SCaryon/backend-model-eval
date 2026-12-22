// Begin verification of an immutable submission without waiting for other
// developers. Only the sealed bytes and frozen inputs enter the build.
import fs from 'node:fs'
import {join}from 'node:path'
import {spawn}from 'node:child_process'
import assert from 'node:assert/strict'
import {item}from './grade.mjs'
import {attempt}from '../runner/judge.mjs'
import {hash,digest,stamp,read,write,source}from '../runner/lib.mjs'
import {validate}from './context.mjs'
const [path,mode,id]=process.argv.slice(2)
const ctx=validate(path)
const marker=join(path,'stream.json')
const lanes=ctx.plan.provider==='codex'?1:3
const file=(x,ext)=>join(path,'progress',x+'.'+ext)
function sealed(job){
 const dir=join(path,'submissions',job.id)
 const f=join(dir,'attempt.json')
 if(!fs.existsSync(f))return null
 const r=read(f)
 if(!r.sealedAt)return null
 assert.equal(r.plan,digest(ctx.plan))
 assert.deepEqual(r.job,job)
 assert.equal(r.status,attempt(r))
 assert.equal(r.receipt,digest(read(join(dir,'patch/receipt.json'))))
 assert.equal(r.eventsHash,hash(join(dir,'events.jsonl')))
 assert.match(r.anonymous,/^[a-z0-9-]{36}$/)
 return r
}
if(mode==='worker'){
 const row=sealed(ctx.plan.jobs.find(j=>j.id===id))
 assert(row&&Date.parse(row.sealedAt)<=Date.now())
 const out=join(path,'evidence',row.anonymous+'.json.gz')
 const v=item(path,ctx,row,fs.existsSync(out))
 const log=read(out)
 assert(Date.parse(log.started)>=Date.parse(row.sealedAt))
 assert(Date.parse(log.started)>=Date.parse(read(marker).starts))
 write(file(row.anonymous,'json'),v,true)
 console.log(stamp(),v.id,v.task,v.status,v.issues.join('/'))
}else{
 assert.equal(mode,'run')
 if(!fs.existsSync(marker))write(marker,{starts:stamp(),plan:digest(ctx.plan),policy:'grade each sealed submission immediately',lanes})
 assert.equal(read(marker).plan,digest(ctx.plan))
 const lock=join(path,'verifier.lock')
 write(lock,{pid:process.pid})
 const busy=new Set(),bad=new Set()
 function work(row){
  const k=row.anonymous
  busy.add(k)
  write(file(k,'active'),{started:stamp()},true)
  const job=spawn(process.execPath,[join(source,'parallel/stream.mjs'),path,'worker',row.job.id],{stdio:'inherit'})
  job.once('exit',code=>{
   if(code!==0){bad.add(k);console.error('verification stopped for',k,code)}
   busy.delete(k)
   fs.unlinkSync(file(k,'active'))
  })
 }
 try{
  const complete=new Map()
  while(true){
   for(const j of ctx.plan.jobs)if(!complete.has(j.id)){
    const row=sealed(j)
    if(row)complete.set(j.id,row)
   }
   for(const row of [...complete.values()].sort((a,b)=>a.sealedAt.localeCompare(b.sealedAt))){
    if(busy.size>=lanes)break
    const k=row.anonymous
    if(!busy.has(k)&&!bad.has(k)&&!fs.existsSync(file(k,'json')))work(row)
   }
   if(!busy.size&&complete.size===ctx.plan.jobs.length)break
   if(!busy.size&&bad.size)break
   await new Promise(done=>setTimeout(done,2500))
  }
  assert.equal(bad.size,0)
 }finally{fs.unlinkSync(lock)}
}
