// Two explicit foreground commands. No watching, automatic retries or model substitution.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {write,read,stamp} from './lib.mjs'
import {validate,phases,dataDir} from './plan.mjs'
import {permittedJobs} from './audit.mjs'
import {campaignLock} from './collect.mjs'
const [phase,flag]=process.argv.slice(2)
assert(phases.includes(phase)&&flag==='--live-once','explicit pilot / remaining and --live-once required')
const cfg=validate(true)
assert.equal(cfg.attemptsPerJob,1)
assert.equal(cfg.maxConcurrentPerCLI,3)
const jobs=permittedJobs(phase,cfg)
assert(jobs.length,'expansion paused by pilot decision')
assert(!fs.existsSync('.local/repair-140-judge.json'),'judge active')
const token=randomUUID()
write(campaignLock,{phase,token,pid:process.pid,allowed:jobs.map(j=>j.id)})
const run=id=>new Promise(resolve=>{
 const p=spawn(process.execPath,['repair/collect.mjs',id],{env:{...process.env,REPAIR_CAMPAIGN:token},stdio:'inherit'})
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
