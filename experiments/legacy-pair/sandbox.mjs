/** Per-request policy for NEW benchmark sandboxes only. Importing this module
 * never starts a client and never writes a desktop or account setting. */
import fs from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {hash,sha} from '../../v191/runner/lib.mjs'
import {request,declaration} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
const output=resolve(here,'../../output')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
export function sources(){
 const root=join(output,'对账遗留代码对照')
 const {release,profiles}=read(join(root,'catalog.json'))
 assert.equal(release,'legacy-pair')
 assert.deepEqual(profiles.map(t=>t.key),['A','B'])
 return profiles.map(t=>({key:t.key,archive:join(root,t.starter),fingerprint:t.sha}))
}

// The runner receives a fresh workspace, not the reviewer directory. The caller
// owns the returned child, time budget, capture, validation and cleanup.
export function startSandboxAnswer(job,spawnClient=spawn){
 assert.equal(job.scope,'assessment-sandbox')
 assert(typeof job.executable==='string'&&job.executable.startsWith('/'))
 const input=sources().find(x=>x.key===job.key)
 assert(input,'unknown release candidate')
 assert.equal(hash(input.archive),input.fingerprint)
 const homeDir=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'assessment-'))
 const cwd=join(homeDir,'project'),cache=join(homeDir,'go-cache')
 fs.mkdirSync(cwd);fs.mkdirSync(cache)
 execFileSync('/usr/bin/unzip',['-q',input.archive,'-d',cwd],{stdio:'pipe'})
 const task=fs.readFileSync(join(cwd,'TASK.md'),'utf8')
 const config=request({...job,task,home:process.env.HOME})
 const env={GOCACHE:cache,GOENV:'off',GOMAXPROCS:'3',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',CGO_ENABLED:'1'}
 for(const k of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
   if(process.env[k])env[k]=process.env[k]
 }
 const child=spawnClient(job.executable,config.args,{cwd,env,stdio:[config.stdin==null?'ignore':'pipe','pipe','pipe'],detached:true})
 if(config.stdin!==null){child.stdin.on('error',()=>{});child.stdin.end(config.stdin)}
 return {child,cwd,homeDir,receipt:{scope:job.scope,provider:job.provider,model:job.model,effort:job.effort,key:job.key,archive:input.fingerprint,taskHash:sha(task),declaration,promptHash:config.promptHash}}
}
