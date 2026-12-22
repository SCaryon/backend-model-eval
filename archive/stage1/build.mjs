import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {hash,save} from './lab.mjs'
import {createHash} from 'node:crypto'
const batch=process.argv[2]
assert.match(batch||'',/^[a-z0-9-]+$/)
const root=resolve('runs',batch)
const read=file=>JSON.parse(fs.readFileSync(file))
const plan=read('stage1/plan.json')
const common=read(join(root,'inputs.json'))
assert.equal(hash('stage1/plan.json'),common.plan)
for(const [file,sha] of Object.entries(common.files))assert.equal(hash(join('stage1/task',file)),sha)
const configHash=createHash('sha256').update(JSON.stringify(common)).digest('hex')
const arch=execFileSync('docker',['info','-f','{{.Architecture}}'],{encoding:'utf8'}).trim()
assert.match(arch,/^(aarch64|arm64|x86_64|amd64)$/)
const env={PATH:process.env.PATH,HOME:process.env.HOME,GOOS:'linux',GOARCH:arch.includes('arm')||arch==='aarch64'?'arm64':'amd64',GOWORK:'off',GOTOOLCHAIN:'local',GOPROXY:'off',GOCACHE:resolve('.local/go-cache'),CGO_ENABLED:'0',GOENV:'off'}
for(const model of plan.models) {
 const out=join(root,model),m=read(join(out,'attempt.json'))
 assert.equal(m.configHash,configHash)
 assert.equal(m.submitted,true)
 assert.equal(m.model,model)
 assert(m.changes.every(n=>['service.go','service_test.go'].includes(n)))
 const dir=fs.mkdtempSync(resolve('.local/build-'))
 for(const n of ['main.go','go.mod','contract.go'])fs.copyFileSync(join('stage1/task',n),join(dir,n))
 for(const n of ['service.go','service_test.go']){
  if(!m.frozen[n])continue
  const frozen=join(out,n+'.txt')
  assert.equal(hash(frozen),m.frozen[n])
  fs.copyFileSync(frozen,join(dir,n))
 }
 const build={configHash,model,compiler:execFileSync('go',['version'],{encoding:'utf8'}).trim(),target:'linux/'+env.GOARCH}
 const go=(...args)=>execFileSync('go',args,{cwd:dir,env,timeout:120000})
 const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:60000}).trim()
 const makeImage=test=>{
  const ctx=join(dir,test?'tests':'runtime')
  fs.mkdirSync(ctx)
  fs.copyFileSync('stage1/Dockerfile',join(ctx,'Dockerfile'))
  const bin=join(ctx,'server')
  go(...(test?['test','-c']:['build']),'-trimpath','-buildvcs=false','-mod=readonly','-o',bin,'.')
  const tag='local-delivery-'+(test?'test':'app')+':'+hash(bin).slice(0,16)
  docker('build','--quiet','--network=none','-t',tag,ctx)
  return {image:docker('image','inspect','-f','{{.Id}}',tag),tag,sha256:hash(bin)}
 }
 try{Object.assign(build,makeImage(false))}catch(e){build.failure=String(e.message).slice(-1500)}
 if(build.image && m.frozen['service_test.go']) {
  try{
   build.tests=makeImage(true)
   build.tests.output=docker('run','--rm','--network','none','--read-only','--user','65532:65532','--pids-limit','96','--cap-drop','ALL','--security-opt','no-new-privileges','--cpus','2','--memory','512m',build.tests.image,'-test.v','-test.timeout=20s','-test.count=1').slice(-3000)
   build.tests.passed=true
  }catch(e){build.testError=String(e.message).slice(-1000)}
 }
 console.log(build)
 save(join(out,'build.json'),build)
}
