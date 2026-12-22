import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {digest,hash,hashes,sha,stamp,write} from '../runner/lib.mjs'
import {initial,event,category} from '../runner/metadata.mjs'
import {flags,taskInput} from './plan.mjs'
import {capture} from '../runner/collect.mjs'
import {attempt} from '../runner/judge.mjs'

export async function develop(path,ctx,job){
 const {plan,local}=ctx
 const spec=taskInput(ctx,job.task)
 assert.equal(hash(local.exe),plan.exeHash)
 const dir=join(path,'submissions',job.id)
 fs.mkdirSync(dir)
 const home=fs.mkdtempSync(join(tmpdir(),'field191-'))
 const wd=join(home,'project'),cache=join(home,'build-cache')
 fs.mkdirSync(cache)
 fs.cpSync(spec.dir,wd,{recursive:true})
 assert.deepEqual(hashes(wd),spec.starter)
 const m={...initial(job.model),job,plan:digest(plan),workspaceHash:sha(fs.realpathSync(wd)),anonymous:randomUUID(),startedAt:stamp()}
 const log=join(dir,'events.jsonl')
 fs.writeFileSync(log,'',{flag:'wx',mode:0o600})
 const save=()=>write(join(dir,'attempt.json'),m,true)
 const env={CGO_ENABLED:'0',GOENV:'off',GOMAXPROCS:'3',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',GOCACHE:cache}
 for(const name of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','CODEX_HOME','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
  if(process.env[name])env[name]=process.env[name]
 }
 save()
 const start=Date.now()
 const proc=spawn(local.exe,flags(job),{cwd:wd,env,stdio:['pipe','pipe','pipe'],detached:true})
 proc.stdin.on('error',()=>{})
 proc.stdin.end(plan.prompt)
 let stderr=''
 const finished=new Promise(done=>{
  proc.once('error',e=>{m.failures.push(category(e.message));done(-1)})
  proc.once('close',code=>done(code??-1))
 })
 proc.stderr.on('data',data=>{stderr=(stderr+data).slice(-4096)})
 const timer=setTimeout(()=>{
  m.timedOut=true
  if(proc.pid)try{process.kill(-proc.pid,'SIGKILL')}catch{}
 },plan.policy.minutes*60000)
 try{
  for await(const line of createInterface({input:proc.stdout})){
   let e
   try{e=JSON.parse(line)}catch{m.nonJSON=(m.nonJSON||0)+1;continue}
   const summary=event(e,m,Date.now()-start)
   fs.appendFileSync(log,JSON.stringify(summary)+'\n')
   if(m.events%24===0||summary.error)save()
  }
  m.code=await finished
 }finally{clearTimeout(timer)}
 m.elapsedMS=Date.now()-start
 m.endedAt=stamp()
 m.eventsHash=hash(log)
 if((m.code||!m.completed)&&stderr)m.failures.push(category(stderr))
 assert.equal(sha(fs.realpathSync(wd)),m.workspaceHash)
 const receipt=capture(wd,spec,join(dir,'patch'))
 m.receipt=digest(receipt)
 if(m.denied&&!Object.keys(receipt.frozen).length&&(!m.completed||!Object.keys(m.tools).length)){
  m.failed=true
  m.failures.push('client')
 }
 if(m.completed&&!m.sessionHash){m.failed=true;m.failures.push('client')}
 m.status=attempt(m)
 m.sealedAt=stamp()
 save()
 // The receipt and source bytes have already been sealed. Keep no CLI transcripts.
 fs.rmSync(home,{recursive:true,force:true})
 return m
}
