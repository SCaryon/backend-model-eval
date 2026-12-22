import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {declaration,request,sources,startSandboxAnswer} from './sandbox.mjs'
import {sha} from '../../v191/runner/lib.mjs'
const setup={scope:'assessment-sandbox',effort:'medium',executable:'/mock/never-execute'}
test('real invocation path uses the exact same instruction in both transports; no live calls',()=>{
 const before=JSON.stringify(process.env)
 const seen=new Set()
 for(const {key} of sources()){
   let first
   for(const provider of ['agy','codex']){
    let got,input
    const job={...setup,provider,model:provider==='agy'?'gemini-4-neon-medium':'gpt-6.1-terra',key}
    const result=startSandboxAnswer(job,(exe,args,opts)=>{
      assert.equal(exe,setup.executable)
      got={args,opts}
      return {stdin:{on(){},end(prompt){input=prompt}}}
    })
    try {
     assert(!seen.has(result.cwd));seen.add(result.cwd)
     assert.equal(result.cwd,got.opts.cwd);assert.equal(result.cwd,fs.realpathSync(result.cwd))
     assert.notEqual(got.opts.env,process.env)
     for(const key of ['HOME','TMPDIR','CODEX_HOME','GOCACHE','XDG_CONFIG_HOME'])assert(got.opts.env[key].startsWith(result.homeDir+'/'))
     const task=fs.readFileSync(join(result.cwd,'TASK.md'),'utf8').trim()
     const {args}=got
     const actual=provider==='agy'?args.at(-1):input
     assert.equal(actual,declaration+'\n\n'+task)
     assert.equal(result.receipt.promptHash,sha(actual))
     assert(!args.includes('--resume')&&!args.includes('--continue')&&!args.includes('-r'))
     if(provider==='agy'){
       assert.equal(args.at(-2),'-p')
       assert.equal(input,undefined)
       assert(args.includes('--sandbox')&&args.includes('--no-server')&&args.includes('--new-project'))
       const deny=JSON.parse(args[args.indexOf('--settings')+1]).permissions.deny
       assert.deepEqual(deny.slice(0,3),['mcp(*)','read_url(*)','execute_url(*)'])
       assert(args[args.indexOf('--gemini_dir')+1].startsWith(result.homeDir+'/'))
       first=actual
     }else{
       assert.equal(actual,first)
       assert(args.includes('--ephemeral')&&args.includes('web_search="disabled"'))
       assert.equal(args[args.indexOf('memories')-1],'--disable')
     }
    }finally{result.dispose();assert(!fs.existsSync(result.homeDir))}
   }
 }
 assert.equal(seen.size,4)
 assert.equal(JSON.stringify(process.env),before)
})
test('ordinary desktop sessions cannot enter this sandbox-only path',()=>{
 const shouldNeverStart=()=>assert.fail('unexpected client startup')
 for(const scope of [undefined,'desktop','mac','review']){
   assert.throws(()=>startSandboxAnswer({...setup,scope},shouldNeverStart),/assessment-sandbox/)
   assert.throws(()=>request({scope}),/assessment-sandbox/)
 }
})
