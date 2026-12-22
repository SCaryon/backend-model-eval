/** Per-request policy for NEW benchmark sandboxes only. Importing this module
 * never starts a client and never writes a desktop or account setting. */
import fs from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {hash,sha} from '../../v191/runner/lib.mjs'
import {flags as codexFlags} from '../../v191/medium/plan.mjs'
import {settings as agyDefaults} from '../../v191/runner/plan.mjs'

export const declaration='本次为独立评测。禁止使用记忆、历史会话、以往答案及任何外部搜索。不得联网查资料、访问其他项目或调用其他助手。仅可在本题沙箱内查找代码、修改文件并运行本地测试。'
const here=fileURLToPath(new URL('.',import.meta.url))
const output=resolve(here,'../../output')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const deny=[
 'read_url_content','open_browser_url','read_browser_page','call_mcp_tool','read_resource',
 'search_marketplace','run_workflow','list_resources','manage_inbox','send_message',
 'read_knowledge','write_knowledge','delete_knowledge','search_knowledge'
].map(k=>k+'(*)')

export function sources(){
 const root=join(output,'新题修订与试跑')
 const {release,profiles}=read(join(root,'catalog.json'))
 assert.equal(release,'r2')
 assert.deepEqual(profiles.map(t=>t.key),['S','M','L','IM-B','IM-D','move'])
 return profiles.map(t=>({key:t.key,archive:join(root,t.starter),fingerprint:t.sha}))
}

export function request({scope,provider,model,effort,task,home}){
 assert.equal(scope,'assessment-sandbox','only an assessment sandbox can use this entry')
 assert(['agy','codex'].includes(provider))
 assert(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(model))
 assert(['low','medium','high','xhigh'].includes(effort))
 assert(task.trim().length>0)
 const prompt=declaration+'\n\n'+task.trim()
 let args,stdin
 if(provider==='codex'){
  args=codexFlags({model,effort});stdin=prompt
  const disabled=k=>args.some((s,i)=>s==='--disable'&&args[i+1]===k)
  assert(disabled('memories')&&disabled('plugins')&&disabled('apps'))
  assert(args.includes('--ignore-user-config')&&args.includes('--ephemeral'))
  assert(args.includes('web_search="disabled"')&&args[args.indexOf('--sandbox')+1]==='workspace-write')
  assert.equal(args.at(-1),'-')
 }else{
  const permissions={deny:[...new Set([...agyDefaults.permissions.deny,...deny].map(rule=>rule.replaceAll('{home}',home)))]}
  assert(permissions.deny.includes('search_web(*)'))
  args=['--mode','auto','--sandbox','--no-server','--disable-slash-commands',
        '--settings',JSON.stringify({permissions}),'--output-format','stream-json',
        '--print-timeout','45m','--model',model,'--effort',effort,'-p',prompt]
  stdin=null
 }
 return {provider,model,effort,args,stdin,prompt,promptHash:sha(prompt)}
}

// The runner receives a fresh workspace, not the reviewer directory. The caller
// owns the returned child, time budget, capture, validation and cleanup.
export function startSandboxAnswer(job,spawnClient=spawn){
 assert.equal(job.scope,'assessment-sandbox')
 assert(typeof job.executable==='string'&&job.executable.startsWith('/'))
 const input=sources().find(x=>x.key===job.key)
 assert(input,'unknown release candidate')
 assert.equal(hash(input.archive),input.fingerprint)
 const homeDir=fs.mkdtempSync(join(tmpdir(),'assessment-'))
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
