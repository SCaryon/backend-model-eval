// Benchmark processes only. Never modify process.env, a desktop profile or a keychain.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,delimiter,isAbsolute,sep,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {sha} from './lib.mjs'
import {commandPolicy,recordBlock} from './command-guard.mjs'
import {toolPolicy,installGate,deniedCalls,fingerprint,gatePolicy} from './tool-policy.mjs'

export const declaration='本次为独立评测。禁止使用记忆、历史会话、以往答案及任何外部搜索。不得联网查资料、访问其他项目或调用其他助手。仅可在本题沙箱内查找代码、修改文件并运行本地测试。'
export const agySettings={permissions:{deny:['mcp(*)','read_url(*)','execute_url(*)']}}
export const isolationPolicy='one-use-profile-v1'
const active=new Set()
const mkdir=p=>{fs.mkdirSync(p,{mode:0o700,recursive:true});return p}
const invalid=/ignoring invalid (?:deny|allow) entry|invalid [^\n]*permission rules|unknown action .*grant string|failed to (?:enable|start).*sandbox|sandbox (?:is )?(?:disabled|unavailable)/i
function privateDir(p){
 const st=fs.lstatSync(p)
 assert(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077)&&fs.realpathSync(p)===p,'unsafe benchmark directory')
}
function terminate(child){
 if(child?.pid && child.exitCode==null && child.signalCode==null){
  try{process.kill(-child.pid,'SIGKILL')}catch{}
 }
}
function cleanAll(){
 for(const session of active)try{session.dispose()}catch{process.exitCode=1}
}
function interrupt(signal){cleanAll();process.exit(signal==='SIGINT'?130:143)}
function register(s){
 if(!active.size){
  process.on('exit',cleanAll)
  process.on('SIGINT',interrupt)
  process.on('SIGTERM',interrupt)
 }
 active.add(s)
}
function unregister(s){
 active.delete(s)
 if(!active.size){
  process.off('exit',cleanAll)
  process.off('SIGINT',interrupt)
  process.off('SIGTERM',interrupt)
 }
}
function status(exe,args,cwd,env){
 return spawnSync(exe,args,{cwd,env,timeout:15000,stdio:['ignore','pipe','ignore'],encoding:'utf8'})
}
function agyStorage(profile){
 return ['--gemini_dir',join(profile,'.gemini'),'--app_data_dir','evaluation']
}
function isRealGoSdkRoot(sdkRoot, home){
 if(!sdkRoot||sdkRoot===home)return false
 const realHome=fs.existsSync(home)?fs.realpathSync(home):home
 const gopaths=new Set([join(realHome,'go')])
 for(const p of (process.env.GOPATH||'').split(delimiter)){
  if(!p||!isAbsolute(p))continue
  try{gopaths.add(fs.realpathSync(p))}catch{gopaths.add(p)}
 }
 for(const gp of gopaths){
  if(sdkRoot===gp||sdkRoot.startsWith(gp+sep)||gp.startsWith(sdkRoot+sep))return false
 }
 // A real GOROOT has VERSION (go1.x...), pkg/tool, src/runtime/proc.go, and never GOPATH's pkg/mod or src/<host>.
 try{
  const ver=fs.readFileSync(join(sdkRoot,'VERSION'),'utf8').trim()
  if(!/^go\d+\.\d+/.test(ver))return false
  if(!fs.statSync(join(sdkRoot,'pkg','tool')).isDirectory())return false
  if(!fs.statSync(join(sdkRoot,'src','runtime','proc.go')).isFile())return false
  const stdMod=join(sdkRoot,'src','go.mod')
  if(fs.existsSync(stdMod)&&!/^module std\b/m.test(fs.readFileSync(stdMod,'utf8')))return false
  if(fs.existsSync(join(sdkRoot,'pkg','mod')))return false
  for(const host of ['github.com','gitlab.com','bitbucket.org','gopkg.in','golang.org']){
   if(fs.existsSync(join(sdkRoot,'src',host)))return false
  }
  return true
 }catch{return false}
}
function userGoSdk(){
 const home=process.env.HOME
 if(!home)return null
 const realHome=fs.existsSync(home)?fs.realpathSync(home):home
 const cand=process.env.GO_BIN
 const bins=[...(cand?[dirname(cand)]:[]),...(process.env.PATH||'').split(delimiter)]
 for(const dir of bins){
  if(!dir||!isAbsolute(dir))continue
  const exe=join(dir,'go')
  if(!fs.existsSync(exe))continue
  let realExe
  try{
   realExe=fs.realpathSync(exe)
   if(!fs.statSync(realExe).isFile())continue
  }catch{continue}
  const realBin=dirname(realExe)
  if(!realBin.startsWith(realHome+sep))return null
  const sdkRoot=dirname(realBin)
  if(realBin.endsWith(sep+'bin')&&isRealGoSdkRoot(sdkRoot,realHome))return {bin:realBin,root:sdkRoot}
 }
 return null
}
export function codexPermissions(env){
 const roots={':minimal':'read',':workspace_roots':'write','/opt/homebrew':'read','/usr/local':'read'}
 const sdk=userGoSdk()
 if(sdk)roots[sdk.root]='read'
 if(env){
  for(const p of [env.TMPDIR,env.GOPATH,env.GOCACHE,env.XDG_CACHE_HOME])roots[p]='write'
  roots[env.CODEX_HOME]='deny'
 }
 const files=Object.entries(roots).map(([p,mode])=>JSON.stringify(p)+'='+JSON.stringify(mode)).join(',')
 return ['-c','default_permissions="benchmark"','-c','permissions={benchmark={filesystem={'+files+'},network={enabled=false}}}']
}
function environment(root,cgo){
 const home=mkdir(join(root,'home')),tmp=mkdir(join(root,'tmp'))
 const safePath=(process.env.PATH||'/usr/bin:/bin').split(delimiter).filter(p=>isAbsolute(p)&&!p.startsWith(process.env.HOME+sep))
 const sdk=userGoSdk()
 if(sdk&&!safePath.includes(sdk.bin))safePath.unshift(sdk.bin)
 const env={HOME:home,USERPROFILE:home,CFFIXED_USER_HOME:home,ZDOTDIR:home,
  TMPDIR:tmp,TEMP:tmp,TMP:tmp,CODEX_HOME:mkdir(join(home,'.codex')),
  XDG_CONFIG_HOME:mkdir(join(home,'.config')),XDG_CACHE_HOME:mkdir(join(home,'.cache')),
  XDG_STATE_HOME:mkdir(join(home,'.local/state')),XDG_DATA_HOME:mkdir(join(home,'.local/share')),
  XDG_RUNTIME_DIR:mkdir(join(root,'runtime')),GOPATH:mkdir(join(root,'go')),
  GOCACHE:mkdir(join(root,'go-cache')),GOTMPDIR:tmp,GOENV:'off',GOMAXPROCS:'3',
  GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',CGO_ENABLED:cgo,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',
  PATH:safePath.join(delimiter)}
 for(const k of ['USER','LANG','LOGNAME','LC_ALL','SHELL','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','ALL_PROXY']){
  if(process.env[k])env[k]=process.env[k]
 }
 return env
}
export function openSession({provider,scope,cgo='1'}){
 assert(['assessment-sandbox','assessment-review'].includes(scope),'benchmark scope required')
 assert(['agy','codex'].includes(provider))
 const root=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'assessment-'))
 let child,disposed=false,tail=''
 const alerts=new Set()
 const session={root,alerts,dispose(){
  if(disposed)return
  terminate(child)
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3})
  disposed=true
  unregister(session)
 }}
 register(session)
 try{
  privateDir(root)
  const env=environment(root,cgo)
  // Keep the checked executable stable from login through submission. This
  // setting belongs to this child environment, never to the desktop session.
  if(provider==='agy')env.AGY_CLI_DISABLE_AUTO_UPDATE='true'
  const cwd=join(root,'project'),log=join(root,'agy.log')
  const receipt={policy:isolationPolicy,commandPolicy,filePolicy:'session-files-v2',scope,provider,run:randomUUID(),profileHash:sha(root),auth:'unverified'}
  const profile=env.HOME
  const inspect=toolPolicy({provider,root})
  const pending=new Map()
  const failedCalls=[]
  let gate,denials=0
  function authenticate(exe){
   assert(!child&&receipt.auth==='unverified','one login per session')
   if(provider==='agy'){
    const flags=agyStorage(profile)
    // macOS resolves unified sign-in via HOME. State, projects and logs must
    // always use separate paths, including when looking up the existing login.
    if(process.platform==='darwin')env.HOME=process.env.HOME
    assert(status(exe,[...flags,'login','--status'],root,env).status===0,'agy login unavailable')
    const list=status(exe,[...flags,'conversations','list'],root,env)
    assert(list.status===0&&list.stdout.trim()==='No saved conversations found.','agy cannot verify empty history')
    receipt.auth='native-login'
    receipt.emptyHistory=true
    if(scope==='assessment-sandbox'){
     gate=installGate(root,receipt.run)
     receipt.toolGate=gatePolicy
    }
   }else{
    const src=process.env.BENCH_CODEX_AUTH_FILE||join(process.env.CODEX_HOME||join(process.env.HOME,'.codex'),'auth.json')
    const dest=join(env.CODEX_HOME,'auth.json')
    if(fs.existsSync(src)){
     const st=fs.lstatSync(src)
     assert(isAbsolute(src)&&st.isFile()&&st.uid===process.getuid()&&!(st.mode&0o077),'private auth file required')
     // The client may update only its own private copy. Never sync it back.
     fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
     fs.chmodSync(dest,0o600)
    }
    assert(status(exe,['--no-daemon','login','status'],root,env).status===0,'Codex login unavailable')
    receipt.auth=fs.existsSync(dest)?'private-auth-copy':'native-login'
   }
  }
  function attach(proc){
   assert(!child&&!disposed,'client session already used')
   child=proc
   proc.stderr?.on('data',b=>{
    tail+=b.toString()
    if(invalid.test(tail)){alerts.add('invalid-client-policy');terminate(proc)}
    tail=tail.slice(-512)
   })
   return proc
  }
  // A notification that a tool was requested is not permission to run it.
  // The client enforces its own sandbox. agy also rejects calls in PreToolUse,
  // which can run before OR after the first ACTIVE notification.
  function invalidate(block){
   const rule=block.rule
   alerts.add(rule==='disallowed-tool'||rule==='outside-project'?rule:'check-command')
   if(!receipt.block){
    try{receipt.block=recordBlock(receipt,block)}
    catch(e){
     if(e.code!=='EEXIST')alerts.add('evidence-write-failed')
     receipt.block={rule,recorded:e.code==='EEXIST'}
    }
   }
  }
  function observe(e){
   const update=e.step_update,item=e.item
   const tool=update?.tool_name||item?.type||''
   const p=update?.tool_info?.parameters??{}
   const command=p.CommandLine??item?.command
   const state=update?.state??item?.status
   const id=item?.id??update?.tool_call_id??update?.step_index
   let block=inspect(tool,p,command)
   if(!block&&id!=null)block=pending.get(id)
   if(!block)return
   const key=id??fingerprint(block)
   const starting=state==='ACTIVE'||state==='in_progress'||e.type==='item.started'
   if(starting&&(gate||provider==='codex'&&child)){
    pending.set(key,block)
    return
   }
   pending.delete(key)
   const failed=state==='ERROR'||state==='failed'||state==='denied'
   const error=update?.tool_info?.error?.message??item?.error?.message??''
   const nativeDenial=state==='denied'||/permission denied|operation not permitted|blocked by (?:policy|sandbox)|denied by (?:policy|sandbox)/i.test(error)
   if(failed&&nativeDenial){denials++;return}
   if(failed&&gate){
    // A rejected command may have no tool error details in the event stream.
    failedCalls.push(block)
    return
   }
   if(failed&&provider==='codex'&&item?.type==='command_execution'&&item.exit_code!==0&&
      /(?:^|: )(?:permission denied|operation not permitted)\s*$/im.test(item.aggregated_output||'')){
    denials++
    return
   }
   // A completed forbidden operation cannot be legitimized by a previous denial.
   // Keep the audit evidence. Do not send a signal for an ordinary tool error.
   invalidate(block)
  }
  function finish(){
   let proofs=[]
   if(gate){
    try{
     if(sha(fs.readFileSync(gate.target))!==gate.digest)alerts.add('invalid-client-policy')
     proofs=deniedCalls(receipt.run)
    }catch{alerts.add('invalid-client-policy')}
   }
   // Match full arguments first. Only a failed call can use a shortened
   // preview. One hook rejection may account for at most one event.
   const remaining=proofs.slice()
   function exact(block){
    const digest=fingerprint(block)
    const index=remaining.findIndex(p=>p.digest===digest)
    if(index<0)return false
    remaining.splice(index,1)
    return true
   }
   for(const block of pending.values())if(!exact(block))invalidate(block)
   const unmatched=failedCalls.filter(block=>!exact(block))
   for(const block of unmatched){
    const digest=fingerprint(block)
    const matches=remaining.filter(p=>p.rule===block.rule&&p.previewDigest===digest)
    if(!matches.length||matches.some(p=>p.digest!==matches[0].digest))invalidate(block)
    else remaining.splice(remaining.indexOf(matches[0]),1)
   }
   pending.clear()
   failedCalls.length=0
   if(proofs.length||denials)receipt.deniedTools=Math.max(proofs.length,denials)
   if(provider==='agy'){
    if(!fs.existsSync(log)||!fs.lstatSync(log).isFile())alerts.add('missing-client-log')
    else{
     const text=fs.readFileSync(log,'utf8')
     if(invalid.test(text))alerts.add('invalid-client-policy')
     if(!/enabling terminal sandbox/i.test(text))alerts.add('sandbox-unconfirmed')
     const id=text.match(/Conversation using project ID:\s*([^\s]+)/)?.[1]
     if(!id||id==='default-cli-project')alerts.add('new-project-unconfirmed')
     else receipt.projectHash=sha(id)
    }
   }
   receipt.alerts=[...alerts]
   return receipt.alerts
  }
  return Object.assign(session,{env,profile,cwd,log,receipt,authenticate,attach,observe,finish})
 }catch(e){session.dispose();throw e}
}
export function agyFlags(job,prompt,{log,review=false,minutes=45}={}){
 const deny=[...agySettings.permissions.deny]
 const profile=log?join(dirname(log),'home'):null
 if(profile){
  for(const dir of [process.env.HOME,profile])if(dir)deny.push('read_file('+dir+')')
 }
 if(review)deny.push('command(*)','write_file(*)')
 return ['--mode',review?'plan':'auto','--sandbox','--no-server','--new-project','--disable-slash-commands',
  ...(log?[...agyStorage(profile),'--log-file',log]:[]),'--settings',JSON.stringify({permissions:{deny}}),
  '--output-format','stream-json','--print-timeout',minutes+'m','--model',job.model,'--effort',job.effort,'-p',prompt]
}
