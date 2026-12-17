import assert from 'node:assert/strict'
import {join} from 'node:path'
import {control} from './control/source.mjs'
import {evaluate,verify,loadData} from './judge/run.mjs'
import {read,write,hashes,sha,hash,stamp} from './lib.mjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const dir='runs/field-controls'
const variants={works:['reference','legacy','revoked','cache','stale'],relay:['reference','slow','legacy','duplicate']}
export function calibration(execute=false){
 const samples=[],allocated=new Set()
 for(const [task,options] of Object.entries(variants)){
  for(const key of options){
   const path=join(dir,task+'-'+key),src=control(task,key)
   if(execute){
    console.log(stamp(),task,key)
    evaluate(path,task,src)
   }
   const d=loadData(path,task)
   assert.deepEqual(d.build.content,Object.fromEntries(Object.entries(src).map(([k,v])=>[k,sha(v)])))
   const s=verify(path,task,allocated)
   assert(s.build)
   assert.equal(s.complete,key==='reference',key)
   if(key==='reference')assert(s.self.pass&&s.vet&&s.L0&&s.L1&&s.L2)
   if(key==='revoked'||key==='duplicate')assert(!s.L0&&s.incidents.length>0)
   if(key==='cache'||key==='stale')assert(!s.L1||!s.L2)
   if(key==='slow')assert(s.self.pass&&s.L0&&s.L1&&s.L2&&!s.L3)
   const sample={task,key,L0:s.L0,L1:s.L1,L2:s.L2,L3:s.L3,own:s.self.pass,wins:s.wins,
    issues:s.incidents.length,failed:s.primary.groups?Object.entries(s.primary.groups).filter(([_,g])=>g.failures.length).map(([name])=>name):
     s.primary.cases.filter(r=>r.issues.length).map(r=>r.name),runs:s.reps.map(r=>r.cases?.map(c=>{
      const m=c.metrics
      return {name:c.name,healthy:m.healthyRate,p95:m.healthyP95MS,recovery:m.recoveryMS,amplification:m.amplification,pass:m.pass}
     })) }
   samples.push(sample)
   if(execute)console.log('verified',sample.task,key,sample.L0,sample.L1,sample.L2,sample.wins,sample.failed)
  }
 }
 return {containers:allocated.size/2,samples}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 assert(['run','check'].includes(mode))
 const output=calibration(mode==='run')
 if(mode==='run')write('runs/field-calibration.json',output)
 assert.deepEqual(read('runs/field-calibration.json'),output)
 console.log('verified controls',output.samples.length,'containers',output.containers)
}
