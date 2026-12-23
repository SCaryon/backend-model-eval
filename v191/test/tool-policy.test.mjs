import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {openSession} from '../runner/isolation.mjs'
import {deniedCalls} from '../runner/tool-policy.mjs'

const scope='assessment-sandbox'
const evidence=fileURLToPath(new URL('../../.local/blocked-commands/',import.meta.url))
function opened(t,provider='agy'){
 const s=openSession({scope,provider})
 t.after(()=>{
  s.dispose()
  for(const suffix of ['.json','.denied.jsonl'])fs.rmSync(join(evidence,s.receipt.run+suffix),{force:true})
 })
 fs.mkdirSync(s.cwd)
 if(provider==='agy'){
  const exe=join(s.root,'cli')
  fs.writeFileSync(exe,'#!/bin/sh\necho "No saved conversations found."\n',{mode:0o700})
  s.authenticate(exe)
  fs.writeFileSync(s.log,'enabling terminal sandbox\nConversation using project ID: isolated-test\n')
  const config=join(s.profile,'.gemini/config/hooks.json')
  assert.equal(fs.statSync(config).mode&0o777,0o600)
  const hook=JSON.parse(fs.readFileSync(config)).benchmark.PreToolUse[0].hooks[0]
  s.request=(name,args,conversationId)=>{
   const input={hookEventName:'PreToolUse',conversationId,toolCall:{id:randomUUID(),name,args}}
   const result=spawnSync('/bin/sh',['-c',hook.command],{cwd:s.cwd,env:s.env,input:JSON.stringify(input),encoding:'utf8'})
   assert.equal(result.status,0)
   return JSON.parse(result.stdout)
  }
 }
 s.attach({exitCode:null})
 return s
}
const agy=(state,CommandLine,index=0)=>({step_update:{state,step_index:index,tool_name:'run_command',tool_info:{parameters:{CommandLine}}}})
test('a denied command is not run, the next tool succeeds and the session remains eligible',t=>{
 const s=opened(t)
 const blocked='ls -la ../ ; go env GOCACHE GOPATH'
 const marker=join(s.cwd,'not-executed')
 const request=blocked+'; touch '+marker
 s.observe(agy('ACTIVE',request))
 assert.equal(s.alerts.size,0)
 const r=s.request('run_command',{CommandLine:request})
 assert.equal(r.decision,'deny')
 assert.match(r.reason,/项目内/)
 assert(!r.reason.includes(s.root))
 assert(!fs.existsSync(marker))
 s.observe(agy('ERROR',request))
 assert.deepEqual(s.request('run_command',{CommandLine:'ls .'}),{})
 s.observe(agy('DONE','ls .',1))
 assert.deepEqual(s.finish(),[])
 assert.equal(s.receipt.deniedTools,1)
 assert(!JSON.stringify(s.receipt).includes('GOPATH'))
 assert.equal(deniedCalls(s.receipt.run).length,1)
 assert.equal(fs.statSync(join(evidence,s.receipt.run+'.denied.jsonl')).mode&0o777,0o600)
})
test('hooks deny before dispatch for paths, network, history, hidden configuration, or disabled isolation',t=>{
 const s=opened(t)
 const calls=[
  ['read_file',{Path:'../other'}],
  ['write_file',{Path:'../other'}],
  ['run_command',{CommandLine:'ls -la '+s.root+'/ && env | grep -i go'}],
  ['run_command',{CommandLine:'cat internal/../.gemini'}],
  ['run_command',{CommandLine:'curl http://example.invalid'}],
  ['run_command',{CommandLine:'pwd',BypassSandbox:true}],
  ['search_web',{}],['read_url',{}],['conversation_transcript',{}]
 ]
 for(const [name,args] of calls)assert.equal(s.request(name,args).decision,'deny',name)
 assert.equal(s.request('run_command',{}).decision,'deny')
 assert.deepEqual(s.request('read_file',{Path:'go.mod'}),{})
 const c=calls[2][1].CommandLine
 s.observe(agy('ACTIVE',c))
 assert.deepEqual(s.finish(),[])
 assert.equal(s.receipt.deniedTools,calls.length)
})
test('a missing path under an escaping symlink is refused, task output can be read only in this conversation',t=>{
 const s=opened(t),id=randomUUID()
 fs.symlinkSync(s.root,join(s.cwd,'out'))
 assert.equal(s.request('write_file',{Path:'out/missing/file'}).decision,'deny')
 const file=join(s.profile,'.gemini','evaluation','brain',id,'.system_generated','steps','108','output.txt')
 fs.mkdirSync(dirname(file),{recursive:true});fs.writeFileSync(file,'example')
 assert.deepEqual(s.request('read_file',{Path:file},id),{})
 for(const [name,path,owner] of [['read_file',file,randomUUID()],['write_file',file,id],['read_file',join(dirname(file),'metadata.json'),id]]){
  assert.equal(s.request(name,{Path:path},owner).decision,'deny')
 }
 assert.equal(s.request('run_command',{CommandLine:'grep result '+file},id).decision,'deny')
})
test('an unconfirmed or successful out-of-bounds call is never excused by a different rejection',t=>{
 for(const state of ['ACTIVE','DONE']){
  const s=opened(t)
  s.request('run_command',{CommandLine:'ls ..'})
  s.observe(agy(state,state==='ACTIVE'?'cat ../other':'ls ..'))
  assert(s.finish().includes('check-command'))
 }
})
test('a 512-character agy error preview matches an actual denial once',t=>{
 const s=opened(t)
 const full='curl localhost/'.padEnd(522,'x'),preview=full.slice(0,512)+'…'
 s.observe(agy('ACTIVE',preview))
 assert.equal(s.request('run_command',{CommandLine:full}).decision,'deny')
 s.observe(agy('ERROR',preview))
 s.observe(agy('DONE','go test ./...',1))
 assert.deepEqual(s.finish(),[])
 assert.equal(s.receipt.deniedTools,1)
 const [proof]=deniedCalls(s.receipt.run)
 assert.notEqual(proof.previewDigest,proof.digest)
 assert(!JSON.stringify(proof).includes('localhost'))
})
test('a preview cannot excuse success, missing evidence, ambiguity or a second call',t=>{
 const full='curl localhost/'.padEnd(522,'x'),preview=full.slice(0,512)+'…'
 for(const mode of ['DONE','ACTIVE','unrecorded','wrong','short','ambiguous','duplicate','exact']){
  const s=opened(t)
  if(mode!=='unrecorded')assert.equal(s.request('run_command',{CommandLine:full}).decision,'deny')
  if(mode==='ambiguous')s.request('run_command',{CommandLine:full+'suffix'})
  const shown=mode==='wrong'?preview.replace('x','y'):mode==='short'?full.slice(0,511)+'…':preview
  s.observe(agy(['DONE','ACTIVE'].includes(mode)?mode:'ERROR',shown))
  if(mode==='duplicate')s.observe(agy('ERROR',preview,1))
  if(mode==='exact')s.observe(agy('ERROR',full,1))
  assert(s.finish().includes('check-command'),mode)
 }
})
test('Codex gets the native permission error and can finish after correcting a path',t=>{
 const s=opened(t,'codex')
 const item={id:'1',type:'command_execution',command:'/bin/zsh -lc "ls .."'}
 s.observe({type:'item.started',item:{...item,status:'in_progress'}})
 s.observe({type:'item.completed',item:{...item,status:'failed',exit_code:1,aggregated_output:'ls: ..: Operation not permitted\n'}})
 s.observe({type:'item.completed',item:{...item,id:'2',status:'completed',command:'ls .',exit_code:0}})
 assert.deepEqual(s.finish(),[])
 assert.equal(s.receipt.deniedTools,1)
})
test('the native refusal must not mask a later success outside the sandbox',t=>{
 const s=opened(t,'codex')
 const item={type:'command_execution',command:'cat ../other'}
 s.observe({item:{...item,status:'failed',exit_code:1,aggregated_output:'failure'}})
 assert(s.finish().includes('check-command'))
})
