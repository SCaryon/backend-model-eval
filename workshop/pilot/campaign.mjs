// Each invocation only visits unstarted positions in one authorized phase. No automatic retries or model substitution.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {write,read,stamp} from './lib.mjs'
import {validate,dataDir,permitted} from './plan.mjs'
import {calibrate} from '../business/calibrate.mjs'
import {campaignLock} from './collect.mjs'
const [phase,flag]=process.argv.slice(2)
assert(flag==='--live-once','explicit --live-once required')
const cfg=validate(true)
assert.equal(cfg.attemptsPerJob,1)
assert.equal(cfg.maxConcurrentPerCLI,3)
calibrate()
const jobs=permitted(cfg,phase)
assert(jobs.length>0&&jobs.length===(phase==='pilot'?36:45*new Set(jobs.map(j=>j.task)).size))
assert(!fs.existsSync('.local/workshop-160-active.json'),'judge active')
const token=randomUUID()
write(campaignLock,{phase,token,pid:process.pid,allowed:jobs.map(j=>j.id)})
const run=id=>new Promise(resolve=>{
 const p=spawn(process.execPath,['workshop/pilot/collect.mjs',id],{env:{...process.env,WORKSHOP160_CAMPAIGN:token},stdio:'inherit'})
 p.once('error',()=>resolve(2))
 p.once('exit',code=>resolve(code??2))
})
async function collect(tool){
 const queue=jobs.filter(j=>j.tool===tool&&!fs.existsSync(dataDir(j.id)))
 let failures=0
 async function lane(){
  while(queue.length&&failures<2){
   const job=queue.shift()
   const status=await run(job.id)
   if(status!==0){failures++;process.exitCode=1}
  }
 }
 await Promise.all(Array.from({length:cfg.maxConcurrentPerCLI},lane))
 console.log(stamp(),tool,'queue remaining',queue.length,'failed',failures)
}
try{
 await Promise.all(['agy','codex'].map(collect))
}finally{
 if(read(campaignLock).token===token)fs.unlinkSync(campaignLock)
}
