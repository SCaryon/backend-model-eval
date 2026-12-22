import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {root,raw,tasks,tickets,size,version,anchors,profiles,limits,base,read,stamp,hash,hashes,write,manifest,list,series} from '../common.mjs'
import {calibrate,controls} from '../business/calibrate.mjs'
import {plan} from '../business/plan.mjs'
import {checks,cause} from '../business/catalog.mjs'
import {checkedDecision} from './gate.mjs'

export const configFile=root+'/inputs.json'
export const privateTools='.local/repair-140-tools.json'
export const dataDir=id=>join(root,'submissions',id)
export const evidenceDir=id=>join(raw,id)
const prior=read('runs/lab-150/inputs.json')
export function assignments(phase){
 assert(['pilot','expansion'].includes(phase))
 const list=phase==='pilot'?anchors.map(k=>profiles.find(p=>p.id===k)):profiles.filter(p=>!anchors.includes(p.id))
 const jobs=[]
 for(const n of series)for(let j=0;j<tasks.length;j++)for(let i=0;i<list.length;i++){
  const p=list[(i+n-1)%list.length],task=tasks[(i+j+n-1)%tasks.length]
  // Use the same rotation for both clients and interleave independent work orders.
  jobs.push({id:p.id+'-'+task+'-'+n,profile:p.id,tool:p.tool,effort:p.effort,model:p.model,n,phase,task})
 }
 return jobs
}
export function permitted(cfg,phase){
 if(phase==='pilot')return cfg.jobs
 assert.equal(phase,'expansion')
 const {allowed}=checkedDecision()
 return cfg.extra.filter(x=>allowed.includes(x.task))
}
function programs(){
 return manifest(['workshop/common.mjs','workshop/protocol.md','workshop/protocol.test.mjs','models.mjs','field/lib.mjs','field/collect.mjs',
 'compat/plan.json','repair/lib.mjs','repair/control/marker.go.txt','repair/judge/tests.mjs','repair/judge/box.mjs','repair/judge/build.mjs',
 'repair/judge/Race.Dockerfile','stage1/Dockerfile','lab/common.mjs','runs/lab-150/inputs.json',controls,
 ...list('lab/business','workshop/answer','workshop/fixtures','workshop/runtime','workshop/business','workshop/pilot')])
}
export function specification(){
 const pack=t=>[...series.map(n=>plan(t,n)),plan(t,1,true)].map(({meta,signature})=>({meta,signature}))
 const by=f=>Object.fromEntries(tasks.map(t=>[t,f(t)]))
 return {version,anchors,profiles,tickets,limits,prompt:prior.prompt,flags:prior.flags,cli:prior.cli,
  jobs:assignments('pilot'),extra:assignments('expansion'),maxConcurrentPerCLI:3,attemptsPerJob:1,
  tasks:by(t=>hashes(base(t))),sizes:by(size),plans:by(pack),checks,cause,programs:programs()}
}
function available(choices){
 for(const p of profiles)if(p.tool==='codex'){
  assert(choices.codex.some(c=>c.model===p.model&&c.efforts.includes(p.effort)),p.id)
 }else assert(choices.agy.includes(p.model),p.id)
}
export function validate(cli=false){
 const f=read(configFile)
 const {preparedAt,seenAt,choices,...other}=f
 assert.deepEqual(other,specification())
 available(choices)
 assert.equal(f.jobs.length,36)
 assert.equal(f.extra.length,135)
 assert.equal(new Set([...f.jobs,...f.extra].map(j=>j.id)).size,171)
 assert(Date.parse(preparedAt)>=Date.parse(read(controls).finished))
 assert(Date.parse(preparedAt)>=Date.parse(seenAt)&&Date.parse(preparedAt)-Date.parse(seenAt)<3600000)
 if(cli)for(const [k,p] of Object.entries(read(privateTools)))assert.equal(hash(p),f.cli[k].sha256,'CLI changed')
 return f
}
function prepare(){
 assert(!fs.existsSync(configFile)&&!fs.existsSync(root+'/submissions'))
 calibrate()
 const paths=read(privateTools)
 const call=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']}).trim()
 const cli=Object.fromEntries(Object.entries(paths).map(([k,path])=>[k,{version:call(path,['--version']),sha256:hash(path)}]))
 assert.deepEqual(cli,prior.cli)
 const c=read('.local/models.json')
 assert(Date.now()-Date.parse(c.checkedAt)<3600000&&c.cli===cli.codex.version)
 const choices={codex:c.models.filter(row=>profiles.some(p=>p.model===row.model)),
  agy:call(paths.agy,['models']).split('\n').map(s=>s.trim().split(/\s+/)[0]).filter(s=>profiles.some(p=>p.model===s))}
 available(choices)
 const spec=specification()
 assert.equal(new Set([...spec.jobs,...spec.extra].map(x=>x.id)).size,171)
 write(configFile,{...spec,choices,seenAt:c.checkedAt,preparedAt:stamp()})
 validate(true)
 console.log('Frozen',hash(configFile),spec.sizes)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='prepare')prepare()
 else if(process.argv[2]==='check'){const f=validate();console.log(f.jobs.length,hash(configFile),f.sizes)}
 else throw Error('use prepare or check')
}
