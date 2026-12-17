// Consume a single batch as its independent submissions finish. No model calls.
import {spawn} from 'node:child_process'
import {closeSync,createWriteStream,existsSync,openSync,unlinkSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {read,hashes,hash,digest} from './catalog.mjs'
import {reviewedLaunch} from './audit.mjs'

const [batch,shapeBatch]=process.argv.slice(2)
for(const name of [batch,shapeBatch])assert.match(name||'',/^[a-z0-9-]{2,45}$/)
const base='runs/'+batch+'/', plan=read(base+'plan.json'), inputs=read(base+'inputs.json')
assert.equal(hash('compat/plan.json'),inputs.plan)
assert.deepEqual(hashes(),inputs.runnerFiles)
const lock='.local/current-docker-evaluation.lock', fd=openSync(lock,'wx')
const scheduled=new Set(), active=new Set()
const limit=5, gapMS=34000
const ownership={pid:process.pid,batch,shapeBatch,limit,gapMS}
writeFileSync(fd,JSON.stringify(ownership))
function run(script,params,log){
 return new Promise((resolve,reject)=>{
  const p=spawn(process.execPath,['--disable-warning=ExperimentalWarning','compat/'+script+'.mjs',...params],{stdio:['ignore','pipe','pipe']})
  p.stdout.pipe(log,{end:false});p.stderr.pipe(log,{end:false})
  p.once('error',reject)
  p.once('close',code=>code===0?resolve():reject(Error(script+' '+params.join(' ')+' exited '+code)))
 })
}
async function examine(c){
 const id=c.id, dir=base+id+'/', round='check-'+id
 const log=createWriteStream('.local/'+batch+'-'+id+'.log',{flags:'a'})
 try{
  console.log('checking',id,new Date().toISOString())
  if(!existsSync(dir+'build.json'))await run('build',[batch,id],log)
  if(!read(dir+'build.json').image)throw Error(id+' not built')
  if(!existsSync(base+round+'/index.json')){
   try{await run('launch',[batch,round,'full',id],log)}
   catch(e){if(!reviewedLaunch(base,round,id))throw e}
  }
  if(!existsSync(dir+'probes.json'))await run('build',[batch,id,'probes'],log)
  if(!existsSync('runs/'+shapeBatch+'/'+id+'/index.json'))await run('shapes',[shapeBatch,id],log)
  const p=read(dir+'probes.json')
  console.log('evaluated',id,p.failure?'test diagnostics failed':p.noTests?'no tests':Object.keys(p.tests).length+' modes',new Date().toISOString())
 }finally{log.end()}
}
try{
 let next=0
 const deadline=Date.now()+5*3600*1000
 while(scheduled.size<plan.candidates.length){
  if(Date.now()>=deadline)throw Error('pending submissions, resume after checking CLI records')
  const ready=[]
  for(const c of plan.candidates){
   if(scheduled.has(c.id)||!existsSync(base+c.id+'/attempt.json'))continue
   const r=read(base+c.id+'/attempt.json')
   assert.equal(r.configHash,digest(JSON.stringify(inputs)))
   if(!r.finishedAt&&!r.unlisted)continue
   if(!r.submitted||r.reroutes.length||r.observedModels.some(x=>x!==c.model)){
    scheduled.add(c.id);console.log('no valid delivery',c.id);process.exitCode=2
   }else ready.push([c,r.finishedAt])
  }
  if(ready.length&&active.size<limit&&Date.now()>=next){
   const c=ready.sort((a,b)=>a[1].localeCompare(b[1]))[0][0]
   scheduled.add(c.id)
   const work=examine(c).catch(e=>{console.error(c.id,e.message);process.exitCode=2}).finally(()=>active.delete(work))
   active.add(work)
   next=Date.now()+gapMS
  }
  if(scheduled.size<plan.candidates.length)await sleep(3000)
 }
}finally{
 await Promise.allSettled([...active])
 closeSync(fd);unlinkSync(lock)
}
