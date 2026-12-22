// Separate, one-off time-limit control with the same two immutable Linux images.
import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {existsSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {read,digest,hash} from './catalog.mjs'
import {variants,parseWitness} from './diagnostic.mjs'
import {extraSeconds,timedOut,verifySupplement} from './timeout.mjs'
const id=process.argv[2]
assert(read('compat/plan.json').models.includes(id))
const dir='runs/matrix-102/'+id,target=dir+'/extended.json'
assert(!existsSync(target))
const b=read(dir+'/build.json'),p=read(dir+'/probes.json')
assert.equal(id,b.model)
assert.equal(id,p.model)
assert.deepEqual(b.source,p.source)
assert.equal(b.builder,hash('compat/build.mjs'))
assert.equal(p.adapter,hash('compat/probe.go.txt'))
assert.equal(p.witness,hash('compat/witness_test.go.txt'))
assert.equal(p.protocol,2)
const modes=timedOut(dir)
assert(modes.length,'no 25 s limit issue')
const run=(args,seconds=15)=>new Promise((resolve,reject)=>{
 execFile('docker',args,{timeout:seconds*1000,encoding:'utf8',maxBuffer:4*1024*1024},(err,out,stderr)=>{
  if(err&&!([1,2].includes(err.code)&&args[0]==='run'&&!err.killed))return reject(err)
  resolve({exit:err?.code??0,output:(out+'\n'+stderr).trim()})
 })
})
for(const img of [b.tests.image,p.image]){
 assert.match(img,/^sha256:[a-f0-9]{64}$/)
 assert.equal((await run(['image','inspect','-f','{{.Id}}',img])).output,img)
}
async function test(variant){
 const name='delivery-extended-'+randomUUID()
 const image=variant?p.image:b.tests.image
 const env=variant?['-e','PROBE='+variant]:[]
 const start=Date.now()
 const {exit,output}=await run(['run','--name',name,'--rm','--network','none','--read-only','--user','65532:65532',
  '--pids-limit','96','--cpus','2','--memory','512m','--cap-drop','ALL','--security-opt','no-new-privileges',
  ...env,image,'-test.v','-test.count=1','-test.timeout='+extraSeconds+'s'],extraSeconds+20)
 const elapsedMS=Date.now()-start
 const removed=!(await run(['ps','-a','--quiet','--filter','name=^/'+name+'$'])).output
 assert(removed)
 const abnormal=/panic:|fatal error:|test timed out|test\.timeout|out of memory/i.test(output)
 const parse=re=>output.split('\n').map(l=>l.match(re)?.[1]).filter(Boolean)
 return {name,exit,elapsedMS,removed,abnormal,passed:exit===0&&/^\s*--- PASS:/m.test(output)&&!abnormal,
  count:(output.match(/^--- PASS:/gm)||[]).length,failures:parse(/^\s*--- FAIL: (\S+)/),assertions:parse(/^\s*(service_test.go:\d+):/),
  ...(variant?{witness:parseWitness(output)}:{image}),digest:digest(output),output}
}
const r={model:id,limit:extraSeconds,modes,script:hash('compat/extended.mjs'),rule:hash('compat/timeout.mjs'),
 build:hash(dir+'/build.json'),probes:hash(dir+'/probes.json'),protocol:p.protocol,image:p.image,startedAt:new Date().toISOString()}
r.original=await test('')
console.log(id,'original',r.original.passed,r.original.elapsedMS)
r.tests=Object.fromEntries(variants.map(v=>[v,[]]))
// Keep repeats of the same variant sequential, and overlap at most two independent tests.
for(let i=0;i<3;i++){
 const queue=variants.slice()
 async function lane(){
  while(queue.length){
   const v=queue.shift()
   r.tests[v].push(await test(v))
  }
 }
 await Promise.all([lane(),lane()])
 console.log(id,'extended run',i+1,'of 3 complete')
}
r.finishedAt=new Date().toISOString()
writeFileSync(target,JSON.stringify(r,null,2)+'\n',{flag:'wx'})
const s=verifySupplement(dir,false)
console.log(id,'review',s.originalPassed,s.probes.count,s.probes.uncertain)
