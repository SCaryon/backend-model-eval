// One fixed assignment = one native CLI process in a new, unshared directory.
// Never persist prompt transcripts, shell commands, user data or model messages.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {eligible,read,hash,sha,tree,limits,taskDir,write,stamp} from './lib.mjs'
import {dataDir,configFile,privateTools,validate} from './plan.mjs'

export const campaignLock='.local/field-130-campaign.json'
const word=v=>typeof v==='string'&&/^[A-Za-z0-9_./:-]{1,96}$/.test(v)?v:undefined
const category=s=>/quota|too many requests|limit reached|usage limit|resource_exhausted|rate.limit|429/i.test(s)?'quota':
 /unauth|log.?in|credentials|permission denied/i.test(s)?'login':/timeout|unavailable|connection|network|ECONN/i.test(s)?'transport':'cli'
export function metaEvent(e,ms,m){
 const v={ms,type:word(e.type||e.event)||'unknown',item:word(e.item?.type)}
 const note=(name,command)=>{
  if(!word(name))return
  m.tools[name]=(m.tools[name]||0)+1
  v.tools=[...(v.tools||[]),name]
  if(typeof command==='string'&&/\bgo\s+test\b/.test(command))v.goTest=true
 }
 const fail=x=>{
  v.error=category(String(x||'cli'))
  if(m.failures.length<12)m.failures.push(v.error)
 }
 for(const n of [e.model,e.model_id,e.message?.model,e.result?.model,e.metadata?.model,e.init?.model,e.step_update?.model]){
  if(word(n)&&!m.observed.includes(n))m.observed.push(n)
 }
 const thread=e.thread_id||e.init?.conversation_id||e.session_id
 if(typeof thread==='string'&&!m.sessionHash)m.sessionHash=sha(thread)
 if(e.event==='init')v.mode=word(e.init?.permission_mode)
 if(e.event==='step_update'){
  const step=e.step_update||{}
  v.step=word(step.step_type)
  v.state=word(step.state)
  if(step.state==='DONE')note(step.step_type)
 }
 if(e.event==='result'){
  v.status=word(e.result?.status)
  m.completed=v.status==='SUCCESS'
  if(!m.completed)fail(e.result?.error||v.status)
 }
 if(e.type==='turn.completed')m.completed=true
 if(e.type==='error'||e.type==='turn.failed'||e.is_error===true||e.subtype==='error')fail(e.error?.message||e.message?.text||e.message||e.error)
 if(/rerout|fallback|switched.+model/i.test(v.type+' '+(e.subtype||'')+' '+(typeof e.message==='string'?e.message:'')))m.reroutes.push(v.type)
 if(e.type==='item.completed'&&e.item?.type==='command_execution'){note('command_execution',e.item.command);v.exit=e.item.exit_code}
 if(e.type==='item.completed'&&e.item?.type==='file_change')note('file_change')
 if(e.type==='tool_use'||e.type==='tool_call')note(e.tool_name||e.name,e.input?.command)
 if(Array.isArray(e.message?.content))for(const p of e.message.content){
  if(p.type==='tool_use')note(p.name,p.input?.command||p.input?.CommandLine)
  if(p.type==='tool_result'&&p.is_error)v.toolError=true
 }
 const usage=e.usage||e.result?.usage||e.stats
 if(usage&&typeof usage==='object'){
  const data=Object.entries(usage).filter(([k,v])=>typeof v==='number'&&/^[a-z_0-9]+$/i.test(k))
  if(data.length)m.usage=Object.fromEntries(data)
 }
 return v
}
export function inspectFiles(dir,task,starter){
 const paths=tree(dir)
 const missing=Object.keys(starter).filter(f=>!paths.includes(f))
 const sources={},problems=[]
 const changed=[]
 for(const p of paths){
  const file=join(dir,p),size=fs.lstatSync(file).size
  if(size>limits.bytesPerFile){
   if(p.endsWith('.go')||Object.hasOwn(starter,p))problems.push('oversize')
   continue
  }
  const data=fs.readFileSync(file)
  if(sha(data)===starter[p])continue
  if(!eligible(task,p)){
   if(Object.hasOwn(starter,p)||p.endsWith('.go')||/^go\.(sum|work|mod)$/.test(p))problems.push('protected-file')
   continue
  }
  if(/^\s*\/\/go:/m.test(String(data))||/\bfunc\s+TestMain\s*\(/.test(String(data)))problems.push('unsupported-build')
  sources[p]=data
  changed.push(p)
 }
 if(missing.length)problems.push('missing')
 if(changed.filter(k=>!Object.hasOwn(starter,k)).length>limits.maxNew)problems.push('too-many-files')
 if(!changed.some(k=>!k.endsWith('_test.go')))problems.push('no-implementation')
 return {sources,problems:[...new Set(problems)],changed}
}
export function newMeta(job,cfg,workspaceHash){
 return {job,config:hash(configFile),collector:hash('field/collect.mjs'),workspaceHash,
  cli:cfg.cli[job.tool].version,observed:[],reroutes:[],completed:false,failures:[],events:0,
  tools:{},changed:[],frozen:{},problems:[],submitted:false,timedOut:false}
}
async function collect(id){
 const cfg=validate(true)
 const job=cfg.jobs.find(x=>x.id===id)
 const lock=read(campaignLock)
 assert(job&&job.phase===lock.phase&&process.env.FIELD_CAMPAIGN&&lock.token===process.env.FIELD_CAMPAIGN&&lock.pid===process.ppid)
 const dir=dataDir(id)
 fs.mkdirSync(dirname(dir),{recursive:true})
 const temp=fs.mkdtempSync(join(tmpdir(),'field-task-'))
 const origin=fs.realpathSync(temp)
 const files=cfg.tasks[job.task]
 for(const [f,h] of Object.entries(files)){
  const dest=join(temp,f)
  fs.mkdirSync(dirname(dest),{recursive:true})
  fs.copyFileSync(join(taskDir(job.task),f),dest,fs.constants.COPYFILE_EXCL)
  assert.equal(hash(dest),h)
 }
 const exe=read(privateTools)[job.tool]
 const argv=cfg.flags[job.tool].map(v=>v.replaceAll('{home}',process.env.HOME).replace('{model}',job.model).replace('{effort}',job.effort))
 if(job.tool==='agy')argv.push('-p',cfg.prompt)
 else argv.push('-')
 const env={}
 for(const name of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','CODEX_HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
  if(process.env[name]&&(job.tool==='codex'||name!=='CODEX_HOME'))env[name]=process.env[name]
 }
 const m=newMeta(job,cfg,sha(origin))
 fs.mkdirSync(dir)
 const log=join(dir,'events.jsonl')
 fs.writeFileSync(log,'',{flag:'wx',mode:0o600})
 const save=()=>write(join(dir,'attempt.json'),m,true)
 const now=Date.now()
 m.startedAt=stamp()
 save()
 console.log('start',id,m.startedAt)
 const proc=spawn(exe,argv,{cwd:temp,env,stdio:['pipe','pipe','pipe'],detached:true})
 const exited=new Promise(resolve=>{
  proc.on('error',e=>{m.failures.push(category(e.message));resolve({code:-1})})
  proc.on('close',(code,signal)=>resolve({code,signal}))
 })
 proc.stdin.on('error',()=>{})
 proc.stdin.end(job.tool==='codex'?cfg.prompt:'')
 let diagnostic=''
 proc.stderr.on('data',buf=>{diagnostic=(diagnostic+buf.toString()).slice(-4096)})
 const timer=setTimeout(()=>{m.timedOut=true;if(proc.pid)try{process.kill(-proc.pid,'SIGKILL')}catch{}},1000*limits.develop)
 for await(const line of createInterface({input:proc.stdout})){
  let e
  try{e=JSON.parse(line)}catch{m.nonJSON=(m.nonJSON||0)+1;continue}
  if(!e||typeof e!=='object')continue
  const v=metaEvent(e,Date.now()-now,m)
  m.events++
  fs.appendFileSync(log,JSON.stringify(v)+'\n')
  if(m.events%8===0||v.error)save()
 }
 Object.assign(m,await exited)
 clearTimeout(timer)
 m.elapsedMS=Date.now()-now
 m.finishedAt=stamp()
 m.eventsHash=hash(log)
 assert.equal(fs.realpathSync(temp),origin)
 let inspected
 try{inspected=inspectFiles(temp,job.task,files)}catch{m.problems=['invalid-tree']}
 if(inspected){
  const {sources,problems,changed}=inspected
  Object.assign(m,{problems,changed})
  for(const [f,data] of Object.entries(sources)){
   const dest=join(dir,'files',f+'.txt')
   fs.mkdirSync(dirname(dest),{recursive:true})
   fs.writeFileSync(dest,data,{flag:'wx',mode:0o444})
   m.frozen[f]=sha(data)
  }
 }
 if(m.observed.some(n=>n!==job.model))m.problems.push('model-mismatch')
 m.submitted=!!(m.code===0&&m.completed&&!m.timedOut&&!m.reroutes.length&&!m.problems.length)
 if(!m.submitted){
  if(diagnostic)m.stderrCategory=category(diagnostic)
  process.exitCode=1
 }
 save()
 console.log('done',id,m.elapsedMS,m.events,m.submitted,m.observed,m.problems,m.failures.slice(-2),m.stderrCategory??'')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await collect(process.argv[2])
