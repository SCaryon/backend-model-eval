// Offline inspection and optional extraction of a single task. No execution.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {submission} from './audit.mjs'
import {validate,evidenceDir} from './plan.mjs'
import {loadData,verify} from './judge/run.mjs'
import {script} from './judge/works.mjs'
import {functional,loads} from './judge/relay.mjs'
import {hash,taskDir,read} from './lib.mjs'
import {rowOf} from './report/data.mjs'
import {runOne} from './diagnostic/run.mjs'
import {validateDiagnostic,destination,repeats,variants,observation,fixtures} from './diagnostic/spec.mjs'

const [id,mode='summary',arg,index]=process.argv.slice(2)
const cfg=validate(),fixture=mode==='diagnostic'&&fixtures.includes(id)
const job=fixture?{id,task:id.slice(4)}:cfg.jobs.find(j=>j.id===id)
assert(job,'select an exact assignment ID from attempts.csv')
const {m,changes}=fixture?{}:submission(job,cfg)
const dump=o=>console.log(JSON.stringify(o,null,2))
if(mode==='extract'){
 assert(arg&&/^[a-zA-Z0-9_-]{1,64}$/.test(arg),'supply a new folder name inside .local')
 fs.mkdirSync('.local',{recursive:true})
 const target=resolve('.local',arg)
 assert(!fs.existsSync(target),'destination already present')
 fs.cpSync(taskDir(job.task),target,{recursive:true,errorOnExist:true,force:false})
 for(const [f,digest] of Object.entries(cfg.tasks[job.task]))assert.equal(hash(join(target,f)),digest)
 for(const [f,data] of Object.entries(changes)){
  const path=join(target,f)
  fs.writeFileSync(path,data)
  assert.equal(hash(path),m.frozen[f])
 }
 console.log('Verified and reconstructed',id,'under .local/'+arg,'without executing submitted code')
}else if(mode==='diagnostic'){
 validateDiagnostic()
 const stats=runOne(id,cfg)
 if(!arg)dump(stats)
 else{
  const allowed=variants(job.task)
  assert(allowed.includes(arg),'select a variant: '+allowed.join(', '))
  assert(stats.runs>0,'no diagnostic runs for this record')
  const n=Number(index)
  assert(!index||(Number.isInteger(n)&&n>0&&n<=repeats),'select a round from 1 to '+repeats)
  const dir=destination(id),build=read(join(dir,'build.json.gz'))
  const outcomes=[]
  for(let trial=1;trial<=repeats;trial++){
   if(index&&trial!==n)continue
   const record=read(join(dir,arg+'-'+trial+'.json.gz'))
   outcomes.push({trial,container:record.box.id,...observation(job.task,arg,record,build),
    ...(index?{stdout:record.stdout,stderr:record.stderr}:{})})
  }
  dump({id,variant:arg,reliableControl:stats.reliable,decision:stats.rows.find(x=>x.variant===arg),outcomes})
 }
}else if(!m.submitted)dump(m)
else{
 const dir=evidenceDir(id)
 const data=loadData(dir,job.task)
 assert.deepEqual(data.build.content,m.frozen)
 const s=verify(dir,job.task)
 const summary=rowOf({job,m,s})
 if(mode==='summary')dump({...summary,cases:undefined,reps:undefined,groups:undefined,tools:undefined})
 else if(mode==='tests')dump({compile:data.build.test,vet:data.build.vet,self:s.self,process:data.test})
 else if(mode==='layers')dump(s)
 else if(mode==='request'&&job.task==='works'){
  const {checks,ops}=script()
  const i=checks.findIndex(c=>c.id===arg)
  assert(i>=0,'provide a request ID such as W001')
  const expected=checks[i],responses=JSON.parse(data.main.stdout)
  const body=r=>{try{return JSON.parse(r.Body)}catch{return r.Body}}
  const oi=ops.findIndex(o=>o.Batch?.some(q=>q.Key===arg))
  const start=ops.findLastIndex((o,n)=>o.Reset&&n<=oi)
  const prev=expected.q.Use?checks.findIndex(c=>c.id===expected.q.Use):-1
  dump({id:arg,group:expected.group,verdict:s.primary.groups[expected.group].failures.find(x=>x.id===arg)??'pass',
   request:expected.q,from:prev<0?null:body(responses[prev]),expected:{code:expected.status,body:expected.body,nextPage:!!expected.next},
   response:{code:responses[i].Code,media:responses[i].Type,body:body(responses[i])},scenario:ops.slice(start,oi+1)})
 }else if(mode==='trace'&&job.task==='relay'){
  const n=Number(arg),ix=Number(index)-1
  assert(Number.isInteger(n)&&n>=0&&n<=5,'select 0 for functional or 1-5 for measurement')
  const plan=(n===0?functional():loads())[ix]
  assert(plan,'select a 1-based scenario index')
  const record=n===0?data.main:data.rounds[n-1]
  const report=n===0?s.primary:s.reps[n-1]
  dump({plan,grade:report.cases?.[ix]??report.failure,
   record:report.failure?record:JSON.parse(record.stdout).Traces[ix],container:record.box.id})
 }else throw Error('modes: summary | layers | tests | extract NAME | request W001 | trace ROUND SCENARIO | diagnostic [VARIANT [ROUND]]')
}
