import {tmpdir} from 'node:os'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join,basename} from 'node:path'
import assert from 'node:assert/strict'
import {hashes,sha,stamp,source,digest,policy,targets} from './lib.mjs'
import {allowed} from './collect.mjs'

const maxBuffer=4*1024*1024
function docker(args,timeout=45000,required=true){
 const {status,error,stdout,stderr}=spawnSync('docker',args,{timeout,encoding:'utf8',maxBuffer})
 if(error&&error.code!=='ETIMEDOUT')throw error
 if(required)assert.equal(status,0,(stderr||stdout||String(error)).slice(-1500))
 return {status,stdout,stderr}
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

// A compiler diagnostic is a property of the patch. A failed Docker build
// without a compiler diagnostic is an infrastructure incident.
export function buildOutcome(result,id=''){
 if(result.status===0){
  assert.match(id,/^sha256:[a-f0-9]{64}$/)
  return {id}
 }
 const log=[result.stderr,result.stdout].join('\n').replaceAll('\r','')
 const lines=log.split('\n').map(s=>s.replace(/^(?:#\d+\s+)?\d+\.\d+\s+/,''))
 const diagnostics=lines.filter(s=>/\.go:\d+(?::\d+)?:|^go: errors parsing go\.mod|^go\.mod:\d+|^package .*: import cycle|^import cycle not allowed|^no Go files in|^# .+\[.+\.test\]|^cannot write test binary/.test(s))
 if(!lines.some(l=>l.trim()==='FIELD_GO_COMPILATION_FAILED')||!diagnostics.length||
    /no space left on device|failed to read dockerfile|cannot connect to the Docker daemon|input\/output error|resource temporarily unavailable|signal: killed|failed to fetch/.test(log)){
  throw new Error('infrastructure build failure: '+log.slice(-2500))
 }
 return {error:diagnostics.join('\n').slice(0,8192)}
}
export function build(spec,wd,tmp){
 const idfile=join(tmp,'iid')
 const args=['build','--progress=plain','--iidfile',idfile,'--network=none','--pull=false','-f',join(source,'runner/Builder'),'--build-arg','TARGETS='+targets(spec).map(p=>'./'+p).join(' '),wd]
 const result=docker(args,420000,false)
 return buildOutcome(result,result.status===0?fs.readFileSync(idfile,'utf8').trim():'')
}
export function probe(spec,changes,track,full=true){
 assert(['exam','self','backtest'].includes(track))
 const tmp=fs.mkdtempSync(join(tmpdir(),'bench191-')),wd=join(tmp,'src')
 try{
  fs.cpSync(spec.dir,wd,{recursive:true})
  assert.deepEqual(hashes(wd),spec.starter,'starter mismatch')
  for(const [p,b]of Object.entries(changes)){
   assert(allowed(spec,p))
   fs.writeFileSync(join(wd,p),b)
  }
  for(const p of targets(spec))if(track==='exam'){
   fs.writeFileSync(join(wd,p,'v19_private_test.go'),spec.packages[p].hidden,{flag:'wx'})
  }
  const start=stamp(),tree=digest(hashes(wd))
  const image=build(spec,wd,tmp)
  const results=[]
  if(image.id)for(const folder of targets(spec)){
   for(let r=1;r<=(full?policy.repeats:1);r++)results.push(run(image.id,folder,r,false))
   if(full)results.push(run(image.id,folder,policy.repeats+1,true))
  }
  return {track,start,tree,image,results,end:stamp()}
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
