// Matched counterfactual: keep exactly the same 60 pairs, but apply the operation key already present in the external ledger.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fork,execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {read,hash} from './catalog.mjs'
import {runner,swapPlan} from './swap-plan.mjs'
const [name,initial='swap-102']=process.argv.slice(2)
assert.match(initial,/^[a-z0-9-]{2,45}$/)
assert.match(name||'',/^[a-z0-9-]{2,45}$/)
const source=join('runs',initial),base=resolve('runs',name)
const plan=read(join(source,'scope.json')).plan
const input=read(join(source,'protocol.json')),original=read(join(source,'index.json'))
assert.deepEqual(plan,swapPlan())
assert.equal(original.protocol,hash(join(source,'protocol.json')))
assert.equal(input.scope,hash(join(source,'scope.json')))
assert.equal(original.records.length,98)
const pairs=plan.trials.filter(x=>x.from!==x.to)
assert.equal(pairs.length,60)
for(const t of plan.trials.filter(x=>x.from===x.to))assert.equal(original.records.find(x=>x.id===t.id).status,'pass')
for(const [id,{image}] of Object.entries(input.available)){
 assert.match(image,/^sha256:[0-9a-f]{64}$/)
 assert.equal(execFileSync('docker',['image','inspect','-f','{{.Id}}',image],{encoding:'utf8',timeout:12000}).trim(),image,id)
}
const save=(file,obj)=>fs.writeFileSync(join(base,file),JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
const env=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const run=job=>new Promise((finish,reject)=>{
 const child=fork(runner,[JSON.stringify(job)],{env,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','ignore','inherit','ipc']})
 const names=[]
 child.on('message',m=>{if(m.type==='container'&&/^delivery-[0-9a-f-]{36}$/.test(m.name))names.push(m.name)})
 const timer=setTimeout(()=>child.kill('SIGKILL'),90000)
 child.once('exit',code=>{
  clearTimeout(timer)
  if(code!==0){
   for(const name of names)try{execFileSync('docker',['kill',name],{stdio:'ignore',timeout:12000})}catch{}
   return reject(Error('interrupted worker '+job.id))
  }
  try{
   const file=join(job.dir,'result.json'),r=read(file)
   assert.equal(r.pid,child.pid)
   assert.equal(r.case_exec_id,job.case_exec_id)
   assert.equal(r.id,job.id)
   assert(r.cleanStart&&r.containers.every(c=>c.verified&&c.removed))
   assert.deepEqual(r.containers.map(c=>c.image),[job.image,job.next])
   finish({id:job.id,exec:r.case_exec_id,status:r.status,sha:hash(file)})
  }catch(e){reject(e)}
 })
})
const lock='.local/current-docker-evaluation.lock'
const fd=fs.openSync(lock,'wx')
try{
 fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch:name}))
 fs.mkdirSync(base)
 const records=[]
 save('protocol.json',{startedAt:new Date().toISOString(),script:hash('compat/retained.mjs'),scope:input.scope,
  index:hash(join(source,'index.json')),method:'Reuse first applied key per (order, operation) for all direct pairs. No change to the service images.',bridge:true,pairs})
 for(const t of pairs){
  const dir=join(base,t.id)
  fs.mkdirSync(dir)
  const job={...t,dir,case_exec_id:randomUUID(),runtime:plan.hashes[runner],image:input.available[t.from].image,
   next:input.available[t.to].image,bridge:true}
  records.push(await run(job))
  if(records.length%15===0)console.log(records.length,'of',pairs.length)
 }
 save('index.json',{protocol:hash(join(base,'protocol.json')),records})
 console.log('Completed',records.length,'passes',records.filter(r=>r.status==='pass').length,'review',records.filter(r=>r.status==='review').length)
}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
