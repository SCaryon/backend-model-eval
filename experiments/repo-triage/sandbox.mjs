/** Per-request policy for NEW benchmark sandboxes only. Importing this module
 * never starts a client and never writes a desktop or account setting. */
import fs from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {hash,sha,walk} from '../../v191/runner/lib.mjs'
import {flags as codexFlags} from '../../v191/medium/plan.mjs'
import {openSession,agyFlags,declaration} from '../../v191/runner/isolation.mjs'
export {declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
const output=resolve(here,'../../output')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
export function sources(){
 const root=join(output,'新题修订与试跑')
 const {release,profiles}=read(join(root,'catalog.json'))
 assert.equal(release,'r2')
 assert.deepEqual(profiles.map(t=>t.key),['S','M','L','IM-B','IM-D','move'])
 return profiles.map(t=>({key:t.key,archive:join(root,t.starter),fingerprint:t.sha}))
}

export function request({scope,provider,model,effort,task,log,env}){
 assert.equal(scope,'assessment-sandbox','only an assessment sandbox can use this entry')
 assert(['agy','codex'].includes(provider))
 assert(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(model))
 assert(['low','medium','high','xhigh'].includes(effort))
 assert(task.trim().length>0)
 const prompt=declaration+'\n\n'+task.trim()
 let args,stdin
 if(provider==='codex'){
  args=codexFlags({model,effort},env);stdin=prompt
  const disabled=k=>args.some((s,i)=>s==='--disable'&&args[i+1]===k)
  assert(disabled('memories')&&disabled('plugins')&&disabled('apps'))
  assert(args.includes('--ignore-user-config')&&args.includes('--ephemeral'))
  assert(args.includes('web_search="disabled"')&&args.includes('default_permissions="benchmark"')&&!args.includes('--sandbox'))
  assert.equal(args.at(-1),'-')
 }else{
  args=agyFlags({model,effort},prompt,{log})
  stdin=null
 }
 return {provider,model,effort,args,stdin,prompt,promptHash:sha(prompt)}
}

// Call dispose() in a finally block after sealing the workspace.
export function launchAnswer(job,inputs,spawnClient=spawn,suffix=''){
 assert.equal(job.scope,'assessment-sandbox')
 assert(typeof job.executable==='string'&&job.executable.startsWith('/'))
 const input=inputs.find(x=>x.key===job.key)
 assert(input,'unknown release candidate')
 assert.equal(hash(input.archive),input.fingerprint)
 const session=openSession(job)
 const {cwd,env,root:homeDir,log}=session
 try{
  const files=execFileSync('/usr/bin/unzip',['-Z1',input.archive],{encoding:'utf8'}).trimEnd().split('\n')
  assert(files.every(n=>!n.startsWith('/')&&!n.includes('\\')&&!n.split('/').includes('..')),'invalid starter path')
  fs.mkdirSync(cwd)
  execFileSync('/usr/bin/unzip',['-q',input.archive,'-d',cwd],{stdio:'pipe'})
  assert(walk(cwd).every(f=>f.regular),'invalid starter entry')
  if(job.toolkit){
   assert.equal(suffix,'')
   const digest=execFileSync('/usr/bin/shasum',['-a','256',job.toolkit],{encoding:'utf8'}).split(' ')[0]
   assert.equal(sha(digest+'\n'),job.toolkitSha)
   // Go module archives contain read-only directories. Only the new session's
   // private copy needs writable directories for deterministic cleanup.
   try{
    execFileSync('/usr/bin/tar',['-xf',job.toolkit,'-C',env.GOPATH],{timeout:480000,stdio:'pipe'})
   }finally{
    execFileSync('/usr/bin/find',[env.GOPATH,'-type','d','-exec','/bin/chmod','u+w','{}','+'],{timeout:120000})
   }
   const hostRoot=join(env.GOPATH,'host')
   env.GOROOT=fs.existsSync(join(hostRoot,'bin','go'))?hostRoot:join(env.GOPATH,'mac')
   env.GOMODCACHE=join(env.GOPATH,'mods')
   env.PATH=join(env.GOROOT,'bin')+':'+env.PATH
   env.GOWORK='auto'
   env.CGO_ENABLED='0'
  }
  const task=fs.readFileSync(join(cwd,'TASK.md'),'utf8')+suffix
  const config=request({...job,task,log,env})
  if(job.promptHash)assert.equal(config.promptHash,job.promptHash,'prompt mismatch')
  if(spawnClient===spawn)session.authenticate(job.executable)
  const child=session.attach(spawnClient(job.executable,config.args,{cwd,env,stdio:[config.stdin==null?'ignore':'pipe','pipe','pipe'],detached:true}))
  if(config.stdin!==null){child.stdin.on('error',()=>{});child.stdin.end(config.stdin)}
  const receipt={...session.receipt,model:job.model,effort:job.effort,key:job.key,archive:input.fingerprint,taskHash:sha(task),declaration,promptHash:config.promptHash}
  return {child,cwd,homeDir,receipt,session,dispose:session.dispose}
 }catch(e){session.dispose();throw e}
}
export function startSandboxAnswer(job,spawnClient){
 return launchAnswer(job,sources(),spawnClient)
}
