// Controlled cold conversions between the two known event formats. Never opens previous databases for writing.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync,fork} from 'node:child_process'
import {read,hash} from './catalog.mjs'

const [batch]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]{2,45}$/)
const root=resolve('runs',batch)
const lock='.local/current-docker-evaluation.lock'
const command='compat/history-worker.mjs'
const protocolFile='runs/switch-102/protocol.json'
const reference=read(protocolFile)
const images=reference.images.astra62
for(const [version,v] of Object.entries(images)){
 const p=reference.paths.astra62[version]
 assert.equal(hash(p+'/service.go.txt'),v.source)
 assert.equal(hash(p+'/build.json'),v.build)
 assert.equal(execFileSync('docker',['image','inspect','-f','{{.Id}}',v.image],{encoding:'utf8',timeout:15000}).trim(),v.image)
}
const sources=[command,'compat/history-codec.mjs','compat/history.mjs','compat/runtime.mjs','compat/judge.mjs','stage1/lab.mjs',protocolFile]
const protocol={hashes:Object.fromEntries(sources.map(f=>[f,hash(f)])),images,model:'astra62',scenarios:[['v1','v11'],['v11','v1']]}
const save=(file,data)=>fs.writeFileSync(join(root,file),JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const env=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const execute=job=>new Promise((resolve,reject)=>{
 const child=fork(command,[JSON.stringify(job)],{env,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','inherit','inherit','ipc']})
 const names=[]
 child.on('message',m=>{if(m.type==='container'&&/^delivery-[a-f0-9-]{36}$/.test(m.name))names.push(m.name)})
 const timeout=setTimeout(()=>child.kill('SIGKILL'),95000)
 child.once('exit',code=>{
  clearTimeout(timeout)
  if(code!==0){
   for(const name of names)try{execFileSync('docker',['kill',name],{stdio:'ignore',timeout:10000})}catch{}
   return reject(Error('round trip worker ended early'))
  }
  try{
   const file=join(job.dir,'result.json'),r=read(file)
   assert.equal(r.pid,child.pid)
   assert.equal(r.case_exec_id,job.case_exec_id)
   assert.equal(r.id,job.id)
   assert(r.cleanStart&&r.containers.every(c=>c.verified&&c.removed))
   resolve({id:r.id,exec:r.case_exec_id,status:r.status,sha:hash(file)})
  }catch(e){reject(e)}
 })
})
const fd=fs.openSync(lock,'wx')
try{
 fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch}))
 fs.mkdirSync(root)
 save('protocol.json',protocol)
 const records=[]
 for(const [from,to] of protocol.scenarios){
  const id=[from,to,from].join('-'),dir=join(root,id)
  fs.mkdirSync(dir)
  records.push(await execute({model:protocol.model,case_exec_id:randomUUID(),from,to,id,dir,runtime:protocol.hashes[command],image:images[from].image,next:images[to].image}))
 }
 save('index.json',{protocol:hash(join(root,'protocol.json')),records})
}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
