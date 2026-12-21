import {tmpdir} from 'node:os'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join,basename} from 'node:path'
import assert from 'node:assert/strict'
import {base,packages,pathFor,policy} from '../catalog.mjs'
import {hashes,sha,stamp} from '../../field/lib.mjs'

const maxBuffer=4*1024*1024
function docker(args,timeout=45000,required=true){
 const {status,error,stdout,stderr}=spawnSync('docker',args,{timeout,encoding:'utf8',maxBuffer})
 if(error&&error.code!=='ETIMEDOUT')throw error
 if(required)assert.equal(status,0,(stderr||stdout||String(error)).slice(-1500))
 return {status,stdout,stderr}
}
export function stage(task,side,changes={},exam=true){
 const wd=fs.mkdtempSync(join(tmpdir(),'v19-box-'))
 fs.cpSync(pathFor(task,side),wd,{recursive:true})
 for(const [p,b] of Object.entries(changes))fs.writeFileSync(join(wd,p),b)
 if(exam){
  for(const folder of packages(task)){
   const src=fs.readFileSync('v19/observe/'+task+'.go.txt','utf8')
   fs.writeFileSync(join(wd,folder,'v19_private_test.go'),src.replace(/^package v1\n/,'package '+basename(folder)+'\n'),{flag:'wx'})
  }
 }
 return wd
}
export function build(task,wd){
 const targets=packages(task).map(p=>'./'+p).join(' ')
 const args=['build','--network=none','--pull=false','--quiet','-f','v19/runner/Builder','--build-arg','TARGETS='+targets,wd]
 const r=docker(args,420000,false)
 const id=r.stdout.trim().split('\n').at(-1)
 if(r.status!==0){
  const msg=r.stderr+r.stdout
  if(!/failed to solve|executor failed/i.test(msg)||!/(?:\.go:\d+|build failed|setup failed|undefined:|no non-test Go files|test binary|imports .*:|import cycle)/.test(msg))throw Error(msg.slice(-2200))
  return {error:msg.slice(-8192)}
 }
 assert.match(id,/^sha256:[a-f0-9]{64}$/)
 return {id}
}
function run(id,folder,round,race){
 const mem=(race?policy.raceRam:policy.ram)+'m'
 const prog=(race?'/race/':'/')+basename(folder)+'.test'
 const args=['create','--network','none','--read-only','--user','65532:65532','--cpus',String(policy.cpus),'--memory',mem,'--memory-swap',mem,'--cap-drop','ALL','--pids-limit','128','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=32m','-e','TMPDIR=/tmp','-e','HOME=/tmp','-e','GOMAXPROCS=2','-e','BENCH_ROUND='+round,'--entrypoint',prog,id,'-test.v','-test.count=1','-test.timeout='+policy.seconds+'s']
 const cid=docker(args).stdout.trim()
 try{
  const began=Date.now()
  const x=docker(['start','-a',cid],(policy.seconds+15)*1000,false)
  if(x.status===null)docker(['kill',cid],20000,false)
  const d=JSON.parse(docker(['inspect',cid]).stdout)[0]
  const h=d.HostConfig
  assert(d.Image===id&&d.Config.User==='65532:65532'&&h.NetworkMode==='none'&&h.ReadonlyRootfs&&h.Memory===parseInt(mem)*1048576&&h.PidsLimit===128&&h.CapDrop.includes('ALL')&&h.NanoCpus===policy.cpus*1e9&&h.SecurityOpt.includes('no-new-privileges')&&d.Mounts.every(x=>x.Type==='tmpfs'))
  assert(!d.State.Error&&!d.State.Running&&d.State.Status==='exited',JSON.stringify(d.State))
  assert(x.status===null||d.State.ExitCode===x.status,'docker attach failed')
  return {folder,round,race,ms:Date.now()-began,code:d.State.ExitCode,oom:d.State.OOMKilled,timeout:x.status===null,stdout:x.stdout,stderr:x.stderr}
 }finally{docker(['rm','-f',cid],30000,false)}
}
export function probe(task,side,changes={},exam=true,full=true){
 const wd=stage(task,side,changes,exam)
 const start=stamp(),tree=sha(JSON.stringify(hashes(wd)))
 const image=build(task,wd)
 const results=[]
 if(image.id){
  for(const folder of packages(task)){
   for(let r=1;r<=(full?policy.repeats:1);r++)results.push(run(image.id,folder,r,false))
   if(full)results.push(run(image.id,folder,policy.repeats+1,true))
  }
 }
 return {task,side,exam,start,tree,image,results,end:stamp()}
}
