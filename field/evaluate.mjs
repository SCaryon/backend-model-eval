import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {join} from 'node:path'
import {stamp,write,read} from './lib.mjs'
import {campaignLock} from './collect.mjs'
import {submission,checkGate} from './audit.mjs'
import {validate,phases,evidenceDir} from './plan.mjs'
import {evaluate} from './judge/run.mjs'

const phase=process.argv[2]
assert(phases.includes(phase),'use pilot | remaining')
const cfg=validate()
if(phase==='remaining')checkGate()
const lock='.local/field-130-judge.json'
assert(!fs.existsSync(campaignLock),'coding still active')
const seen=new Set()
const ready=cfg.jobs.filter(j=>j.phase===phase).map(job=>({job,...submission(job,cfg,seen)}))
write(lock,{pid:process.pid,phase})
try{
 for(const {job,changes,m} of ready){
  if(!m.submitted){console.log('no submission',job.id);continue}
  const active=execFileSync('docker',['ps','-q'],{encoding:'utf8',timeout:20000}).trim()
  assert(!active,'another container is running. Keep it intact and resume the remaining measurements after it exits.')
  console.log('assess',job.id,stamp())
  const result=evaluate(evidenceDir(job.id),job.task,changes)
  console.log('result',job.id,'self',result.self.pass,'layers',result.L0,result.L1,result.L2,result.L3,'wins',result.wins)
 }
}finally{
 if(read(lock).pid===process.pid)fs.unlinkSync(lock)
}
