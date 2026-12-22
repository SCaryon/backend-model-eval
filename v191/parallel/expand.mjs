// A live schedule amendment adds a pool of three workers to a running batch.
// The original runner and the planned assignments stay byte-for-byte frozen.
import fs from 'node:fs'
import {join}from 'node:path'
import assert from 'node:assert/strict'
import {read,stamp,write,hash,digest}from'../runner/lib.mjs'
import {validate}from'../runner/plan.mjs'
import {develop}from'../runner/develop.mjs'
const [root,s,flag]=process.argv.slice(2)
const cap=Number(s)
assert([6,9].includes(cap)&&flag==='--live-once')
const ctx=validate(root,true)
assert.equal(ctx.plan.policy.lanes,3)
assert(!fs.existsSync(join(root,'anonymous.json')))
const slots=join(root,'submissions')
const marker=join(root,'schedule-'+cap+'.json')
if(cap===9)assert(fs.existsSync(join(root,'schedule-6.json')))
if(!fs.existsSync(marker)){
 assert(fs.existsSync(join(root,'live.lock')))
 write(marker,{plan:digest(ctx.plan),limit:cap,starts:stamp(),existing:fs.readdirSync(slots).sort(),program:hash(process.argv[1])})
}
assert.equal(read(marker).plan,digest(ctx.plan))
const lock=join(root,'extra-'+cap+'.lock')
write(lock,{pid:process.pid})
const queue=ctx.plan.jobs.slice().reverse()
let stop=false
async function worker(n){
 while(!stop&&!fs.existsSync(join(root,'quota.stop'))){
  const job=queue.find(j=>!fs.existsSync(join(slots,j.id)))
  if(!job)return
  console.log(stamp(),'start',n,job.id)
  try{
   // develop reserves submissions/<id> via mkdir before the native client is started.
   const m=await develop(root,ctx,job)
   console.log(stamp(),'sealed',n,job.id,m.status,m.elapsedMS,m.identity,m.failures)
   if(['infrastructure','rerouted'].includes(m.status)){
    stop=true
    if(m.failures.includes('quota')&&!fs.existsSync(join(root,'quota.stop')))write(join(root,'quota.stop'),{at:stamp(),id:job.id})
   }
  }catch(e){
   if(e.code==='EEXIST'&&e.path===join(slots,job.id))continue
   stop=true;process.exitCode=1;console.error(e)
  }
 }
}
try{await Promise.all([cap-3,cap-2,cap-1].map(worker))}
finally{fs.unlinkSync(lock)}
console.log(stamp(),'pool closed',cap,'unstarted',queue.filter(j=>!fs.existsSync(join(slots,j.id))).length)
