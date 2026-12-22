// An independent sandbox for each same-contract handover. Uses the exact worker from the earlier cross-version exercise.
import {fork,execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {read,hash} from './catalog.mjs'
import {swapPlan,runner} from './swap-plan.mjs'

const [mode,batch,source='matrix-102']=process.argv.slice(2)
assert.match(source,/^[a-z0-9-]{2,45}$/)
assert.match(batch||'',/^[a-z0-9-]{2,45}$/)
assert(['freeze','run'].includes(mode))
const root=resolve('runs',batch)
const save=(file,obj)=>fs.writeFileSync(join(root,file),JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
if(mode==='freeze'){
 const plan=swapPlan()
 fs.mkdirSync(root)
 save('scope.json',{source,frozenAt:new Date().toISOString(),plan})
 console.log('Frozen',plan.trials.length,'service replacement tests')
 process.exit()
}
const data=read(join(root,'scope.json'))
assert.equal(data.source,source)
assert.deepEqual(data.plan,swapPlan())
const available={},skipped=[],records=[]
const env=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const docker=(...cmd)=>execFileSync('docker',cmd,{stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:18000}).trim()
const spawnOne=job=>new Promise((resolve,reject)=>{
 const proc=fork(runner,[JSON.stringify(job)],{env,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','pipe','inherit','ipc']})
 const ids=[]
 proc.stdout.resume()
 const timer=setTimeout(()=>proc.kill('SIGKILL'),90000)
 proc.on('message',m=>{if(m.type==='container'&&/^delivery-[0-9a-f-]{36}$/.test(m.name))ids.push(m.name)})
 proc.once('exit',code=>{
  clearTimeout(timer)
  if(code!==0){
   for(const name of ids)try{if(docker('ps','-aq','--filter','name=^/'+name+'$'))docker('kill',name)}catch{}
   return reject(Error('worker interrupted '+job.id))
  }
  try{
   const file=join(job.dir,'result.json'),r=read(file)
   assert.equal(r.pid,proc.pid)
   assert.equal(r.case_exec_id,job.case_exec_id)
   assert.equal(r.id,job.id)
   assert(r.cleanStart&&r.containers.every(c=>c.removed&&c.verified))
   assert.deepEqual(r.containers.map(c=>c.image),[job.image,job.next])
   const item={id:r.id,exec:r.case_exec_id,status:r.status,sha:hash(file)}
   if(r.status==='review')console.log('review',job.id)
   resolve(item)
  }catch(e){reject(e)}
 })
})
const lock='.local/current-docker-evaluation.lock'
const fd=fs.openSync(lock,'wx')
try{
 fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch}))
 for(const c of read('compat/plan.json').candidates){
  const base=join('runs',source),dir=join(base,c.id)
  const a=read(join(dir,'attempt.json'))
  assert(a.finishedAt&&a.model===c.id&&a.requested===c.model&&a.effort===c.effort)
  if(!a.submitted){skipped.push(c.id);continue}
  const b=read(join(dir,'build.json'))
  if(!b.image){skipped.push(c.id);continue}
  assert.equal(hash(join(dir,'service.go.txt')),a.frozen['service.go'])
  const entry=read(join(base,'check-'+c.id,'protocol.json')).candidates.find(x=>x.model===c.id)
  assert.equal(hash(join(dir,'build.json')),entry.buildHash)
  assert.equal(hash(join(dir,'attempt.json')),entry.attemptHash)
  assert.equal(entry.image,b.image)
  assert.match(b.image,/^sha256:[a-f0-9]{64}$/)
  assert.equal(docker('image','inspect','--format','{{.Id}}',b.image),b.image)
  available[c.id]={image:b.image,build:entry.buildHash,attempt:entry.attemptHash}
 }
 const trials=data.plan.trials.filter(t=>available[t.from]&&available[t.to])
 const spec={scope:hash(join(root,'scope.json')),available,skipped,startedAt:new Date().toISOString()}
 save('protocol.json',spec)
 for(const t of trials){
  const dir=join(root,t.id)
  fs.mkdirSync(dir)
  const record=await spawnOne({...t,dir,image:available[t.from].image,next:available[t.to].image,bridge:false,
   runtime:data.plan.hashes[runner],case_exec_id:randomUUID()})
  records.push(record)
  if(records.length%10===0)console.log(records.length,'of',trials.length,'complete')
 }
 save('index.json',{protocol:hash(join(root,'protocol.json')),records,finishedAt:new Date().toISOString()})
 console.log('Completed',records.length,'control and handover trials',records.filter(x=>x.status==='review').length,'review')
}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
