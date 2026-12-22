// One submission in an empty working directory. Keep event metadata, never raw tool traces or reasoning.
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {read,digest,hash,hashes} from './catalog.mjs'
const [batch,id]=process.argv.slice(2)
assert.match(batch||'',/^[a-z0-9-]{2,45}$/)
const root=resolve('runs',batch)
const conf=read(join(root,'plan.json'))
const input=read(join(root,'inputs.json'))
assert.equal(hash(join(root,'plan.json')),input.plan)
assert.equal(hash('compat/plan.json'),input.plan)
assert.equal(digest(JSON.stringify(hashes())),input.runtime)
const c=conf.candidates.find(x=>x.id===id)
assert(c&&conf.models.includes(id))
const tool=read(join('.local',batch+'-tools.json'))[c.tool]
assert.equal(hash(tool),input.cli[c.tool].sha256,'CLI changed')
const out=join(root,id)
fs.mkdirSync(out)
const log=join(out,'events.jsonl')
fs.writeFileSync(log,'',{flag:'wx'})
const configHash=digest(JSON.stringify(input))
const meta={model:id,requested:c.model,engine:c.tool,configHash,effort:c.effort,cli:input.cli[c.tool].version,
 collector:hash('compat/collect.mjs'),submitted:false,events:0,observedModels:[],reroutes:[],failures:[],tools:{},changes:[],frozen:{}}
const save=()=>{
 const file=join(out,'attempt.json')
 fs.writeFileSync(file+'.tmp',JSON.stringify(meta,null,2)+'\n')
 fs.renameSync(file+'.tmp',file)
}
if(!input.availability.find(x=>x.id===id)?.listed){meta.unlisted=true;save();process.exit(2)}
const temp=fs.mkdtempSync(join(tmpdir(),'orderbench-'))
const origin=fs.realpathSync(temp)
meta.workspaceHash=digest(origin)
for(const name of conf.inputs) {
 const source=join(root,'task',name)
 assert.equal(hash(source),input.files[name])
 fs.copyFileSync(source,join(temp,name),fs.constants.COPYFILE_EXCL)
}
const sanitize=v=>String(v??'').replace(/[\w.+=-]+@[\w.-]+|https?:\/\/\S+|(?:Bearer\s+|sk-|ya29\.|4\/)[^\s]+|[\w-]{48,}/ig,'[redacted]').replaceAll(temp,'[workspace]').replaceAll(process.env.HOME||'/Users/unknown','~').slice(0,480)
const recordModel=name=>{
 if(typeof name==='string'&&/^[\w.:/-]{2,100}$/.test(name)&&!meta.observedModels.includes(name))meta.observedModels.push(name)
}
const flags=input.flags[c.tool].map(x=>x.replaceAll('{home}',process.env.HOME).replace('{model}',c.model).replace('{effort}',c.effort))
if(c.tool==='agy')flags.push('-p',input.prompt)
else flags.push('-')
const allowed=['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','CODEX_HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']
const env=Object.fromEntries(allowed.filter(k=>process.env[k] && (c.tool==='codex'||k!=='CODEX_HOME')).map(k=>[k,process.env[k]]))
const now=Date.now()
meta.startedAt=new Date(now).toISOString()
save()
console.log('start',id,meta.startedAt)
const proc=spawn(tool,flags,{cwd:temp,env,stdio:['pipe','pipe','pipe'],detached:true})
const exited=new Promise(resolve=>{
 proc.on('error',e=>{meta.failures.push(sanitize(e.message));resolve({code:-1})})
 proc.on('close',(code,signal)=>resolve({code,signal}))
})
proc.stdin.on('error',()=>{})
proc.stdin.end(c.tool==='codex'?input.prompt:'')
let diagnostic=''
proc.stderr.on('data',b=>{diagnostic=(diagnostic+b.toString()).slice(-5000)})
const timeout=setTimeout(()=>{meta.timedOut=true;try{process.kill(-proc.pid,'SIGKILL')}catch{}},1000*input.limit)
const seen=new Set()
const messageParts=e=>Array.isArray(e.message?.content)?e.message.content:[]
const noteTool=(name,info,command)=>{
 if(!name||typeof name!=='string'||!/^[a-zA-Z0-9_.:-]{1,100}$/.test(name))return
 meta.tools[name]=(meta.tools[name]||0)+1
 info.tools=[...(info.tools||[]),name]
 if(typeof command==='string'&&/\bgo\s+test\b/.test(command))info.goTest=true
}
for await(const line of createInterface({input:proc.stdout})){
 let e
 try{e=JSON.parse(line)}catch{meta.nonJSON=(meta.nonJSON||0)+1;continue}
 if(!e || typeof e!=='object')continue
 const info={ms:Date.now()-now,type:sanitize(e.type||e.event||'unknown'),subtype:sanitize(e.subtype),item:e.item?.type}
 if(!seen.has(info.type)){info.fields=Object.keys(e).slice(0,48);seen.add(info.type)}
 meta.events++
 for(const name of [e.model,e.model_id,e.message?.model,e.result?.model,e.metadata?.model,e.init?.model,e.step_update?.model])recordModel(name)
 if(e.event==='init') {
  if(e.init?.permission_mode)info.permission_mode=sanitize(e.init.permission_mode)
 }
 if(e.event==='step_update'){
  const step=e.step_update||{}
  info.step=sanitize(step.step_type)
  info.state=sanitize(step.state)
  info.index=step.step_index
  if(step.state==='DONE')noteTool(step.step_type,info)
 }
 if(e.event==='result'){
  info.status=sanitize(e.result?.status)
  meta.completed=e.result?.status==='SUCCESS'
  meta.turns=e.result?.num_turns
  if(!meta.completed)meta.failures.push(sanitize(e.result?.error||info.status))
 }
 const usage=e.usage||e.result?.usage||e.stats
 if(usage&&typeof usage==='object') {
  const known=Object.entries(usage).filter(([k,v])=>typeof v==='number'&&/^[a-z_0-9]+$/i.test(k))
  if(known.length)meta.usage=Object.fromEntries(known)
 }
 if(e.type==='turn.completed'||e.type==='result'&&e.is_error!==true&&e.subtype!=='error')meta.completed=true
 if(e.type==='error'||e.type==='turn.failed'||e.is_error===true||e.subtype==='error'){
  info.error=sanitize(e.error?.message||e.message?.text||(typeof e.message==='string'?e.message:undefined)||e.result||e.error||e.type)
  if(meta.failures.length<8)meta.failures.push(info.error)
 }
 if(/rerout|fallback|switched.+model/i.test(info.type+' '+info.subtype+' '+(typeof e.message==='string'?e.message:'')))meta.reroutes.push(info.type)
 if(e.type==='item.completed'&&e.item?.type==='command_execution'){
  noteTool('command_execution',info,e.item.command)
  info.exit=e.item.exit_code
 }
 if(e.type==='item.completed'&&e.item?.type==='file_change')noteTool('file_change',info)
 if(e.type==='tool_use'||e.type==='tool_call')noteTool(e.tool_name||e.name||e.tool,info,e.input?.command)
 for(const p of messageParts(e)){
  if(p.type==='tool_use')noteTool(p.name,info,p.input?.command||p.input?.CommandLine)
  if(p.type==='tool_result'&&p.is_error)info.toolError=true
 }
 fs.appendFileSync(log,JSON.stringify(info)+'\n')
 if(meta.events%8===0||info.error)save()
}
Object.assign(meta,await exited)
clearTimeout(timeout)
meta.elapsedMS=Date.now()-now
meta.finishedAt=new Date().toISOString()
assert.equal(fs.realpathSync(temp),origin)
for(const n of [...conf.inputs,'service_test.go']){
 const f=join(temp,n),stat=fs.lstatSync(f,{throwIfNoEntry:false})
 if(!stat&&n==='service_test.go')continue
 if(!stat?.isFile()||stat.nlink!==1||stat.size>1024*1024||fs.realpathSync(f)!==join(origin,n)){
  meta.failures.push('invalid or missing file '+n);meta.changes.push(n);continue
 }
 const data=fs.readFileSync(f)
 const sha=digest(data)
 if(sha!==input.files[n])meta.changes.push(n)
 if(conf.allowed.includes(n)) {
  fs.writeFileSync(join(out,n+'.txt'),data,{flag:'wx',mode:0o444})
  meta.frozen[n]=sha
 }
}
meta.otherGo=fs.readdirSync(temp).filter(f=>f.endsWith('.go')&&!conf.inputs.includes(f)&&!conf.allowed.includes(f)).length
meta.eventsHash=hash(log)
meta.completed=!!meta.completed
meta.submitted=!!(meta.code===0&&meta.completed&&!meta.timedOut&&meta.changes.includes('service.go')&&meta.frozen['service.go']&&
 !meta.otherGo&&meta.changes.every(k=>conf.allowed.includes(k)))
if(!meta.submitted) {
 if(diagnostic)meta.diagnostic=sanitize(diagnostic.slice(-600))
 process.exitCode=1
}
save()
console.log('finished',id,meta.elapsedMS,'ms • events',meta.events,'submission',meta.submitted,'models',meta.observedModels,'errors',meta.failures.slice(-2))
