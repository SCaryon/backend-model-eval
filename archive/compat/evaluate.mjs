import {spawnSync} from 'node:child_process'
import {openSync,writeFileSync,closeSync,unlinkSync,existsSync} from 'node:fs'
import {read,hash} from './catalog.mjs'
import {reviewedLaunch} from './audit.mjs'
import assert from 'node:assert/strict'
const [batch,...ids]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]+$/)
const plan=read('runs/'+batch+'/plan.json')
assert.equal(hash('compat/plan.json'),hash('runs/'+batch+'/plan.json'))
assert(ids.length&&ids.every(id=>plan.models.includes(id))&&ids.length===new Set(ids).size)
const run=(script,...args)=>{
 const r=spawnSync(process.execPath,['compat/'+script+'.mjs',batch,...args],{stdio:'inherit'})
 if(r.error)throw r.error
 return r.status===0
}
const lock='.local/current-docker-evaluation.lock'
const fd=openSync(lock,'wx')
try{
 writeFileSync(fd,JSON.stringify({pid:process.pid,batch,ids}))
 for(const id of ids){
  const root='runs/'+batch+'/',out=root+id+'/',round='check-'+id
  if(!existsSync(out+'attempt.json')||!read(out+'attempt.json').submitted){console.log(id,'no submission available');process.exitCode=1;continue}
  console.log('begin verification',id,new Date().toISOString())
  if(!existsSync(out+'build.json')&&!run('build',id)){process.exitCode=1;continue}
  if(!read(out+'build.json').image){process.exitCode=1;continue}
  if(!existsSync(root+round+'/index.json')&&!run('launch',round,'full',id)&&!reviewedLaunch(root,round,id))process.exitCode=2
  if(!existsSync(out+'probes.json')&&!run('build',id,'probes'))process.exitCode=2
  console.log('end verification',id,new Date().toISOString())
 }
}finally{closeSync(fd);unlinkSync(lock)}
