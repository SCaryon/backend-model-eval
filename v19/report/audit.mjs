// Offline evidence audit. Does not start a CLI, a compiler or a container.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {read,sha,hash,tree} from '../../field/lib.mjs'
import {tasks,packages,root,report} from '../catalog.mjs'
import {verify,evidence,frozen} from '../runner/judge.mjs'
import {controls,signature,validate,configFile} from '../runner/plan.mjs'
import {alternatives} from '../controls/probes.mjs'
import {unpack} from '../sources/bundle.mjs'

const sorted=m=>Object.fromEntries(Object.keys(m).sort().map(k=>[k,m[k]]))
export function basics(){
 const f=validate(),all=unpack(),{objects}=read(root+'/materials.json.gz')
 for(const t of tasks){
  assert.deepEqual(all[t].before,f.tasks[t])
  assert.equal(signature(all[t].after),f.reference[t])
  const ctl=read(controls(t))
  for(const [kind,q] of Object.entries(ctl)){
   const files={...all[t][q.side]}
   if(['mutant','variant'].includes(kind)){
    // Read the original bytes from the sealed archive. No local working copy is needed.
    const {file,from,replacement}=changeFor(t,kind)
    for(const p of packages(t)){
     const k=p+'/'+file
     const s=Buffer.from(objects[files[k]],'base64').toString()
     assert.equal(s.split(from).length,2)
     files[k]=sha(s.replace(from,replacement))
    }
   }
   for(const p of packages(t)){
    const code=fs.readFileSync('v19/observe/'+t+'.go.txt','utf8').replace(/^package v1\n/,'package '+p.split('/').at(-1)+'\n')
    files[p+'/v19_private_test.go']=sha(code)
   }
   assert.equal(q.tree,signature(sorted(files)),t+' '+kind)
   assert(Date.parse(q.start)<=Date.parse(q.end))
  }
 }
 return f
}
function changeFor(t,kind){
 const [file,from,good,bad]=alternatives[t]
 return {file,from,replacement:kind==='variant'?good:bad}
}
export function audit(){
 const f=basics(),results=verify(f)
 assert.deepEqual(tree(root+'/evidence'),results.map(({v})=>v.id+'.json.gz').sort())
 const n=results.filter(({v})=>v.delivered===null).length
 assert.equal(results.length,f.jobs.length)
 const intervals=[]
 for(const {job,v,m} of results){
  if(v.status==='ready')assert(m.submitted&&m.sessionHash)
  for(const name of ['exam','self','backtest']){
   const run=read(evidence(v.id))[name];if(!run)continue
   assert(Date.parse(run.start)<=Date.parse(run.end))
   for(const item of run.results)assert(item.ms>0&&Number.isInteger(item.code))
  }
  intervals.push([Date.parse(m.startedAt),1],[Date.parse(m.finishedAt),-1])
 }
 let live=0,peak=0
 for(const [,n] of intervals.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){live+=n;peak=Math.max(peak,live)}
 assert(peak<=f.maxConcurrentPerCLI)
 return {jobs:results.length,missing:n,peak,inputs:hash(configFile),anonymous:hash(frozen)}
}
const manifest=report+'/sha256.txt'
function sealText(){
 const files=['field/lib.mjs','compat/plan.json',...[root,report,'v19'].flatMap(d=>tree(d).map(k=>d+'/'+k))]
 return files.filter(p=>p!==manifest).sort().map(p=>hash(p)+'  '+p+'\n').join('')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]||'verify'
 if(mode==='controls')console.log('inputs and controls OK',basics().jobs.length)
 else{
  console.log(audit())
  if(mode==='seal')fs.writeFileSync(manifest,sealText(),{flag:'wx'})
  else if(mode==='verify')assert(fs.readFileSync(manifest,'utf8')===sealText(),'release hash mismatch')
  else assert.equal(mode,'check')
 }
}
