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
 const archive=join(here,'starter.zip')
 return [{key:'takeout',archive,fingerprint:'63d5305ceb38a07fcceb1e3fa3ef234dc07b35f0c501f9a042b8a63efce1695f'}]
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
 const task=fs.readFileSync(join(cwd,'TASK.md'),'utf8')+'请阅读 PRD.md 和 BOUNDS.md，直接在当前目录交付。开发阶段仅提供本地 Go 和离线依赖，数据库和 Redis 在交付后验收时提供。'
 const config=request({...job,task,home:process.env.HOME})
 const env={GOCACHE:cache,GOENV:'off',GOMAXPROCS:'3',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',CGO_ENABLED:'1'}
 for(const k of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
   if(process.env[k])env[k]=process.env[k]
 }
 const child=spawnClient(job.executable,config.args,{cwd,env,stdio:[config.stdin==null?'ignore':'pipe','pipe','pipe'],detached:true})
 if(config.stdin!==null){child.stdin.on('error',()=>{});child.stdin.end(config.stdin)}
 return {child,cwd,homeDir,receipt:{scope:job.scope,provider:job.provider,model:job.model,effort:job.effort,key:job.key,archive:input.fingerprint,taskHash:sha(task),declaration,promptHash:config.promptHash}}
}
