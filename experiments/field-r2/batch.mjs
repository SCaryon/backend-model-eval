/** One fresh sandbox per profile. Refuse stale sign-off, restarts and duplicate attempts. */
import fs from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {initial,event,category} from '../../v191/runner/metadata.mjs'
import {hash,stamp,sha,write,read,walk,digest} from '../../v191/runner/lib.mjs'
import {profiles} from '../../v191/runner/plan.mjs'
import {sources,startSandboxAnswer,declaration} from '../repo-triage/sandbox.mjs'
const root=resolve('output/新题修订与试跑'),work=resolve('.local/field-r2')
const gate=read(join(root,'gate.json'))
assert(gate.approved && gate.checked.length===3 && gate.unresolved.length===0)
for(const [file,fingerprint] of Object.entries(gate.hashes))assert.equal(hash(file),fingerprint,file)
const exe=read('.local/repair-140-tools.json').agy
const version=execFileSync(exe,['--version'],{encoding:'utf8'}).trim()
const models=profiles(fs.readFileSync(join(process.env.TRIAL,'models.txt'),'utf8')).filter(x=>x.effort==='medium')
assert.equal(models.length,4)
const tasks=sources()
const jobs=['move','IM-D','L','IM-B','M','S'].flatMap(key=>models.map(m=>({...m,key,id:m.family+'-'+key})))
assert.equal(jobs.length,24)
const policy={version,binary:hash(exe),gate:digest(gate),minutes:45,attempts:1,initialConcurrency:6,concurrency:9,perFamily:3,declaration}
const planPath=join(root,'plan.json')
if(process.argv[2]==='freeze'){
 write(planPath,{models,policy,jobs,at:stamp()})
 console.log('frozen',jobs.length,version,policy.gate)
 process.exit()
}
assert.equal(process.argv[2],'start')
const plan=read(planPath)
assert.deepEqual({models,jobs,policy},{models:plan.models,jobs:plan.jobs,policy:plan.policy})
const entries=Object.fromEntries(tasks.map(t=>{
 assert.equal(hash(t.archive),t.fingerprint)
 return [t.key,new Set(execFileSync('/usr/bin/unzip',['-Z1',t.archive],{encoding:'utf8'}).trimEnd().normalize('NFC').split('\n'))]
}))
fs.mkdirSync(join(work,'jobs'),{recursive:true})
fs.writeFileSync(join(work,'batch.lock'),stamp(),{flag:'wx'})
function seal(cwd,out,k){
 const receipt={files:{},other:[]}
 let size=0
 const original=entries[k]
 for(const f of walk(cwd)){
  const n=f.p.normalize('NFC')
  if(!f.regular||!original.has(n)&&(n.startsWith('.git/')||f.size>16*2**20||size+f.size>160*2**20||!(n.split('/').includes('testdata')||/\.(go|md|mod|sum|json|txt|yaml|yml|sql|html|csv|xml|toml|sh|py|c|h|s|golden)$/i.test(n)))){
   receipt.other.push({file:n,size:f.size,regular:f.regular})
   continue
  }
  const dest=join(out,'submission',n)
  fs.mkdirSync(dirname(dest),{recursive:true})
  fs.copyFileSync(join(cwd,f.p),dest,fs.constants.COPYFILE_EXCL)
  size+=f.size;receipt.files[n]=hash(dest)
 }
 receipt.missing=[...original].filter(n=>!Object.hasOwn(receipt.files,n))
 write(join(out,'receipt.json'),receipt)
 return digest(receipt)
}
const active=new Map(),settled=[],pending=jobs.slice()
let lanes=policy.initialConcurrency,quotaHits=0
async function run(j){
 const out=join(work,'jobs',j.id)
 fs.mkdirSync(out)
 const m={...initial(j.model),...j,plan:digest(plan),started:stamp(),stage:'developing',policyAlerts:[]}
 active.set(j.id,m)
 const save=()=>write(join(out,'attempt.json'),m,true)
 save()
 const {child,cwd,homeDir,receipt,session,dispose}=startSandboxAnswer({scope:'assessment-sandbox',provider:'agy',executable:exe,...j})
 try{
 write(join(out,'request.json'),receipt)
 // The exporter redacts document links using this path after cleanup.
 fs.writeFileSync(join(out,'location'),homeDir,{mode:0o600,flag:'wx'})
 m.workspaceHash=sha(cwd)
 const start=Date.now()
 console.log(stamp(),j.id,'started',active.size)
 const done=new Promise(ok=>{
  child.once('error',e=>{m.failures.push(category(e.message));ok(-1)})
  child.once('close',code=>ok(code??-1))
 })
 const timer=setTimeout(()=>{m.timeout=true;if(child.pid)try{process.kill(-child.pid,'SIGKILL')}catch{}},policy.minutes*60000)
 let tail=''
 child.stderr.on('data',b=>tail=(tail+b).slice(-4096))
 try{
  for await(const line of createInterface({input:child.stdout})){
   let e;try{e=JSON.parse(line)}catch{m.badLines=(m.badLines||0)+1;continue}
   session.observe(e)
   const v=event(e,m,Date.now()-start)
   if(v.type==='init')m.mode=v.mode
   if(v.state==='DONE'&&v.tool){
    const params=e.step_update?.tool_info?.parameters??{}
    if(/(web|knowledge|mcp|browser|url|invoke_subagent|memory)/i.test(v.tool))m.policyAlerts.push(v.tool)
    if(/command/.test(v.tool)&&/\b(curl|wget|ssh|git\s+(clone|fetch|pull))\b/.test(JSON.stringify(params)))m.policyAlerts.push('check-command')
    for(const [k,p] of Object.entries(params)){
     if(typeof p==='string'&&/^(File|Path|Directory|Cwd|TargetFile)$/i.test(k)&&p.startsWith('/')&&!p.startsWith(cwd+'/')&&p!==cwd)m.policyAlerts.push('check-path')
    }
   }
   if(e.event==='result'&&typeof e.result?.response==='string'){
    const answer=e.result.response.replaceAll(cwd,'<project>').replaceAll(homeDir,'<sandbox>').replaceAll(process.env.HOME,'<home>')
    fs.writeFileSync(join(out,'answer.txt'),answer,{mode:0o600})
   }
   fs.appendFileSync(join(out,'events.jsonl'),JSON.stringify(v)+'\n',{mode:0o600})
   if(m.events%15===0||v.error||v.state==='DONE'||m.events===1)save()
  }
  m.code=await done
 }finally{clearTimeout(timer)}
 m.ms=Date.now()-start;m.ended=stamp()
 if((m.code||!m.completed)&&tail)m.failures.push(category(tail))
 if(m.failures.includes('quota'))quotaHits++
 m.policyAlerts.push(...session.finish())
 m.isolation=session.receipt
 m.receipt=seal(cwd,out,j.key)
 m.stage='sealed'
 m.usable=!!(!m.policyAlerts.length&&m.code===0&&m.completed&&!m.failed&&!m.timeout&&m.identity==='matched'&&!m.reroutes.length&&m.sessionHash)
 save()
 console.log(m.ended,j.id,m.stage,m.usable,m.ms,m.failures,m.policyAlerts)
 settled.push(m)
 }finally{dispose()}
}
let failed=false
function schedule(){
 if(lanes<policy.concurrency&&active.size+settled.length>=lanes&&[...settled,...active.values()].every(m=>m.identity==='matched'&&!m.failed&&Object.values(m.tools).some(x=>x>0))){
  lanes=policy.concurrency;console.log(stamp(),'stable, expanding',lanes)
 }
 while(pending.length&&active.size<lanes&&!failed&&quotaHits<2){
  const n=pending.findIndex(j=>[...active.values()].filter(x=>x.family===j.family).length<policy.perFamily)
  if(n<0)break
  const j=pending.splice(n,1)[0]
  run(j).catch(e=>{console.error(j.id,e.message);failed=true}).finally(()=>{active.delete(j.id);schedule()})
 }
 if(!active.size){
  clearInterval(timer)
  write(join(work,'closed.json'),{sealed:settled.length,remaining:pending.map(j=>j.id),failed,quotaHits,end:stamp()})
  if(failed||pending.length)process.exitCode=1
 }
}
const timer=setInterval(schedule,4000)
schedule()
