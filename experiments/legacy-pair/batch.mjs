/** One fresh sandbox per profile. Refuse stale sign-off, restarts and duplicate attempts. */
import fs from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {initial,event,category} from '../../v191/runner/metadata.mjs'
import {hash,stamp,sha,write,read,walk,digest} from '../../v191/runner/lib.mjs'
import {profiles} from '../../v191/runner/plan.mjs'
import {sources,startSandboxAnswer,declaration} from './sandbox.mjs'
const root=resolve('output/对账遗留代码对照'),work=resolve('.local/legacy-pair')
const gate=read(join(root,'gate.json'))
assert(gate.approved && Object.keys(gate.checked).sort().join(',')==='A,B' && gate.unresolved.length===0)
for(const [file,fingerprint] of Object.entries(gate.hashes))assert.equal(hash(file),fingerprint,file)
const exe=read('.local/repair-140-tools.json').agy
const version=execFileSync(exe,['--version'],{encoding:'utf8'}).trim()
const models=profiles(fs.readFileSync(join(process.env.TRIAL,'models.txt'),'utf8')).filter(x=>x.effort==='medium')
assert.equal(models.length,4)
const tasks=sources()
const jobs=models.flatMap((m,i)=>(i%2?['B','A']:['A','B']).map(key=>({...m,key,id:m.family+'-'+key})))
assert.equal(jobs.length,8)
const policy={version,binary:hash(exe),gate:digest(gate),minutes:45,attempts:1,concurrency:8,perFamily:2,declaration}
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
const active=new Map(),settled=[]
let quotaHits=0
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
   const oldAlerts=m.policyAlerts.length
   if(v.state==='DONE'&&v.tool){
    const params=e.step_update?.tool_info?.parameters??{}
    if(/(web|knowledge|mcp|browser|url|invoke_subagent|memory)/i.test(v.tool))m.policyAlerts.push(v.tool)
    if(/command/.test(v.tool)){
     const command=String(params.CommandLine||params.command||params.Command||'')
     if(/\b(curl|wget|ssh|git\s+(clone|fetch|pull))\b|\/Users\/|\/\.gemini\/|\/\.codex\/|(?:^|\s)\.\.\//.test(command))m.policyAlerts.push('check-command')
     v.commandHash=sha(command)
    }
    for(const [k,p] of Object.entries(params)){
     if(typeof p==='string'&&/^(File|Path|Directory|Cwd|TargetFile)$/i.test(k)){
      let target=resolve(cwd,p)
      try{target=fs.realpathSync(target)}catch{}
      if(!target.startsWith(cwd+'/')&&target!==cwd)m.policyAlerts.push('check-path')
      else v.file=target.slice(cwd.length+1)
     }
    }
   }
   if(v.state==='ERROR'&&v.tool)v.blockedTool=v.tool
   if(v.state==='DONE'&&v.tool&&m.policyAlerts.length>oldAlerts){
    fs.appendFileSync(join(out,'flag-check.jsonl'),JSON.stringify({tool:v.tool,ms:v.ms,params:Object.fromEntries(Object.entries(e.step_update?.tool_info?.parameters??{}).filter(([k])=>/^(CommandLine|Command|Path|File|Directory|Cwd|TargetFile)$/i.test(k)))})+'\n',{mode:0o600})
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
const answers=await Promise.allSettled(jobs.map(run))
for(const r of answers)if(r.status==='rejected')console.log('dispatch failure',r.reason.message)
const remaining=jobs.filter(j=>!settled.some(k=>k.id===j.id)).map(x=>x.id)
write(join(work,'closed.json'),{sealed:settled.length,remaining,quotaHits,end:stamp()})
if(remaining.length)process.exitCode=1
