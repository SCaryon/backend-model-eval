import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import {base,pathFor,root,tasks,ids,pins,policy} from '../catalog.mjs'
import {hashes,read,hash,sha,tree,write,stamp} from '../../field/lib.mjs'
import {archive} from '../sources/bundle.mjs'
import {checked} from '../controls/probes.mjs'
export const configFile=root+'/inputs.json'
export const privateTools=base+'/cli.json'
export const dataDir=id=>join(root,'submissions',id)
const cfg=read('v19/runner/develop.json')
assert.deepEqual(cfg.profiles.map(p=>p.id),ids)
export function assignments(){
 const jobs=[]
 for(let b=0;b<ids.length;b++)for(let n=0;n<tasks.length;n++){
  const task=tasks[(n+4*b)%tasks.length]
  const p=cfg.profiles[(tasks.indexOf(task)+b)%ids.length]
  jobs.push({id:p.id+'-'+task+'-1',profile:p.id,tool:p.tool,effort:p.effort,model:p.model,n:1,phase:'pilot',task})
 }
 return jobs
}
export function permitted(f,phase){
 assert.equal(phase,'pilot')
 assert.deepEqual(f.jobs,assignments())
 return f.jobs
}
const byTask=fn=>Object.fromEntries(tasks.map(t=>[t,fn(t)]))
const digest=f=>Object.fromEntries(f.map(p=>[p,hash(p)]))
export const programs=()=>digest(['field/lib.mjs','compat/plan.json',...tree('v19').filter(p=>!p.startsWith('report/')).map(p=>'v19/'+p)])
export const controls=t=>root+'/controls/'+t+'.json.gz'
export const signature=map=>sha(JSON.stringify(map))
export function validate(live=false){
 const f=read(configFile)
 assert.equal(f.version,'1.9.0-pilot')
 assert.deepEqual(f.programs,programs())
 assert.equal(f.materials,hash(archive))
 assert.deepEqual(f.policy,policy)
 assert.deepEqual(f.pins,pins)
 for(const [k,v] of Object.entries(cfg))assert.deepEqual(f[k],v)
 for(const p of cfg.profiles)assert(f.choices.some(c=>c.model===p.model&&c.efforts.includes(p.effort)))
 assert(Date.parse(f.preparedAt)>=Date.parse(f.seenAt)&&Date.parse(f.preparedAt)-Date.parse(f.seenAt)<3600000)
 const jobs=permitted(f,'pilot')
 assert.equal(new Set(jobs.map(j=>j.id)).size,24)
 for(const t of tasks){
  assert.deepEqual(jobs.filter(j=>j.task===t).map(j=>j.profile).sort(),ids.slice().sort())
  assert.equal(hash(controls(t)),f.controls[t])
  const checks=read(controls(t))
  checked(t,checks)
  assert(Object.values(checks).every(c=>Date.parse(c.end)<=Date.parse(f.preparedAt)))
  if(live)assert.deepEqual(hashes(pathFor(t)),f.tasks[t])
 }
 if(live)assert.equal(hash(read(privateTools).codex),f.cli.codex.sha256,'CLI changed')
 return f
}
function prepare(){
 assert(!fs.existsSync(configFile)&&!fs.existsSync(root+'/submissions'))
 const exe=read(privateTools).codex
 const version=execFileSync(exe,['--version'],{encoding:'utf8',timeout:45000}).trim()
 const c=read(base+'/models.json')
 assert(Date.now()-Date.parse(c.checkedAt)<3600000&&c.cli===version)
 const choices=c.models.filter(row=>cfg.profiles.some(p=>p.model===row.model))
 const spec={materials:hash(archive),version:'1.9.0-pilot',primary:['astra62-high','astra63-high'],pins,policy,...cfg,
  cli:{codex:{version,sha256:hash(exe)}},choices,seenAt:c.checkedAt,
  jobs:assignments(),maxConcurrentPerCLI:policy.lanes,attemptsPerJob:policy.attempts,
  tasks:byTask(t=>hashes(pathFor(t))),reference:byTask(t=>signature(hashes(pathFor(t,'after')))),
  controls:byTask(t=>hash(controls(t))),programs:programs(),preparedAt:stamp()}
 write(configFile,spec)
 validate(true)
 console.log('Frozen',spec.jobs.length,hash(configFile))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='prepare')prepare()
 else if(process.argv[2]==='check')console.log(validate().jobs.length,hash(configFile))
 else throw Error('use prepare or check')
}
