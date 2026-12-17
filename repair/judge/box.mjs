import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {limits,oldTests,sha,stamp} from '../lib.mjs'
import {docker,imagePattern} from './build.mjs'

export function verifyBox(b,image,kind,input){
 assert.match(image,imagePattern)
 assert.equal(b.image,image)
 assert.equal(b.tmp,'rw,nosuid,nodev,noexec,size=16m')
 assert.deepEqual(b.entry,['/server'])
 assert(b.env.includes('GOMAXPROCS=2'))
 assert.equal(b.env.includes('GORACE=halt_on_error=1 exitcode=66 atexit_sleep_ms=0'),kind==='race')
 assert.deepEqual(b.args,argumentsFor(kind,input))
 assert.equal(b.user,'65532:65532')
 assert(b.readOnly&&b.nnp&&!b.privileged)
 assert.equal(b.network,'none')
 assert.equal(b.mounts+b.ports+b.extraCaps,0)
 assert.equal(b.cpu,limits.cpu*1e9)
 assert.equal(b.memory,(kind==='race'?limits.raceRam:limits.ram)*1024*1024)
 assert.equal(b.swap,b.memory)
 assert.equal(b.pids,limits.pids)
 assert.deepEqual(b.drop,['ALL'])
 assert.match(b.id,/^[a-f0-9]{64}$/)
 assert.match(b.name,/^repair-140-[a-f0-9-]{36}$/)
}
function argumentsFor(kind,input){
 const args=[]
 if(kind==='test'||kind==='probe')args.push('-test.v','-test.count=1','-test.timeout='+limits[kind]+'s')
 if(kind==='probe')args.push('-test.skip','^('+oldTests[input.Task].join('|')+')$')
 return args
}
export function runBox(image,kind,input=null){
 assert(['main','race','test','probe'].includes(kind))
 assert.match(image,imagePattern)
 const start=stamp(),name='repair-140-'+randomUUID()
 const args=argumentsFor(kind,input)
 const memory=kind==='race'?limits.raceRam:limits.ram
 const id=docker('create','-i','--name',name,'--network','none','--read-only','--user','65532:65532',
  '--pids-limit',String(limits.pids),'--cpus',String(limits.cpu),'--memory',memory+'m','--memory-swap',memory+'m',
  '--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=16m',
  '-e','GOMAXPROCS=2',...(kind==='race'?['-e','GORACE=halt_on_error=1 exitcode=66 atexit_sleep_ms=0']:[]),image,...args)
 assert.match(id,/^[0-9a-f]{64}$/)
 const inspect=()=>JSON.parse(docker('container','inspect',id))[0]
 let record
 try{
  const data=inspect(),h=data.HostConfig
  assert.equal(data.Name,'/'+name)
  assert.deepEqual(Object.keys(h.Tmpfs||{}),['/tmp'])
  assert.equal(h.Tmpfs['/tmp'],'rw,nosuid,nodev,noexec,size=16m')
  const box={id:data.Id,args:data.Config.Cmd||[],env:data.Config.Env||[],entry:data.Config.Entrypoint,name,image:data.Image,user:data.Config.User,network:h.NetworkMode,readOnly:h.ReadonlyRootfs,privileged:h.Privileged,
   extraCaps:h.CapAdd?.length??0,drop:h.CapDrop,nnp:h.SecurityOpt.includes('no-new-privileges'),mounts:data.Mounts.length,
   tmp:h.Tmpfs['/tmp'],ports:Object.keys(h.PortBindings||{}).length,cpu:h.NanoCpus,memory:h.Memory,swap:h.MemorySwap,pids:h.PidsLimit}
  verifyBox(box,image,kind,input)
  const started=Date.now(),payload=input===null?'':JSON.stringify(input)
  const r=spawnSync('docker',['start','-a','-i',id],{input:payload,encoding:'utf8',timeout:1000*limits[kind==='test'?'process':kind==='probe'?'probeOuter':kind],maxBuffer:limits.outputMiB*1024*1024})
  const ms=Date.now()-started
  if(r.error&&!['ETIMEDOUT','ENOBUFS','EPIPE'].includes(r.error.code))throw r.error
  let state=inspect().State
  if(state.Running&&r.error){docker('kill',id);state=inspect().State}
  assert.equal(state.Running,false)
  assert.equal(state.Status,'exited')
  assert(!state.Error,'container start error')
  assert(r.error||r.status===state.ExitCode,'transport exit code mismatch')
  record={kind,box,start,ms,exit:state.ExitCode,oom:state.OOMKilled,error:r.error?.code,stdout:r.stdout||'',stderr:r.stderr||'',input:sha(payload)}
 }finally{
  const data=inspect()
  assert.equal(data.Id,id)
  assert.equal(data.Name,'/'+name)
  if(data.State.Running)docker('kill',id)
  docker('container','rm',id)
  assert.equal(docker('ps','-aq','--filter','id='+id),'')
 }
 return {...record,removed:true,finished:stamp()}
}
export function checkRun(r,image,kind,input){
 assert.equal(r.kind,kind)
 verifyBox(r.box,image,kind,input)
 assert.equal(r.box.tmp,'rw,nosuid,nodev,noexec,size=16m')
 assert(r.removed&&r.ms>0&&Date.parse(r.finished)>=Date.parse(r.start))
 assert.equal(r.input,sha(input===null?'':JSON.stringify(input)))
 return !r.error&&!r.oom&&r.exit===0
}
