// Diagnostic only: evaluate each submitted test against five fixed perturbations.
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {hash,save} from './lab.mjs'
import {strict as assert} from 'node:assert'
const [batch,round]=process.argv.slice(2)
for(const n of [batch,round])assert.match(n||'',/^[a-z0-9-]+$/)
const root=resolve('runs',batch)
const read=f=>JSON.parse(fs.readFileSync(f))
const inputs=read(join(root,'inputs.json'))
for(const model of read('stage1/plan.json').models){
 const out=join(root,model),m=read(join(out,'attempt.json'))
 const dest=join(root,round,model,'probes.json')
 if(!m.frozen['service_test.go']){save(dest,{noTests:true});continue}
 const dir=fs.mkdtempSync(resolve('.local/probe-'))
 for(const n of ['go.mod','main.go','contract.go']){
  const f=join('stage1/task',n)
  assert.equal(hash(f),inputs.files[n])
  fs.copyFileSync(f,join(dir,n))
 }
 for(const n of ['service.go','service_test.go']){
  const f=join(out,n+'.txt')
  assert.equal(hash(f),m.frozen[n])
  let text=fs.readFileSync(f,'utf8')
  if(n==='service.go')text=text.replace('func NewService(', 'func submittedService(')
  fs.writeFileSync(join(dir,n),text)
 }
 fs.copyFileSync('stage1/probe.go.txt',join(dir,'probe.go'))
 const ctx=join(dir,'image')
 fs.mkdirSync(ctx)
 const bin=join(ctx,'server')
 const arch=read(join(out,'build.json')).target.split('/')[1]
 const env={PATH:process.env.PATH,HOME:process.env.HOME,GOPROXY:'off',GOWORK:'off',GOENV:'off',CGO_ENABLED:'0',GOARCH:arch,GOOS:'linux',GOTOOLCHAIN:'local',GOCACHE:resolve('.local/go-cache')}
 execFileSync('go',['test','-c','-trimpath','-buildvcs=false','-mod=readonly','-o',bin,'.'],{env,cwd:dir,timeout:120000})
 fs.copyFileSync('stage1/Dockerfile',join(ctx,'Dockerfile'))
 const tag='local-delivery-probe:'+hash(bin).slice(0,16)
 execFileSync('docker',['build','--quiet','--network=none','-t',tag,ctx])
 const result={model,source:m.frozen,adapter:hash('stage1/probe.go.txt'),binary:hash(bin),tests:{}}
 for(const mode of ['control','price','conflict','pending','key','reversal']){
  const test=spawnSync('docker',['run','--network','none','--rm','--read-only','--pids-limit','96','--cpus','2','--memory','512m','--cap-drop','ALL','--security-opt','no-new-privileges','-e','PROBE='+mode,tag,'-test.v','-test.count=3','-test.timeout=25s'],{encoding:'utf8',timeout:40000})
  const log=test.stdout+'\n'+test.stderr
  const passed=(log.match(/--- PASS: /g)||[]).length
  const failed=(log.match(/--- FAIL: /g)||[]).length
  const assertions=log.split('\n').filter(s=>s.includes('service_test.go:')).map(s=>s.trim())
  result.tests[mode]={passed,failed,exit:test.status,assertions,log}
  console.log(model,mode,passed,failed,assertions[0]||'')
 }
 save(dest,result)
}
