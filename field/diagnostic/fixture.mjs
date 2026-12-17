// Local rehearsal. This file is only allowed to compile the two author-written
// reference fixtures in field/control and field/diagnostic, not submissions.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {fixture,overlay,payload,variants,omitted} from './spec.mjs'
import {taskDir,tasks} from '../lib.mjs'
fs.mkdirSync('.local',{recursive:true})
for(const task of tasks){
 const dir=fs.mkdtempSync(resolve('.local/ref-only-'))
 const src=join(dir,'src')
 const changes=overlay(task,fixture(task))
 assert(changes)
 fs.cpSync(taskDir(task),src,{recursive:true})
 for(const [p,b] of Object.entries(changes))fs.writeFileSync(join(src,p),b)
 const env={PATH:process.env.PATH,HOME:dir,GOCACHE:resolve('.local/go-cache'),GOENV:'off',GOTOOLCHAIN:'local',GOPROXY:'off',GOSUMDB:'off',GOWORK:'off',CGO_ENABLED:'0'}
 const bin=join(dir,'reference')
 execFileSync('go',['test','-c','-vet=off','-trimpath','-buildvcs=false','-o',bin,'./'+task],{cwd:src,env,timeout:130000})
 for(const v of variants(task)){
  const r=spawnSync(bin,['-test.v','-test.count=1','-test.timeout=10s'],{input:JSON.stringify(payload(task,v)),env,timeout:12000,encoding:'utf8'})
  assert.equal(r.status,v==='control'?0:1,r.stdout+r.stderr)
  for(const test of omitted[task])assert(!r.stdout.includes('=== RUN   '+test))
  const count=v==='control'?'0 0':'1 1'
  assert(r.stdout.includes('FIELD_WITNESS '+v+' '+count),r.stdout)
  if(v!=='control')assert.match(r.stdout,/known_test\.go:\d+:/)
  console.log(task,v,'ok')
 }
}
