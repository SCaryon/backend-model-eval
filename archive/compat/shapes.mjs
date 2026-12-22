import {fork,execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {read,hash,digest} from './catalog.mjs'

const [folder,...models]=process.argv.slice(2)
assert.match(folder||'',/^[a-z0-9-]+$/)
const root=resolve('runs',folder),plan=read('compat/plan.json')
assert(models.length&&new Set(models).size===models.length&&models.every(m=>plan.models.includes(m)))
const write=(path,v)=>fs.writeFileSync(path,JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const worker='compat/shape-worker.mjs'
const cases=['create','event','pay','confirm'].flatMap(route=>[
 {id:route+'-null',route,field:'meta',bad:null},
 {id:route+'-array',route,field:'meta',bad:[]}
])
cases.push({id:'quantity-null',route:'create',field:'quantity',bad:null},{id:'quantity-fraction',route:'create',field:'quantity',bad:1.5},
 {id:'amount-null',route:'event',field:'cents',bad:null},{id:'success-null',route:'event',field:'success',bad:null})
const protocol={cases,hashes:Object.fromEntries([worker,'compat/shapes.mjs','compat/runtime.mjs','compat/judge.mjs','stage1/lab.mjs','compat/plan.json'].map(f=>[f,hash(f)]))}
const env=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
function run(job){
 return new Promise((resolve,reject)=>{
  const child=fork(worker,[JSON.stringify(job)],{env,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','ignore','inherit','ipc']})
  const names=[]
  child.on('message',m=>{if(m.type==='container'&&/^delivery-[0-9a-f-]{36}$/.test(m.name))names.push(m.name)})
  const alarm=setTimeout(()=>child.kill('SIGKILL'),65000)
  child.once('exit',code=>{
   clearTimeout(alarm)
   if(code!==0){
    for(const n of names)try{execFileSync('docker',['kill',n],{stdio:'ignore',timeout:10000})}catch{}
    return reject(Error('worker stopped '+job.id))
   }
   try{
    const path=join(job.dir,'result.json'),r=read(path)
    assert.equal(r.case_exec_id,job.case_exec_id)
    assert.equal(r.pid,child.pid)
    assert(r.cleanStart&&r.containers.length===1&&r.containers[0].verified&&r.containers[0].removed)
    assert.equal(r.image,job.image)
    resolve({exec:r.case_exec_id,id:r.id,sha:hash(path),status:r.status})
   }catch(e){reject(e)}
  })
 })
}
const lock='.local/current-docker-evaluation.lock'
const owner=fs.existsSync(lock)?read(lock):null
const parent=owner?.pid===process.ppid&&owner.shapeBatch===folder
const fd=parent?null:fs.openSync(lock,'wx')
try{
 if(!parent)fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch:folder,models}))
 const path=join(root,'protocol.json')
 if(!fs.existsSync(root)){fs.mkdirSync(root);write(path,protocol)}
 assert.deepEqual(read(path),protocol)
 for(const model of models){
  const batch=parent?owner.batch:'matrix-102',source=join('runs',batch,model)
  const input=read(join('runs',batch,'inputs.json'))
  const build=read(join(source,'build.json')),att=read(join(source,'attempt.json'))
  const ref=read(join('runs',batch,'check-'+model,'protocol.json')).candidates.find(x=>x.model===model)
  assert.equal(build.configHash,digest(JSON.stringify(input)))
  assert.equal(build.image,ref.image)
  assert.equal(hash(join(source,'build.json')),ref.buildHash)
  assert.equal(hash(join(source,'service.go.txt')),att.frozen['service.go'])
  assert.match(build.image,/^sha256:[0-9a-f]{64}$/)
  const dir=join(root,model),records=[]
  fs.mkdirSync(dir)
  for(const trial of cases){
   const path=join(dir,trial.id)
   fs.mkdirSync(path)
   records.push(await run({...trial,dir:path,model,image:build.image,case_exec_id:randomUUID(),runtime:hash(worker)}))
  }
  write(join(dir,'index.json'),{records,protocol:hash(path),image:build.image,model,batch})
  console.log(model,'paired type checks',records.filter(x=>x.status==='pass').length,'/',records.length,'exceptions',records.filter(x=>x.status!=='pass').map(x=>x.id))
 }
}finally{if(!parent){fs.closeSync(fd);fs.unlinkSync(lock)}}
