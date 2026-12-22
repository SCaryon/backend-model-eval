import assert from 'node:assert/strict'
import {join}from'node:path'
import fs from 'node:fs'
import {randomUUID}from 'node:crypto'
import {read,stamp,write}from '../runner/lib.mjs'
import {validate,taskInput}from './plan.mjs'
import {develop}from './develop.mjs'
const [path,flag]=process.argv.slice(2)
assert(path&&flag==='--live-once','explicit live invocation required')
const ctx=validate(path,true),{plan}=ctx
const token=randomUUID(),lock=join(path,'live.lock')
for(const task of plan.tasks)taskInput(ctx,task)
fs.mkdirSync(join(path,'submissions'),{recursive:true})
write(lock,{token,pid:process.pid})
try{
 const queue=plan.jobs.filter(job=>!fs.existsSync(join(path,'submissions',job.id)))
 let interrupted=0,completed=plan.jobs.length-queue.length
 async function lane(n){
  while(queue.length&&interrupted<2){
   const job=queue.shift()
   console.log(stamp(),'start',n,job.id)
   try{
    const m=await develop(path,ctx,job)
    completed++
    console.log(stamp(),'sealed',n,job.id,completed,m.status,Math.round(m.elapsedMS/1000),m.failures,m.identity)
    if(['infrastructure','rerouted'].includes(m.status))interrupted+=m.failures.includes('quota')?2:1
   }catch(e){interrupted=2;console.error(e);process.exitCode=1}
  }
 }
 await Promise.all(Array.from({length:plan.policy.lanes},(_,i)=>lane(i)))
 console.log('total',completed,'pending',queue.length)
 if(queue.length||completed!==plan.jobs.length)process.exitCode=1
}finally{if(read(lock).token===token)fs.unlinkSync(lock)}
