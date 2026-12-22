import assert from 'node:assert/strict'
import fs from 'node:fs'
import {write,stamp,read} from './lib.mjs'
import {campaignLock} from './collect.mjs'
import {validate,evidenceDir} from './plan.mjs'
import {permittedJobs,submission} from './audit.mjs'
import {docker} from './judge/build.mjs'
import {evidence} from './judge/run.mjs'

const phase=process.argv[2],cfg=validate()
const jobs=permittedJobs(phase,cfg)
assert(jobs.length,'no jobs approved')
const lock='.local/repair-140-judge.json'
assert(!fs.existsSync(campaignLock),'development active')
const seen=new Set(),used=new Set()
const sealed=jobs.map(job=>({job,...submission(job,cfg,seen)}))
write(lock,{pid:process.pid,phase})
try{
 for(const {job,m,changes} of sealed){
  if(!m.submitted){console.log('not submitted',job.id,m.problems);continue}
  assert.equal(docker('ps','-q'),'','unrelated work is in progress')
  console.log('start',stamp(),job.id)
  const {score:s}=evidence(job.task,evidenceDir(job.id),changes,{used,live:true})
  console.log('verified',job.id,'self',s.self.pass,'rounds',s.wins,'race',s.race?.pass,'detected',s.quality.detected,
   'issues',s.recurring.slice(0,4),'review',s.quality.rows.filter(v=>v.state==='review').length)
 }
}finally{
 if(read(lock).pid===process.pid)fs.unlinkSync(lock)
}
