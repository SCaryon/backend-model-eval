import fs from 'node:fs'
import {currentVariants as variants,parseWitness} from './diagnostic.mjs'
import {resolve,join} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {read,digest,hash,hashes,publicInput,testLimits} from './catalog.mjs'

const [batch,id,mode='build']=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]+$/)
assert(['build','probes'].includes(mode))
const root=resolve('runs',batch),input=read(join(root,'inputs.json')),plan=read(join(root,'plan.json'))
assert.equal(hash('compat/plan.json'),input.plan)
assert.equal(hash(join(root,'plan.json')),input.plan)
assert.equal(digest(JSON.stringify(hashes())),input.runtime)
const candidate=plan.candidates.find(x=>x.id===id)
assert(candidate)
const dir=join(root,id),attempt=read(join(dir,'attempt.json'))
const configHash=digest(JSON.stringify(input))
assert(attempt.submitted && attempt.code===0 && attempt.completed)
assert(!attempt.reroutes.length)
assert.equal(attempt.configHash,configHash)
assert.equal(attempt.model,id)
assert.equal(attempt.requested,candidate.model)
assert.equal(attempt.effort,candidate.effort)
assert.equal(attempt.eventsHash,hash(join(dir,'events.jsonl')))
assert(attempt.changes.every(k=>plan.allowed.includes(k)))
const write=(name,v)=>fs.writeFileSync(join(dir,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const work=fs.mkdtempSync(resolve('.local/matrix-build-'))
for(const name of ['go.mod','main.go','contract.go']){
 const path=join(root,'task',name)
 assert.equal(hash(path),input.files[name])
 assert.equal(hash(path),digest(publicInput(name)))
 fs.copyFileSync(path,join(work,name))
}
for(const name of plan.allowed){
 if(!attempt.frozen[name])continue
 const path=join(dir,name+'.txt')
 assert(fs.lstatSync(path).isFile()&&fs.statSync(path).nlink===1)
 assert.equal(hash(path),attempt.frozen[name])
 let source=fs.readFileSync(path,'utf8')
 if(mode==='probes' && name==='service.go'){
  assert(/\bfunc\s+NewService\s*\(/.test(source))
  source=source.replace(/\bfunc\s+NewService\s*\(/,'func submittedService(')
 }
 fs.writeFileSync(join(work,name),source,{flag:'wx'})
}
const docker=(...args)=>execFileSync('docker',args,{timeout:90000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const arch=docker('info','-f','{{.Architecture}}')
assert.match(arch,/^(aarch64|arm64|amd64|x86_64)$/)
const env={PATH:process.env.PATH,HOME:work,GOOS:'linux',GOARCH:/arm|aarch/.test(arch)?'arm64':'amd64',
 CGO_ENABLED:'0',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',GOENV:'off',GOCACHE:resolve('.local/go-cache')}
const go=(...args)=>execFileSync('go',args,{cwd:work,env,timeout:130000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const compiler=go('version')
const imageFor=kind=>{
 const ctx=join(work,kind)
 fs.mkdirSync(ctx)
 fs.copyFileSync('stage1/Dockerfile',join(ctx,'Dockerfile'))
 const bin=join(ctx,'server')
 go(...(kind==='app'?['build']:['test','-c']),'-trimpath','-buildvcs=false','-mod=readonly','-o',bin,'.')
 const sha256=hash(bin),tag='local-delivery-'+kind+':'+sha256.slice(0,16)
 docker('build','--quiet','--network=none','-t',tag,ctx)
 const image=docker('image','inspect','-f','{{.Id}}',tag)
 assert.match(image,/^sha256:[0-9a-f]{64}$/)
 return {sha256,image,tag}
}
function test(image,variant=''){
 const name='delivery-tests-'+randomUUID()
 const envArgs=variant?['-e','PROBE='+variant]:[]
 const start=Date.now()
 const r=spawnSync('docker',['run','--name',name,'--rm','--network','none','--read-only','--user','65532:65532',
  '--pids-limit','96','--cpus','2','--memory','512m','--cap-drop','ALL','--security-opt','no-new-privileges',
  ...envArgs,image,'-test.v','-test.count=1','-test.timeout='+testLimits.suiteSeconds+'s'],{encoding:'utf8',timeout:testLimits.processSeconds*1000,maxBuffer:4*1024*1024})
 if(docker('ps','-a','--quiet','--filter','name=^/'+name+'$')){
  try{docker('kill',name)}catch{}
  assert(!docker('ps','-a','--quiet','--filter','name=^/'+name+'$'),'test container not collected')
 }
 const log=(String(r.stdout||'')+'\n'+String(r.stderr||'')).trim()
 const failures=log.split('\n').map(l=>l.match(/^\s*--- FAIL: (\S+)/)?.[1]).filter(Boolean)
 const assertions=log.split('\n').map(l=>l.match(/^\s*(service_test.go:\d+):/)?.[1]).filter(Boolean)
 const abnormal=!!(r.error||r.signal||/panic:|fatal error:|test timed out|test\.timeout|out of memory/i.test(log))
 const witness=variant?parseWitness(log):undefined
 return {name,witness,exit:r.status,abnormal,elapsedMS:Date.now()-start,passed:r.status===0&&/^\s*--- PASS:/m.test(log)&&!abnormal,
  count:(log.match(/^--- PASS:/gm)||[]).length,failures,assertions,output:variant?log:log.slice(-4000),digest:digest(log)}
}
const failure=e=>String(e.stderr||e.message).slice(-1400).replaceAll(work,'[build]')
if(mode==='build'){
 assert(!fs.existsSync(join(dir,'build.json')))
 const m={model:id,configHash,compiler,target:'linux/'+env.GOARCH,builder:hash('compat/build.mjs'),limits:testLimits,source:attempt.frozen}
 try{Object.assign(m,imageFor('app'))}catch(e){m.failure=failure(e)}
 if(m.image && attempt.frozen['service_test.go']){
  try {const t=imageFor('test');m.tests={...t,...test(t.image)}} catch(e){m.testError=failure(e)}
 }
 write('build.json',m)
 console.log('build',id,m.image?.slice(0,24)||m.failure,'own tests',m.tests?.passed??m.testError??'none')
 if(!m.image)process.exitCode=2
}else{
 assert(!fs.existsSync(join(dir,'probes.json')))
 const m={model:id,protocol:3,limits:testLimits,witness:hash('compat/witness_test.go.txt'),adapter:hash('compat/probe.go.txt'),compiler,source:attempt.frozen,tests:{}}
 if(!attempt.frozen['service_test.go'])m.noTests=true
 else try{
  fs.copyFileSync('compat/probe.go.txt',join(work,'probe.go'))
  fs.copyFileSync('compat/witness_test.go.txt',join(work,'witness_test.go'))
  Object.assign(m,imageFor('probe'))
  for(const variant of variants){
   m.tests[variant]=Array.from({length:3},()=>test(m.image,variant))

  }
 }catch(e){m.failure=failure(e)}
 write('probes.json',m)
 console.log('diagnostic',id,Object.keys(m.tests).length,'variants',m.failure||'')
}
