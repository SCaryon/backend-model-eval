// Unscored service replacement drill. Each direction and fault use an entirely new OS worker, SQLite database and pair of containers.
import {fork,execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {read,hash} from './catalog.mjs'
const name=process.argv[2]||'switch-102'
assert.match(name,/^[a-z0-9-]+$/)
const root=resolve('runs',name)
const write=(p,v)=>fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const command='compat/transition-worker.mjs'
const lock='.local/current-docker-evaluation.lock'
const fd=fs.openSync(lock,'wx')
const runs=[]
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:10000}).trim()
const run=job=>new Promise((resolve,reject)=>{
 const env=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
 const child=fork(command,[JSON.stringify(job)],{env,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','inherit','inherit','ipc']})
 const names=[]
 child.on('message',m=>{if(m.type==='container'&&/^delivery-[0-9a-f-]{36}$/.test(m.name))names.push(m.name)})
 const limit=setTimeout(()=>child.kill('SIGKILL'),80000)
 child.on('exit',code=>{
  clearTimeout(limit)
  if(code!==0){
   for(const n of names)try{if(docker('ps','-aq','--filter','name=^/'+n+'$'))docker('kill',n)}catch{}
   return reject(Error('transition worker did not finish'))
  }
  const file=join(job.dir,'result.json')
  const r=read(file)
  assert.equal(r.case_exec_id,job.case_exec_id)
  assert.equal(r.pid,child.pid)
  assert(r.containers.every(c=>c.removed&&c.verified))
  assert.equal(r.containers.length,2)
  assert.equal(r.containers[0].image,job.image)
  assert.equal(r.containers[1].image,job.next)
  runs.push({model:job.model,id:job.id,status:r.status,sha:hash(file),exec:r.case_exec_id})
  resolve()
 })
})
try {
 fs.writeFileSync(fd,JSON.stringify({pid:process.pid,batch:name}))
 fs.mkdirSync(root)
 const paths={'astra62':{v1:'runs/s1-101/gpt-6.2-astra',v11:'runs/matrix-101/astra62-medium'},
  'astra63':{v1:'runs/s1-101/gpt-6.3-astra',v11:'runs/matrix-101/astra63-medium'}}
 const inputs={paths,images:{},hashes:Object.fromEntries([command,'compat/transition.mjs','compat/runtime.mjs','stage1/lab.mjs','compat/judge.mjs'].map(f=>[f,hash(f)]))}
 for(const [model,group] of Object.entries(paths)){
  inputs.images[model]={}
  for(const [version,path] of Object.entries(group)){
   const b=read(path+'/build.json'),a=read(path+'/attempt.json')
   assert.equal(a.effort,'medium')
   assert.equal(hash(path+'/service.go.txt'),a.frozen['service.go'])
   assert.match(b.image,/^sha256:[0-9a-f]{64}$/)
   assert.equal(docker('image','inspect','-f','{{.Id}}',b.image),b.image)
   inputs.images[model][version]={image:b.image,build:hash(path+'/build.json'),source:a.frozen['service.go']}
  }
 }
 const scenarios=[]
 for(const [from,to] of [['v1','v1'],['v11','v11'],['v1','v11'],['v11','v1']]){
  for(const test of ['public','wallet','notify','history']){
   scenarios.push({from,to,test,bridge:false})
   if(from!==to&&['wallet','notify'].includes(test))scenarios.push({from,to,test,bridge:true})
  }
 }
 inputs.scenarios=scenarios
 write(join(root,'protocol.json'),inputs)
 for(const [model,v] of Object.entries(inputs.images)){
  fs.mkdirSync(join(root,model))
  for(const trial of scenarios){
   const id=[trial.from,trial.to,trial.test,trial.bridge?'bridge':'raw'].join('-'),dir=join(root,model,id)
   fs.mkdirSync(dir)
   await run({...trial,dir,id,model,image:v[trial.from].image,next:v[trial.to].image,runtime:inputs.hashes[command],case_exec_id:randomUUID()})
  }
 }
 write(join(root,'index.json'),{protocol:hash(join(root,'protocol.json')),runs})
 console.log('Transition drill completed',runs.length,'review',runs.filter(x=>x.status==='review').length)
} finally {fs.closeSync(fd);fs.unlinkSync(lock)}
