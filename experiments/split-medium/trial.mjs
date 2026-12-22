import fs from 'node:fs'
import {openSession,agyFlags,declaration} from '../../v191/runner/isolation.mjs'
import {resolve,join,dirname} from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {initial,event,category} from '../../v191/runner/metadata.mjs'
import {hash,hashes,stamp,sha,write,read,walk,digest} from '../../v191/runner/lib.mjs'
import {profiles,settings} from '../../v191/runner/plan.mjs'

const [mode,folder,selector]=process.argv.slice(2)
assert(folder&&['freeze','start'].includes(mode))
const dir=resolve(folder),src=join(dir,'starter')
const exe=read('.local/repair-140-tools.json').agy
const planFile=join(dir,'plan.json')
const task=fs.readFileSync(join(src,'TASK.md'),'utf8').trim()
const prompt=declaration+'\n\n'+task
const verifier='experiments/backend-scope/judge.py'
const version=execFileSync(exe,['--version'],{encoding:'utf8'}).trim()
const policy={attempts:1,concurrency:4,minutes:45,effort:'medium',tests:'go test ./... in each independent module, preserve original tests and integration contracts',business:'3 independent endpoints + all 8 mixed deployments. Three parameter sets per check, upgrade old nodes to the submitted version. Require all 33 runs. No repair feedback.',regression:'Record submitted regression tests separately. No minimum number of files or latency threshold.',oracleHash:hash(verifier),isolationHash:hash('v191/runner/isolation.mjs'),runnerHash:hash('experiments/split-medium/trial.mjs'),source:hashes(src),version,cli:hash(exe),prompt,settings}
if(mode==='freeze'){
 const models=profiles(fs.readFileSync(selector,'utf8')).filter(x=>x.effort==='medium')
 assert.equal(models.length,4)
 const expected=read('output/跨项目选题/starters.json').split
 assert.equal(expected.prompt,task)
 assert.equal(expected.sha256,hash('output/跨项目选题/starters/split.zip'))
 assert.deepEqual(read('output/跨项目选题/builds.json').split.old,policy.source)
 const plan={models,policy,archive:expected.sha256,at:stamp()}
 write(planFile,plan)
 console.log(models.map(x=>x.model),digest(plan))
 process.exit(0)
}
const plan=read(planFile)
assert.deepEqual(plan.policy,policy)
assert.equal(new Set(plan.models.map(x=>x.family)).size,4)
assert(plan.models.every(j=>j.effort==='medium'&&/^gemini-(4-)?(neon|carbon|hydrogen|helium)-medium$/.test(j.model)))
fs.writeFileSync(join(dir,'started.lock'),stamp(),{flag:'wx'})
async function attempt(j){
 const session=openSession({scope:'assessment-sandbox',provider:'agy',cgo:'0'})
 try{
 const {cwd:project,env,log:clientLog}=session
 session.authenticate(exe)
 fs.cpSync(src,project,{recursive:true})
 assert.deepEqual(hashes(project),policy.source)
 const out=join(dir,j.family)
 fs.mkdirSync(out)
 const flags=agyFlags(j,prompt,{log:clientLog})
 const m={...initial(j.model),family:j.family,effort:j.effort,plan:digest(plan),workspaceHash:sha(project),started:stamp(),stage:'developing'}
 const save=()=>write(join(out,'attempt.json'),m,true)
 save()
 const start=Date.now()
 const proc=session.attach(spawn(exe,flags,{cwd:project,env,stdio:['ignore','pipe','pipe'],detached:true}))
 let tail=''
 const done=new Promise(ok=>{
  proc.once('error',e=>{m.failures.push(category(e.message));ok(-1)})
  proc.once('close',c=>ok(c??-1))
 })
 proc.stderr.on('data',b=>tail=(tail+b).slice(-2048))
 const timer=setTimeout(()=>{m.timeout=true;if(proc.pid)try{process.kill(-proc.pid,'SIGKILL')}catch{}},policy.minutes*60000)
 const log=join(out,'events.jsonl')
 console.log(j.family,'started',m.started)
 try{
  for await(const line of createInterface({input:proc.stdout})){
   let e;try{e=JSON.parse(line)}catch{m.badLines=(m.badLines||0)+1;continue}
   session.observe(e)
   const summary=event(e,m,Date.now()-start)
   if(e.event==='result'&&typeof e.result?.response==='string'){
    const answer=e.result.response.replaceAll(project,'<project>').replaceAll(env.HOME,'<home>')
    fs.writeFileSync(join(out,'answer.txt'),answer,{mode:0o600})
   }
   fs.appendFileSync(log,JSON.stringify(summary)+'\n',{mode:0o600})
   if(m.events%20===0||summary.error||summary.state==='DONE'||m.events===1)save()
  }
  m.code=await done
 }finally{clearTimeout(timer)}
 m.ms=Date.now()-start
 m.ended=stamp()
 if((m.code||!m.completed)&&tail)m.failures.push(category(tail))
 const receipt={files:{},other:[]}
 let size=0
 for(const f of walk(project)){
  const n=f.p
  if(!f.regular||f.size>2*1024*1024||size+f.size>24*1024*1024||!/\.(go|md|mod|sum|json|txt|yaml|yml|sql|html|csv|xml|toml|sh)$/.test(n)){
   receipt.other.push({file:n,size:f.size,regular:f.regular})
   continue
  }
  const dest=join(out,'submission',n)
  fs.mkdirSync(dirname(dest),{recursive:true})
  fs.copyFileSync(join(project,n),dest,fs.constants.COPYFILE_EXCL)
  size+=f.size;receipt.files[n]=hash(dest)
 }
 receipt.changed=[...new Set([...Object.keys(policy.source),...Object.keys(receipt.files)])].filter(n=>receipt.files[n]!==policy.source[n])
 write(join(out,'receipt.json'),receipt)
 m.receipt=digest(receipt)
 m.policyAlerts=session.finish()
 m.isolation=session.receipt
 m.stage='sealed'
 m.usable=!!(!m.policyAlerts.length&&m.code===0&&m.completed&&!m.failed&&!m.timeout&&m.identity==='matched'&&!m.reroutes.length&&m.sessionHash)
 save()
 console.log(j.family,m.stage,m.usable,m.ms,m.observed,receipt.changed.length,m.failures)
 return m
 }finally{session.dispose()}
}
const result=await Promise.allSettled(plan.models.map(attempt))
for(const row of result)if(row.status==='rejected')console.error(row.reason)
if(result.some(row=>row.status==='rejected'))process.exitCode=1
