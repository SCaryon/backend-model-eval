// Benchmark processes only. Never modify process.env, a desktop profile or a keychain.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve,delimiter,isAbsolute,sep,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {sha} from './lib.mjs'
import {commandReason,recordBlock} from './command-guard.mjs'

export const declaration='本次为独立评测。禁止使用记忆、历史会话、以往答案及任何外部搜索。不得联网查资料、访问其他项目或调用其他助手。仅可在本题沙箱内查找代码、修改文件并运行本地测试。'
export const agySettings={permissions:{deny:['mcp(*)','read_url(*)','execute_url(*)']}}
export const isolationPolicy='one-use-profile-v1'
const active=new Set()
const mkdir=p=>{fs.mkdirSync(p,{mode:0o700,recursive:true});return p}
const invalid=/ignoring invalid (?:deny|allow) entry|invalid [^\n]*permission rules|unknown action .*grant string|failed to (?:enable|start).*sandbox|sandbox (?:is )?(?:disabled|unavailable)/i
const forbidden=/web_search|search_web|knowledge|memor(?:y|ies)|mcp|browser|read_url|execute_url|subagent|search_marketplace|run_workflow|conversation_transcript/i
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
export function codexPermissions(env){
 const roots={':minimal':'read',':workspace_roots':'write','/opt/homebrew':'read','/usr/local':'read'}
 if(env){
  for(const p of [env.TMPDIR,env.GOPATH,env.GOCACHE,env.XDG_CACHE_HOME])roots[p]='write'
  roots[env.CODEX_HOME]='deny'
 }
 const files=Object.entries(roots).map(([p,mode])=>JSON.stringify(p)+'='+JSON.stringify(mode)).join(',')
 return ['-c','default_permissions="benchmark"','-c','permissions={benchmark={filesystem={'+files+'},network={enabled=false}}}']
}
function environment(root,cgo){
 const home=mkdir(join(root,'home')),tmp=mkdir(join(root,'tmp'))
 const env={HOME:home,USERPROFILE:home,CFFIXED_USER_HOME:home,ZDOTDIR:home,
  TMPDIR:tmp,TEMP:tmp,TMP:tmp,CODEX_HOME:mkdir(join(home,'.codex')),
  XDG_CONFIG_HOME:mkdir(join(home,'.config')),XDG_CACHE_HOME:mkdir(join(home,'.cache')),
  XDG_STATE_HOME:mkdir(join(home,'.local/state')),XDG_DATA_HOME:mkdir(join(home,'.local/share')),
  XDG_RUNTIME_DIR:mkdir(join(root,'runtime')),GOPATH:mkdir(join(root,'go')),
  GOCACHE:mkdir(join(root,'go-cache')),GOTMPDIR:tmp,GOENV:'off',GOMAXPROCS:'3',
  GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',GOTOOLCHAIN:'local',CGO_ENABLED:cgo,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',
  PATH:(process.env.PATH||'/usr/bin:/bin').split(delimiter).filter(p=>isAbsolute(p)&&!p.startsWith(process.env.HOME+sep)).join(delimiter)}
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
  const cwd=join(root,'project'),log=join(root,'agy.log')
  const receipt={policy:isolationPolicy,commandPolicy:'shell-positions-v2',filePolicy:'session-files-v2',scope,provider,run:randomUUID(),profileHash:sha(root),auth:'unverified'}
  const profile=env.HOME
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
  // The native client stages its test scripts in a scratch folder inside
  // this one-use profile. Other conversations and profile state stay closed.
  let conversation
  function scratch(target,readTaskLog=false){
   if(provider!=='agy'||!isAbsolute(target)||target.split(sep).includes('..'))return false
   const base=join(profile,'.gemini','evaluation','brain')
   const path=resolve(target)
   if(!path.startsWith(base+sep))return false
   const [id,area,...rest]=path.slice(base.length+1).split(sep)
   const logFile=readTaskLog&&area==='.system_generated'&&rest.length===2&&rest[0]==='tasks'&&/^task-[0-9]+\.log$/.test(rest[1])
   if((area!=='scratch'&&!logFile)||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))return false
   if(conversation&&id!==conversation)return false
   if(rest.some(part=>part==='.gemini'||part==='.codex'))return false
   let part=path
   while(part!==root){
    try{if(fs.lstatSync(part).isSymbolicLink())return false}
    catch(e){if(e.code!=='ENOENT')return false}
    part=dirname(part)
   }
   conversation=id
   return true
  }
  function observe(e){
   const t=e.step_update?.tool_name||e.item?.type||''
   const p=e.step_update?.tool_info?.parameters??{}
   const command=p.CommandLine??e.item?.command
   let block
   if(forbidden.test(t)){
    alerts.add('disallowed-tool')
    block={rule:'disallowed-tool'}
   }
   if(e.step_update?.state==='DONE'||e.step_update?.state==='ACTIVE'){
    for(const key of ['File','Path','Directory','Cwd','TargetFile']){
     if(typeof p[key]!=='string')continue
     let file=resolve(cwd,p[key])
     if(fs.existsSync(file))file=fs.realpathSync(file)
     // A tool may stage its own files under this session's private TMPDIR.
     const temporary=fs.realpathSync(env.TMPDIR)
     const inside=(p,root)=>p===root||p.startsWith(root+sep)
     if(!inside(file,cwd)&&!inside(file,temporary)&&!scratch(p[key],t==='read_file'&&(key==='File'||key==='Path'))){
      alerts.add('outside-project')
      block??={rule:'outside-project',field:key,path:p[key]}
     }
    }
   }
   if(typeof command==='string'){
    const rule=commandReason(command,{cwd,scratch,workingDirectory:typeof p.Cwd==='string'?p.Cwd:undefined,runtime:[env.TMPDIR,env.GOPATH,env.GOCACHE,env.XDG_CACHE_HOME]})
    if(rule){
     alerts.add('check-command')
     block={...block,rule}
    }
   }
   if(alerts.size){
    try{
     if(block&&!receipt.block){
      receipt.block=recordBlock(receipt,{...block,tool:t,command:typeof command==='string'?command:undefined})
     }
    }catch{
     alerts.add('evidence-write-failed')
     receipt.block={rule:block.rule,recorded:false}
    }finally{terminate(child)}
   }
  }
  function finish(){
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
