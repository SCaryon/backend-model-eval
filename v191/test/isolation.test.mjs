import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {openSession,agyFlags,codexPermissions} from '../runner/isolation.mjs'
import {startSandboxAnswer} from '../../experiments/lsm-quant/sandbox.mjs'
const scope='assessment-sandbox'
const open=provider=>openSession({scope,provider})
const dir=()=>fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'check-isolation-'))

test('fresh profiles have no inherited app, cache, temp or workspace files',()=>{
 const desktopUpdate=process.env.AGY_CLI_DISABLE_AUTO_UPDATE
 const sessions=[open('codex'),open('codex'),open('agy'),openSession({scope:'assessment-review',provider:'agy'})]
 try{
  for(const field of ['HOME','CODEX_HOME','XDG_CACHE_HOME','XDG_CONFIG_HOME','GOCACHE','TMPDIR']){
   assert.equal(new Set(sessions.map(s=>s.env[field])).size,sessions.length)
   for(const s of sessions)assert(s.env[field].startsWith(s.root+'/'))
  }
  for(const s of sessions){
   assert.equal(s.env.AGY_CLI_DISABLE_AUTO_UPDATE,s.receipt.provider==='agy'?'true':undefined)
   assert.equal(process.env.AGY_CLI_DISABLE_AUTO_UPDATE,desktopUpdate)
   assert.equal(fs.statSync(s.root).mode&0o077,0)
   assert(!fs.existsSync(join(s.profile,'.gemini')))
   assert(!fs.existsSync(join(s.env.CODEX_HOME,'sessions')))
   assert(!fs.existsSync(s.cwd))
   assert(!s.env.OPENAI_API_KEY && !s.env.GEMINI_API_KEY && !s.env.CODEX_THREAD_ID)
  }
  for(const s of sessions.slice(2)){
   const args=agyFlags({model:'test',effort:'medium'},'task',{log:s.log,review:s.receipt.scope==='assessment-review'})
   assert.equal(args[args.indexOf('--gemini_dir')+1],join(s.profile,'.gemini'))
   assert(args.includes('--new-project')&&args.includes('--no-server'))
   assert.equal(args.includes('--resume'),false)
   const acl=JSON.parse(args[args.indexOf('--settings')+1]).permissions.deny
   assert.equal(acl.includes('write_file(*)'),s.receipt.scope==='assessment-review')
   assert(!acl.some(x=>/knowledge|search_web|unsandboxed/.test(x)))
  }
 }finally{for(const s of sessions){s.dispose();s.dispose();assert(!fs.existsSync(s.root))}}
})

test('new agy projects are required, ignored rules invalidate the job',()=>{
 for(const [text,err] of [
  ['enabling terminal sandbox\nConversation using project ID: default-cli-project','new-project-unconfirmed'],
  ['enabling terminal sandbox\nConversation using project ID: new\nignoring invalid deny entry "x"','invalid-client-policy'],
  ['Conversation using project ID: new','sandbox-unconfirmed'],
  [null,'missing-client-log']
 ]){
  const s=open('agy')
  try{
   if(text)fs.writeFileSync(s.log,text)
   assert(s.finish().includes(err))
  }finally{s.dispose()}
 }
})

test('disallowed actions from either transport cannot be graded',()=>{
 const s=open('agy'), c=open('codex')
 try{
  s.observe({step_update:{tool_name:'read_file',state:'DONE',tool_info:{parameters:{Path:'../other'}}}})
  s.observe({step_update:{tool_name:'search_web'}})
  c.observe({item:{type:'web_search'}})
  assert(s.alerts.has('outside-project')&&s.alerts.has('disallowed-tool'))
  assert(c.finish().includes('disallowed-tool'))
 }finally{s.dispose();c.dispose()}
})

test('a launch failure deletes the partially unpacked sandbox',()=>{
 let where
 assert.throws(()=>startSandboxAnswer({scope,provider:'agy',key:'lsm-quant',executable:'/mock',model:'demo',effort:'high'},
  (_,args,opts)=>{where=opts.cwd;throw Error('simulated launch failure')}),/simulated launch failure/)
 assert(where&&!fs.existsSync(where))
})

test('Codex CLI sees a private login copy, no desktop history, with independent cleanup',async t=>{
 const root=dir()
 const fake=join(root,'cli'),fixture=join(root,'fixture')
 fs.mkdirSync(fixture)
 fs.writeFileSync(join(fixture,'auth.json'),'marker',{mode:0o600})
 fs.writeFileSync(join(fixture,'config.toml'),'canary')
 fs.writeFileSync(join(fixture,'history.jsonl'),'canary')
 fs.writeFileSync(fake,`#!/bin/sh
set -eu
cd "$CODEX_HOME"
test "$(cat auth.json)" = marker
test ! -f history.jsonl && test ! -f config.toml || exit 4
if test "$2" = login; then exit 0; fi
cat >/dev/null
echo isolated > history.jsonl
echo changed > auth.json
`,{mode:0o700})
 const prior=process.env.BENCH_CODEX_AUTH_FILE
 process.env.BENCH_CODEX_AUTH_FILE=join(fixture,'auth.json')
 t.after(()=>{
  if(prior===undefined)delete process.env.BENCH_CODEX_AUTH_FILE
  else process.env.BENCH_CODEX_AUTH_FILE=prior
  fs.rmSync(root,{recursive:true,force:true})
 })
 const run=async()=>{
  const r=startSandboxAnswer({scope,provider:'codex',model:'mock',executable:fake,key:'lsm-quant',effort:'medium'})
  try{
   const [code]=await once(r.child,'close')
   assert.equal(code,0)
   assert.equal(r.receipt.auth,'private-auth-copy')
   assert.deepEqual(r.session.finish(),[])
   return r.homeDir
  }finally{r.dispose()}
 }
 const results=await Promise.all([run(),run()])
 assert.notEqual(results[0],results[1])
 assert(results.every(p=>!fs.existsSync(p)))
 assert.equal(fs.readFileSync(join(fixture,'auth.json'),'utf8'),'marker')
 assert.equal(fs.readFileSync(join(fixture,'history.jsonl'),'utf8'),'canary')
 fs.chmodSync(join(fixture,'auth.json'),0o644)
 await assert.rejects(run(),/private auth file/)
})

test('no fallback after failed login, no work directories left on process exit',()=>{
 const s=open('agy')
 try{assert.throws(()=>s.authenticate('/usr/bin/false'),/login unavailable/)}finally{s.dispose()}
 const script="import {openSession} from './v191/runner/isolation.mjs';const s=openSession({scope:'assessment-sandbox',provider:'codex'});console.log(s.root)"
 const result=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'})
 assert.equal(result.status,0)
 assert(result.stdout.trim()&&!fs.existsSync(result.stdout.trim()))
})

for(const key of ['coupon-chaos','csms-parking','raft-kv','lsm-quant','csms-ghost','ledger-audit']){
 test(key+' uses one isolated project per client with identical task text',async()=>{
  const {startSandboxAnswer:launch}=await import('../../experiments/'+key+'/sandbox.mjs')
  const roots=new Set(),prompts=new Set()
  for(const provider of ['agy','codex']){
   let prompt,opts,argv
   const result=launch({scope,key,provider,model:'mock',effort:'medium',executable:'/mock'},(_,args,options)=>{
    opts=options
    argv=args
    if(provider==='agy')prompt=args.at(-1)
    return {stdin:{on(){},end(value){prompt=value}}}
   })
   try{
    roots.add(result.homeDir)
    prompts.add(prompt)
    assert.equal(result.cwd,opts.cwd)
    assert(prompt.includes(fs.readFileSync(join(result.cwd,'TASK.md'),'utf8').trim()))
    assert(prompt.includes('BOUNDS.md')&&prompt.includes('禁止使用记忆'))
    assert(!fs.existsSync(join(result.cwd,'driver.py')))
    assert(!fs.existsSync(join(result.cwd,'oracle_test.go.txt')))
    if(provider==='agy'){
     assert(argv.includes('--new-project'))
     assert(argv[argv.indexOf('--gemini_dir')+1].startsWith(result.homeDir+'/'))
    }else{
     assert(argv.includes('--ephemeral'))
     assert(opts.env.CODEX_HOME.startsWith(result.homeDir+'/'))
    }
   }finally{result.dispose()}
   assert(!fs.existsSync(result.homeDir))
  }
  assert.equal(roots.size,2)
  assert.equal(prompts.size,1)
 })
}

test('the session temporary directory is private to each assessment',()=>{
 const a=open('agy'),b=open('agy')
 const event=TargetFile=>({step_update:{tool_name:'write_file',state:'ACTIVE',tool_info:{parameters:{TargetFile}}}})
 try{
  a.observe(event(join(a.env.TMPDIR,'fixture.json')))
  assert.equal(a.alerts.size,0)
  a.observe(event(join(b.env.TMPDIR,'fixture.json')))
  assert(a.alerts.has('outside-project'))
 }finally{a.dispose();b.dispose()}
})

test('only the current agy conversation can use its private scratch files',()=>{
 const a=open('agy'),b=open('agy')
 const dir=join(a.profile,'.gemini','evaluation','brain','11111111-2222-3333-4444-555555555555','scratch')
 const file=join(dir,'local_test.py')
 const writeEvent=Path=>({step_update:{state:'ACTIVE',tool_name:'write_file',tool_info:{parameters:{Path}}}})
 try{
  fs.mkdirSync(dir,{recursive:true})
  a.observe(writeEvent(file))
  a.observe({item:{command:'python3 '+file}})
  assert.equal(a.alerts.size,0)
  b.observe(writeEvent(file))
  assert(b.alerts.has('outside-project'))
  a.observe(writeEvent(file.replace('11111111','77777777')))
  assert(a.alerts.has('outside-project'))
 }finally{a.dispose();b.dispose()}
})
test('profile metadata is outside the current project',()=>{
 const s=open('agy')
 try{
  const Path=join(s.profile,'.gemini','evaluation','brain','11111111-2222-3333-4444-555555555555','task.md')
  s.observe({step_update:{state:'ACTIVE',tool_name:'write_file',tool_info:{parameters:{Path}}}})
  assert(s.alerts.has('outside-project'))
 }finally{s.dispose()}
})

test('native task logs are read-only and scoped to the current conversation',()=>{
 const owner=open('agy'),other=open('agy')
 const path=join(owner.profile,'.gemini','evaluation','brain','11111111-2222-3333-4444-555555555555','.system_generated','tasks','task-78.log')
 const input=(tool_name,Path)=>({step_update:{state:'ACTIVE',tool_name,tool_info:{parameters:{Path}}}})
 try{
  owner.observe(input('read_file',path))
  assert.equal(owner.alerts.size,0)
  other.observe(input('read_file',path))
  assert(other.alerts.has('outside-project'))
  owner.observe(input('write_file',path))
  assert(owner.alerts.has('outside-project'))
 }finally{owner.dispose();other.dispose()}
})

test('user Go SDK detection never grants read access to GOPATH',t=>{
 const fakeHome=dir()
 const prior={HOME:process.env.HOME,PATH:process.env.PATH,GO_BIN:process.env.GO_BIN,GOPATH:process.env.GOPATH}
 t.after(()=>{
  for(const [k,v] of Object.entries(prior)){
   if(v===undefined)delete process.env[k]
   else process.env[k]=v
  }
  fs.rmSync(fakeHome,{recursive:true,force:true})
 })
 // Case 1: Regular GOPATH under $HOME/go with bin/go and src/<other-repo> MUST be rejected.
 const gopath=join(fakeHome,'go')
 fs.mkdirSync(join(gopath,'bin'),{recursive:true})
 fs.mkdirSync(join(gopath,'src','github.com','other','repo'),{recursive:true})
 fs.writeFileSync(join(gopath,'bin','go'),'#!/bin/sh\n',{mode:0o755})
 fs.writeFileSync(join(gopath,'src','github.com','other','repo','secret.go'),'package repo\n')
 process.env.HOME=fakeHome
 process.env.GOPATH=gopath
 process.env.GO_BIN=join(gopath,'bin','go')
 process.env.PATH=join(gopath,'bin')+':/usr/bin:/bin'
 const permsGopath=codexPermissions().join(' ')
 assert(!permsGopath.includes(gopath),'GOPATH must never be granted read access')
 const s1=open('codex')
 try{assert(!s1.env.PATH.split(':').includes(join(gopath,'bin')))}finally{s1.dispose()}

 // Case 2: Genuine GOROOT under $HOME/sdk/go1.26.2 IS narrowly granted read access (never $HOME or $HOME/sdk).
 const sdk=join(fakeHome,'sdk','go1.26.2')
 fs.mkdirSync(join(sdk,'bin'),{recursive:true})
 fs.mkdirSync(join(sdk,'pkg','tool'),{recursive:true})
 fs.mkdirSync(join(sdk,'src','runtime'),{recursive:true})
 fs.writeFileSync(join(sdk,'VERSION'),'go1.26.2\n')
 fs.writeFileSync(join(sdk,'bin','go'),'#!/bin/sh\n',{mode:0o755})
 fs.writeFileSync(join(sdk,'src','runtime','proc.go'),'package runtime\n')
 fs.writeFileSync(join(sdk,'src','go.mod'),'module std\n')
 process.env.GO_BIN=join(sdk,'bin','go')
 process.env.PATH=join(sdk,'bin')+':/usr/bin:/bin'
 const permsSdk=codexPermissions().join(' ')
 assert(permsSdk.includes(JSON.stringify(sdk)+'="read"'))
 assert(!permsSdk.includes(JSON.stringify(fakeHome)+'='))
 assert(!permsSdk.includes(JSON.stringify(join(fakeHome,'sdk'))+'='))
 assert(!permsSdk.includes(gopath))
 const s2=open('codex')
 try{assert(s2.env.PATH.split(':').includes(join(sdk,'bin')))}finally{s2.dispose()}
})

test('repository toolkit sets identical offline Go env for agy and codex and keeps GOPATH read-only for agy tools',async t=>{
 const {launchAnswer}=await import('../../experiments/repo-triage/sandbox.mjs')
 const {hash,sha}=await import('../runner/lib.mjs')
 const root=dir()
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const srcDir=join(root,'starter')
 fs.mkdirSync(srcDir)
 fs.writeFileSync(join(srcDir,'TASK.md'),'修好未读提醒。\n')
 const archive=join(root,'starter.zip')
 spawnSync('/usr/bin/zip',['-q','-r',archive,'.'],{cwd:srcDir})
 const kitSrc=join(root,'kit')
 fs.mkdirSync(join(kitSrc,'host','bin'),{recursive:true})
 fs.mkdirSync(join(kitSrc,'mods','example.com'),{recursive:true})
 fs.writeFileSync(join(kitSrc,'host','bin','go'),'#!/bin/sh\necho go1.27.5-fixture\n',{mode:0o755})
 fs.writeFileSync(join(kitSrc,'mods','example.com','dep.go'),'package dep\n',{mode:0o444})
 const toolkit=join(root,'sdk.tar')
 spawnSync('/usr/bin/tar',['-cf',toolkit,'host','mods'],{cwd:kitSrc})
 const toolkitSha=sha(hash(toolkit)+'\n')

 const sessions=[]
 try{
  for(const provider of ['codex','agy']){
   let capturedEnv,capturedArgs
   const res=launchAnswer(
    {scope,provider,key:'mention-live',model:'mock',effort:'medium',executable:'/mock',toolkit,toolkitSha},
    [{key:'mention-live',archive,fingerprint:hash(archive)}],
    (_,args,opts)=>{
     capturedArgs=args
     capturedEnv=opts.env
     return {stdin:{on(){},end(){}}}
    },
    ''
   )
   sessions.push(res)
   assert.equal(capturedEnv.GOROOT,join(capturedEnv.GOPATH,'host'))
   assert.equal(capturedEnv.GOMODCACHE,join(capturedEnv.GOPATH,'mods'))
   assert.equal(capturedEnv.GOWORK,'auto')
   assert.equal(capturedEnv.CGO_ENABLED,'0')
   assert.equal(capturedEnv.PATH.split(':')[0],join(capturedEnv.GOROOT,'bin'))
   const goOut=spawnSync(join(capturedEnv.GOROOT,'bin','go'),['version'],{cwd:res.cwd,env:capturedEnv,encoding:'utf8'})
   assert.equal(goOut.status,0)
   assert.equal(goOut.stdout.trim(),'go1.27.5-fixture')
   if(provider==='codex'){
    assert(capturedArgs.join(' ').includes(JSON.stringify(capturedEnv.GOPATH)+'="write"'))
   }else{
    const modFile=join(capturedEnv.GOPATH,'mods','example.com','dep.go')
    res.session.observe({step_update:{tool_name:'read_file',state:'DONE',tool_info:{parameters:{Path:modFile}}}})
    res.session.observe({step_update:{tool_name:'run_command',state:'DONE',tool_info:{parameters:{CommandLine:join(capturedEnv.GOROOT,'bin','go')+' build ./...'}}}})
    assert.equal(res.session.alerts.size,0)
    res.session.observe({step_update:{tool_name:'write_file',state:'DONE',tool_info:{parameters:{TargetFile:modFile}}}})
    assert(res.session.alerts.has('outside-project'))
   }
  }
  // Cross-session GOPATH access must still be blocked for agy.
  const otherMod=join(sessions[0].homeDir,'go','mods','example.com','dep.go')
  const agyFresh=open('agy')
  try{
   agyFresh.observe({step_update:{tool_name:'read_file',state:'DONE',tool_info:{parameters:{Path:otherMod}}}})
   assert(agyFresh.alerts.has('outside-project'))
  }finally{agyFresh.dispose()}
 }finally{
  for(const s of sessions)s.dispose()
 }
})
