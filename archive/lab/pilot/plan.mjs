import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {root,raw,version,anchors,profiles,limits,base,read,stamp,hash,hashes,write,manifest,list,series,txt,tree} from '../common.mjs'
import {calibrate,controls} from '../business/calibrate.mjs'
import {variants} from '../business/reference.mjs'
import {plan} from '../business/scenarios.mjs'

export const configFile=join(root,'inputs.json')
export const privateTools='.local/repair-140-tools.json'
export const dataDir=id=>join(root,'submissions',id)
export const evidenceDir=id=>join(raw,id)
export const chosen=anchors.map(k=>profiles.find(p=>p.id===k))
export const prior=read('runs/repair-140/inputs.json')
export function assignments(){
 return series.flatMap(n=>chosen.map((_,i)=>{
  const p=chosen[(i+n-1)%chosen.length],task='desk'
  return {id:p.id+'-'+task+'-'+n,profile:p.id,model:p.model,effort:p.effort,tool:p.tool,phase:'pilot',n,task}
 }))
}
export function programs(){
 return manifest(['lab/common.mjs','lab/protocol.md','field/collect.mjs','field/lib.mjs','models.mjs','compat/plan.json',
 'stage1/Dockerfile','repair/judge/Race.Dockerfile','repair/control/marker.go.txt','repair/lib.mjs','repair/judge/tests.mjs',
 'repair/judge/build.mjs','repair/judge/box.mjs','runs/repair-140/inputs.json',controls,
 ...list('lab/business','lab/runtime','lab/pilot')])
}
export function size(){
 const files=tree('lab/desk').filter(p=>p.endsWith('.go'))
 const lines=xs=>xs.reduce((s,p)=>s+txt('lab/desk/'+p).trimEnd().split('\n').length,0)
 const src=files.filter(f=>!f.endsWith('_test.go'))
 const result={files:files.length,lines:lines(files),sourceFiles:src.length,sourceLines:lines(src),tests:lines(files)-lines(src)}
 assert(result.sourceLines>=3000&&result.lines<=6000)
 return result
}
function spec(){
 const plans=[...series.map(n=>plan(n)),plan(1,true)].map(p=>({signature:p.signature,meta:p.meta}))
 return {version,anchors,profiles:chosen,jobs:assignments(),prompt:prior.prompt,flags:prior.flags,limits,variants,plans,
  cli:prior.cli,maxConcurrentPerCLI:3,attemptsPerJob:1,tasks:{desk:hashes(base('desk'))},size:size(),programs:programs()}
}
function available(choices){
 for(const p of chosen){
  if(p.tool==='codex')assert(choices.codex.some(r=>r.model===p.model&&r.efforts.includes(p.effort)),p.id)
  else assert(choices.agy.includes(p.model),p.id)
 }
}
export function validate(cli=false){
 const f=read(configFile)
 const {preparedAt,seenAt,choices,...other}=f
 assert.deepEqual(other,spec())
 available(choices)
 assert.equal(f.jobs.length,12)
 assert.equal(new Set(f.jobs.map(j=>j.id)).size,12)
 assert(Date.parse(preparedAt)>=Date.parse(read(controls).finished))
 assert(Date.parse(preparedAt)>=Date.parse(seenAt)&&Date.parse(preparedAt)-Date.parse(seenAt)<3600000)
 if(cli)for(const [k,p] of Object.entries(read(privateTools)))assert.equal(hash(p),f.cli[k].sha256,'CLI changed')
 return f
}
function prepare(){
 assert(!fs.existsSync(configFile)&&!fs.existsSync(join(root,'submissions')))
 calibrate()
 const locations=read(privateTools)
 const call=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']}).trim()
 const cli=Object.fromEntries(Object.entries(locations).map(([t,f])=>[t,{version:call(f,['--version']),sha256:hash(f)}]))
 assert.deepEqual(cli,prior.cli)
 const catalog=read('.local/models.json')
 assert(Date.now()-Date.parse(catalog.checkedAt)<3600000&&catalog.cli===cli.codex.version)
 const choices={codex:catalog.models.filter(row=>chosen.some(p=>p.model===row.model)),
  agy:call(locations.agy,['models']).split('\n').map(s=>s.trim().split(/\s+/)[0]).filter(s=>chosen.some(p=>p.model===s))}
 available(choices)
 const f={...spec(),choices,seenAt:catalog.checkedAt,preparedAt:stamp()}
 write(configFile,f)
 validate(true)
 console.log('Frozen',hash(configFile),f.size)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv[2]==='prepare')prepare()
 else if(process.argv[2]==='check'){const f=validate();console.log(f.jobs.length,hash(configFile),f.size)}
 else throw Error('use prepare or check')
}
