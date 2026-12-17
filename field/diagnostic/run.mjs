import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {write,hash,read,stamp,taskDir,limits,hashes,sha} from '../lib.mjs'
import {validate} from '../plan.mjs'
import {verifySummary} from '../check-diagnostic.mjs'
import {audit,checkGate} from '../audit.mjs'
import {runBox} from '../judge/box.mjs'
import {destination,fixtures,settings,specification,repeats,inputFor,overlay,fingerprint,variants,payload,summarize,validateDiagnostic,folder} from './spec.mjs'

const docker=(...args)=>execFileSync('docker',args,{timeout:90000,stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim()
const label=()=>hash(specification)
function compile(task,changes){
 const content=fingerprint(changes)
 const base={task,content,spec:label(),at:stamp()}
 if(!changes||!Object.keys(changes).some(f=>f.endsWith('_test.go')))return {...base,reason:'no-tests'}
 const adjusted=overlay(task,changes)
 if(!adjusted)return {...base,reason:'unsupported-signature'}
 const dir=fs.mkdtempSync(resolve('.local/field-observe-')),src=join(dir,'src'),ctx=join(dir,'img')
 fs.cpSync(taskDir(task),src,{recursive:true})
 fs.mkdirSync(ctx)
 for(const [f,bytes] of Object.entries(adjusted))fs.writeFileSync(join(src,f),bytes)
 const bin=join(ctx,'server')
 const env={PATH:process.env.PATH,HOME:dir,GOOS:'linux',GOARCH:'arm64',CGO_ENABLED:'0',GOENV:'off',GOPROXY:'off',GOSUMDB:'off',
  GOWORK:'off',GOTOOLCHAIN:'local',GOCACHE:resolve('.local/go-cache')}
 const result=spawnSync('go',['test','-c','-vet=off','-trimpath','-mod=readonly','-buildvcs=false','-o',bin,'./'+task],
  {cwd:src,env,timeout:limits.build*1000,maxBuffer:limits.outputMiB*1024*1024,encoding:'utf8'})
 const config={...base,overlay:fingerprint(adjusted),compiler:execFileSync('go',['version'],{encoding:'utf8'}).trim(),target:'linux/arm64'}
 if(result.status!==0)return {...config,reason:'instrumentation-build',diagnostic:String(result.stderr||result.error?.code||'').replaceAll(dir,'[tmp]').slice(-1500)}
 fs.copyFileSync('stage1/Dockerfile',join(ctx,'Dockerfile'))
 const image=docker('build','--network=none','--quiet',ctx).split('\n').at(-1)
 assert.match(image,/^sha256:[0-9a-f]{64}$/)
 return {...config,sha256:hash(bin),image}
}
export function runOne(id,cfg,{live=false,used=new Set(),intervals=[]}={}){
 const {task,changes}=inputFor(id,cfg)
 const dir=destination(id)
 const collect=(name,fn)=>{
  const f=join(dir,name+'.json.gz')
  if(live&&!fs.existsSync(f))write(f,fn())
  return read(f)
 }
 const build=collect('build',()=>compile(task,changes))
 assert.deepEqual(build.content,fingerprint(changes))
 assert.equal(build.task,task)
 assert.equal(build.spec,label())
 if(build.overlay)assert.deepEqual(build.overlay,fingerprint(overlay(task,changes)))
 const samples={}
 if(build.image){
  for(const variant of variants(task)){
   samples[variant]=[]
   for(let k=1;k<=repeats;k++){
    const run=collect(variant+'-'+k,()=>runBox(build.image,'test',payload(task,variant)))
    for(const z of [run.box.id,run.box.name]){
     assert(!used.has(z),'diagnostic container reused')
     used.add(z)
    }
    intervals.push({start:Date.parse(run.start),end:Date.parse(run.finished)})
    samples[variant].push(run)
   }
  }
 }
 const s=summarize(task,build,samples)
 const count=Object.keys(hashes(dir)).length
 assert.equal(count,s.runs+1)
 if(live)console.log(stamp(),id,'detected',s.detected,'missed',s.missed,'review',s.review,'not observed',s.untouched+s.unchanged)
 return {id,reason:build.reason,...s}
}
export function verifyAll(live=false){
 validateDiagnostic()
 const cfg=validate()
 checkGate()
 const main=audit()
 const end=Math.max(...main.intervals.map(z=>z.end))
 const used=new Set(),intervals=[]
 const stats={spec:label(),observations:main.root,controls:[],rows:[]}
 for(const id of fixtures){
  const s=runOne(id,cfg,{live,used,intervals})
  assert.equal(s.detected,4,'positive control failed for '+id+' '+JSON.stringify(s))
  stats.controls.push(s)
 }
 for(const job of cfg.jobs){
  if(live)assert.equal(docker('ps','-q'),'','another container running')
  const row=runOne(job.id,cfg,{live,used,intervals})
  const original=main.rows.find(x=>x.job.id===job.id)
  if(row.reliable&&!original?.s?.self.pass){
   row.reliable=false
   row.reason='original-tests'
   row.detected=null
   row.rows=row.rows.map(x=>({...x,state:'control'}))
   for(const field of ['missed','untouched','unchanged','review'])row[field]=0
  }
  stats.rows.push(row)
 }
 intervals.sort((a,b)=>a.start-b.start)
 assert(intervals[0].start>=end)
 for(let i=1;i<intervals.length;i++)assert(intervals[i].start>=intervals[i-1].end)
 stats.containers=used.size/2
 stats.hash=sha(JSON.stringify(Object.fromEntries([...fixtures,...cfg.jobs.map(j=>j.id)].map(id=>[id,hashes(destination(id))]))))
 return stats
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2]
 const file=join(folder,'summary.json')
 if(mode==='check'){
  const {legacy}=await import('../../history/verify-130.mjs')
  legacy('diagnostic')
 }else if(mode==='freeze'){
  validate();checkGate()
  write(specification,settings())
  validateDiagnostic()
  console.log('frozen non-scoring diagnostic',label())
 }else if(mode==='run'){
  const live=mode==='run',lock='.local/field-130-diagnostic.json'
  if(live){
   for(const file of ['.local/field-130-campaign.json','.local/field-130-judge.json'])assert(!fs.existsSync(file),'main experiment active')
   assert.equal(docker('ps','-q'),'')
   assert.match(docker('info','-f','{{.Architecture}}'),/^(arm64|aarch64)$/)
   write(lock,{pid:process.pid})
  }
  try{
   const data=verifyAll(live)
   if(live&&!fs.existsSync(file))write(file,data)
   verifySummary(fs.readFileSync(file),data)
   console.log(data.rows.length,'independent submissions,',data.containers,'isolated executions including controls,',data.hash)
  }finally{
   if(live&&read(lock).pid===process.pid)fs.unlinkSync(lock)
  }
 }else throw Error('use freeze | run | check')
}
