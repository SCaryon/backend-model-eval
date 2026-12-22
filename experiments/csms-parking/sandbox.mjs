/** Isolated workspace launcher for csms-parking (Issue #7, 24k-line headless-csms evolution). */
import fs from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {hash,sha} from '../../v191/runner/lib.mjs'
import {request,declaration} from '../repo-triage/sandbox.mjs'
export {request,declaration}
const here=fileURLToPath(new URL('.',import.meta.url))
export function sources(){
 const archive=join(here,'starter.zip')
 const meta=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
 return [{key:'csms-parking',archive,fingerprint:meta.starterSha256}]
}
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
 const task=fs.readFileSync(join(cwd,'TASK.md'),'utf8')+'请阅读 BOUNDS.md，在不破坏既有功能与历史测试的前提下直接在当前目录交付。'
 const config=request({...job,task,home:process.env.HOME})
 const env={GOCACHE:cache,GOENV:'off',GOMAXPROCS:'3',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',CGO_ENABLED:'1'}
 for(const k of ['HOME','USER','LANG','LOGNAME','LC_ALL','TMPDIR','PATH','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
  if(process.env[k])env[k]=process.env[k]
 }
 const child=spawnClient(job.executable,config.args,{cwd,env,stdio:[config.stdin==null?'ignore':'pipe','pipe','pipe'],detached:true})
 if(config.stdin!==null){child.stdin.on('error',()=>{});child.stdin.end(config.stdin)}
 return {child,cwd,homeDir,receipt:{scope:job.scope,provider:job.provider,model:job.model,effort:job.effort,key:job.key,archive:input.fingerprint,taskHash:sha(task),declaration,promptHash:config.promptHash}}
}
