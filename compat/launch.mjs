import {handovers} from './handover.mjs'
import {fork,execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {mkdirSync,writeFileSync,realpathSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {base,compat,combinations,isolation,plan,read,hashes,digest,pinned,hash} from './catalog.mjs'
import {isolationOK} from './judge.mjs'

const [batch,round,suite='full',target]=process.argv.slice(2)
for(const v of [batch,round])assert.match(v||'',/^[a-z0-9-]{2,60}$/)
const profiles={full:[...isolation,...compat,...Object.keys(combinations),...handovers,...base],supplement:[...isolation,...compat,...Object.keys(combinations)],smoke:['parallel-A','parallel-B','stale','chain','CX05']}
const cases=profiles[suite]
assert(Array.isArray(cases))
const root=resolve('runs',batch)
const destination=suite==='smoke'?resolve('.local',round):join(root,round)
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx'})
const inputs=read(join(root,'inputs.json')),configHash=digest(JSON.stringify(inputs))
const isAstra=inputs.plan===hash('stage1/plan.json')
const activePlan=isAstra?plan:read('compat/plan.json')
assert.equal(inputs.plan,hash(isAstra?'stage1/plan.json':'compat/plan.json'))
const versions=hashes(), runtime=digest(JSON.stringify(versions))
for(const [file,sha] of Object.entries(pinned))assert.equal(versions[file],sha)
if(!isAstra) assert.equal(inputs.runtime,runtime,'the judging protocol changed after the prompt was frozen')
assert.equal(realpathSync(root),root)
const docker=(...args)=>execFileSync('docker',args,{timeout:15000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
if(target)assert(activePlan.models.includes(target))
const candidates=(target?[target]:activePlan.models.slice(0,suite==='smoke'?1:undefined)).map(model=>{
 assert.match(model,/^[a-z0-9.-]+$/)
 const dir=join(root,model), att=read(join(dir,'attempt.json')),build=read(join(dir,'build.json'))
 assert.equal(att.model,model)
 assert.equal(build.model,model)
 assert(att.submitted)
 assert.equal(att.configHash,configHash)
 assert.equal(build.configHash,configHash)
 for (const [file,sha] of Object.entries(att.frozen))assert.equal(hash(join(dir,file+'.txt')),sha)
 assert.match(build.image,/^sha256:[0-9a-f]{64}$/)
 assert.equal(docker('image','inspect','--format','{{.Id}}',build.image),build.image)
 return {model,image:build.image,attemptHash:hash(join(dir,'attempt.json')),buildHash:hash(join(dir,'build.json'))}
})
assert(!existsSync(destination),'each execution requires a fresh output directory')
mkdirSync(destination)
const manifest={batch,round,suite,cases,candidates,configHash,seed:plan.seed,baseline:isAstra,versions,runtime,
 node:process.version,engine:docker('version','-f','{{.Server.Version}}'),startedAt:new Date().toISOString()}
write(join(destination,'protocol.json'),manifest)
const records=[],isolated={}
const environment=Object.fromEntries(['PATH','HOME','TMPDIR','DOCKER_CONFIG','DOCKER_HOST','DOCKER_CONTEXT','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
function start(candidate,id,meet) {
 const dir=join(destination,candidate.model,id)
 mkdirSync(dir)
 const job={model:candidate.model,image:candidate.image,id,dir,case_exec_id:randomUUID(),runtime}
 return new Promise((resolve,reject)=>{
  const child=fork('compat/worker.mjs',[JSON.stringify(job)],{env:environment,execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','inherit','inherit','ipc']})
  const names=new Set()
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL')},id==='R03'?300000:100000)
  child.on('message',m=>{
   if(m.type==='barrier')meet?.(m.phase,child)
   if(m.type==='container' && /^delivery-[0-9a-f-]{36}$/.test(m.name))names.add(m.name)
  })
  child.once('error',e=>{clearTimeout(timer);reject(e)})
  child.once('exit',(code,signal)=>{
   clearTimeout(timer)
   try {
    if(code!==0||timedOut)throw Error('worker terminated '+id+' '+code+' '+signal)
    const path=join(dir,'result.json'),res=read(path)
    for(const key of ['model','image','id','case_exec_id','runtime'])assert.equal(res[key],job[key])
    assert.equal(res.pid,child.pid)
    assert(res.containers.every(c=>names.has(c.name)&&c.verified&&c.removed))
    assert(res.cleanStart)
    for(const [name,sha] of Object.entries(res.files))assert.equal(hash(join(dir,name)),sha)
    assert(res.files['evidence.json'] && res.files['store.sqlite'])
    records.push({model:res.model,id,case_exec_id:res.case_exec_id,sha:hash(path),status:res.status})
    resolve(res)
   }catch(e){
    for(const name of names) {
     try{if(docker('ps','-aq','--filter','name=^/'+name+'$'))docker('kill',name)}catch{}
    }
    reject(e)
   }
  })
 })
}
async function together(c){
 const waiting=new Map()
 const meet=(phase,child)=>{
  const participants=waiting.get(phase)??new Set()
  participants.add(child)
  waiting.set(phase,participants)
  if(participants.size===2)for(const p of participants)p.send({type:'release',phase})
 }
 const results=await Promise.all(['parallel-A','parallel-B'].map(id=>start(c,id,meet)))
 assert.equal(waiting.size,4)
 assert([...waiting.values()].every(set=>set.size===2))
 return results
}
for(const c of candidates){
 mkdirSync(join(destination,c.model))
 const group=[]
 for(const id of cases){
  if(id==='parallel-B')continue
  if(id==='parallel-A')group.push(...await together(c))
  else if(isolation.includes(id))group.push(await start(c,id))
 }
 if(suite!=='smoke')isolated[c.model]=isolationOK(group)
}
// Serial by default, alternating the first model between scenarios. The parallel canary is the sole exception.
for(const [i,id] of cases.filter(v=>!isolation.includes(v)).entries()){
 for(const c of i%2?[...candidates].reverse():candidates)await start(c,id)
}
assert.deepEqual(hashes(),versions)
const summary={finishedAt:new Date().toISOString(),protocol:hash(join(destination,'protocol.json')),isolated,records}
write(join(destination,'index.json'),summary)
console.log('Completed',records.length,'executions. Isolation',isolated,'Review',records.filter(x=>x.status==='review').length)
if(records.some(r=>r.status==='review')||Object.values(isolated).includes(false))process.exitCode=2
