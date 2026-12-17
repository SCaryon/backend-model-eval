import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {eligible,hash,limits,sha,stamp,taskDir} from '../lib.mjs'

const docker=(...args)=>execFileSync('docker',args,{timeout:90000,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024}).trim()
const engine=()=>docker('info','--format','{{.Architecture}} {{.ServerVersion}}')
const imagePattern=/^sha256:[0-9a-f]{64}$/
const clean=(s,dir)=>String(s||'').replaceAll(dir,'[build]').replaceAll(process.env.HOME||'/Users/hidden','~').replace(/(?:sk-[A-Za-z0-9_-]{18,}|ya29\.\S+|Bearer\s+\S+)/gi,'[redacted]')
export function build(task,changes){
 fs.mkdirSync('.local',{recursive:true})
 const folder=fs.mkdtempSync(resolve('.local/field-'))
 const src=join(folder,'src')
 fs.cpSync(taskDir(task),src,{recursive:true})
 for(const [f,data] of Object.entries(changes)){
  assert(eligible(task,f)&&Buffer.byteLength(data)<=limits.bytesPerFile)
  const code=String(data)
  assert(!/^\s*\/\/go:/m.test(code)&&!/\bfunc\s+TestMain\s*\(/.test(code),'unsupported directive')
  fs.writeFileSync(join(src,f),data)
 }
 const [arch,server]=engine().split(' ')
 assert.match(arch,/^(aarch64|arm64|amd64|x86_64)$/)
 const env={PATH:process.env.PATH,HOME:folder,GOOS:'linux',GOARCH:/arm|aarch/.test(arch)?'arm64':'amd64',CGO_ENABLED:'0',GOTOOLCHAIN:'local',GOWORK:'off',GOPROXY:'off',GOSUMDB:'off',GOENV:'off',GOCACHE:resolve('.local/go-cache')}
 const go=(...args)=>{
  const r=spawnSync('go',args,{cwd:src,env,timeout:limits.build*1000,maxBuffer:limits.outputMiB*1024*1024,encoding:'utf8'})
  if(r.error&&r.error.code!=='ETIMEDOUT'&&r.error.code!=='ENOBUFS')throw r.error
  const out=clean((r.stdout||'')+'\n'+(r.stderr||''),folder).trim()
  return {exit:r.status,error:r.error?.code,log:out.slice(-12000),digest:sha(out)}
 }
 const version=go('version')
 assert.equal(version.exit,0)
 const meta={compiler:version.log,platform:env.GOOS+'/'+env.GOARCH,engine:server,started:stamp(),vet:go('vet','-mod=readonly','./...')}
 const pack=(type,args)=>{
  const ctx=join(folder,type)
  fs.mkdirSync(ctx)
  const binary=join(ctx,'server')
  const result=go(...args.slice(0,-1),'-trimpath','-buildvcs=false','-mod=readonly','-o',binary,args.at(-1))
  if(result.exit!==0)return result
  fs.copyFileSync('stage1/Dockerfile',join(ctx,'Dockerfile'))
  const sum=hash(binary)
  const image=docker('build','--network=none','--quiet',ctx).split('\n').at(-1)
  assert.match(image,imagePattern)
  return {...result,sha256:sum,image}
 }
 // Build public tests in a separate binary before the private adapter exists.
 meta.test=pack('test',['test','-vet=off','-c','./'+task])
 fs.mkdirSync(join(src,'cmd','replay'),{recursive:true})
 fs.copyFileSync('field/judge/'+task+'.go.txt',join(src,'cmd','replay','main.go'))
 meta.app=pack('app',['build','./cmd/replay'])
 meta.ended=stamp()
 return meta
}
export function verifyBox(b,image){
 assert.match(image,imagePattern)
 assert.equal(b.image,image)
 assert.equal(b.user,'65532:65532')
 assert(b.readOnly&&b.nnp&&!b.privileged)
 assert.equal(b.network,'none')
 assert.equal(b.mounts+b.ports+b.extraCaps,0)
 assert.equal(b.cpu,limits.cpu*1e9)
 assert.equal(b.memory,limits.ram*1024*1024)
 assert.equal(b.swap,b.memory)
 assert.equal(b.pids,limits.pids)
 assert.deepEqual(b.drop,['ALL'])
 assert.match(b.id,/^[a-f0-9]{64}$/)
 assert.match(b.name,/^field-130-[a-f0-9-]{36}$/)
}
export function runBox(image,kind,input=null){
 assert(['works','relay','test'].includes(kind))
 assert.match(image,imagePattern)
 const start=stamp(),name='field-130-'+randomUUID()
 const args=kind==='test'?['-test.v','-test.count=1','-test.timeout='+limits.test+'s']:[]
 const id=docker('create','-i','--name',name,'--network','none','--read-only','--user','65532:65532',
  '--pids-limit',String(limits.pids),'--cpus',String(limits.cpu),'--memory',limits.ram+'m','--memory-swap',limits.ram+'m',
  '--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=16m',
  '-e','GOMAXPROCS=2',image,...args)
 assert.match(id,/^[0-9a-f]{64}$/)
 const inspect=()=>JSON.parse(docker('container','inspect',id))[0]
 let record
 try{
  const data=inspect(),h=data.HostConfig
  assert.equal(data.Name,'/'+name)
  assert.deepEqual(Object.keys(h.Tmpfs||{}),['/tmp'])
  assert.equal(h.Tmpfs['/tmp'],'rw,nosuid,nodev,noexec,size=16m')
  const box={id:data.Id,name,image:data.Image,user:data.Config.User,network:h.NetworkMode,readOnly:h.ReadonlyRootfs,privileged:h.Privileged,
   extraCaps:h.CapAdd?.length??0,drop:h.CapDrop,nnp:h.SecurityOpt.includes('no-new-privileges'),mounts:data.Mounts.length,
   tmp:h.Tmpfs['/tmp'],ports:Object.keys(h.PortBindings||{}).length,cpu:h.NanoCpus,memory:h.Memory,swap:h.MemorySwap,pids:h.PidsLimit}
  verifyBox(box,image)
  const started=Date.now(),payload=input===null?'':JSON.stringify(input)
  const r=spawnSync('docker',['start','-a','-i',id],{input:payload,encoding:'utf8',timeout:1000*limits[kind==='test'?'process':kind],maxBuffer:limits.outputMiB*1024*1024})
  const ms=Date.now()-started
  if(r.error&&!['ETIMEDOUT','ENOBUFS','EPIPE'].includes(r.error.code))throw r.error
  let state=inspect().State
  if(state.Running&&r.error){docker('kill',id);state=inspect().State}
  assert.equal(state.Running,false)
  assert.equal(state.Status,'exited')
  assert(!state.Error,'container start error')
  assert(r.error||r.status===state.ExitCode,'transport exit code mismatch')
  record={box,start,ms,exit:state.ExitCode,oom:state.OOMKilled,error:r.error?.code,stdout:r.stdout||'',stderr:r.stderr||'',input:sha(payload)}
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
export function checkRun(r,image,input){
 verifyBox(r.box,image)
 assert.equal(r.box.tmp,'rw,nosuid,nodev,noexec,size=16m')
 assert(r.removed&&r.ms>0&&Date.parse(r.finished)>=Date.parse(r.start))
 assert.equal(r.input,sha(input===null?'':JSON.stringify(input)))
 return !r.error&&!r.oom&&r.exit===0
}
